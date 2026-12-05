import { collectRoomCandidates, type CandidateSearch } from "@/lib/rescue-candidates";
import { after } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { isRescueOrigin } from "@/lib/rescue-origin";
import { createRoom, database, findRoom, put, records, recordStatement, token, transaction, updateRoom } from "@/lib/search-room-db";
import { roomAction, type PhotoAssessment, type RoomData, type Sighting, type RoomMember, type RoomMessage } from "@/lib/search-room";
import { pushId, pushKey, sendRoomPush } from "@/lib/rescue-push";
import { requestRescueSync, runRescueWorker, photoScore, reservePhotoRequests } from "@/lib/rescue-worker";
import type { Notice, Pet, Review } from "@/lib/rescue";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const keyFor = (request: Request) => /^Bearer ([\w-]{43})$/.exec(request.headers.get("authorization") ?? "")?.[1];
const unavailable = () => json({ error: "수색방이 만료되었거나 링크가 올바르지 않습니다." }, 404);
const denied = () => json({ error: "이 작업을 할 권한이 없습니다." }, 403);
const memberHash = (value: string) => createHash("sha256").update(value).digest("hex");
async function memberFor(request: Request, owner: string): Promise<RoomMember | undefined> {
  const session = request.headers.get("x-room-member");
  if (!session || !/^[\w-]{43}$/.test(session)) return;
  const row = await database().prepare("SELECT value FROM records WHERE owner=? AND kind='member' AND id=?").get(owner, memberHash(session));
  return row ? JSON.parse(String(row.value)) : undefined;
}

export const maxDuration = 60;

function scheduleRescueSync(owner: string) {
  if (process.env.VERCEL === "1") {
    after(() => runRescueWorker(owner).catch(() => console.error("Scheduled room sync failed.")));
  } else requestRescueSync();
}

export async function GET(request: Request) {
  const key = keyFor(request);
  const room = key ? await findRoom(key) : undefined;
  if (!room) return unavailable();
  const pet: Pet = JSON.parse(room.pet);
  if (key === room.reporter) return json({ reportFor: { name: pet.name, species: pet.species } });
  const role = key === room.owner ? "owner" : "family";
  const me = await memberFor(request, room.owner) ?? (role === "owner" ? { id: "owner", name: "보호자", joinedAt: "" } : undefined);
  if (!me) return json({ joinFor: { name: pet.name } });
  const [results, notices, sightings, reviews, alerts, publicPushKey, members, messages, searchInfo, flyers] = await Promise.all([
    records<PhotoAssessment>(room.owner, "assessment"), records<Notice>(room.owner, "notice"),
    records<Sighting>(room.owner, "sighting"), records<Review>(room.owner, "review"),
    records<boolean>(room.owner, "alert"), pushKey(),
    records<RoomMember>(room.owner, "member"),
    database().prepare("SELECT value FROM records WHERE owner=? AND kind='chat' ORDER BY json_extract(value,'$.createdAt') DESC, id DESC LIMIT 100").all(room.owner),
    records<CandidateSearch>(room.owner, "search-info"),
    role === "owner" ? records<{ place: string; contact: string }>(room.owner, "flyer") : Promise.resolve({} as Record<string, { place: string; contact: string }>),
  ]);
  if (process.env.VERCEL === "1" && (!searchInfo.current || !room.synced || Date.now() - Date.parse(room.synced) >= 300_000)) scheduleRescueSync(room.owner);
  const data: RoomData = {
    searchInfo: searchInfo.current,
    me, members: Object.values(members), messages: messages.map((row) => JSON.parse(String(row.value)) as RoomMessage).reverse(),
    role, ...(role === "owner" ? { familyToken: room.family, reportToken: room.reporter, flyerDraft: flyers.current } : {}),
    ai: Boolean(room.ai), results, notices: Object.values(notices), sightings: Object.values(sightings), reviews,
    alerts: Object.entries(alerts).filter(([, open]) => open).map(([id]) => id),
    lastSync: room.synced ?? undefined, lastError: room.error ?? undefined, pushKey: publicPushKey,
  };
  const output = { pet, room: data };
  const etag = `"${createHash("sha256").update(JSON.stringify(output)).digest("base64url")}"`;
  const headers = { ETag: etag, "Cache-Control": "private, no-store" };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return Response.json(output, { headers });
}

