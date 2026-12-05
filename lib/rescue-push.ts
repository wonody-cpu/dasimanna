import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { database, records } from "./search-room-db";
import { webPush } from "./search-room";

type Keys = { privateKey: string; publicKey: string };
async function keys(): Promise<Keys> {
  const db = database();
  const get = db.prepare("SELECT value FROM settings WHERE key='push-vapid'");
  let row = await get.get();
  if (!row) {
    const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const jwk = pair.publicKey.export({ format: "jwk" });
    const value: Keys = {
      privateKey: pair.privateKey.export({ type: "pkcs8", format: "pem" }),
      publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]).toString("base64url"),
    };
    await db.prepare("INSERT OR IGNORE INTO settings VALUES ('push-vapid',?)").run(JSON.stringify(value));
    row = await get.get();
  }
  return JSON.parse(String(row?.value));
}

export const pushKey = async () => (await keys()).publicKey;
export const pushId = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex");

export async function sendPushEndpoint(endpoint: string) {
  if (!webPush.safeParse(endpoint).success) return 400;
  const key = await keys();
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600,
    sub: process.env.RESCUE_PUSH_SUBJECT || "https://dasimanna.vercel.app" };
  const message = `${encode({ alg: "ES256", typ: "JWT" })}.${encode(claims)}`;
  const signature = sign("sha256", Buffer.from(message), { key: createPrivateKey(key.privateKey), dsaEncoding: "ieee-p1363" });
  const response = await fetch(endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(7000),
    headers: { TTL: "3600", Authorization: `vapid t=${message}.${signature.toString("base64url")}, k=${key.publicKey}` },
  });
  return response.status;
}

export async function sendRoomPush(owner: string, onlyEndpoint?: string) {
  const endpoints = Object.entries(await records<string>(owner, "push")).filter(([, endpoint]) => !onlyEndpoint || endpoint === onlyEndpoint);
  const results = await Promise.allSettled(endpoints.map(async ([id, endpoint]) => {
    const status = await sendPushEndpoint(endpoint);
    if (status === 404 || status === 410) {
      await database().prepare("DELETE FROM records WHERE owner=? AND kind='push' AND id=?").run(owner, id);
    }
    return status >= 200 && status < 300;
  }));
  return results.some((result) => result.status === "fulfilled" && result.value);
}
