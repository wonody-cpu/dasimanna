const regionCenters: Record<string, [number, number]> = {
  서울: [37.57, 126.98], 부산: [35.18, 129.08], 대구: [35.87, 128.60], 인천: [37.46, 126.71],
  광주: [35.16, 126.85], 대전: [36.35, 127.38], 울산: [35.54, 129.31], 세종: [36.48, 127.29],
  경기: [37.28, 127.01], 강원: [37.88, 127.73], 충북: [36.64, 127.49], 충남: [36.66, 126.67],
  전북: [35.82, 127.15], 전남: [34.82, 126.46], 경북: [36.58, 128.51], 경남: [35.24, 128.69], 제주: [33.50, 126.53],
  강서구: [37.55, 126.85], 양천구: [37.52, 126.87], 부천시: [37.50, 126.77],
};
const provinceNames = [
  ["서울", "서울특별시", "서울시"], ["부산", "부산광역시", "부산시"], ["대구", "대구광역시", "대구시"],
  ["인천", "인천광역시", "인천시"], ["광주", "광주광역시", "광주시"], ["대전", "대전광역시", "대전시"],
  ["울산", "울산광역시", "울산시"], ["세종", "세종특별자치시", "세종시"], ["경기", "경기도"],
  ["강원", "강원특별자치도", "강원도"], ["충북", "충청북도"], ["충남", "충청남도"],
  ["전북", "전북특별자치도", "전라북도"], ["전남", "전라남도"], ["경북", "경상북도"],
  ["경남", "경상남도"], ["제주", "제주특별자치도", "제주도"],
];

export function provinceOf(value: string) {
  const firstWord = value.trim().split(/\s+/, 1)[0];
  return provinceNames.find((names) => names.includes(firstWord))?.[0];
}

export function matchesShelterRegion(address: string, selectedProvince: string, search: string) {
  const province = provinceOf(address);
  if (selectedProvince.trim() && (!province || provinceOf(selectedProvince) !== province)) return false;

  const compact = (value: string) => value.toLowerCase().replace(/\s+/g, "");
  const query = search.trim();
  if (!query) return true;
  const queryProvince = provinceOf(query);
  if (!queryProvince) return compact(address).includes(compact(query));
  if (queryProvince !== province) return false;
  return compact(address).includes(compact(query.replace(/^\S+\s*/, "")));
}

export function regionCenter(region: string) {
  const [province, district] = region.trim().split(/\s+/);
  if (province.startsWith("서울") && (district === "강서구" || district === "양천구")) return regionCenters[district];
  if (province.startsWith("경기") && district === "부천시") return regionCenters[district];
  return regionCenters[provinceOf(province) ?? ""];
}