export async function POST(request: Request) {
  if (!isRescueOrigin(request)) return json({ error: "다시만나 앱을 연 탭에서 요청해 주세요." }, 403);
  if (Number(request.headers.get("content-length")) > 2_100_000) return json({ error: "사진 용량이 너무 큽니다." }, 413);
  const raw = await request.text();
  if (raw.length > 2_100_000) return json({ error: "사진 용량이 너무 큽니다." }, 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return json({ error: "입력 내용을 확인해 주세요." }, 400); }
  const parsed = roomAction.safeParse(body);
  if (!parsed.success) return json({ error: "입력 내용과 사진 형식을 확인해 주세요." }, 400);
  const input = parsed.data;
  if (input.action === "create") {
    const db = database();
    const count = await db.prepare("SELECT COUNT(*) AS total FROM rooms").get();
    if (Number(count?.total) >= 100) return json({ error: "수색방 저장 한도에 도달했습니다." }, 429);
    const key = await createRoom(input.pet, input.ai);
    scheduleRescueSync(key);
    return json({ key }, 201);
  }

  const key = keyFor(request);
  const room = key ? await findRoom(key) : undefined;
  if (!room) return unavailable();
  if (input.action === "report") {
    if (key !== room.reporter) return denied();
    if (input.contact && (!input.contactConsent || input.contact.replace(/\D/g, "").length < 7)) return json({ error: "연락 가능한 전화번호와 연락처 공유 동의를 확인해 주세요." }, 400);
    const db = database();
    const count = await db.prepare("SELECT COUNT(*) AS total FROM records WHERE owner=? AND kind='sighting'").get(room.owner);
    if (Number(count?.total) >= 100) return json({ error: "이 수색방의 제보 저장 한도에 도달했습니다." }, 429);
    const id = "sighting-" + token();
    const { region, date, time, direction, features, reporterName, contact } = input;
    const photo = input.photo || "";
    const point = input.point?.map((value) => Math.round(value * 100) / 100) as Sighting["point"];
    await put(room.owner, "sighting", id, { id, region, date, time, direction, features, photo, point, reporterName, contact, receivedAt: new Date().toISOString() });
    await put(room.owner, "alert", id, true);
    after(() => sendRoomPush(room.owner).catch(() => console.error("Sighting notification failed.")));
    scheduleRescueSync(room.owner);
    return json({ saved: true, id }, 201);
  }
  if (key === room.reporter) return denied();
  if (input.action === "join") {
    const existing = await memberFor(request, room.owner);
    if (existing) return json({ joined: true });
    const session = token();
    await put(room.owner, "member", memberHash(session), { id: randomUUID(), name: input.name, joinedAt: new Date().toISOString() });
    return json({ session }, 201);
  }
  const me = await memberFor(request, room.owner) ?? (key === room.owner ? { id: "owner", name: "보호자" } : undefined);
  if (!me) return json({ error: "이름을 입력하고 수색방에 입장해 주세요." }, 403);

  switch (input.action) {
    case "save-flyer": {
      if (key !== room.owner) return denied();
      await put(room.owner, "flyer", "current", { place: input.place, contact: input.contact });
      break;
    }
    case "refresh-candidates": {
      try {
        const collected = await collectRoomCandidates(JSON.parse(room.pet) as Pet);
        const saved = await transaction(async () => {
          if ((await findRoom(room.owner))?.revision !== room.revision) return false;
          await database().batch([
            ...collected.notices.map((notice) => recordStatement(room.owner, "notice", notice.id, notice)),
            recordStatement(room.owner, "search-info", "current", collected.info),
          ]);
          return true;
        });
        if (!saved) return json({ error: "실종 정보가 변경되었습니다. 다시 조회해 주세요." }, 409);
        scheduleRescueSync(room.owner);
        return json({ saved: true, searchInfo: collected.info });
      } catch { return json({ error: "대상 공고를 새로 찾지 못했습니다. 잠시 후 다시 시도해 주세요." }, 502); }
    }
    case "import-sighting": {
      const source = await database().prepare(`SELECT c.id,c.parent,c.body,d.photo,d.region,d.observed,d.direction,d.latitude,d.longitude
        FROM community c JOIN community_details d ON d.id=c.id WHERE c.id=? AND (c.kind='목격 정보' OR (c.parent IS NOT NULL AND d.observed<>''))
        AND NOT EXISTS (SELECT 1 FROM community_post_meta m WHERE m.id=COALESCE(c.parent,c.id) AND m.demo=1)`).get(input.id);
      if (!source) return json({ error: "목격 제보를 찾을 수 없습니다." }, 404);
      const observed = String(source.observed || "");
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(observed)) return json({ error: "목격 시각이 없는 글입니다. 원문에서 시각을 먼저 확인해 주세요." }, 400);
      const id = "sighting-" + input.id;
      const full = await transaction(async () => {
        const existing = await database().prepare("SELECT id FROM records WHERE owner=? AND kind='sighting' AND id=?").get(room.owner, id);
        if (existing) return false;
        const count = await database().prepare("SELECT count(*) AS total FROM records WHERE owner=? AND kind='sighting'").get(room.owner);
        if (Number(count?.total) >= 100) return true;
        const [date, time] = observed.split("T");
        await put(room.owner, "sighting", id, {
          id, sourceCommunityId: input.id, postId: source.parent || input.id, date, time,
          region: String(source.region || ""), direction: String(source.direction || ""),
          features: String(source.body).slice(0, 400), photo: String(source.photo || ""),
          ...(typeof source.latitude === "number" && typeof source.longitude === "number" ? { point: [source.latitude, source.longitude] } : {}),
        });
        return false;
      });
      if (full) return json({ error: "수색방의 목격 제보 한도에 도달했습니다." }, 429);
      scheduleRescueSync(room.owner);
      break;
    }
    case "analyze": {
      if (!process.env.OPENAI_API_KEY) return json({ error: "사진 비교 설정을 확인해 주세요." }, 503);
      const reservation = await reservePhotoRequests(1);
      if (!reservation.count) return json({ error: "오늘의 사진 비교 한도에 도달했습니다. 저장된 결과를 확인하거나 내일 다시 요청해 주세요." }, 429);
      try {
        const result = await photoScore(JSON.parse(room.pet) as Pet, { photo: input.photo });
        if (!result) return json({ error: "사진 비교 결과를 받지 못했습니다." }, 502);
        const saved = await transaction(async () => {
          if ((await findRoom(room.owner))?.revision !== room.revision) return false;
          await put(room.owner, "assessment", input.id, result);
          return true;
        });
        if (!saved) return json({ error: "비교 중 실종 정보가 변경되었습니다. 다시 확인해 주세요." }, 409);
        return json({ text: result.evidence, result });
      } catch {
        return json({ error: "사진을 비교하지 못했습니다. 사진 상태를 확인하고 다시 시도해 주세요." }, 502);
      }
    }
    case "status": {
      const conflict = await transaction(async () => {
        const row = await database().prepare("SELECT value FROM records WHERE owner=? AND kind='review' AND id=?").get(room.owner, input.id);
        const previous: Review = row ? JSON.parse(String(row.value)) : { status: "확인 전", by: "", note: "" };
        if (input.status === "확인 중" && previous.status === "확인 중" && previous.memberId && previous.memberId !== me.id) return true;
        await put(room.owner, "review", input.id, { ...previous, status: input.status, by: me.name, memberId: me.id, updatedAt: new Date().toISOString() });
        return false;
      });
      if (conflict) return json({ error: "다른 가족이 이미 확인 중입니다. 기록을 갱신해 담당자를 확인해 주세요." }, 409);
      break;
    }
    case "chat":
      await database().prepare("INSERT OR IGNORE INTO records VALUES (?,'chat',?,?)").run(room.owner, input.id,
        JSON.stringify({ id: input.id, memberId: me.id, name: me.name, message: input.message, createdAt: new Date().toISOString() }));
      break;
    case "push-test": {
      const saved = await database().prepare("SELECT id FROM records WHERE owner=? AND kind='push' AND id=?").get(room.owner, pushId(input.endpoint));
      if (!saved) return denied();
      const delivered = await sendRoomPush(room.owner, input.endpoint);
      if (!delivered) return json({ error: "알림 서버 전송에 실패했습니다. 알림을 다시 연결해 주세요." }, 502);
      break;
    }
    case "edit":
      if (key !== room.owner) return denied();
      await updateRoom(room, input);
      scheduleRescueSync(room.owner);
      break;
    case "delete":
      if (key !== room.owner) return denied();
      await database().prepare("DELETE FROM rooms WHERE owner=?").run(room.owner);
      break;
    case "review": {
      const conflict = await transaction(async () => {
        const row = await database().prepare("SELECT value FROM records WHERE owner=? AND kind='review' AND id=?").get(room.owner, input.id);
        const previous: Review | undefined = row ? JSON.parse(String(row.value)) : undefined;
        if (input.review.status === "확인 중" && previous?.status === "확인 중" && previous.memberId && previous.memberId !== me.id) return true;
        await put(room.owner, "review", input.id, { ...input.review, by: me.name, memberId: me.id, updatedAt: new Date().toISOString() });
        return false;
      });
      if (conflict) return json({ error: "다른 가족이 이미 확인 중입니다. 담당자와 기록을 먼저 확인해 주세요." }, 409);
      break;
    }
    case "seen":
      await transaction(() => database().batch(input.ids.map((id) => ({
        sql: "UPDATE records SET value='false' WHERE owner=? AND kind='alert' AND id=?",
        args: [room.owner, id],
      }))));
      break;
    case "push":
      await put(room.owner, "push", pushId(input.endpoint), input.endpoint);
      break;
  }
  return json({ saved: true });
}
