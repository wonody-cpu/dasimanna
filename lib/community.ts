import type { Pet } from "./rescue";

export const categories = ["고민", "나눔", "판매", "우리 아이 자랑", "교육", "일상 이야기", "사진 자랑", "질문·정보", "산책 이야기", "반려생활", "재회 소식", "실종 동물", "목격 정보", "수색 도움"] as const;
export const communityTabs = [
  { id: "all", label: "전체 이야기", kinds: [] },
  { id: "talk", label: "고민·나눔장터", kinds: ["고민", "나눔", "판매", "질문·정보"] },
  { id: "moments", label: "우리 아이 자랑", kinds: ["우리 아이 자랑", "일상 이야기", "사진 자랑", "산책 이야기", "반려생활", "재회 소식"] },
  { id: "find", label: "아이를 찾아주세요", kinds: ["실종 동물", "목격 정보", "수색 도움"] },
  { id: "learn", label: "정보", kinds: ["교육"] },
] as const;
export type CommunityTab = typeof communityTabs[number]["id"];
export const tabForKind = (kind: string): CommunityTab => communityTabs.find((tab) => (tab.kinds as readonly string[]).includes(kind))?.id ?? "all";
export type Point = [number, number];
export type CommunityUser = { id: string; nickname: string; handle: string; admin?: boolean };
export type CommunityPet = { id: string; name: string; author: string; species: "dog" | "cat"; breed: string; bio: string; photo: string };
export type CommunityMessage = {
  id: string; author: string; body: string; created: string;
  photo?: string; region?: string; observed?: string; direction?: string; latitude?: number; longitude?: number;
};
export type CommunityPost = CommunityMessage & { title: string; kind: string; petId?: string; petName?: string; petBreed?: string; petPhoto?: string; linked: number; reportToken?: string | null; flyer?: number; demo?: number; editorial?: number; price?: number | null; sourceUrl?: string; likes: number; liked: number; commentCount: number };
export type CommunityComment = CommunityMessage & { parent: string };

export type SavedPetProfile = Omit<Pet, "place" | "date" | "time">;
export type AccountPet = SavedPetProfile & { id: string; bio: string; public: boolean };

export type NeighborhoodWatch = { latitude: number; longitude: number; radius: number };

export function distanceKm(a: Point, b: Point) {
  const radians = Math.PI / 180;
  const lat = (b[0] - a[0]) * radians;
  const lon = (b[1] - a[1]) * radians;
  const value = Math.sin(lat / 2) ** 2 + Math.cos(a[0] * radians) * Math.cos(b[0] * radians) * Math.sin(lon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(Math.max(0, 1 - value)));
}
