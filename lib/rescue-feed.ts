import type { Notice, Pet } from "./rescue";

const day = (value: string) => value.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");

export function exactPublication(value: string) {
  const match = /^(\d{4})-?(\d{2})-?(\d{2})[T ]?(\d{2}):?(\d{2})(?::?(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/.exec(value);
  if (!match) return undefined;
  const [, y, m, d, h, min, sec = "00", zone = "+09:00"] = match;
  const timestamp = Date.parse(`${y}-${m}-${d}T${h}:${min}:${sec}${zone}`);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

export function dateField(value: string) {
  const formatted = day(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(formatted) ? formatted : "";
}

export const koreaDay = (date = Date.now()) => new Date(date + 9 * 3_600_000).toISOString().slice(0, 10);

export function ended(notice: Notice) {
  return /^종료|반환|입양|안락사|자연사|방사|기증|방목/.test(notice.state ?? "") ||
    Boolean(notice.noticeEnd && notice.noticeEnd < koreaDay() && !/보호중/.test(notice.state ?? ""));
}

export function isActiveCare(notice: Notice) {
  return !ended(notice) && /^(보호|공고)\s*중/.test(notice.state ?? "");
}

export function isSearchClue(item: Notice, score: number | undefined, photoAnalyzed: boolean) {
  return item.id.startsWith("sighting-") || (isActiveCare(item) && photoAnalyzed && (score ?? 0) >= 0.60);
}

export function afterDisappearance(item: Notice, pet: Pet) {
  if (item.postedAt && pet.time) {
    return Date.parse(item.postedAt) >= Date.parse(`${pet.date}T${pet.time.length === 5 ? pet.time + ":00" : pet.time}+09:00`);
  }
  return (item.noticeStart || item.date) >= pet.date;
}

export function clueTime(item: Notice) {
  return Date.parse(item.postedAt || item.noticeStart || item.date) || 0;
}

export function scorePercent(score: number) {
  return Math.max(1, Math.min(99, Math.round(score * 100)));
}

function photoKey(notice: Notice) {
  if (!notice.photo || !notice.shelter || /no[_-]?image|placeholder|default|blank/i.test(notice.photo)) return "";
  try {
    const photo = new URL(notice.photo);
    return [notice.species, notice.shelter, photo.hostname, photo.pathname + photo.search].join("|");
  } catch { return ""; }
}

export function groupNoticePhotos(items: Notice[]) {
  const grouped = new Map<string, { item: Notice; duplicates: Notice[] }>();
  for (const item of items) {
    const key = photoKey(item) || item.id;
    const group = grouped.get(key);
    if (group) group.duplicates.push(item);
    else grouped.set(key, { item, duplicates: [] });
  }
  return [...grouped.values()];
}
