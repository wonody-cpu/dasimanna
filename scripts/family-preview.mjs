import { spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cp, mkdir } from "node:fs/promises";
import { createServer, request as forward } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";

const root = fileURLToPath(new URL("../", import.meta.url));
const standalone = path.join(root, ".next", "standalone");
const joinCode = randomBytes(6).toString("hex");
const session = randomBytes(32).toString("hex");
const equals = (left, right) => timingSafeEqual(
  createHash("sha256").update(left).digest(), createHash("sha256").update(right).digest(),
);
const jobs = new Set();
let gate;
let appPort;
let attempts = 0;
let resetAt = Date.now() + 60_000;

function child(command, args, options) {
  const processHandle = spawn(command, args, options);
  jobs.add(processHandle);
  processHandle.once("exit", () => jobs.delete(processHandle));
  return processHandle;
}

function finish() {
  for (const processHandle of jobs) processHandle.kill();
  gate?.close();
}

export function previewDestination(value) {
  return /^[a-zA-Z0-9_-]{43}$/.test(value ?? "") ? `/#room=${value}` : "/";
}

function page(response, status, message = "") {
  const nonce = randomBytes(16).toString("base64");
  response.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": `default-src 'none'; form-action 'self'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'`,
  });
  response.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>다시만나 가족 테스트</title><style>body{max-width:420px;margin:14vh auto;padding:20px;background:#f5f8f5;color:#183327;font:16px system-ui}input,button{font:inherit;padding:10px;margin-top:8px}</style>
    <h1>다시만나 가족 테스트</h1><p>초대한 사람이 알려준 접속 코드를 입력해 주세요.</p><p>${message}</p>
    <form method="post" action="/_family_preview_access"><input type="hidden" name="room"><label>접속 코드 <input name="code" type="password" required maxlength="24"></label><button>열기</button></form>
    <script nonce="${nonce}">document.querySelector('input[name="room"]').value=new URLSearchParams(location.hash.slice(1)).get("room")||"";</script></html>`);
}

const handler = async (incoming, outgoing) => {
  const url = incoming.url ?? "/";
  if (incoming.method === "POST" && url === "/_family_preview_access") {
    if (Date.now() >= resetAt) { attempts = 0; resetAt = Date.now() + 60_000; }
    if (++attempts > 20) { page(outgoing, 429, "잠시 후 다시 시도해 주세요."); return; }
    let value = "";
    for await (const part of incoming) {
      value += part;
      if (value.length > 512) { page(outgoing, 413, "접속 코드가 너무 길어요."); return; }
    }
    const form = new URLSearchParams(value);
    const code = form.get("code") ?? "";
    if (!equals(code.trim(), joinCode)) { page(outgoing, 401, "접속 코드를 확인해 주세요."); return; }
    outgoing.writeHead(303, { Location: previewDestination(form.get("room")), "Cache-Control": "no-store",
      "Set-Cookie": `dasimanna_family_preview=${session}; Path=/; SameSite=Lax; HttpOnly; Secure` });
    outgoing.end();
    return;
  }
  const token = /(?:^|;\s*)dasimanna_family_preview=([a-f0-9]{64})(?:;|$)/.exec(incoming.headers.cookie ?? "")?.[1];
  if (!token || !equals(token, session)) { page(outgoing, 401); return; }
  if (!appPort) { page(outgoing, 503, "앱을 시작하는 중이에요."); return; }
  const proxy = forward({ hostname: "127.0.0.1", port: appPort, path: url, method: incoming.method, headers: incoming.headers }, (result) => {
    outgoing.writeHead(result.statusCode ?? 502, result.headers);
    result.pipe(outgoing);
  });
  proxy.on("error", () => {
    if (!outgoing.headersSent) page(outgoing, 503, "앱이 아직 시작되지 않았어요. 잠시 후 다시 열어 주세요.");
    else outgoing.end();
  });
  incoming.pipe(proxy);
};

async function allocatePort(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

async function tunnelUrl(proc) {
  return new Promise((resolve, reject) => {
    const wait = setTimeout(() => reject(new Error("Cloudflare 임시 주소를 받지 못했어요.")), 25_000);
    let output = "";
    const listen = (chunk) => {
      output = (output + chunk.toString()).slice(-16_000);
      const url = output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)?.[0];
      if (url) { clearTimeout(wait); resolve(url); }
    };
    proc.stdout.on("data", listen);
    proc.stderr.on("data", listen);
    proc.once("error", (error) => { clearTimeout(wait); reject(error); });
    proc.once("exit", () => { clearTimeout(wait); reject(new Error("Cloudflare 터널을 시작하지 못했어요.")); });
  });
}

async function main() {
  console.log("가족 테스트용 앱을 준비합니다.");
  const build = child("npm", ["run", "build"], {
    cwd: root, stdio: "inherit", env: { ...process.env, RESCUE_STANDALONE: "1" },
  });
  const [built] = await once(build, "exit");
  if (built !== 0) throw new Error("앱 빌드에 실패했어요.");
  await cp(path.join(root, "public"), path.join(standalone, "public"), { recursive: true });
  await cp(path.join(root, ".next", "static"), path.join(standalone, ".next", "static"), { recursive: true });

  const dbDir = path.join(root, "data", "private", "family-preview");
  await mkdir(dbDir, { recursive: true, mode: 0o700 });
  gate = createServer((req, res) => void handler(req, res).catch(() => {
    if (!res.headersSent) page(res, 500, "요청을 처리하지 못했어요.");
    else res.end();
  }));
  const gatePort = await allocatePort(gate);
  const reserve = createServer();
  appPort = await allocatePort(reserve);
  await new Promise((resolve) => reserve.close(resolve));

  const tunnel = child("cloudflared", ["tunnel", "--url", `http://127.0.0.1:${gatePort}`], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  const address = await tunnelUrl(tunnel);
  const app = child(process.execPath, ["server.js"], {
    cwd: standalone, stdio: "inherit", env: { ...process.env, NODE_ENV: "production",
      HOSTNAME: "127.0.0.1", PORT: String(appPort), RESCUE_PUBLIC_URL: address,
      RESCUE_DB_PATH: path.join(dbDir, "rescue.sqlite"), OPENAI_API_KEY: "", RESCUE_DAILY_PHOTO_LIMIT: "0" },
  });

  const health = `http://127.0.0.1:${appPort}/api/health`;
  for (let i = 0; i < 30; i++) {
    if (app.exitCode !== null) throw new Error("테스트 서버가 시작되지 않았어요.");
    if (await fetch(health, { signal: AbortSignal.timeout(1000) }).then((res) => res.ok, () => false)) break;
    if (i === 29) throw new Error("테스트 서버에 연결하지 못했어요.");
    await new Promise((resolve) => setTimeout(resolve, 400));
  }

  console.log(`\n가족 테스트 주소: ${address}\n접속 코드: ${joinCode}\n`);
  console.log("이 주소에서 테스트 수색방을 열고 생성된 가족 초대 링크와 접속 코드를 가족에게 보내세요.");
  console.log("기존 Mac 수색 기록과 분리된 DB를 사용합니다. Ctrl+C를 누르면 외부 접속이 종료됩니다.");
  const opener = child("/usr/bin/open", [address], { stdio: "ignore" });
  opener.on("error", () => {});
  await Promise.race([once(app, "exit"), once(tunnel, "exit")]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.on("SIGINT", () => { finish(); process.exit(0); });
  process.on("SIGTERM", () => { finish(); process.exit(0); });
  main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(finish);
}
