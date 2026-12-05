"use client";

import { useRef, useState } from "react";
import type { CommunityPost, NeighborhoodWatch, Point } from "@/lib/community";
import { distanceKm } from "@/lib/community";
import { regionCenter } from "@/lib/rescue-regions";
import { subscribeDevice } from "./room-tools";

const project = ([lat, lon]: Point, scale: number): Point => [(lon + 180) / 360 * scale, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * scale];

export function Neighborhood({ posts, watches, pushKey, loggedIn, save, openPost }: {
  posts: CommunityPost[]; watches: NeighborhoodWatch[]; pushKey: string; loggedIn: boolean;
  save: (data: unknown) => Promise<void>; openPost: (id: string) => void;
}) {
  const [center, setCenter] = useState<Point | null>(null);
  const [radius, setRadius] = useState(10);
  const [region, setRegion] = useState("");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [watchHere, setWatchHere] = useState(false);
  const endpoint = useRef("");
  const entries = posts.filter((post) => ["실종 동물", "목격 정보"].includes(post.kind)).map((post) => ({
    post, point: typeof post.latitude === "number" && typeof post.longitude === "number" ? [post.latitude, post.longitude] as Point : regionCenter(post.region || ""),
  }));
  const filtered = entries.filter((item) => (!region.trim() || (item.post.region || "").replace(/\s/g, "").includes(region.replace(/\s/g, ""))) &&
    (!center || (item.point && distanceKm(center, item.point) <= radius)));
  const located = filtered.filter((item) => item.point);
  const focus: Point = center || located.find((item) => item.post.id === selected)?.point || located[0]?.point || [36.4, 127.8];
  const zoom = center ? (radius <= 10 ? 10 : radius <= 30 ? 8 : 7) : selected || located.length === 1 ? 10 : 6;
  const scale = 256 * 2 ** zoom;
  const [cx, cy] = project(focus, scale);
  const left = cx - 280, top = cy - 150;
  const tiles: { x: number; y: number }[] = [];
  for (let x = Math.floor(left / 256); x <= Math.floor((left + 560) / 256); x++) {
    for (let y = Math.floor(top / 256); y <= Math.floor((top + 300) / 256); y++) tiles.push({ x, y });
  }
  async function watch() {
    if (!center) { setMessage("현재 위치를 선택한 뒤 알림을 켜 주세요."); return; }
    if (!loggedIn) { setMessage("동네 알림은 로그인한 뒤 설정할 수 있어요."); return; }
    setBusy(true); setMessage("");
    try {
      const subscription = await subscribeDevice(pushKey);
      endpoint.current = subscription.endpoint;
      await save({ action: "watch", endpoint: subscription.endpoint, point: center, radius });
      setWatchHere(true); setMessage(`선택한 위치 반경 ${radius}km의 새 실종·목격글 알림을 연결했어요.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "알림을 설정하지 못했습니다."); }
    finally { setBusy(false); }
  }
  async function unwatch() {
    setBusy(true);
    try {
      const subscription = "serviceWorker" in navigator ? await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null;
      const current = endpoint.current || subscription?.endpoint;
      if (!current) throw new Error("이 기기에 연결된 알림을 찾을 수 없어요.");
      await save({ action: "unwatch", endpoint: current }); setWatchHere(false); setMessage("이 기기의 동네 알림을 껐어요.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "설정하지 못했습니다."); }
    finally { setBusy(false); }
  }
  return <section className="room-panel neighborhood" aria-label="동네 실종·목격 지도">
    <div className="section-head"><div><h2>동네 실종·목격 지도</h2><p>최근 게시글 최대 100건을 표시해요. 공개 위치는 약 1km 단위이며, 지도 위치가 없는 글은 지역 중심으로 표시합니다.</p></div></div>
    <div className="filters"><label>동네 검색<input value={region} maxLength={80} placeholder="예 · 은평구" onChange={(event) => setRegion(event.target.value)}/></label>
      <label>내 위치 반경<select value={radius} onChange={(event) => setRadius(Number(event.target.value))}>{[5,10,30,100].map((value) => <option key={value} value={value}>{value}km</option>)}</select></label>
      <button className="secondary" onClick={() => {
        if (!navigator.geolocation) { setMessage("현재 위치를 사용할 수 없습니다. 동네 이름으로 검색해 주세요."); return; }
        navigator.geolocation.getCurrentPosition(({ coords }) => {
          if (coords.latitude < 32 || coords.latitude > 40 || coords.longitude < 123 || coords.longitude > 133) { setMessage("대한민국 주변의 위치에서 이용해 주세요."); return; }
          setCenter([Math.round(coords.latitude * 100) / 100, Math.round(coords.longitude * 100) / 100]);
          setRegion(""); setMessage("현재 위치를 약 1km 단위로 선택했어요.");
        }, () => setMessage("위치를 가져오지 못했습니다. 위치 권한을 허용하거나 동네 이름으로 검색해 주세요."));
      }}>현재 위치로 보기</button>{center && <button className="secondary" onClick={() => setCenter(null)}>전국 보기</button>}</div>
    <svg className="neighborhood-map" viewBox="0 0 560 300" role="group" aria-label="실종·목격 게시글 위치">
      <rect width="560" height="300" fill="#dce8df"/>{tiles.map(({x,y}) => <image key={`${x}/${y}`} href={`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`} x={x*256-left} y={y*256-top} width="256" height="256"/>)}
      {filtered.map(({ post, point }, index) => {
        if (!point) return null;
        const [x, y] = project(point, scale);
        return <g key={post.id} role="button" tabIndex={0}
          aria-label={`${post.kind} ${post.title}`} aria-pressed={selected === post.id}
          onClick={() => setSelected(post.id)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setSelected(post.id);
            }
          }}>
          <circle cx={x - left} cy={y - top} r={selected === post.id ? 14 : 11}
            fill={post.kind === "실종 동물" ? "#17654e" : "#a45a35"} stroke="white" strokeWidth="2"/>
          <text x={x - left} y={y - top + 4} textAnchor="middle" fill="white" fontSize="10">{index + 1}</text>
        </g>;
      })}
      {center && <circle cx="280" cy="150" r="6" fill="#286cb0" stroke="white" strokeWidth="2"/>}
    </svg><p className="map-credit"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></p>
    <div className="neighborhood-posts">{filtered.map(({post},index) => <button className={selected===post.id?'neighborhood-post selected':'neighborhood-post'} key={post.id} onClick={() => {setSelected(post.id);openPost(post.id);}}><span className="tag">{post.kind}</span><strong>{index+1}. {post.title}</strong><small>{post.region || '지역 미입력'} · {(post.observed||post.created).slice(0,10)}</small></button>)}</div>
    {!filtered.length && <p className="empty">선택한 지역의 실종·목격글이 없습니다.</p>}
    <div className="room-actions"><button className="secondary" disabled={busy} onClick={() => void watch()}>이 반경 동네 알림 켜기</button>{(watchHere || watches.length>0) && <button className="secondary" disabled={busy} onClick={() => void unwatch()}>이 기기 동네 알림 끄기</button>}</div>
    <p>알림 위치는 현재 위치를 선택해 설정합니다. 아이폰은 Safari에서 홈 화면에 추가한 뒤 이용해 주세요.</p>{message && <p role="status">{message}</p>}
  </section>;
}
