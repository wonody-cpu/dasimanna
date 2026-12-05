import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { clueTime } from "../lib/rescue-feed.ts";
import { sightingNotice } from "../lib/search-room.ts";

const base = "http://127.0.0.1:3002";
const filename = process.env.AUDIT_DB_PATH || "";
assert(filename.startsWith("/private/tmp/dasimanna-audit-"), "Use an isolated audit database, never a real user database.");
assert.equal((await (await fetch(base + "/api/health")).json()).ready, true);
const db = new DatabaseSync(filename);
db.exec("PRAGMA foreign_keys=ON");
db.prepare("INSERT OR REPLACE INTO job_lock VALUES (1,?)").run(Date.now() + 3_600_000);
const sharp = createRequire(import.meta.url)("sharp");
const photo = "data:image/jpeg;base64," + (await sharp("public/icon-192.png").jpeg().toBuffer()).toString("base64");
const pet = { name: "검증 아지", species: "dog", breed: "말티즈", sex: "수컷", color: "흰색", place: "서울 은평구", date: "2026-12-01", time: "20:00", features: "접힌 왼쪽 귀", photos: [photo, photo] };
const checks: string[] = [];
async function post(path: string, body: unknown, cookie = "", key = "", member = "") {
  const response = await fetch(base + path, { method: "POST", headers: { Origin: base, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(key ? { Authorization: "Bearer " + key } : {}), ...(member ? { "X-Room-Member": member } : {}) }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] || "" };
}
async function get(path: string, cookie = "", key = "", member = "") {
  const response = await fetch(base + path, { headers: { ...(cookie ? { Cookie: cookie } : {}), ...(key ? { Authorization: "Bearer " + key } : {}), ...(member ? { "X-Room-Member": member } : {}) } });
  return { status: response.status, data: await response.json(), etag: response.headers.get("etag") };
}
const suffix = randomUUID().slice(0, 8), password = "LocalAuditOnly2026";
const handle = "audit_" + suffix;
const signup = await post("/api/community", { action: "register", handle, password, nickname: "검증 보호자", pet: { ...pet, public: false, bio: "검증용 비공개 프로필" } });
assert.equal(signup.status, 200);
let cookie = signup.cookie;
assert.equal((await post("/api/community", { action: "login", handle, password: "incorrect-password" })).status, 401);
const profile = await get("/api/community?scope=profiles", cookie);
assert.equal(profile.data.pets[0].photos.length, 2);
assert.equal(profile.data.pets[0].public, false);
assert(!(await get("/api/community")).data.pets.some((p: { name: string }) => p.name === pet.name));
assert.equal((await get("/api/community?scope=profiles")).status, 401);
checks.push("signup, login validation, stored photos and private profiles");

const created = await post("/api/search-room", { action: "create", pet, ai: false });
assert.equal(created.status, 201);
const owner = created.data.key;
const initial = await get("/api/search-room", "", owner);
const family = initial.data.room.familyToken, reporter = initial.data.room.reportToken;
assert.equal((await get("/api/manifest?room=" + owner)).data.start_url, "/");
assert.equal((await post("/api/community", { action: "link-room", roomKey: owner }, cookie)).status, 200);
assert.equal((await get("/api/community?scope=rooms")).status, 401);
assert.equal((await get("/api/community?scope=rooms", cookie)).data.rooms[0].key, owner);
const other = await post("/api/community", { action: "register", handle: "other_" + suffix, password, nickname: "다른 계정", pet: { ...pet, name: "다른 아이", public: false, bio: "" } });
assert.equal((await post("/api/community", { action: "link-room", roomKey: owner }, other.cookie)).status, 409);
assert.equal((await get("/api/community?scope=rooms", other.cookie)).data.rooms.length, 0);
assert.equal((await post("/api/community", { action: "link-room", roomKey: family }, cookie)).status, 403);
checks.push("account room persistence, account isolation and family-token claim denial");

