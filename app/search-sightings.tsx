"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useState, type FormEvent } from "react";
import type { CommunityMessage } from "@/lib/community";
import type { Notice, Pet } from "@/lib/rescue";
import { sightingNotice, type RoomData } from "@/lib/search-room";
import { roomRequest, SearchMap } from "./room-tools";
import { SightingContact } from "./sighting-contact";

type PublicReport = CommunityMessage & { postId: string; title: string };

export function SearchSightings({ pet, room, roomKey, update, openNotice, openPost }: {
  pet: Pet | null; room: RoomData | null; roomKey: string; update: () => Promise<void>;
  openNotice: (notice: Notice) => void; openPost: (id: string) => void;
}) {
  const [reports, setReports] = useState<PublicReport[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [region, setRegion] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [visible, setVisible] = useState(6);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/community?scope=sightings&page=${page}&region=${encodeURIComponent(query)}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("커뮤니티 목격 제보를 불러오지 못했습니다.");
        const data = await response.json();
        if (controller.signal.aborted) return;
        setReports(data.reports); setTotal(data.total); setError("");
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "제보를 불러오지 못했습니다.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    const timer = window.setInterval(load, 30_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [page, query]);
  const sightings = [...(room?.sightings || [])].sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`));
  const linked = new Set(sightings.map((item) => item.sourceCommunityId || item.id.replace(/^sighting-/, "")));
  async function add(report: PublicReport) {
    setBusy(report.id); setMessage("");
    try {
      await roomRequest(roomKey, { action: "import-sighting", id: report.id });
      await update(); setMessage("이 제보를 수색방에 추가했습니다. 가족도 함께 확인할 수 있어요.");
    } catch (failure) { setMessage(failure instanceof Error ? failure.message : "제보를 추가하지 못했습니다."); }
    finally { setBusy(""); }
  }
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (query === region.trim() && page === 1) return;
    setReports([]); setLoading(true); setPage(1); setQuery(region.trim());
  }
  return <div className="sightings-panel">
    <section className="candidates" aria-label="우리 수색방 목격 제보">
      <div className="section-head"><div><h2>우리 아이에게 들어온 제보 <span>{sightings.length}</span></h2><p>시민 제보 링크와 연결된 커뮤니티 글, 가족이 선택한 제보를 모았어요.</p></div></div>
      {pet && sightings.length > 0 && <details className="sighting-map-details"><summary>목격 위치 지도 보기</summary><SearchMap sightings={sightings} candidates={[]} reviews={room?.reviews || {}} onOpen={(id) => {
        const item = sightings.find((item) => item.id === id);
        if (item) openNotice(sightingNotice(item, pet.species));
      }}/></details>}
      <div className="candidate-grid sighting-grid">{sightings.slice(0, visible).map((item) => <article className="notice-card" key={item.id}>
        {item.photo && <img className="sighting-photo" src={item.photo} alt="수색방에 들어온 목격 사진" loading="lazy"/>}
        <div className="notice-body"><span className="tag">{room?.reviews[item.id]?.status || "확인 전"}</span><h3>{item.region}</h3><p>{item.date} · {item.time.slice(0, 5)} 목격</p><p className="sighting-excerpt">{item.features}</p>
          {item.direction && <p>이동 방향 · {item.direction}</p>}
          <SightingContact sighting={item}/>
          <button className="notice-link" onClick={() => pet && openNotice(sightingNotice(item, pet.species))}>제보 상세·확인 기록</button>
          {item.postId && <button className="secondary" onClick={() => openPost(item.postId!)}>커뮤니티 원문</button>}
        </div></article>)}</div>
      {sightings.length > visible && <button className="secondary" onClick={() => setVisible(visible + 6)}>제보 더 보기</button>}
      {!sightings.length && <p className="empty">아직 이 수색방에 들어온 목격 제보가 없습니다.</p>}
    </section>
    <section className="candidates" aria-label="실제 커뮤니티 목격 제보">
      <div className="section-head"><div><h2>커뮤니티의 목격 제보 <span>{total}</span></h2><p>이용자가 직접 올린 목격글과 목격 댓글입니다. 우리 아이와 관련 있어 보이는 제보를 수색방에 추가하세요.</p></div></div>
      <form className="sighting-search" onSubmit={search}><label>목격 지역<input value={region} onChange={(event) => setRegion(event.target.value)} maxLength={80} placeholder="예 · 서울 은평구"/></label><button className="secondary" disabled={loading}>검색</button></form>
      {error && <p role="alert">{error}</p>}
      <div className="candidate-grid sighting-grid">{reports.map((report) => <article className="notice-card" key={report.id}>
        {report.photo && <img className="sighting-photo" src={report.photo} alt="커뮤니티 이용자가 올린 목격 사진" loading="lazy"/>}
        <div className="notice-body"><span className="tag">{report.author}의 목격 제보</span><h3>{report.region || report.title}</h3>
          <p>{report.observed ? `${report.observed.replace("T", " ")} 목격` : "목격 시각 미입력"}</p><p className="sighting-excerpt">{report.body}</p>
          {report.direction && <p>이동 방향 · {report.direction}</p>}
          <button className="notice-link" onClick={() => openPost(report.postId)}>원문·댓글 보기</button>
          {room && report.observed && <button className="secondary" disabled={linked.has(report.id) || busy === report.id} onClick={() => void add(report)}>{linked.has(report.id) ? "수색방에 추가됨" : busy === report.id ? "추가 중" : "우리 수색방에 추가"}</button>}
        </div></article>)}</div>
      {!reports.length && <p className="empty">{loading ? "목격 제보를 불러오고 있어요." : "선택한 지역에 등록된 목격 제보가 없습니다."}</p>}
      <div className="room-actions"><button className="secondary" disabled={loading || page === 1} onClick={() => {setReports([]);setLoading(true);setPage(page - 1);}}>이전 제보</button><span>{page}쪽</span><button className="secondary" disabled={loading || page * 10 >= total} onClick={() => {setReports([]);setLoading(true);setPage(page + 1);}}>다음 제보</button></div>
      {message && <p role="status">{message}</p>}
    </section>
  </div>;
}
