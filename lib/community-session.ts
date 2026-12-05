import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { configuredRescueUrl } from "./rescue-origin";
import { database, transaction } from "./search-room-db";

const derive = promisify(scrypt);
const lifetime = 30 * 24 * 60 * 60;
const cookieName = "dasimanna_community";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
type Account = { id: string; handle: string; nickname: string; salt: string; password: string };

function cookieValue(request: Request) {
  return /(?:^|;\s*)dasimanna_community=([A-Za-z0-9_-]{43})(?:;|$)/.exec(request.headers.get("cookie") ?? "")?.[1];
}

export async function communityUser(request: Request) {
  const value = cookieValue(request);
  if (!value) return undefined;
  return await database().prepare(`SELECT a.id,a.nickname,a.handle FROM community_sessions s JOIN community_accounts a ON a.id=s.account_id
    WHERE s.token_hash=? AND s.expires>?`).get(digest(value), Date.now()) as { id: string; nickname: string; handle: string } | undefined;
}

function cookie(request: Request, value: string, maxAge: number) {
  const origin = configuredRescueUrl() || request.url;
  return `${cookieName}=${value}; Path=/api/community; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${new URL(origin).protocol === "https:" ? "; Secure" : ""}`;
}

export async function endCommunitySession(request: Request) {
  const value = cookieValue(request);
  if (value) await database().prepare("DELETE FROM community_sessions WHERE token_hash=?").run(digest(value));
  return cookie(request, "", 0);
}

export async function authenticateCommunity(request: Request, credentials: { handle: string; password: string; nickname?: string }, createProfile?: (accountId: string) => Promise<unknown>) {
  const db = database();
  const now = Date.now();
  const period = Math.floor(now / 900_000);
  await db.prepare("DELETE FROM community_login_limits WHERE window<?").run(period);
  const consume = db.prepare(`INSERT INTO community_login_limits VALUES (?,?,1)
    ON CONFLICT(bucket) DO UPDATE SET total=total+1 RETURNING total`);
  const handle = credentials.handle.toLowerCase();
  if (Number((await consume.get("global", period))?.total) > 120 ||
    Number((await consume.get(`handle:${handle}`, period))?.total) > 12) {
    return { status: 429, error: "시도 횟수가 많아요. 잠시 후 다시 시도해 주세요." };
  }
  const existing = await db.prepare("SELECT * FROM community_accounts WHERE handle=?").get(handle) as Account | undefined;
  const salt = existing?.salt ?? randomBytes(16).toString("hex");
  const key = await derive(credentials.password, salt, 64) as Buffer;
  let accountId = existing?.id;
  if (credentials.nickname) {
    if (existing) return { status: 409, error: "사용 중인 아이디예요." };
    accountId = randomUUID();
    const id = accountId;
    const created = await transaction(async () => {
      const result = await db.prepare("INSERT OR IGNORE INTO community_accounts VALUES (?,?,?,?,?)")
        .run(id, handle, credentials.nickname!, salt, key.toString("hex"));
      if (result.changes) await createProfile?.(id);
      return result.changes;
    });
    if (!created) return { status: 409, error: "사용 중인 아이디예요." };
  } else if (!existing || !timingSafeEqual(key, Buffer.from(existing.password, "hex"))) {
    return { status: 401, error: "아이디나 비밀번호를 확인해 주세요." };
  }
  if (!accountId) return { status: 401, error: "로그인할 수 없어요." };

  const value = randomBytes(32).toString("base64url");
  await endCommunitySession(request);
  await db.prepare("DELETE FROM community_sessions WHERE expires<=?").run(now);
  await db.prepare("INSERT INTO community_sessions VALUES (?,?,?)").run(digest(value), accountId, now + lifetime * 1000);
  return { status: 200, cookie: cookie(request, value, lifetime) };
}


export async function updateCommunityAccount(request: Request, id: string, fields: {
  nickname: string; handle: string; currentPassword?: string; newPassword?: string;
}) {
  const db = database();
  const account = await db.prepare("SELECT * FROM community_accounts WHERE id=?").get(id) as Account | undefined;
  if (!account) return { status: 401, error: "다시 로그인해 주세요." };
  const handle = fields.handle.toLowerCase();
  const changesCredentials = handle !== account.handle || Boolean(fields.newPassword);
  let salt = account.salt;
  let password = account.password;
  if (changesCredentials) {
    if (!fields.currentPassword) return { status: 400, error: "아이디나 비밀번호를 변경하려면 현재 비밀번호를 입력해 주세요." };
    const current = await derive(fields.currentPassword, account.salt, 64) as Buffer;
    if (!timingSafeEqual(current, Buffer.from(account.password, "hex"))) return { status: 403, error: "현재 비밀번호가 일치하지 않아요." };
    if (fields.newPassword) {
      salt = randomBytes(16).toString("hex");
      password = (await derive(fields.newPassword, salt, 64) as Buffer).toString("hex");
    }
  }
  return transaction(async () => {
    const existing = await db.prepare("SELECT id FROM community_accounts WHERE handle=? AND id<>?").get(handle, id);
    if (existing) return { status: 409, error: "이미 사용 중인 아이디예요." };
    const saved = await db.prepare("UPDATE community_accounts SET handle=?,nickname=?,salt=?,password=? WHERE id=? AND password=?")
      .run(handle, fields.nickname, salt, password, id, account.password);
    if (!saved.changes) return { status: 409, error: "계정 정보가 변경됐어요. 다시 시도해 주세요." };
    if (fields.newPassword) {
      const current = cookieValue(request);
      if (current) await db.prepare("DELETE FROM community_sessions WHERE account_id=? AND token_hash<>?").run(id, digest(current));
    }
    return { status: 200 };
  });
}
