"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { RoomData } from "@/lib/search-room";
import { statusOptions, type Notice, type Review } from "@/lib/rescue";
import { roomRequest, memberStorage } from "./room-tools";

export function FamilyEntrance({ name, roomKey, entered }: { name: string; roomKey: string; entered: () => Promise<void> }) {
  const [nickname, setNickname] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await roomRequest(roomKey, { action: "join", name: nickname.trim() });
      if (result.session) localStorage.setItem(memberStorage(roomKey), result.session);
      await entered();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "입장하지 못했습니다."); }
    finally { setBusy(false); }
  }
  return <main className="family-entrance rescue-app"><form className="room-panel" onSubmit={join}>
    <p className="kicker">가족 공동 수색방</p><h1>{name} · 함께 수색하기</h1>
    <p>가족에게 표시할 이름을 입력해 주세요. 대화와 확인 기록에 이 이름이 남습니다.</p>
    <label>이름 또는 별명<input value={nickname} onChange={(event) => setNickname(event.target.value)} maxLength={30} required autoComplete="nickname" placeholder="예 · 지원, 엄마"/></label>
    {error && <p role="alert">{error}</p>}
    <button className="primary" disabled={busy || !nickname.trim()}>{busy ? "입장 중" : "함께 수색하기"}</button>
  </form></main>;
}

export function RoomCollaboration({ room, roomKey, notices, candidates, update, openNotice }: {
  room: RoomData; roomKey: string; notices: Notice[]; candidates: Notice[]; update: () => Promise<void>; openNotice: (notice: Notice) => void;
}) {
  const [filter, setFilter] = useState("활동 중");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const pendingMessage = useRef<{ id: string; message: string } | null>(null);
  const chat = useRef<HTMLDivElement>(null);
  const rows = Object.entries(room.reviews).sort(([, a], [, b]) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  const active = rows.filter(([, review]) => !["확인 전", "다른 동물", "확인 완료"].includes(review.status));
  const completed = rows.filter(([, review]) => ["다른 동물", "확인 완료"].includes(review.status));
  const allNotices = [...new Map(notices.map((notice) => [notice.id, notice])).values()];
  const available = candidates.filter((item) => !room.reviews[item.id] || room.reviews[item.id].status === "확인 전").slice(0, 6);
  const displayed = filter === "활동 중" ? active : filter === "확인 완료" ? completed : rows;
  useEffect(() => {
    const element = chat.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [room.messages.length]);

  async function setStatus(id: string, status: Review["status"]) {
    setBusy(id);
    setError("");
    try {
      await roomRequest(roomKey, { action: "status", id, status });
      await update();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "상태를 저장하지 못했습니다."); await update().catch(() => {}); }
    finally { setBusy(""); }
  }
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || busy === "chat") return;
    setBusy("chat");
    setError("");
    if (pendingMessage.current?.message !== message) pendingMessage.current = { id: crypto.randomUUID(), message };
    try {
      await roomRequest(roomKey, { action: "chat", ...pendingMessage.current });
      setDraft("");
      pendingMessage.current = null;
      await update();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "메시지를 보내지 못했습니다."); }
    finally { setBusy(""); }
  }
  return <section className="room-panel collaboration" aria-label="가족 공동 수색 대시보드">
    <div className="section-head"><div><h2>가족 공동 수색</h2><p>{room.me.name}님으로 참여 중 · 3초마다 갱신</p></div></div>
    <div className="family-members" aria-label="참여 가족"><span className="tag">보호자</span>{room.members.map((member) => <span className="tag" key={member.id}>{member.name}</span>)}</div>
    <div className="collaboration-counts"><div><strong>{active.length}</strong><span>확인·연락 중</span></div><div><strong>{completed.length}</strong><span>확인 완료·다른 동물</span></div><div><strong>{room.members.length + 1}</strong><span>참여 인원</span></div></div>
    <div className="collaboration-grid">
      <div className="family-tasks"><h3>누가 확인하고 있나요?</h3>
        <p>우리 아이가 아닌 것으로 확인했다면 ‘다른 동물’로 표시해 주세요. 가족 모두의 ‘AI 닮은 아이’ 목록에서 숨겨지고, 확인 기록은 남아 있어요.</p>
        <div className="task-filters" aria-label="확인 기록 필터">{["활동 중", "확인 완료", "전체"].map((value) => <button key={value} className={filter === value ? "primary" : "secondary"} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</div>
        <div className="task-list" aria-live="polite">{displayed.length ? displayed.map(([id, review]) => {
          const notice = allNotices.find((item) => item.id === id);
          return <article className="family-task" key={id}>
            <div className="section-head"><strong>{review.by || "담당자 미입력"}</strong><span className="tag">{review.status}</span></div>
            <p>{notice ? `${notice.title} · ${notice.shelter || notice.region}` : id}</p>
            {review.note && <p className="task-note">{review.note}</p>}
            {review.updatedAt && <time dateTime={review.updatedAt}>{new Date(review.updatedAt).toLocaleString("ko-KR")}</time>}
            <div className="room-actions"><label>확인 상태<select aria-label={`${id} 확인 상태`} value={review.status} disabled={busy === id} onChange={(event) => void setStatus(id, event.target.value as Review["status"])}>{statusOptions.map((status) => <option key={status}>{status}</option>)}</select></label>
              {notice && <button className="secondary" onClick={() => openNotice(notice)}>상세·메모</button>}</div>
          </article>;
        }) : <p className="empty">{filter === "활동 중" ? "진행 중인 확인이 없습니다. 보호 공고 상세에서 확인 기록을 남기거나 아래 후보를 맡아 주세요." : "아직 해당 기록이 없습니다."}</p>}</div>
        {available.length > 0 && <><h3>후보 확인 맡기</h3><div className="task-candidates">{available.map((item) => <div className="task-candidate" key={item.id}><button className="notice-link" onClick={() => openNotice(item)}>{item.title} · {item.shelter || item.region}</button><button className="secondary" disabled={busy === item.id} onClick={() => void setStatus(item.id, "확인 중")}>내가 확인</button></div>)}</div></>}
      </div>
      <div className="family-chat"><h3>가족 대화</h3><div className="chat-messages" ref={chat} role="log" aria-label="가족 대화 메시지" aria-relevant="additions text">{room.messages.length ? room.messages.map((message) => <article className={message.memberId === room.me.id ? "chat-message mine" : "chat-message"} key={message.id}><div><strong>{message.name}</strong><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}</time></div><p>{message.message}</p></article>) : <p className="empty">확인할 장소와 보호소 연락 결과를 가족에게 알려주세요.</p>}</div>
        <form className="chat-compose" onSubmit={send}><label className="sr-only" htmlFor="family-message">가족에게 보낼 메시지</label><textarea id="family-message" rows={2} maxLength={1000} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="가족에게 메시지 보내기" required/><button className="primary" disabled={busy === "chat" || !draft.trim()}>{busy === "chat" ? "전송 중" : "보내기"}</button></form>
      </div>
    </div>{error && <p role="alert">{error}</p>}
  </section>;
}
