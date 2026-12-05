import { GET as getRescues } from "../app/api/rescues/route";
import { afterDisappearance, isActiveCare } from "./rescue-feed";
import { normalizedBreed, sameBreed, type Notice, type Pet } from "./rescue";

export type CandidateSearch = {
  checkedAt: string;
  breed: string;
  breedRetrieved: number;
  breedTotal: number;
  partial: boolean;
  warning?: string;
  candidateIds: string[];
};
type Batch = { notices: Notice[]; total: number };
type RequestFeed = (query: string) => Promise<Batch | { breeds: { code: string; name: string }[] }>;

async function requestFeed(query: string) {
  const response = await getRescues(new Request(`http://localhost/api/rescues?${query}`));
  if (!response.ok) throw new Error("공공 공고에 연결하지 못했습니다.");
  return response.json();
}

export async function collectRoomCandidates(pet: Pet, request: RequestFeed = requestFeed) {
  const base = `species=${pet.species}&days=90`;
  const [general, breeds] = await Promise.allSettled([
    request(base) as Promise<Batch>,
    request(`scope=breeds&species=${pet.species}`) as Promise<{ breeds: { code: string; name: string }[] }>,
  ]);
  const notices = general.status === "fulfilled" ? general.value.notices : [];
  const hasBreed = Boolean(pet.breed.trim()) && !/믹스|미상|불명|혼종|잡종|mixed|unknown/i.test(pet.breed);
  const breed = hasBreed && breeds.status === "fulfilled" ? (breeds.value.breeds.find((item) => normalizedBreed(pet.breed) === normalizedBreed(item.name)) || breeds.value.breeds.find((item) => sameBreed(pet.breed, item.name))) : undefined;
  const info: CandidateSearch = {
    checkedAt: new Date().toISOString(), breed: pet.breed, breedRetrieved: 0, breedTotal: 0,
    partial: general.status === "rejected" || (hasBreed && !breed) || (!hasBreed && general.status === "fulfilled" && general.value.total > general.value.notices.length), candidateIds: [],
  };
  const collected = [...notices];
  if (breed) {
    try {
      const first = await request(`${base}&breed=${breed.code}`) as Batch;
      collected.push(...first.notices);
      info.breedTotal = first.total;
      info.breedRetrieved = first.notices.length;
      const pages = Math.min(5, Math.ceil(first.total / 200));
      const remainder = await Promise.allSettled(Array.from({ length: Math.max(0, pages - 1) }, (_, index) =>
        request(`${base}&breed=${breed.code}&page=${index + 2}`) as Promise<Batch>));
      for (const result of remainder) {
        if (result.status === "rejected") { info.partial = true; continue; }
        collected.push(...result.value.notices);
        info.breedRetrieved += result.value.notices.length;
      }
      info.partial ||= info.breedRetrieved < info.breedTotal;
    } catch { info.partial = true; }
  }
  if (general.status === "rejected" && !collected.length) throw new Error("공공 공고에 연결하지 못했습니다.");
  if (info.partial) info.warning = "일부 공고를 가져오지 못했거나 조회 범위에 제한이 있습니다. 전체 보호 공고도 함께 확인해 주세요.";
  const unique = [...new Map(collected.map((notice) => [notice.sourceId || notice.id, notice])).values()];
  info.candidateIds = unique.filter((notice) => afterDisappearance(notice, pet) && isActiveCare(notice)).map((notice) => notice.id);
  return { notices: unique, info };
}
