import { z } from "zod";
import { statusOptions } from "./rescue";
import type { CandidateSearch } from "./rescue-candidates";
import type { FeatureKeywords } from "./assessment-keywords";
import type { Notice, Review, Species } from "./rescue";

const text = (max: number) => z.string().trim().max(max);
export const photoInput = z.string().max(400_000).regex(/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/);
const comparisonPhoto = z.union([photoInput, z.url({ protocol: /^https$/ }).max(2048).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !url.port && (url.hostname === "animal.go.kr" || url.hostname.endsWith(".animal.go.kr"));
})]);
const species = z.enum(["dog", "cat"]);
const date = z.iso.date();
export const webPush = z.string().url().max(1500).refine((value) => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password && !url.port &&
    ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].some(
      (host) => url.hostname === host || url.hostname.endsWith("." + host),
    );
});

export const petInput = z.object({
  name: text(35).min(1), species, breed: text(50), sex: z.enum(["수컷", "암컷", "미상"]),
  color: text(60), place: text(80).min(1), date, time: z.union([z.iso.time(), z.literal("")]).optional(), features: text(400).min(1),
  photos: z.array(photoInput).min(2).max(5),
});

export const roomAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save-flyer"), place: text(80), contact: text(60) }),
  z.object({ action: z.literal("refresh-candidates") }),
  z.object({ action: z.literal("import-sighting"), id: z.uuid() }),
  z.object({ action: z.literal("analyze"), id: text(100).min(1), photo: comparisonPhoto }),
  z.object({ action: z.literal("join"), name: text(30).min(1) }),
  z.object({ action: z.literal("chat"), id: z.uuid(), message: text(1000).min(1) }),
  z.object({ action: z.literal("status"), id: text(100).min(1), status: z.enum(statusOptions) }),
  z.object({ action: z.literal("push-test"), endpoint: webPush }),
  z.object({ action: z.literal("create"), pet: petInput, ai: z.boolean() }),
  z.object({ action: z.literal("edit"), pet: petInput, ai: z.boolean() }),
  z.object({ action: z.literal("review"), id: text(100).min(1), review: z.object({ status: z.enum(statusOptions), by: text(40), note: text(600) }) }),
  z.object({ action: z.literal("report"), region: text(80).min(1), date, time: z.iso.time(), direction: text(100), features: text(400),
    photo: photoInput.optional(), reporterName: text(30).optional(),
    contact: text(30).regex(/^[+\d\s()-]*$/).optional(), contactConsent: z.boolean().optional(),
    point: z.tuple([z.number().min(32).max(40), z.number().min(123).max(133)]).optional() }),
  z.object({ action: z.literal("seen"), ids: z.array(text(100)).max(1000) }),
  z.object({ action: z.literal("push"), endpoint: webPush }),
  z.object({ action: z.literal("delete") }),
]);

export type PhotoAssessment = { similarity: number; evidence: string; checkedAt: string; keywords?: FeatureKeywords };
export type RoomMember = { id: string; name: string; joinedAt: string };
export type RoomMessage = { id: string; memberId: string; name: string; message: string; createdAt: string };
export type Sighting = { sourceCommunityId?: string; postId?: string; id: string; region: string; date: string; time: string; direction: string; features: string; photo: string; reporterName?: string; contact?: string; receivedAt?: string; point?: [number, number] };
export type RoomData = {
  flyerDraft?: { place: string; contact: string };
  searchInfo?: CandidateSearch;
  members: RoomMember[];
  messages: RoomMessage[];
  me: RoomMember;
  role: "owner" | "family";
  familyToken?: string;
  reportToken?: string;
  ai: boolean;
  results: Record<string, PhotoAssessment>;
  notices: Notice[];
  sightings: Sighting[];
  reviews: Record<string, Review>;
  alerts: string[];
  lastSync?: string;
  lastError?: string;
  pushKey?: string;
};

export const sightingNotice = (item: Sighting, species: Species): Notice => ({
  id: item.id, title: "시민 목격 제보", species, sex: "미상", color: "", region: item.region, place: item.region,
  date: item.date, postedAt: item.time && `${item.date}T${item.time.length === 5 ? item.time + ":00" : item.time}+09:00`, features: item.features, shelter: "", phone: "", photo: item.photo,
});