assert((await get("/api/search-room", "", family)).data.joinFor);
assert.equal((await post("/api/search-room", { action: "chat", id: randomUUID(), message: "입장 전" }, "", family)).status, 403);
const joined = await post("/api/search-room", { action: "join", name: "검증 가족" }, "", family);
const member = joined.data.session;
assert.equal((await get("/api/search-room", "", family, member)).data.room.me.name, "검증 가족");
assert.equal((await post("/api/search-room", { action: "edit", pet, ai: false }, "", family, member)).status, 403);
const chatId = randomUUID();
for (let index = 0; index < 2; index++) assert.equal((await post("/api/search-room", { action: "chat", id: chatId, message: "보호소에 확인할게요" }, "", family, member)).status, 200);
assert.equal((await get("/api/search-room", "", owner)).data.room.messages.filter((m: { id: string }) => m.id === chatId).length, 1);
assert.equal((await post("/api/search-room", { action: "status", id: "candidate", status: "확인 중" }, "", family, member)).status, 200);
assert.equal((await post("/api/search-room", { action: "status", id: "candidate", status: "확인 중" }, "", owner)).status, 409);
assert.equal((await post("/api/search-room", { action: "review", id: "candidate", review: { status: "확인 중", by: "보호자", note: "덮어쓰기 시도" } }, "", owner)).status, 409);
checks.push("family entrance, permissions, shared chat idempotence and duplicate assignment prevention");

const report = { action: "report", region: "서울 은평구", date: "2026-12-05", time: "20:30", direction: "공원 방향", features: "", point: [37.6123, 126.9234] };
const sighting = await post("/api/search-room", report, "", reporter);
assert.equal(sighting.status, 201);
assert.equal((await post("/api/search-room", { ...report, contact: "010-0000-0000" }, "", reporter)).status, 400);
const withContact = await post("/api/search-room", { ...report, reporterName: "검증 제보자", contact: "010-0000-0000", contactConsent: true }, "", reporter);
assert.equal(withContact.status, 201);
const privateRoom = await get("/api/search-room", "", owner);
const saved = privateRoom.data.room.sightings.find((s: { id: string }) => s.id === withContact.data.id);
assert.deepEqual(saved.point, [37.61, 126.92]);
assert.equal(saved.contact, "010-0000-0000");
assert.equal(saved.photo, "");
assert(privateRoom.data.room.alerts.includes(saved.id));
assert.deepEqual(Object.keys((await get("/api/search-room", "", reporter)).data), ["reportFor"]);
assert(!JSON.stringify((await get("/api/community?scope=sightings")).data).includes("010-0000-0000"));
const unchanged = await fetch(base + "/api/search-room", { headers: { Authorization: "Bearer " + owner, "If-None-Match": privateRoom.etag! } });
assert.equal(unchanged.status, 304);
checks.push("photo-free report, contact consent and privacy, rounded coordinates, immediate alert and ETag polling");

await post("/api/search-room", { action: "edit", pet, ai: true }, "", owner);
const analyzed = await post("/api/search-room", { action: "analyze", id: "candidate", photo }, "", owner);
assert.equal(analyzed.status, 200, JSON.stringify(analyzed.data));
assert.deepEqual(analyzed.data.result.keywords.matches, ["흰 털", "접힌 귀"]);
await post("/api/search-room", { action: "edit", pet, ai: false }, "", owner);
assert((await get("/api/search-room", "", owner)).data.room.results.candidate);
db.prepare("INSERT OR REPLACE INTO records VALUES (?,'search-info','current',?)").run(owner, JSON.stringify({ candidateIds: ["old"] }));
await post("/api/search-room", { action: "edit", pet: { ...pet, breed: "푸들" }, ai: false }, "", owner);
assert.equal((await get("/api/search-room", "", owner)).data.room.searchInfo, undefined);
await post("/api/search-room", { action: "edit", pet, ai: false }, "", owner);
const used = db.prepare("SELECT key FROM settings WHERE key LIKE 'photo-requests-%'").get()!;
db.prepare("UPDATE settings SET value='6' WHERE key=?").run(used.key);
assert.equal((await post("/api/search-room", { action: "analyze", id: "candidate", photo }, "", owner)).status, 429);
checks.push("mocked AI response and keyword persistence, AI-off result retention, search snapshot invalidation and quota enforcement");

