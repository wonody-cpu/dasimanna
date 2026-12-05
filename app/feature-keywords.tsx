import { assessmentKeywords } from "@/lib/assessment-keywords";
import type { PhotoAssessment } from "@/lib/search-room";

export function FeatureKeywords({ result }: { result: PhotoAssessment }) {
  const keywords = assessmentKeywords(result);
  return <div className="feature-keywords" aria-label="AI 주요 특징">
    {([['matches', '일치'], ['differences', '차이'], ['uncertain', '확인 필요']] as const).map(([key, label]) => keywords[key].length > 0 && <div className={`keyword-row ${key}`} key={key}><strong>{label}</strong><div>{keywords[key].slice(0, 2).map((value) => <span key={value} title={value}>{value}</span>)}</div></div>)}
  </div>;
}
