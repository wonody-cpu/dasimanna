import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

type Value = string | number | null;
type Row = Record<string, Value>;
type Statement = { sql: string; args?: Value[]; read?: boolean };
type QueryResult = { rows: Row[]; changes: number };
type Run = (statements: Statement[]) => Promise<QueryResult[]>;
type RemoteResult = {
  type: "ok" | "error";
  response?: { type: string; result?: { cols: { name: string }[]; rows: { type: string; value?: string }[][]; affected_row_count: number } };
};
type Stream = { url: URL; baton?: string };
const context = new AsyncLocalStorage<Run>();

function pack(value: Value) {
  if (value === null) return { type: "null" };
  return { type: typeof value === "string" ? "text" : Number.isInteger(value) ? "integer" : "float", value: String(value) };
}

function sqliteUrl(origin: string) {
  const url = new URL(origin.replace(/^libsql:\/\//, "https://"));
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("TURSO_DATABASE_URL must be a secure libSQL or HTTPS database URL.");
  }
  return new URL("/v2/pipeline", url);
}

export function createSqliteDriver(schema: string) {
  let local: DatabaseSync | undefined;
  let remoteReady: Promise<unknown> | undefined;
  let queue = Promise.resolve();

  async function localExclusive<T>(action: () => Promise<T>) {
    const previous = queue;
    let release!: () => void;
    queue = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try { return await action(); }
    finally { release(); }
  }

  function localDatabase() {
    if (!local) {
      const filename = process.env.RESCUE_DB_PATH || path.join(process.cwd(), "data", "private", "rescue.sqlite");
      mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
      const db = new DatabaseSync(filename);
      db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
      db.exec(schema);
      local = db;
    }
    return local;
  }

  const localRun: Run = async (statements) => {
    const db = localDatabase();
    return statements.map(({ sql, args = [], read }) => {
      const statement = db.prepare(sql);
      if (read) return { rows: statement.all(...args) as Row[], changes: 0 };
      return { rows: [], changes: Number(statement.run(...args).changes) };
    });
  };

  function remoteConfig() {
    const url = process.env.TURSO_DATABASE_URL?.trim();
    const token = process.env.TURSO_AUTH_TOKEN?.trim();
    if (url && token) return { url: sqliteUrl(url), token };
    if (url || token || process.env.VERCEL === "1") throw new Error("Configure TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.");
    return undefined;
  }

  async function pipeline(stream: Stream, token: string, statements: Statement[], close: boolean) {
    const requests = [
      ...statements.map(({ sql, args = [] }) => ({ type: "execute", stmt: { sql, args: args.map(pack) } })),
      ...(close ? [{ type: "close" }] : []),
    ];
    const response = await fetch(stream.url, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ baton: stream.baton, requests }), cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error(`Remote SQLite request failed (${response.status}).`);
    const data = await response.json() as { baton?: string | null; base_url?: string | null; results?: RemoteResult[] };
    stream.baton = data.baton ?? undefined;
    if (data.base_url && !close) {
      const next = sqliteUrl(data.base_url);
      if (next.hostname !== stream.url.hostname &&
        !(next.hostname.endsWith(".turso.io") && stream.url.hostname.endsWith(".turso.io"))) {
        throw new Error("Unexpected remote SQLite transaction host.");
      }
      stream.url = next;
    }
    if (!data.results || data.results.length !== requests.length || data.results.some(({ type }) => type !== "ok")) {
      throw new Error("Remote SQLite rejected a statement.");
    }
    return data.results.slice(0, statements.length).map(({ response }) => {
      const result = response?.result;
      if (!result) throw new Error("Missing remote SQLite statement result.");
      const rows = result.rows.map((row) => Object.fromEntries(result.cols.map(({ name }, index) => {
        const value = row[index];
        return [name, value.type === "null" ? null : value.type === "integer" || value.type === "float"
          ? Number(value.value) : value.value ?? null];
      })));
      return { rows, changes: result.affected_row_count };
    });
  }

  async function initialize(config: NonNullable<ReturnType<typeof remoteConfig>>) {
    const statements = schema.split(";").map((sql) => sql.trim()).filter(Boolean).map((sql) => ({ sql }));
    remoteReady ??= pipeline({ url: config.url }, config.token, statements, true).catch((error) => {
      remoteReady = undefined;
      throw error;
    });
    await remoteReady;
  }

  const run: Run = async (statements) => {
    if (!statements.length) return [];
    const bound = context.getStore();
    if (bound) return bound(statements);
    const config = remoteConfig();
    if (!config) return localExclusive(() => localRun(statements));
    await initialize(config);
    const results = await pipeline({ url: config.url }, config.token, [{ sql: "PRAGMA foreign_keys=ON" }, ...statements], true);
    return results.slice(1);
  };

  async function transaction<T>(work: () => Promise<T>): Promise<T> {
    if (context.getStore()) return work();
    const config = remoteConfig();
    if (!config) return localExclusive(async () => {
      const db = localDatabase();
      db.exec("BEGIN IMMEDIATE");
      try {
        const output = await context.run(localRun, work);
        db.exec("COMMIT");
        return output;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    });
    await initialize(config);
    const stream: Stream = { url: config.url };
    try {
      await pipeline(stream, config.token, [{ sql: "PRAGMA foreign_keys=ON" }, { sql: "BEGIN IMMEDIATE" }], false);
      if (!stream.baton) throw new Error("Remote SQLite did not open a transaction.");
      const output = await context.run((statements) => pipeline(stream, config.token, statements, false), work);
      await pipeline(stream, config.token, [{ sql: "COMMIT" }], true);
      return output;
    } catch (error) {
      if (stream.baton) await pipeline(stream, config.token, [{ sql: "ROLLBACK" }], true).catch(() => {});
      throw error;
    }
  }

  const api = {
    prepare(sql: string) {
      return {
        all: async (...args: Value[]) => (await run([{ sql, args, read: true }]))[0].rows,
        get: async (...args: Value[]) => (await run([{ sql, args, read: true }]))[0].rows[0],
        run: async (...args: Value[]) => ({ changes: (await run([{ sql, args }]))[0].changes }),
      };
    },
    batch: run,
  };
  return { database: () => api, transaction };
}
