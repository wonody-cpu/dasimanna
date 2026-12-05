"use client";

export type SearchTab = "summary" | "recommendations" | "sightings" | "family";
const tabs: { value: SearchTab; label: string }[] = [
  { value: "summary", label: "수색 요약" },
  { value: "recommendations", label: "AI 닮은 아이" },
  { value: "sightings", label: "목격 제보" },
  { value: "family", label: "가족 공동 수색" },
];

export function SearchTabs({ value, onChange }: { value: SearchTab; onChange: (value: SearchTab) => void }) {
  return <div className="search-tabs" role="tablist" aria-label="우리집 아기 찾기">
    {tabs.map((tab, index) => <button type="button" key={tab.value} role="tab" id={`search-tab-${tab.value}`}
      aria-selected={value === tab.value} aria-controls="search-tab-panel" tabIndex={value === tab.value ? 0 : -1}
      onClick={() => onChange(tab.value)} onKeyDown={(event) => {
        const steps: Record<string, number> = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 };
        const next = steps[event.key];
        if (next === undefined) return;
        event.preventDefault();
        onChange(tabs[next].value);
        event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`#search-tab-${tabs[next].value}`)?.focus();
      }}>{tab.label}</button>)}
  </div>;
}
