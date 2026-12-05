import type { Notice, Species } from "@/lib/rescue";
import { dateField, exactPublication, koreaDay } from "@/lib/rescue-feed";
import { observeNotices } from "@/lib/rescue-observation";

const endpoint = "https://apis.data.go.kr/1543061/abandonmentPublicService_v2/abandonmentPublic_v2";
const field = (value: unknown) => typeof value === "string" ? value.trim() : "";

function photoUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.hostname === "animal.go.kr" || url.hostname.endsWith(".animal.go.kr")) {
      url.protocol = "https:";
      return url.href;
    }
  } catch { /* The source may omit a photo. */ }
  return "";
}

async function fetchNotices(species: Species, days: number, page: number, key: string, province: string, breed: string) {
  const start = koreaDay(Date.now() - days * 86_400_000).replaceAll("-", "");
  const params = new URLSearchParams({
    serviceKey: decodeURIComponent(key), bgnde: start, pageNo: String(page),
    upkind: species === "cat" ? "422400" : "417000", numOfRows: "200", _type: "json",
  });
  if (province) params.set("upr_cd", province);
  if (breed) params.set("kind", breed);
  const response = await fetch(`${endpoint}?${params}`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Public notices unavailable");
  const { response: result } = await response.json();
  if (!result?.body || !["00", "0"].includes(String(result.header?.resultCode))) throw new Error("Invalid response");
  const raw = result.body.items?.item;
  const rows: Record<string, unknown>[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const notices = new Map<string, Notice>();
  for (const row of rows) {
    const sourceId = String(row.desertionNo ?? "").trim();
    const id = field(row.noticeNo) || sourceId;
    if (!id) continue;
    const postedAt = exactPublication(field(row.noticeSdtm) || field(row.noticeStartDtm) || field(row.noticeSdt));
    const shelterRegion = field(row.careAddr).split(/\s+/).slice(0, 2).join(" ") || field(row.orgNm);
    notices.set(sourceId || id, {
      id, sourceId, species, breedCode: /^\d{4,8}$/.test(String(row.kindCd ?? "")) ? String(row.kindCd) : "", title: field(row.kindNm || row.kindFullNm || row.kindCd).replace(/^\[[^\]]+\]\s*/, "") || "품종 미상",
      date: dateField(String(row.happenDt ?? "")), noticeStart: dateField(String(row.noticeSdt ?? "")) ||
        (postedAt ? koreaDay(Date.parse(postedAt)) : ""), noticeEnd: dateField(String(row.noticeEdt ?? "")), postedAt,
      state: field(row.processState), shelterRegion,
      color: field(row.colorCd), sex: row.sexCd === "M" ? "수컷" : row.sexCd === "F" ? "암컷" : "미상",
      region: field(row.orgNm), place: field(row.happenPlace), features: field(row.specialMark),
      shelter: field(row.careNm), phone: field(row.careTel), photo: photoUrl(field(row.popfile1) || field(row.popfile2) || field(row.popfile) || field(row.filename)),
    });
  }
  const items = [...notices.values()];
  return { notices: page === 1 ? await observeNotices([species, province, breed].filter(Boolean).join(":"), items) : items, total: Number(result.body.totalCount) || items.length };
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const species: Species[] = query.get("species") === "all" ? ["dog", "cat"] : [query.get("species") === "cat" ? "cat" : "dog"];
  const days = [7, 30, 90].includes(Number(query.get("days"))) ? Number(query.get("days")) : 30;
  const page = Math.max(1, Math.min(100, Math.floor(Number(query.get("page")) || 1)));
  const key = process.env.ANIMAL_API_KEY?.trim();
  if (!key) return Response.json({ error: "공공데이터 인증키(ANIMAL_API_KEY)를 설정하면 실제 구조 공고를 조회할 수 있어요." }, { status: 503 });
  try {
    if (query.get("scope") === "breeds") {
      const groups = await Promise.allSettled(species.map(async (item) => {
        const params = new URLSearchParams({ serviceKey: decodeURIComponent(key), numOfRows: "1000", _type: "json",
          up_kind_cd: item === "dog" ? "417000" : "422400" });
        const response = await fetch(`https://apis.data.go.kr/1543061/abandonmentPublicService_v2/kind_v2?${params}`, {
          next: { revalidate: 86_400 }, signal: AbortSignal.timeout(7000),
        });
        if (!response.ok) throw new Error("Breeds unavailable");
        const { response: result } = await response.json();
        const raw = result?.body?.items?.item;
        if (!raw) throw new Error("Breeds unavailable");
        const options = (Array.isArray(raw) ? raw : [raw]).map((row) => ({
          code: String(row.kindCd ?? ""), name: field(row.knm || row.kindNm || row.kindFullNm).replace(/^\[[^\]]+\]\s*/, ""), species: item,
        })).filter(({ code, name }) => /^\d{4,8}$/.test(code) && name);
        return [...new Map(options.map((option) => [option.code, option])).values()];
      }));
      return Response.json({ breeds: groups.flatMap((group) => group.status === "fulfilled" ? group.value : []) });
    }
    if (query.get("scope") === "regions") {
      const params = new URLSearchParams({ serviceKey: decodeURIComponent(key), numOfRows: "30", _type: "json" });
      const response = await fetch(`https://apis.data.go.kr/1543061/abandonmentPublicService_v2/sido_v2?${params}`, {
        next: { revalidate: 86_400 }, signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) throw new Error("Regions unavailable");
      const { response: body } = await response.json();
      const raw = body?.body?.items?.item;
      if (!raw) throw new Error("Regions unavailable");
      const regions = (Array.isArray(raw) ? raw : [raw]).map((row) => ({
        code: String(row.orgCd ?? row.uprCd ?? ""), name: field(row.orgdownNm || row.orgDownNm || row.orgNm),
      })).filter(({ code, name }) => /^\d{7}$/.test(code) && name);
      if (!regions.length) throw new Error("Regions unavailable");
      return Response.json({ regions });
    }
    const code = query.get("province") ?? "";
    const province = /^\d{7}$/.test(code) ? code : "";
    const breed = query.get("breed") ?? "";
    const kind = /^\d{4,8}$/.test(breed) ? breed : "";
    const batches = await Promise.all(species.map((item) => fetchNotices(item, days, page, key, province, kind)));
    return Response.json({
      mode: "live", notices: batches.flatMap((batch) => batch.notices), total: batches.reduce((sum, batch) => sum + batch.total, 0),
      more: batches.some((batch) => batch.total > page * 200),
    });
  } catch {
    return Response.json({ error: "공공 공고를 불러오지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 502 });
  }
}
