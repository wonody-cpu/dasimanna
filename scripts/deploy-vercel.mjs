import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cp, mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const project = "dasimanna";
const scope = "wonody-cpu";
const databaseUrl = "libsql://dasimanna-wonody-cpu.aws-ap-northeast-1.turso.io";
const stage = await mkdtemp(path.join(tmpdir(), "dasimanna-vercel-"));
const source = [
  ".gitignore", ".vercelignore", "app", "lib", "public", "instrumentation.ts", "next.config.ts", "next-env.d.ts",
  "package.json", "package-lock.json", "postcss.config.mjs", "tsconfig.json", "vercel.json",
];
for (const name of source) await cp(path.join(root, name), path.join(stage, name), { recursive: true });

async function getCli() {
  const check = spawnSync("vercel", ["--version"], { stdio: "ignore" });
  if (check.status === 0) return ["vercel"];
  const packageCache = path.join(process.env.HOME ?? "", ".npm", "_npx");
  const cached = await readdir(packageCache).catch(() => []);
  for (const folder of cached) {
    const command = path.join(packageCache, folder, "node_modules", ".bin", "vercel");
    if (spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0) return [command];
  }
  return ["npx", "--yes", "vercel"];
}

const [command, ...prefix] = await getCli();
function run(args, { input, capture = false, allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...prefix, ...args], {
      cwd: stage, stdio: [input === undefined ? "inherit" : "pipe", capture ? "pipe" : "inherit", capture ? "pipe" : "inherit"],
    });
    let output = "";
    if (capture) {
      child.stdout.on("data", (part) => { output += part; });
      child.stderr.on("data", (part) => { output += part; });
    }
    child.once("error", reject);
    child.once("close", (status) => {
      if (status === 0 || allowFailure) resolve({ status, output });
      else reject(new Error(`Vercel의 ${args.slice(0, 2).join(" ")} 단계가 실패했어요.`));
    });
    if (input !== undefined) {
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    }
  });
}

try {
  const account = await run(["whoami"], { capture: true, allowFailure: true });
  if (account.status !== 0) await run(["login"]);
  const inspect = await run(["project", "inspect", project, "--scope", scope], { capture: true, allowFailure: true });
  if (inspect.status !== 0) await run(["project", "add", project, "--scope", scope]);
  await run(["link", "--yes", "--scope", scope, "--project", project]);

  const values = {
    TURSO_DATABASE_URL: databaseUrl,
    TURSO_AUTH_TOKEN: process.env.DASIMANNA_DEPLOY_TURSO_TOKEN,
    ANIMAL_API_KEY: process.env.DASIMANNA_DEPLOY_APP_KEYS === "1" ? process.env.ANIMAL_API_KEY : undefined,
    OPENAI_API_KEY: process.env.DASIMANNA_DEPLOY_APP_KEYS === "1" ? process.env.OPENAI_API_KEY : undefined,
    CRON_SECRET: randomBytes(32).toString("hex"),
  };
  if (!values.TURSO_AUTH_TOKEN) throw new Error("Turso DB 토큰이 필요해요.");
  const current = await run(["env", "ls", "production", "--scope", scope], { capture: true });
  for (const [name, value] of Object.entries(values)) {
    const present = current.output.split("\n").some((line) => line.trim().split(/\s+/)[0] === name);
    if (present || !value) continue;
    await run(["env", "add", name, "production", "--scope", scope, "--yes",
      name === "TURSO_DATABASE_URL" ? "--no-sensitive" : "--sensitive"], { input: value });
  }

  const deployed = await run(["deploy", "--prod", "--yes", "--scope", scope], { capture: true, allowFailure: true });
  process.stdout.write(deployed.output);
  if (deployed.status !== 0) throw new Error("배포에 실패했어요. 위 로그를 확인해 주세요.");
  const url = [...deployed.output.matchAll(/https:\/\/[a-z0-9-]+\.vercel\.app\b/gi)].at(-1)?.[0];
  if (url) {
    const health = await fetch(url + "/api/health", { signal: AbortSignal.timeout(15000) });
    if (!health.ok || !(await health.json()).ready) throw new Error("배포 주소가 열렸지만 DB 상태 확인에 실패했어요.");
    console.log(`\n배포 및 DB 연결 확인: ${url}\n`);
    spawn("/usr/bin/open", [url], { stdio: "ignore" }).on("error", () => {});
  }
} catch (failure) {
  console.error(failure.message);
  process.exitCode = 1;
}
