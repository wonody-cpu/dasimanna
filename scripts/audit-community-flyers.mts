import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";

const base = "http://127.0.0.1:3002";
const filename = process.env.AUDIT_DB_PATH || "";
assert(filename.startsWith("/private/tmp/dasimanna-audit-"), "Use an isolated audit database.");
assert.equal((await (await fetch(base + "/api/health")).json()).ready, true);
const db = new DatabaseSync(filename);
db.prepare("INSERT OR REPLACE INTO job_lock VALUES (1,?)").run(Date.now() + 3_600_000);
const sharp = createRequire(import.meta.url)("sharp");
const source = await sharp("public/icon-192.png").jpeg().toBuffer();
const photo = "data:image/jpeg;base64," + source.toString("base64");
const flyer = "data:image/png;base64," + (await sharp(source).png().toBuffer()).toString("base64");
const pet = { name: "전단지 검증 아지", species: "dog", breed: "말티즈", sex: "수컷", color: "흰색", place: "서울 은평구", date: "2026-12-01", features: "접힌 왼쪽 귀", photos: [photo, photo] };
async function post(path: string, body: unknown, cookie = "", key = "") {
  const response = await fetch(base + path, { method: "POST", headers: { Origin: base, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(key ? { Authorization: "Bearer " + key } : {}) }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] || "" };
}
async function get(path: string, key = "") {
  return (await fetch(base + path, { headers: key ? { Authorization: "Bearer " + key } : {} })).json();
}
const suffix = randomUUID().slice(0, 8);
const register = (handle: string) => post("/api/community", { action: "register", handle: handle + suffix, password: "LocalFlyerAudit2026", nickname: "검증 보호자", pet: { ...pet, bio: "", public: false } });
const ownerAccount = await register("flyer_");
const otherAccount = await register("other_");
assert.equal(ownerAccount.status, 200);
const created = await post("/api/search-room", { action: "create", pet, ai: false });
assert.equal(created.status, 201);
const owner = created.data.key;
const room = (await get("/api/search-room", owner)).room;
assert.equal((await post("/api/community", { action: "link-room", roomKey: owner }, ownerAccount.cookie)).status, 200);
const publish = { action: "flyer", roomKey: owner, photo: flyer, title: "아지의 실종 전단지", body: "QR 또는 목격 제보 버튼으로 알려주세요", region: "서울 은평구" };
assert.equal((await post("/api/community", publish)).status, 401);
assert.equal((await post("/api/community", publish, otherAccount.cookie)).status, 403);
for (const key of [room.familyToken, room.reportToken]) assert.equal((await post("/api/community", { ...publish, roomKey: key }, ownerAccount.cookie)).status, 403);
assert.equal((await post("/api/community", { ...publish, photo: "data:image/svg+xml;base64,PHN2Zz4=" }, ownerAccount.cookie)).status, 400);
const published = await post("/api/community", publish, ownerAccount.cookie);
assert.equal(published.status, 201, JSON.stringify(published.data));
const feed = await get("/api/community?category=" + encodeURIComponent("실종 동물"));
const item = feed.posts.find((p: { id: string }) => p.id === published.data.id);
assert.equal(item.photo, flyer);
assert.equal(item.flyer, 1);
assert.equal(item.reportToken, room.reportToken);
assert(!JSON.stringify(feed).includes(owner));
assert(!JSON.stringify(feed).includes(room.familyToken));
assert.deepEqual(Object.keys(await get("/api/search-room", item.reportToken)), ["reportFor"]);
const reported = await post("/api/search-room", { action: "report", region: "서울 은평구", date: "2026-12-05", time: "19:00", direction: "공원 쪽", features: "전단지에서 보고 제보", point: [37.6123, 126.9234], contact: "010-0000-0000", contactConsent: true }, "", item.reportToken);
assert.equal(reported.status, 201);
const sighting = (await get("/api/search-room", owner)).room.sightings.find((s: { id: string }) => s.id === reported.data.id);
assert.equal(sighting.features, "전단지에서 보고 제보");
assert.equal(sighting.contact, "010-0000-0000");
assert.deepEqual(sighting.point, [37.61, 126.92]);
assert(!JSON.stringify(await get("/api/community")).includes("010-0000-0000"));
console.log("PASS: flyer publishing, account isolation, public QR/report access, anonymous sighting delivery and contact privacy");
