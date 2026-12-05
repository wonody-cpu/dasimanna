import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";

const base = "http://127.0.0.1:3002";
const filename = process.env.AUDIT_DB_PATH || "";
assert(filename.startsWith("/private/tmp/dasimanna-audit-"), "Use an isolated audit DB.");
const get = async (path: string, cookie = "") => (await fetch(base + path, { headers: cookie ? { Cookie: cookie } : {} })).json();
async function post(path: string, body: unknown, cookie = "", key = "") {
  const response = await fetch(base + path, { method: "POST", headers: { Origin: base, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] || "" };
}
assert.equal((await get("/api/health")).ready, true);
const db = new DatabaseSync(filename);
db.prepare("INSERT OR REPLACE INTO job_lock VALUES (1,?)").run(Date.now() + 3600_000);
const all = await get("/api/community?tab=all");
for (const key of ["popular", "missing", "moments", "lessons"]) assert(all.highlights[key].length > 0);
const initial = db.prepare("SELECT count(*) AS n FROM community").get()!.n;
await get("/api/community?tab=all");
assert.equal(db.prepare("SELECT count(*) AS n FROM community").get()!.n, initial, "Examples must be seeded only once.");
for (const [tab, kinds] of [["talk", ["고민", "나눔", "판매", "질문·정보"]], ["moments", ["우리 아이 자랑"]], ["find", ["목격 정보", "수색 도움", "실종 동물"]], ["learn", ["교육"]]] as const) {
  const feed = await get(`/api/community?tab=${tab}`);
  assert(feed.posts.length > 0);
  assert(feed.posts.every((item: { kind: string }) => (kinds as readonly string[]).includes(item.kind)));
}
const demo = (await get("/api/community?tab=find")).posts.find((item: { demo: number }) => item.demo);
assert(!(await get("/api/community?scope=sightings")).reports.some((item: { id: string }) => item.id === demo.id));
const photo = "data:image/jpeg;base64," + (await createRequire(import.meta.url)("sharp")("public/icon-192.png").jpeg().toBuffer()).toString("base64");
const pet = { name: "검증 아지", species: "dog", breed: "말티즈", sex: "수컷", color: "흰색", place: "서울 은평구", date: "2026-12-01", features: "접힌 왼쪽 귀", photos: [photo, photo] };
const suffix = randomUUID().slice(0, 8);
const register = (handle: string) => post("/api/community", { action: "register", handle, password: "CommunityHubAudit2026", nickname: "검증 집사", pet: { ...pet, bio: "", public: false } });
const user = await register("hub_" + suffix), admin = await register("admin_audit");
assert.equal(user.status, 200); assert.equal(admin.status, 200);
const lesson = { action: "post", category: "교육", title: "관리자 교육 검증", body: "기초 반려생활 안내", sourceUrl: "https://www.animal.go.kr" };
assert.equal((await post("/api/community", lesson, user.cookie)).status, 403);
assert.equal((await post("/api/community", lesson, admin.cookie)).status, 201);
assert.equal((await get("/api/community?tab=learn", admin.cookie)).user.admin, true);
assert((await get("/api/community?tab=learn")).posts.find((item: { title: string }) => item.title === lesson.title).editorial);
assert.equal((await post("/api/community", { action: "post", category: "판매", title: "가격 없는 글", body: "내용", region: "서울" }, user.cookie)).status, 400);
assert.equal((await post("/api/community", { action: "post", category: "판매", title: "검증 하네스", body: "S 사이즈", region: "서울 은평구", price: 12000 }, user.cookie)).status, 201);
const sale = (await get("/api/community?tab=talk")).posts.find((item: { title: string }) => item.title === "검증 하네스");
assert.equal(sale.price, 12000);
assert.equal((await post("/api/community", { action: "post", category: "우리 아이 자랑", title: "사진 없음", body: "짧은 이야기" }, user.cookie)).status, 400);
assert.equal((await post("/api/community", { action: "post", category: "우리 아이 자랑", title: "오늘의 아지", body: "함께 산책했어요", photo }, user.cookie)).status, 201);
for (let i = 0; i < 2; i++) assert.equal((await post("/api/community", { action: "react", parent: sale.id, liked: true }, user.cookie)).status, 200);
assert.equal((await get("/api/community?tab=talk")).posts.find((item: { id: string }) => item.id === sale.id).likes, 1);
assert.equal((await post("/api/community", { action: "comment", parent: sale.id, body: "크기가 궁금해요" }, user.cookie)).status, 201);
assert.equal((await get("/api/community?tab=talk")).posts.find((item: { id: string }) => item.id === sale.id).commentCount, 1);
assert.equal((await post("/api/community", { action: "post", category: "목격 정보", title: "사진 없이 목격", body: "특징을 보았어요", region: "서울 은평구", observed: "2026-12-06T09:00" }, user.cookie)).status, 201);
const room = await post("/api/search-room", { action: "create", pet, ai: false });
assert.equal((await post("/api/search-room", { action: "import-sighting", id: demo.id }, "", room.data.key)).status, 404);
console.log("PASS: five tabs, summary ranking, demo isolation, one-time seeding, admin-only education, trade fields, photo feed, likes, comments and photo-free sightings");
