import { after } from "next/server";
import { notifyNeighborhood } from "@/lib/neighborhood-alerts";
import { pushId } from "@/lib/rescue-push";
import { runRescueWorker } from "@/lib/rescue-worker";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { database, findRoom, put, transaction } from "@/lib/search-room-db";
import { isRescueOrigin } from "@/lib/rescue-origin";
import { authenticateCommunity, communityUser, endCommunitySession, updateCommunityAccount } from "@/lib/community-session";
import { provinceOf } from "@/lib/rescue-regions";
import { categories, communityTabs, type AccountPet, type SavedPetProfile } from "@/lib/community";
import { ensureCommunityContent, isCommunityAdmin } from "@/lib/community-editorial";
import { photoInput, webPush } from "@/lib/search-room";

const txt = (max: number) => z.string().trim().max(max);
const credentials = {
  handle: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_-]+$/),
  password: z.string().min(8).max(128),
};
const petProfile = z.object({
  name: txt(35).min(1), species: z.enum(["dog", "cat"]), breed: txt(50),
  sex: z.enum(["수컷", "암컷", "미상"]), color: txt(60), features: txt(400).min(1),
  photos: z.array(photoInput).min(2).max(5), bio: txt(400), public: z.boolean(),
});
const pointInput = z.tuple([z.number().min(32).max(40), z.number().min(123).max(133)]);
const content = z.discriminatedUnion("action", [
  z.object({ action: z.literal("react"), parent: z.uuid(), liked: z.boolean() }),
  z.object({ action: z.literal("flyer"), roomKey: z.string().regex(/^[\w-]{43}$/),
    photo: z.string().max(1_800_000).regex(/^data:image\/(?:png|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/),
    title: txt(100).min(1), body: txt(2000).min(1), region: txt(80) }),
  z.object({ action: z.literal("link-room"), roomKey: z.string().regex(/^[\w-]{43}$/) }),
  z.object({ action: z.literal("watch"), endpoint: webPush, point: pointInput, radius: z.union([z.literal(5), z.literal(10), z.literal(30), z.literal(100)]) }),
  z.object({ action: z.literal("unwatch"), endpoint: webPush }),
  z.object({ action: z.literal("register"), ...credentials, nickname: txt(24).min(1), pet: petProfile }),
  z.object({ action: z.literal("login"), ...credentials }),
  z.object({ action: z.literal("logout") }),
  z.object({ action: z.literal("pet"), pet: petProfile, id: z.uuid().optional() }),
  z.object({ action: z.literal("account"), nickname: txt(24).min(1), handle: credentials.handle,
    currentPassword: z.string().max(128).optional(), newPassword: z.union([credentials.password, z.literal("")]).optional() }),
  z.object({ action: z.literal("post"), category: z.enum(categories), title: txt(100).min(1), body: txt(2000).min(1),
    price: z.number().int().min(0).max(100_000_000).optional(), sourceUrl: z.url({ protocol: /^https$/ }).max(1000).optional(),
    petId: z.uuid().optional(), roomKey: z.string().regex(/^[\w-]{43}$/).optional(), photo: photoInput.optional(), region: txt(80).optional(), observed: z.iso.datetime({ local: true }).optional(), direction: txt(100).optional(), point: pointInput.optional() }),
  z.object({ action: z.literal("comment"), parent: z.uuid(), body: txt(2000).min(1), photo: photoInput.optional(), region: txt(80).optional(),
    observed: z.iso.datetime({ local: true }).optional(), direction: txt(100).optional(),
    point: pointInput.optional() }),
]);
async function savePet(accountId: string, data: z.infer<typeof petProfile>, created: string, existingId?: string) {
  const db = database();
  const id = existingId ?? randomUUID();
  const { bio, public: visible, ...profile } = data;
  if (existingId) {
    const changed = await db.prepare("UPDATE community_pets SET name=?,species=?,breed=?,bio=?,photo=? WHERE id=? AND account_id=?")
      .run(profile.name, profile.species, profile.breed, bio, profile.photos[0], id, accountId);
    if (!changed.changes) return false;
  } else {
  await db.prepare("INSERT INTO community_pets VALUES (?,?,?,?,?,?,?,?)")
      .run(id, accountId, profile.name, profile.species, profile.breed, bio, profile.photos[0], created);
  }
  await db.prepare("INSERT INTO community_pet_details VALUES (?,?,?) ON CONFLICT(pet_id) DO UPDATE SET profile=excluded.profile, public=excluded.public")
    .run(id, JSON.stringify(profile), Number(visible));
  return true;
}

const reply = (value: unknown, status = 200, cookie?: string) => Response.json(value, {
  status, headers: { "Cache-Control": "no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) },
});

export async function GET(request: Request) {
  const db = database();
  const currentUser = await communityUser(request);
  const user = currentUser ? { ...currentUser, admin: isCommunityAdmin(currentUser) } : null;
  const scope = new URL(request.url).searchParams.get("scope");
  if (scope === "sightings") {
    const query = new URL(request.url).searchParams;
    const page = Math.min(1000, Math.max(1, Math.floor(Number(query.get("page")) || 1)));
    const tokens = (query.get("region") || "").slice(0, 80).trim().split(/\s+/).filter(Boolean).slice(0, 5).map((word) => provinceOf(word) || word);
    const regionFilter = tokens.map(() => " AND instr(replace(d.region,' ',''),?)>0").join("");
    const condition = `NOT EXISTS (SELECT 1 FROM community_post_meta m WHERE m.id=COALESCE(c.parent,c.id) AND m.demo=1) AND (c.kind='목격 정보' OR (c.parent IS NOT NULL AND d.observed<>''))${regionFilter}`;
    const reports = await db.prepare(`SELECT c.id,COALESCE(c.parent,c.id) AS postId,c.author,c.body,c.created,
      COALESCE(p.title,c.title) AS title,d.photo,d.region,d.observed,d.direction,d.latitude,d.longitude
      FROM community c JOIN community_details d ON d.id=c.id LEFT JOIN community p ON p.id=c.parent
      WHERE ${condition} ORDER BY c.created DESC,c.id DESC LIMIT 10 OFFSET ?`).all(...tokens, (page - 1) * 10);
    const count = await db.prepare(`SELECT count(*) AS total FROM community c JOIN community_details d ON d.id=c.id WHERE ${condition}`).get(...tokens);
    return reply({ reports, total: Number(count?.total || 0), page });
  }
  if (scope === "session") return reply({ user });
  if (scope === "rooms") {
    if (!user) return reply({ error: "내 수색방을 불러오려면 로그인해 주세요." }, 401);
    const rows = await db.prepare(`SELECT r.owner AS key,r.pet,r.synced FROM account_rooms a JOIN rooms r ON r.owner=a.owner
      WHERE a.account_id=? ORDER BY a.linked_at DESC,r.owner DESC`).all(user.id);
    return reply({ rooms: rows.map((row) => ({ key: row.key, name: JSON.parse(String(row.pet)).name, lastSync: row.synced })) });
  }
  if (scope === "profiles") {
    if (!user) return reply({ error: "저장한 반려동물을 불러오려면 로그인해 주세요." }, 401);
    const rows = await db.prepare(`SELECT p.id,p.name,p.species,p.breed,p.photo,p.bio,d.profile,d.public
      FROM community_pets p LEFT JOIN community_pet_details d ON d.pet_id=p.id
      WHERE p.account_id=? ORDER BY p.created DESC`).all(user.id);
    const pets: AccountPet[] = rows.map((row) => {
      const profile = row.profile ? JSON.parse(String(row.profile)) as SavedPetProfile : {
        name: String(row.name), species: row.species === "cat" ? "cat" as const : "dog" as const, breed: String(row.breed),
        sex: "미상", color: "", features: String(row.bio), photos: row.photo ? [String(row.photo)] : [],
      };
      return { id: String(row.id), ...profile, bio: String(row.bio), public: row.public === null || row.public === 1 };
    });
    return reply({ pets, user });
  }
  await ensureCommunityContent();
  const query = new URL(request.url).searchParams;
  const selected = z.uuid().safeParse(query.get("post"));
  const focus = selected.success ? selected.data : "";
  const page = Math.min(1000, Math.max(1, Math.floor(Number(query.get("page")) || 1)));
  const category = query.get("category") || "";
  if (category && !categories.some((item) => item === category)) return reply({ error: "게시판 분류를 확인해 주세요." }, 400);
  const tab = communityTabs.find((item) => item.id === (query.get("tab") || "all"));
  if (!tab) return reply({ error: "커뮤니티 탭을 확인해 주세요." }, 400);
  const kinds = tab.kinds as readonly string[];
  const condition = "parent IS NULL AND (?='' OR kind=?)" + (kinds.length ? ` AND kind IN (${kinds.map(() => "?").join(",")})` : "");
  const args = [category, category, ...kinds];
  const windowQuery = `SELECT id FROM community WHERE ${condition} ORDER BY created DESC,id DESC LIMIT 20 OFFSET ?`;
  const select = `SELECT c.id,c.kind,c.author,c.title,c.body,c.created,d.pet_id AS petId,p.name AS petName,p.breed AS petBreed,p.photo AS petPhoto,
    (d.room_owner IS NOT NULL) AS linked,(f.post_id IS NOT NULL) AS flyer,
    CASE WHEN f.post_id IS NOT NULL THEN r.reporter ELSE NULL END AS reportToken,
    d.photo,d.region,d.observed,d.direction,d.latitude,d.longitude,
    COALESCE(m.demo,0) AS demo,COALESCE(m.editorial,0) AS editorial,m.price,m.source_url AS sourceUrl,
    (SELECT count(*) FROM community cc WHERE cc.parent=c.id) AS commentCount,
    (SELECT count(*) FROM community_reactions cr WHERE cr.post_id=c.id) AS likes,
    EXISTS(SELECT 1 FROM community_reactions cr WHERE cr.post_id=c.id AND cr.account_id=?) AS liked
    FROM community c LEFT JOIN community_details d ON d.id=c.id
    LEFT JOIN community_pets p ON p.id=d.pet_id LEFT JOIN community_flyers f ON f.post_id=c.id
    LEFT JOIN rooms r ON r.owner=d.room_owner LEFT JOIN community_post_meta m ON m.id=c.id`;
  const posts = await db.prepare(`${select} WHERE c.parent IS NULL AND (c.id=? OR c.id IN (${windowQuery})) ORDER BY c.created DESC,c.id DESC`).all(user?.id || "", focus, ...args, (page - 1) * 20);
  const comments = await db.prepare(`SELECT c.parent,c.id,c.author,c.body,c.created,d.photo,d.region,d.observed,d.direction,d.latitude,d.longitude
    FROM community c LEFT JOIN community_details d ON d.id=c.id WHERE c.parent IN
    (SELECT id FROM community WHERE parent IS NULL AND (id=? OR id IN (${windowQuery}))) ORDER BY c.created DESC,c.id DESC LIMIT 100`).all(focus, ...args, (page - 1) * 20);
  const total = Number((await db.prepare(`SELECT count(*) AS total FROM community WHERE ${condition}`).get(...args))?.total || 0);
  const ownPets = user ? await db.prepare("SELECT id,name FROM community_pets WHERE account_id=? ORDER BY created DESC").all(user.id) : [];
  const recentSince = new Date(Date.now() - 7 * 86400_000).toISOString();
  const highlights = tab.id === "all" ? {
    popular: await db.prepare(`${select} WHERE c.parent IS NULL AND c.kind<>'교육' AND c.created>=? ORDER BY (commentCount+likes) DESC,c.created DESC LIMIT 4`).all(user?.id || "", recentSince),
    missing: await db.prepare(`${select} WHERE c.parent IS NULL AND c.kind IN ('실종 동물','목격 정보','수색 도움') ORDER BY c.created DESC LIMIT 4`).all(user?.id || ""),
    moments: await db.prepare(`${select} WHERE c.parent IS NULL AND c.kind IN ('우리 아이 자랑','사진 자랑','일상 이야기') ORDER BY c.created DESC LIMIT 3`).all(user?.id || ""),
    lessons: await db.prepare(`${select} WHERE c.parent IS NULL AND c.kind='교육' AND m.editorial=1 ORDER BY c.created DESC LIMIT 3`).all(user?.id || ""),
  } : undefined;
  return reply({ user, posts, comments: comments.reverse(), ownPets, highlights, page, total, more: page * 20 < total });
}

export async function POST(request: Request) {
  if (!isRescueOrigin(request)) return reply({ error: "다시만나 앱을 연 탭에서 작성해 주세요." }, 403);
  if (Number(request.headers.get("content-length")) > 2_100_000) return reply({ error: "사진 파일이 너무 커요." }, 413);
  const raw = await request.text();
  if (raw.length > 2_100_000) return reply({ error: "사진 파일이 너무 커요." }, 413);
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return reply({ error: "입력 내용을 확인해 주세요." }, 400); }
  const checked = content.safeParse(value);
  if (!checked.success) {
    if (typeof value === "object" && value !== null && "action" in value && value.action === "flyer") {
      return reply({ error: "전단지 이미지와 제목·내용을 확인해 주세요. 이미지가 크면 다시 생성해 주세요." }, 400);
    }
    const hasPetError = checked.error.issues.some((issue) => issue.path[0] === "pet");
    return reply({ error: hasPetError ? "반려동물 이름과 특징, 사진 2~5장을 확인해 주세요." :
      "입력 내용을 확인해 주세요. 아이디는 영문·숫자 3자 이상, 비밀번호는 8자 이상이에요." }, 400);
  }
  const data = checked.data;
  if (data.action === "login" || data.action === "register") {
    const result = await authenticateCommunity(request, data, data.action === "register" ?
      (accountId) => savePet(accountId, data.pet, new Date().toISOString()) : undefined);
    return reply(result.error ? { error: result.error } : { saved: true }, result.status, result.cookie);
  }
  if (data.action === "logout") return reply({ saved: true }, 200, await endCommunitySession(request));

  const user = await communityUser(request);
  if (!user) return reply({ error: "글을 쓰려면 로그인해 주세요." }, 401);
  const db = database();
  if (data.action === "link-room") {
    const room = await findRoom(data.roomKey);
    if (!room || room.owner !== data.roomKey) return reply({ error: "보호자의 수색방만 계정에 저장할 수 있어요." }, 403);
    const linked = await transaction(async () => {
      await db.prepare("INSERT OR IGNORE INTO account_rooms VALUES (?,?,?)").run(room.owner, user.id, new Date().toISOString());
      return (await db.prepare("SELECT account_id FROM account_rooms WHERE owner=?").get(room.owner))?.account_id === user.id;
    });
    return linked ? reply({ saved: true }) : reply({ error: "다른 계정에 연결된 수색방입니다." }, 409);
  }
  if (data.action === "watch") {
    const [lat, lon] = data.point.map((value) => Math.round(value * 100) / 100);
    await db.prepare("INSERT INTO neighborhood_alerts VALUES (?,?,?,?,?,?) ON CONFLICT(account_id,id) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude,radius=excluded.radius")
      .run(user.id, pushId(data.endpoint), data.endpoint, lat, lon, data.radius);
    return reply({ saved: true });
  }
  if (data.action === "unwatch") {
    await db.prepare("DELETE FROM neighborhood_alerts WHERE account_id=? AND id=?").run(user.id, pushId(data.endpoint));
    return reply({ saved: true });
  }
  if (data.action === "react") {
    if (!await db.prepare("SELECT id FROM community WHERE id=? AND parent IS NULL").get(data.parent)) return reply({ error: "게시글을 찾지 못했어요." }, 404);
    if (data.liked) await db.prepare("INSERT OR IGNORE INTO community_reactions VALUES (?,?)").run(data.parent, user.id);
    else await db.prepare("DELETE FROM community_reactions WHERE post_id=? AND account_id=?").run(data.parent, user.id);
    return reply({ saved: true });
  }
  const now = new Date().toISOString();
  if (data.action === "account") {
    const result = await updateCommunityAccount(request, user.id, data);
    return reply(result.error ? { error: result.error } : { saved: true }, result.status);
  }
  if (data.action === "pet") {
    const saved = await transaction(() => savePet(user.id, data.pet, now, data.id));
    return saved ? reply({ saved: true }, data.id ? 200 : 201) : reply({ error: "이 반려동물 프로필을 수정할 수 없어요." }, 404);
  }
  const since = new Date(Date.now() - 60_000).toISOString();
  if (Number((await db.prepare("SELECT count(*) AS total FROM community WHERE author_hash=? AND created>=?").get(user.id, since))?.total) >= 5) {
    return reply({ error: "잠시 후 다시 작성해 주세요." }, 429);
  }
  const id = randomUUID();
  if (data.action === "flyer") {
    const room = await findRoom(data.roomKey);
    const account = room && await db.prepare("SELECT account_id FROM account_rooms WHERE owner=?").get(room.owner);
    if (!room || room.owner !== data.roomKey || account?.account_id !== user.id) {
      return reply({ error: "내 계정에 등록된 수색방의 전단지만 게시할 수 있어요." }, 403);
    }
    await transaction(async () => {
      await db.prepare("INSERT INTO community VALUES (?,?,?,?,?,?,?,?)")
        .run(id, null, "실종 동물", user.nickname, data.title, data.body, now, user.id);
      await db.prepare("INSERT INTO community_details VALUES (?,?,?,?,?,?,?,?,?)")
        .run(id, null, room.owner, data.photo, data.region, "", "", null, null);
      await db.prepare("INSERT INTO community_flyers VALUES (?)").run(id);
    });
    return reply({ saved: true, id }, 201);
  }
  const post = data.action === "post" ? data : null;
  const comment = data.action === "comment" ? data : null;
  if (post?.category === "교육" && !isCommunityAdmin(user)) return reply({ error: "정보 글은 운영자만 작성할 수 있어요." }, 403);
  if (post?.category === "우리 아이 자랑" && (!post.photo || post.body.length > 400)) return reply({ error: "사진과 400자 이내의 짧은 이야기를 올려주세요." }, 400);
  if (post?.category === "판매" && (!post.price || !post.region)) return reply({ error: "판매 가격과 거래할 동네를 입력해 주세요." }, 400);
  if (post?.category === "나눔" && !post.region) return reply({ error: "나눔할 동네를 입력해 주세요." }, 400);
  if (post?.petId && !await db.prepare("SELECT id FROM community_pets WHERE id=? AND account_id=?").get(post.petId, user.id)) {
    return reply({ error: "내 반려동물 프로필만 연결할 수 있어요." }, 403);
  }
  const linkedRoom = post?.roomKey ? await findRoom(post.roomKey) : undefined;
  if (post?.roomKey && (post.category !== "실종 동물" || linkedRoom?.owner !== post.roomKey)) {
    return reply({ error: "이 실종 수색방을 연결할 수 없어요." }, 403);
  }
  const parent = comment ? await db.prepare(`SELECT c.kind,d.room_owner,COALESCE(m.demo,0) AS demo FROM community c LEFT JOIN community_details d ON c.id=d.id LEFT JOIN community_post_meta m ON m.id=c.id
    WHERE c.id=? AND c.parent IS NULL`).get(comment.parent) : undefined;
  if (comment && !parent) return reply({ error: "게시글을 찾을 수 없습니다." }, 404);
  if (comment && (comment.point || comment.observed || comment.region || comment.direction) &&
    (parent?.kind !== "실종 동물" || !comment.observed || !comment.region || !comment.point)) {
    return reply({ error: "목격 제보에는 날짜, 지역과 지도 위치가 필요해요." }, 400);
  }
  if (post?.category === "목격 정보" && (!post.observed || !post.region)) return reply({ error: "목격글에는 목격 시각과 동네가 필요해요." }, 400);
  if (post?.point && !["실종 동물", "목격 정보"].includes(post.category)) return reply({ error: "지도 위치는 실종·목격글에 등록해 주세요." }, 400);
  const point = (comment?.point ?? post?.point)?.map((number) => Math.round(number * 100) / 100);
  await transaction(async () => {
    await db.prepare("INSERT INTO community VALUES (?,?,?,?,?,?,?,?)").run(id, comment?.parent ?? null,
      post?.category ?? "", user.nickname, post?.title ?? "", data.body, now, user.id);
    await db.prepare("INSERT INTO community_details VALUES (?,?,?,?,?,?,?,?,?)").run(id, post?.petId ?? null,
      linkedRoom?.owner ?? null, data.photo ?? "", data.region ?? "", (comment?.observed ?? post?.observed) ?? "", (comment?.direction ?? post?.direction) ?? "", point?.[0] ?? null, point?.[1] ?? null);
    if (post) await db.prepare("INSERT INTO community_post_meta VALUES (?,?,?,?,?)").run(id, 0, Number(post.category === "교육"), post.category === "나눔" ? 0 : post.price ?? null, post.category === "교육" ? post.sourceUrl ?? "" : "");
    if (comment?.observed && point && !parent?.demo && typeof parent?.room_owner === "string") {
      const [date, time] = comment.observed.split("T");
      const sightingId = "sighting-" + id;
      await put(parent.room_owner, "sighting", sightingId, {
        id: sightingId, sourceCommunityId: id, postId: comment.parent, region: comment.region, date, time, direction: comment.direction ?? "",
        features: comment.body.slice(0, 400), photo: comment.photo ?? "", point,
      });
    }
  });
  if (point && !parent?.demo && (post || comment?.observed)) {
    const location: [number, number] = [point[0], point[1]];
    after(async () => {
      await notifyNeighborhood(location, user.id);
      if (comment?.observed && typeof parent?.room_owner === "string") await runRescueWorker(parent.room_owner);
    });
  }
  return reply({ saved: true }, 201);
}
