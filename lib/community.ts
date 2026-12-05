import type { Pet } from "./rescue";

export const categories = ["일상 이야기", "사진 자랑", "질문·정보", "산책 이야기", "반려생활", "재회 소식", "실종 동물", "목격 정보", "수색 도움"] as const;
export type Point = [number, number];
export type CommunityUser = { id: string; nickname: string; handle: string };
export type CommunityPet = { id: string; name: string; author: string; species: "dog" | "cat"; breed: string; bio: string; photo: string };
export type CommunityMessage = {
  id: string; author: string; body: string; created: string;
  photo?: string; region?: string; observed?: string; direction?: string; latitude?: number; longitude?: number;
};
export type CommunityPost = CommunityMessage & { title: string; kind: string; petId?: string; petName?: string; petBreed?: string; petPhoto?: string; linked: number; reportToken?: string | null; flyer?: number };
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