assert.equal((await post("/api/community", { action: "post", category: "일상 이야기", title: "오늘의 산책", body: "공원에 다녀왔어요" }, cookie)).status, 201);
assert.equal((await post("/api/community", { action: "post", category: "실종 동물", title: "검증 실종 글", body: "아이를 찾아요", region: pet.place, point: [37.61, 126.92], observed: "2026-12-01T20:00", roomKey: owner }, cookie)).status, 201);
const lost = (await get("/api/community", cookie)).data.posts.find((p: { title: string }) => p.title === "검증 실종 글");
assert.equal((await post("/api/community", { action: "comment", parent: lost.id, body: "비슷한 아이를 봤어요", region: pet.place, point: [37.612, 126.924], observed: "2026-12-05T19:00" }, cookie)).status, 201);
const fromCommunity = (await get("/api/search-room", "", owner)).data.room.sightings.find((s: { postId?: string }) => s.postId === lost.id);
assert(fromCommunity?.sourceCommunityId);
assert.equal((await post("/api/search-room", { action: "import-sighting", id: fromCommunity.sourceCommunityId }, "", family, member)).status, 200);
assert.equal((await get("/api/search-room", "", owner)).data.room.sightings.filter((s: { id: string }) => s.id === fromCommunity.id).length, 1);
assert.equal((await post("/api/community", { action: "comment", parent: lost.id, body: "응원합니다" }, cookie)).status, 201);
assert.equal((await get("/api/community?scope=sightings")).data.reports.length, 1);
assert.equal((await post("/api/community", { action: "post", category: "목격 정보", title: "불완전 제보", body: "내용" }, cookie)).status, 400);
checks.push("ordinary community posting, witnessed comments linked to room with original source, idempotent import and report validation");

const account = db.prepare("SELECT id FROM community_accounts WHERE handle=?").get(handle)!;
for (let index = 0; index < 31; index++) {
  const kind = index < 23 ? "일상 이야기" : "질문·정보";
  db.prepare("INSERT INTO community VALUES (?,NULL,?,?,?,?,?,?)").run(randomUUID(), kind, "검증 작성자", `페이지 검증 ${index}`, "검증 본문", new Date(Date.now() - index * 1000).toISOString(), account.id);
}
const firstPage = await get("/api/community?page=1"), secondPage = await get("/api/community?page=2");
assert.equal(firstPage.data.posts.length, 20); assert(firstPage.data.more);
assert(secondPage.data.posts.length > 0);
assert(!firstPage.data.posts.some((p: { id: string }) => secondPage.data.posts.some((q: { id: string }) => q.id === p.id)));
const questions = await get("/api/community?category=" + encodeURIComponent("질문·정보"));
assert.equal(questions.data.total, 8); assert(questions.data.posts.every((p: { kind: string }) => p.kind === "질문·정보"));
assert((await get("/api/community?post=" + lost.id + "&page=2")).data.posts.some((p: { id: string }) => p.id === lost.id));
checks.push("community pagination beyond 20 posts, server category filtering and original post navigation");

const late = sightingNotice({ id: "sighting-late", date: "2026-12-05", time: "21:00", region: "서울 은평구", features: "", direction: "", photo: "" }, "dog");
const early = { ...late, postedAt: "2026-12-05T09:00:00+09:00" };
assert(clueTime(late) > clueTime(early));
assert.equal((await post("/api/community", { action: "logout" }, cookie)).status, 200);
assert.equal((await get("/api/community?scope=rooms", cookie)).status, 401);
const login = await post("/api/community", { action: "login", handle, password }); cookie = login.cookie;
assert.equal((await get("/api/community?scope=rooms", cookie)).data.rooms[0].key, owner);
assert((await get("/api/search-room", "", owner)).data.room.results.candidate);
checks.push("same-day sighting time ordering and restoring saved case and analysis after logout and login");

const temporary = (await post("/api/search-room", { action: "create", pet, ai: false })).data.key;
const disposable = await get("/api/search-room", "", temporary);
assert.equal((await post("/api/search-room", { action: "delete" }, "", temporary)).status, 200);
for (const key of [temporary, disposable.data.room.familyToken, disposable.data.room.reportToken]) assert.equal((await get("/api/search-room", "", key)).status, 404);
checks.push("room deletion invalidates owner, family and citizen links");
writeFileSync("/private/tmp/dasimanna-audit-ui.json", JSON.stringify({ owner, family, reporter, handle, password, database: filename }), { mode: 0o600 });
writeFileSync("/private/tmp/dasimanna-audit-results.json", JSON.stringify({ checks, ai: "local mock; no production AI requests", database: filename }, null, 2));
for (const check of checks) console.log("PASS · " + check);
db.close();
