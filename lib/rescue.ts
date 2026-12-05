import { regionCenter } from "./rescue-regions";

export type Species = "dog" | "cat";

export type Pet = {
  name: string;
  species: Species;
  breed: string;
  sex: string;
  color: string;
  place: string;
  date: string;
  time?: string;
  features: string;
  photos: string[];
};

export type Notice = {
  id: string;
  title: string;
  species: Species;
  sex: string;
  color: string;
  place: string;
  region: string;
  date: string;
  features: string;
  shelter: string;
  phone: string;
  photo: string;
  demo?: boolean;
  sourceId?: string;
  breedCode?: string;
  state?: string;
  shelterRegion?: string;
  noticeStart?: string;
  noticeEnd?: string;
  postedAt?: string;
  firstSeen?: string;
};

export const statusOptions = ["확인 전", "확인 중", "추가 사진 요청", "현장 확인 필요", "다른 동물", "확인 완료"] as const;
export type Review = { status: typeof statusOptions[number]; by: string; note: string; updatedAt?: string; memberId?: string };

const photo = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=720&h=560&q=80`;
export const examplePet: Pet = {
  name: "하루", species: "dog", breed: "믹스견", sex: "수컷", color: "흰색",
  place: "서울 강서구", date: "2026-11-24", features: "접힌 귀, 갈색 귀, 가슴 흰색 무늬",
  photos: [photo("photo-1543466835-00a7907e9de1")],
};

export const exampleNotices: Notice[] = [
  { id: "DEMO-001", title: "믹스견", species: "dog", sex: "수컷", color: "흰색, 갈색", region: "서울 양천구", place: "목동 근린공원 인근", date: "2026-11-27", features: "접힌 귀, 갈색 귀. 가슴 무늬는 확인되지 않음.", shelter: "양천구 보호센터 예시", phone: "", photo: photo("photo-1587300003388-59208cc962cb"), demo: true },
  { id: "DEMO-002", title: "믹스견", species: "dog", sex: "수컷", color: "흰색", region: "서울 강서구", place: "화곡동 주택가 인근", date: "2026-11-25", features: "가슴 흰색 무늬. 귀 모양 미확인.", shelter: "강서구 보호센터 예시", phone: "", photo: photo("photo-1552053831-71594a27632d"), demo: true },
  { id: "DEMO-003", title: "믹스견", species: "dog", sex: "암컷", color: "갈색", region: "경기 부천시", place: "원미구 산책로 인근", date: "2026-11-26", features: "갈색 귀. 착용물 없음.", shelter: "부천시 보호센터 예시", phone: "", photo: photo("photo-1537151625747-768eb6cf92b2"), demo: true },
  { id: "DEMO-004", title: "코리안 숏헤어", species: "cat", sex: "미상", color: "회색", region: "서울 강서구", place: "등촌동 주택가 인근", date: "2026-11-27", features: "줄무늬, 꼬리 끝이 어두움.", shelter: "강서구 보호센터 예시", phone: "", photo: photo("photo-1514883698840-78007d89fc18"), demo: true },
];

export function normalizedBreed(value: string) {
  return value.toLowerCase().replace(/^\[[^\]]+\]\s*/, "").replace(/[\s·_-]/g, "")
    .replace(/\(추정\)/g, "").replace(/몰티즈|maltese|말티즈견/g, "말티즈");
}

export function sameBreed(a: string, b: string) {
  const first = normalizedBreed(a), second = normalizedBreed(b);
  return Boolean(first && second && (first === second || second.includes(first)));
}

const terms = (value: string) => value.toLowerCase().trim().split(/[\s,·/&+]+/).filter(Boolean);
const normalizedColor = (value: string) => value.toLowerCase().replace(/백색|화이트|white/g, "흰색")
  .replace(/검정색|검은색|흑색|블랙|black/g, "검정").replace(/브라운|brown/g, "갈색");

export function compareForPhotoAnalysis(pet: Pet, a: Notice, b: Notice) {
  return Number(sameBreed(pet.breed, b.title)) - Number(sameBreed(pet.breed, a.title)) || compare(pet, b).score - compare(pet, a).score;
}

export function compare(pet: Pet, notice: Notice, photoSimilarity?: number) {
  const matches: string[] = [];
  const differences: string[] = [];
  const unknown: string[] = [];
  const breed = pet.breed.trim();
  const colors = terms(normalizedColor(pet.color));
  const features = pet.features.split(/[,\n]+/).map((part) => part.trim()).filter(Boolean);
  const reportedFeatures = notice.features.toLowerCase().split(/[,.\n]+/).filter((part) => !/미확인|확인되지|알 수 없|없음|없다|불명/.test(part));
  let points = 0;
  if (breed && sameBreed(breed, notice.title)) { matches.push(`품종 · ${breed}`); points += 4; }
  else if (breed && notice.title && !/미상|추정/.test(notice.title)) differences.push(`공고 품종 · ${notice.title}`);
  if (colors.some((color) => normalizedColor(notice.color).includes(color))) { matches.push(`털색 · ${notice.color}`); points += 4; }
  else if (colors.length && notice.color && !/미상|불명/.test(notice.color)) differences.push(`공고 털색 · ${notice.color}`);
  if (pet.sex !== "미상" && notice.sex === pet.sex) { matches.push(`성별 · ${notice.sex}`); points += 3; }
  else if (pet.sex !== "미상" && notice.sex !== "미상") differences.push(`공고 성별 · ${notice.sex}`);
  else unknown.push("성별");
  for (const feature of features) {
    if (reportedFeatures.some((part) => part.includes(feature.toLowerCase()))) { matches.push(feature); points += 3 / features.length; }
    else unknown.push(feature);
  }
  const location = terms(pet.place);
  const regionPoints = location.some((part) => /[시군구]$/.test(part) && notice.region.includes(part))
    ? 5 : location.some((part) => notice.region.includes(part)) ? 2 : 0;
  const dateGap = (Date.parse(notice.date) - Date.parse(pet.date)) / 86_400_000;
  const featureScore = Math.max(0, points - differences.length * 2) / 14;
  const start = regionCenter(pet.place);
  const end = regionCenter(notice.region);
  const approxDistance = start && end
    ? Math.hypot((start[0] - end[0]) * 111, (start[1] - end[1]) * 89)
    : null;
  const regionScore = approxDistance === null ? regionPoints / 5
    : Math.max(regionPoints / 5, Math.exp(-approxDistance / 20) * 0.8);
  const dateScore = dateGap >= 0 ? 0.67 + Math.max(0, 1 - dateGap / 14) / 3 : 0;
  // Compare metadata-only candidates on the same 0–1 range used for analyzed photos.
  const metadataScore = (featureScore * 0.20 + regionScore * 0.15 + dateScore * 0.05) / 0.40;
  const score = photoSimilarity === undefined ? metadataScore : photoSimilarity * 0.60 + metadataScore * 0.40;
  const question = unknown[0]
    ? `공고번호 ${notice.id}로 문의하고, ‘${unknown[0]}’ 확인이 가능한 추가 사진이나 정보를 요청하세요.`
    : `공고번호 ${notice.id}로 문의하고, 현재 보호 상태와 방문 가능 시간을 확인하세요.`;
  return { score, matches, differences, unknown, question };
}
