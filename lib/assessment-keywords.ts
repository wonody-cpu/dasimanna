import type { PhotoAssessment } from "./search-room";

export type FeatureKeywords = { matches: string[]; differences: string[]; uncertain: string[] };

// Historical results keep their original wording. New results carry structured keywords.
export function assessmentKeywords(result: PhotoAssessment): FeatureKeywords {
  if (result.keywords) return result.keywords;
  const groups: FeatureKeywords = { matches: [], differences: [], uncertain: [] };
  let section: keyof FeatureKeywords = "uncertain";
  for (const part of result.evidence.split(/(?=공통점|일치점|차이점|불일치|차이\/|가림|가려짐|확인 필요|결론|종합)/)) {
    if (/^(결론|종합)/.test(part)) continue;
    if (/^(공통점|일치점)/.test(part)) section = "matches";
    else if (/^(차이점|불일치)/.test(part)) section = "differences";
    else if (/^(차이\/|가림|가려짐|확인 필요)/.test(part)) section = "uncertain";
    const fragments = part.replace(/^[^:：]{1,20}[:：]/, "").split(/[,，;；\n]|(?<=[다음])\./)
      .map((value) => value.replace(/^[-\s•]+/, "").trim()).filter((value) => value.length >= 3);
    groups[section].push(...fragments.slice(0, 3).map((value) => value.length > 26 ? value.slice(0, 25) + "…" : value));
  }
  return { matches: [...new Set(groups.matches)].slice(0, 3), differences: [...new Set(groups.differences)].slice(0, 2), uncertain: [...new Set(groups.uncertain)].slice(0, 2) };
}
