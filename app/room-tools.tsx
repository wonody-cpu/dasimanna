"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { RoomData, Sighting } from "@/lib/search-room";
import type { Notice, Review } from "@/lib/rescue";
import { regionCenter } from "@/lib/rescue-regions";

export const memberStorage = (key: string) => `dasimanna.member.${key}`;
const roomEtags = new Map<string, string>();
export async function roomRequest(key: string, data?: unknown, signal?: AbortSignal, allowUnchanged = false) {
  const member = key ? localStorage.getItem(memberStorage(key)) : null;
  if (data) roomEtags.delete(key);
  const etag = !data && allowUnchanged ? roomEtags.get(key) : undefined;
  const response = await fetch("/api/search-room", {
    method: data ? "POST" : "GET",
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(member ? { "X-Room-Member": member } : {}), ...(etag ? { "If-None-Match": etag } : {}), ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined, signal, cache: "no-store",
  });
  if (response.status === 304) return { unchanged: true };
  const nextEtag = response.headers.get("etag");
  if (!data && response.ok && nextEtag) roomEtags.set(key, nextEtag);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

export async function subscribeDevice(publicKey: string, ready?: Promise<ServiceWorkerRegistration>) {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
  if (!window.isSecureContext) throw new Error("https://dasimanna.vercel.app 주소에서 수색방을 열어 주세요.");
  if (ios && !standalone) {
    throw new Error("아이폰·아이패드는 iOS 16.4 이상에서 Safari의 공유 → 홈 화면에 추가를 누른 뒤, 홈 화면의 다시만나 아이콘을 열어 알림을 켜 주세요. 카카오톡에서 열었다면 먼저 Safari로 열어 주세요.");
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    throw new Error("이 앱 안의 브라우저에서는 알림을 연결할 수 없습니다. 아이폰은 Safari에서 홈 화면에 추가하고, 안드로이드는 Chrome에서 열어 주세요.");
  }
  if (!publicKey) throw new Error("알림 설정을 불러오지 못했습니다. 기록 갱신 후 다시 시도해 주세요.");
  if (Notification.permission === "denied") throw new Error("알림이 차단되어 있습니다. 기기의 설정에서 다시만나 또는 이 사이트의 알림을 허용해 주세요.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("알림 허용을 선택해야 수색 알림을 받을 수 있습니다.");
  const serviceWorker = await (ready ?? navigator.serviceWorker.register("/rescue-sw.js").then(() => navigator.serviceWorker.ready));
  const bytes = Uint8Array.from(atob(publicKey.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
  const subscription = await serviceWorker.pushManager.getSubscription() ??
    await serviceWorker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
  return subscription;
}

export function RoomLinks({ room, roomKey, update, toggleAI }: {
  room: RoomData; roomKey: string; update: () => Promise<void>; toggleAI: () => Promise<void>;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [shareInfo, setShareInfo] = useState<{ label: string; url: string } | null>(null);
  const [local, setLocal] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<(Event & { prompt: () => Promise<void> }) | null>(null);
  const registration = useRef<Promise<ServiceWorkerRegistration> | null>(null);
  useEffect(() => {
    if (window.isSecureContext && "serviceWorker" in navigator) {
      registration.current = navigator.serviceWorker.register("/rescue-sw.js").then(() => navigator.serviceWorker.ready);
      void registration.current.then(async (worker) => {
        if ("pushManager" in worker) setSubscribed(Boolean(await worker.pushManager.getSubscription()));
      }).catch(() => {});
    }
    const install = (event: Event) => { event.preventDefault(); setInstallPrompt(event as Event & { prompt: () => Promise<void> }); };
    window.addEventListener("beforeinstallprompt", install);
    return () => window.removeEventListener("beforeinstallprompt", install);
  }, []);
  function showLink(label: string, key: string) {
    setMessage("");
    setLocal(["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname));
    setShareInfo({ label, url: `${window.location.origin}/#room=${key}` });
  }
  async function action(task: () => Promise<void>, success: string) {
    setBusy(true);
    try { await task(); setMessage(success); }
    catch (error) { setMessage(error instanceof Error ? error.message : "작업을 완료하지 못했습니다."); }
    finally { setBusy(false); }
  }
  async function subscribe() {
    const subscription = await subscribeDevice(room.pushKey || "", registration.current ?? undefined);
    await roomRequest(roomKey, { action: "push", endpoint: subscription.endpoint });
    setSubscribed(true);
  }
  async function testPush() {
    const worker = await navigator.serviceWorker.ready;
    const subscription = await worker.pushManager.getSubscription();
    if (!subscription) throw new Error("먼저 푸시 알림을 켜 주세요.");
    await roomRequest(roomKey, { action: "push-test", endpoint: subscription.endpoint });
  }

  return <section className="room-panel" aria-label="공동 수색">
    <h2>초대·알림 설정</h2>
    {(room.familyToken || room.reportToken) && <div className="room-actions">
      {room.familyToken && <button className="secondary" onClick={() => showLink("가족 초대 링크", room.familyToken!)}>가족 초대 링크 보기</button>}
      {room.reportToken && <button className="secondary" onClick={() => showLink("시민 제보 링크", room.reportToken!)}>시민 제보 링크 보기</button>}
    </div>}
    {shareInfo && <div className="question share-preview">
      <h3>{shareInfo.label}</h3>
      {local ? <p>지금은 내 컴퓨터에서 실행 중이에요. 이 링크는 같은 컴퓨터에서 미리 볼 수 있어요. 다른 기기로 보내려면 공개 HTTPS 주소가 필요해요.</p> : <p>링크를 복사해 원하는 사람에게 보내세요.</p>}
      <label>{shareInfo.label}<input readOnly value={shareInfo.url} onFocus={(event) => event.currentTarget.select()}/></label>
      <div className="room-actions"><button className="secondary" disabled={busy} onClick={() => void action(
        () => navigator.clipboard.writeText(shareInfo.url), "링크를 복사했어요.")}>링크 복사</button>
      <a className="secondary" href={shareInfo.url} target="_blank" rel="noreferrer">새 탭에서 미리 보기</a>
      <button className="secondary" onClick={() => setShareInfo(null)}>닫기</button></div>
    </div>}
    {room.lastError && <p role="status">{room.lastError}</p>}
    <details className="room-settings"><summary>자동 수색 및 모바일 알림</summary>
      <p>아이폰·아이패드(iOS 16.4 이상)는 Safari에서 공유 → 홈 화면에 추가 후 다시만나 아이콘으로 열어 주세요. 안드로이드는 Chrome에서 알림을 허용해 주세요.</p>
      <div className="room-actions">{installPrompt && <button className="secondary" onClick={() => void action(() => installPrompt.prompt(), "설치 안내를 확인해 주세요.")}>홈 화면에 설치</button>}<button className="secondary" onClick={() => void action(() => navigator.clipboard.writeText(`${window.location.origin}/#room=${roomKey}`), "이 수색방 링크를 복사했습니다. Safari 또는 Chrome 주소창에 붙여넣어 주세요.")}>현재 수색방 링크 복사</button></div>
      <p>{room.lastSync ? `최근 자동 확인 ${new Date(room.lastSync).toLocaleString("ko-KR")}` : "첫 자동 확인을 기다리는 중입니다."}</p>
      <div className="room-actions">
        <button className="secondary" disabled={busy} onClick={() => void action(subscribe, "이 기기에 알림을 연결했습니다. 테스트 알림으로 수신을 확인해 주세요.")}>{subscribed ? "푸시 알림 다시 연결" : "푸시 알림 켜기"}</button>
        {subscribed && <button className="secondary" disabled={busy} onClick={() => void action(testPush, "알림 서버에 전송했습니다. 기기에 다시만나 알림이 도착하는지 확인해 주세요.")}>테스트 알림 보내기</button>}
        {room.role === "owner" && <button className="secondary" disabled={busy} onClick={() => void action(toggleAI, room.ai ? "자동 사진 비교를 껐습니다." : "자동 사진 비교를 켰습니다.")}>{room.ai ? "자동 사진 비교 끄기" : "자동 사진 비교 켜기"}</button>}
        <button className="secondary" disabled={busy} onClick={() => void action(update, "수색방을 새로 불러왔습니다.")}>기록 갱신</button>
      </div>
      {room.role === "owner" && <p>자동 사진 비교를 켜면 등록 사진과 후보 사진을 OpenAI에 보내며 API 비용이 발생할 수 있어요.</p>}
    </details>
    <p role="status">{message}</p>
  </section>;
}

export function ReportForm({ name, roomKey, resizePhoto }: { name: string; roomKey: string; resizePhoto: (file: File) => Promise<string> }) {
  const [point, setPoint] = useState<Sighting["point"]>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [contact, setContact] = useState("");
  const completion = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (sent) { completion.current?.focus(); window.scrollTo({ top: 0 }); } }, [sent]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const photo = data.get("photo");
    if (busy) return;
    setMessage("");
    setBusy(true);
    try {
      await roomRequest(roomKey, { action: "report", region: String(data.get("region") || "").trim() || (point ? "제보 위치 · 지도에서 확인" : ""), date: data.get("date"),
        time: data.get("time"), features: data.get("features"), direction: data.get("direction"),
        photo: photo instanceof File && photo.size ? await resizePhoto(photo) : undefined, point,
        reporterName: data.get("reporterName"), contact, contactConsent: data.get("contactConsent") === "on" });
      setSent(true);
    } catch (failure) { setMessage(failure instanceof Error ? failure.message : "제보를 저장하지 못했습니다."); }
    finally { setBusy(false); }
  }

  return <main className="report-shell rescue-app"><section className="room-panel">
    {sent ? <div className="report-complete" role="status"><span className="completion-mark" aria-hidden="true">✓</span><p className="kicker">제보 완료</p><h1 ref={completion} tabIndex={-1}>제보해 주셔서 감사합니다</h1><p>보내주신 단서가 {name}를 찾는 데 도움이 됩니다.</p><div className="report-receipt"><strong>보호자와 가족에게 전달했어요</strong><p>우리집 아기 찾기 → 목격 제보 → ‘우리 아이에게 들어온 제보’에서 확인할 수 있습니다. 위치는 목격 위치 지도에도 표시됩니다.</p>{contact && <p>남겨주신 연락처로 보호자나 수색에 참여한 가족이 연락할 수 있어요.</p>}</div><p>이 창을 닫아도 제보는 안전하게 저장되어 있습니다.</p><button className="secondary" onClick={() => { setSent(false); setPoint(undefined); setContact(""); setMessage(""); }}>추가 목격 제보하기</button></div> : <form className="dialog-content" onSubmit={submit}>
      <h1>{name} 목격 제보</h1><p>기억나는 만큼만 알려 주세요. 작은 단서도 도움이 됩니다. 사진 없이 목격 장소와 시각만 보내셔도 괜찮아요.</p>
      <label>목격 사진 (선택)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></label>
      <div className="form-grid"><label>목격 날짜<input type="date" name="date" required /></label><label>목격 시간<input type="time" name="time" required /></label></div>
      <label>목격 지역{point ? " (위치가 추가되어 생략 가능)" : ""}<input name="region" maxLength={80} placeholder="예 · 서울 강서구 화곡동" required={!point} /></label>
      <label>이동 방향<input name="direction" maxLength={100} /></label>
      <label>확인한 특징 (선택)<textarea name="features" maxLength={400} placeholder="예 · 흰 털, 분홍색 목줄을 하고 있었어요" /></label>
      <fieldset className="report-contact"><legend>연락받을 정보 (선택)</legend><p>보호자가 목격 상황을 빠르게 여쭤볼 수 있어요.</p><label>이름 또는 별명<input name="reporterName" maxLength={30} autoComplete="nickname" /></label><label>연락처<input name="contact" type="tel" maxLength={30} autoComplete="tel" placeholder="010-1234-5678" value={contact} onChange={(event) => setContact(event.target.value)}/></label>{contact.trim() && <label className="contact-consent"><input name="contactConsent" type="checkbox" required/>이 제보의 확인을 위해 보호자와 수색방에 참여한 가족에게 연락처를 공유하는 데 동의합니다.</label>}<p>연락처는 공개 커뮤니티에 표시되지 않습니다.</p></fieldset>
      <button type="button" className="secondary" onClick={() => { if (!navigator.geolocation) { setMessage("위치를 가져올 수 없어요. 목격 지역을 직접 입력해 주세요."); return; } navigator.geolocation.getCurrentPosition(({ coords }) => {
        setPoint([Math.round(coords.latitude * 100) / 100, Math.round(coords.longitude * 100) / 100]);
        setMessage("현재 위치를 약 1km 단위로 등록합니다.");
      }, () => setMessage("현재 위치를 가져오지 못했습니다. 지역 이름만 입력해도 제보할 수 있어요.")); }}>{point ? "대략적인 위치 추가됨" : "현재 위치를 대략적으로 추가"}</button>
      {point && <p className="notice-meta">추가한 위치는 보호자의 목격 제보 지도에 표시됩니다. 현재 위치가 목격 장소와 다르면 지역을 직접 입력하고 <button type="button" className="notice-link" onClick={() => setPoint(undefined)}>위치 해제</button>해 주세요.</p>}
      {message && <p role="status">{message}</p>}
      <div className="dialog-actions"><button className="primary" disabled={busy}>{busy ? "제보 저장 중" : "제보 보내기"}</button></div>
    </form>}
  </section></main>;
}


export function SearchMap({ sightings, candidates, reviews, onOpen }: {
  sightings: Sighting[]; candidates: Notice[]; reviews: Record<string, Review>; onOpen: (id: string) => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const clues = [
    ...sightings.map((item) => ({ id: item.id, place: item.region, date: `${item.date} ${item.time.slice(0, 5)}`, point: item.point ?? regionCenter(item.region), type: "목격 제보", detail: item.direction ? `이동 방향 ${item.direction}` : item.features, precision: item.point ? "약 1km 단위 목격 위치" : "목격 지역 중심" })),
    ...candidates.map((item) => ({ id: item.id, place: item.shelterRegion || item.region, date: item.date, point: regionCenter(item.shelterRegion || item.region), type: "구조 공고", detail: item.shelter || item.title, precision: "보호 지역 중심" })),
  ].filter((item) => item.point).sort((a, b) => a.date.localeCompare(b.date)).slice(-15);
  if (!clues.length) return <div className="empty">위치가 있는 후보나 목격 제보가 들어오면 여기에 표시돼요. 위치가 없는 기록은 아래 타임라인에서 볼 수 있어요.</div>;
  const latest = clues.at(-1)!;
  const next = [...clues].reverse().find((item) => !["다른 동물", "확인 완료"].includes(reviews[item.id]?.status ?? ""));
  const selected = clues.find((item) => item.id === selectedId) ?? next ?? latest;
  const mapLink = (point: [number, number]) =>
    `https://www.openstreetmap.org/?mlat=${point[0]}&mlon=${point[1]}#map=12/${point.join("/")}`;
  const project = ([lat, lon]: [number, number]) => [
    (lon + 180) / 360,
    (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2,
  ];
  const projected = clues.map(({ point }) => project(point));
  const minX = Math.min(...projected.map(([x]) => x));
  const maxX = Math.max(...projected.map(([x]) => x));
  const minY = Math.min(...projected.map(([, y]) => y));
  const maxY = Math.max(...projected.map(([, y]) => y));
  const zoom = Math.max(4, Math.min(12, Math.floor(Math.log2(Math.min(480 / Math.max(maxX - minX, .0001), 200 / Math.max(maxY - minY, .0001)) / 256))));
  const scale = 256 * 2 ** zoom;
  const left = (minX + maxX) / 2 * scale - 280;
  const top = (minY + maxY) / 2 * scale - 130;
  const tiles: { x: number; y: number }[] = [];
  for (let x = Math.floor(left / 256); x <= Math.floor((left + 560) / 256); x++) {
    for (let y = Math.floor(top / 256); y <= Math.floor((top + 260) / 256); y++) tiles.push({ x, y });
  }
  const positions = projected.map(([x, y]) => [x * scale - left, y * scale - top]);
  const segments = clues.slice(1).flatMap((current, index) => {
    const prior = clues[index];
    const days = (Date.parse(current.date) - Date.parse(prior.date)) / 86_400_000;
    const km = Math.hypot((current.point[0] - prior.point[0]) * 111, (current.point[1] - prior.point[1]) * 89);
    return days >= 0 && days <= 7 && km <= 20 ? [[positions[index], positions[index + 1]]] : [];
  });
  return <div className="map-panel">
    <div className="section-head"><div><h2>단서 지도</h2><p>지도의 번호나 아래 목록을 눌러 위치와 확인 상태를 보세요.</p></div>
    {next && <button className="secondary" onClick={() => setSelectedId(next.id)}>최근 미확인 단서</button>}</div>
    <svg viewBox="0 0 560 260" role="group" aria-label="수색 단서의 대략적 위치를 시간순으로 연결한 지도">
      <defs><pattern id="map-grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="#c9ddd2"/></pattern></defs>
      <rect width="560" height="260" rx="12" fill="url(#map-grid)"/>
      {tiles.map(({ x, y }) => <image key={`${x}/${y}`} href={`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`} x={x * 256 - left} y={y * 256 - top} width="256" height="256"/>)}
      {segments.map(([from, to], index) => <polyline key={index} points={`${from.join(",")} ${to.join(",")}`} fill="none" stroke="#24705a" strokeWidth="3" strokeDasharray="7 6"/>)}
      {positions.map(([x, y], index) => {
        const clue = clues[index];
        const active = clue.id === selected.id;
        return <g key={clue.id} className="map-point" role="button" tabIndex={0} aria-pressed={active}
          aria-label={`${index + 1}번 ${clue.place} ${clue.type}`} onClick={() => setSelectedId(clue.id)}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedId(clue.id); } }}>
          <circle cx={x} cy={y} r={active ? 15 : 12} fill={active ? "#8e4929" : "#17654e"} stroke="white" strokeWidth="2"/>
          <text x={x} y={y + 4} textAnchor="middle" fill="white" fontSize="12">{index + 1}</text>
        </g>;
      })}
    </svg>
    <p className="map-credit"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></p>
    <p>번호는 오래된 단서부터 붙습니다. 점선은 가까운 위치와 시각의 기록을 잇습니다. 실제 이동 경로는 확인할 수 없어요.</p>
    <div className="map-selection" aria-live="polite">
      <span className="tag">{selected.type}</span> <span className="tag">{reviews[selected.id]?.status ?? "확인 전"}</span>
      <h3>{selected.place}</h3>
      <p>{selected.date} · {selected.precision}</p><p>{selected.detail}</p>
      <div className="room-actions"><button className="primary" onClick={() => onOpen(selected.id)}>단서 상세와 확인 기록</button>
        <a className="secondary" href={mapLink(selected.point)} target="_blank" rel="noreferrer">지도에서 위치 열기 ↗</a></div>
    </div>
    <div className="map-list" aria-label="지도 단서 선택">{clues.map(({ id, place, type }, index) =>
      <button key={id} className="secondary" aria-pressed={id === selected.id} onClick={() => setSelectedId(id)}>{index + 1}. {place} · {type}</button>)}</div>
  </div>;
}
