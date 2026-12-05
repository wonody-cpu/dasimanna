"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { categories, type CommunityComment, type CommunityPet, type CommunityPost, type CommunityUser, type Point } from "@/lib/community";
import type { Pet } from "@/lib/rescue";
import { AccountPetFields, readAccountPet } from "./account-pet-fields";
import { SightingMap } from "./community-map";
import { SearchFlyer } from "./search-flyer";

type Feed = { user: CommunityUser | null; posts: CommunityPost[]; comments: CommunityComment[]; pets: CommunityPet[]; ownPets: { id: string; name: string }[]; total: number; more: boolean };
const empty: Feed = { user: null, posts: [], comments: [], pets: [], ownPets: [], total: 0, more: false };
const displayTime = (value: string) => new Date(value).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" });
const locationUrl = (lat: number, lon: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=12/${lat}/${lon}`;

export default function Community({ resizePhoto, roomKey, reportToken, flyerDraft, onFlyerSaved, pet, initialAuth, initialPost, onSession, onLogout, onRegisterMissing }: {
  resizePhoto: (file: File) => Promise<string>; roomKey: string; pet: Pet | null;
  reportToken?: string; onRegisterMissing: () => void;
  flyerDraft?: { place: string; contact: string }; onFlyerSaved: (draft: { place: string; contact: string }, token: string) => void;
  initialAuth?: "login" | "register"; initialPost?: string; onSession: (user: CommunityUser | null) => void;
  onLogout: () => Promise<void>;
}) {
  const focusedPost = useRef(initialPost || "");
  const [feed, setFeed] = useState(empty);
  const [filter, setFilter] = useState("");
  const [postPage, setPostPage] = useState(1);
  const [feedLoading, setFeedLoading] = useState(false);
  const [pane, setPane] = useState<"feed" | "pets" | "missing">("feed");
  const [showFlyer, setShowFlyer] = useState(false);
  const [compose, setCompose] = useState<"post" | "pet" | null>(null);
  const [auth, setAuth] = useState<"login" | "register" | null>(initialAuth ?? null);
  const [category, setCategory] = useState<string>("일상 이야기");
  const [active, setActive] = useState(initialPost || "");
  const [witness, setWitness] = useState(false);
  const [point, setPoint] = useState<Point>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  async function load(signal?: AbortSignal) {
    setFeedLoading(true);
    try {
      const query = new URLSearchParams({ page: String(postPage), category: filter });
      if (focusedPost.current) query.set("post", focusedPost.current);
      const response = await fetch(`/api/community?${query}`, { signal, cache: "no-store" });
      if (!response.ok) throw new Error("게시글을 불러오지 못했어요.");
      const data: Feed = await response.json();
      if (!signal?.aborted) { setFeed(data); setLoaded(true); setError(""); onSession(data.user); }
    } catch {
      if (!signal?.aborted) setError("커뮤니티를 불러오지 못했어요.");
    } finally { if (!signal?.aborted) setFeedLoading(false); }
  }

  useEffect(() => {
    const controller = new AbortController();
    const pending = window.setTimeout(() => void load(controller.signal).then(() => {
      if (focusedPost.current) window.setTimeout(() => document.getElementById(`post-${focusedPost.current}`)?.scrollIntoView({ behavior: "smooth" }), 0);
    }), 0);
    const poll = window.setInterval(() => void load(controller.signal), 30_000);
    return () => { window.clearTimeout(pending); window.clearInterval(poll); controller.abort(); };
  // The session setter is stable between renders.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSession, postPage, filter]);

  async function save(data: unknown) {
    const result = await fetch("/api/community", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    if (!result.ok) throw new Error((await result.json()).error);
  }

  async function submit(event: FormEvent<HTMLFormElement>, action: "login" | "register" | "post" | "comment" | "pet", parent?: string) {
    event.preventDefault();
    const form = event.currentTarget;
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = Object.fromEntries(new FormData(form));
      if (((action === "comment" && witness) || (action === "post" && ["실종 동물", "목격 정보"].includes(category))) && !point) throw new Error("지도에서 목격 위치를 선택해 주세요.");
      const photo = data.photo instanceof File && data.photo.size ? await resizePhoto(data.photo) : undefined;
      const linked = action === "post" && data.linkRoom === "on" ? roomKey : undefined;
      if (action === "register" || action === "pet") {
        const profile = await readAccountPet(new FormData(form), resizePhoto);
        await save({ action, pet: profile, ...(action === "register" ? {
          handle: data.handle, nickname: data.nickname, password: data.password,
        } : {}) });
      } else {
        await save({ ...data, action, photo, parent, roomKey: linked, petId: data.petId || undefined,
          point: (action === "comment" && witness) || (action === "post" && ["실종 동물", "목격 정보"].includes(category)) ? point : undefined });
      }
      form.reset();
      if (action === "login" || action === "register") setAuth(null);
      if (action === "pet" || action === "post") { setCompose(null); setFilter(""); setPostPage(1); }
      setWitness(false);
      setPoint(undefined);
      if (!(action === "post" && (filter || postPage !== 1))) await load();
    } catch (fault) { setError(fault instanceof Error ? fault.message : "글을 저장하지 못했어요."); }
    finally { setBusy(false); }
  }

  function start(kind: "post" | "pet") {
    if (!feed.user) { setAuth("login"); return; }
    if (kind === "post" && compose !== "post") { setCategory(filter || "일상 이야기"); setPoint(undefined); }
    setCompose(compose === kind ? null : kind);
  }

  async function logout() {
    try { await onLogout(); }
    catch { setError("로그아웃하지 못했어요."); }
  }

  const posts = feed.posts.filter((post) => !filter || post.kind === filter);
  function chooseTopic(value: string) { focusedPost.current = ""; setFilter(value); setPostPage(1); }
  return <section className="candidates" aria-label="반려동물 커뮤니티">
    <div className="section-head community-welcome"><div><p className="kicker">함께 나누는 반려생활</p><h2>오늘 산책은 어땠나요?</h2><p>우리 아이의 귀여운 순간부터 궁금한 이야기까지, 견주들과 편하게 나눠요.</p></div>
      {feed.user ? <button className="secondary" onClick={() => void logout()}>{feed.user.nickname} · 로그아웃</button> :
        <button className="secondary" onClick={() => setAuth(auth ? null : "login")}>로그인 · 가입</button>}</div>
    <div className="room-actions">
      <button className={pane === "feed" ? "primary" : "secondary"} onClick={() => { setPane("feed"); chooseTopic(""); setCompose(null); }}>게시판</button>
      <button className={pane === "missing" ? "primary" : "secondary"} aria-pressed={pane === "missing"} onClick={() => { setPane("missing"); chooseTopic("실종 동물"); setCompose(null); }}>실종 전단지</button>
      <button className={pane === "pets" ? "primary" : "secondary"} onClick={() => { setPane("pets"); setCompose(null); }}>우리 아이 소개</button>
      <button className="secondary" onClick={() => void load()}>새로고침</button>
    </div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {auth && <form className="room-panel dialog-content" onSubmit={(event) => void submit(event, auth)}>
      <h3>{auth === "login" ? "커뮤니티 로그인" : "커뮤니티 가입"}</h3>
      {auth === "register" && <label>공개 닉네임<input name="nickname" maxLength={24} required /></label>}
      <div className="form-grid"><label>아이디<input name="handle" autoComplete="username" maxLength={24} minLength={3} required /></label>
      <label>비밀번호<input name="password" type="password" autoComplete={auth === "login" ? "current-password" : "new-password"} required minLength={8} maxLength={128} /></label></div>
      {auth === "register" && <AccountPetFields/>}
      <div className="room-actions"><button className="primary" disabled={busy}>{auth === "login" ? "로그인" : "가입하고 시작"}</button>
      <button type="button" className="secondary" onClick={() => setAuth(auth === "login" ? "register" : "login")}>{auth === "login" ? "처음이라면 가입하기" : "계정이 있으면 로그인"}</button></div>
    </form>}
    {pane === "pets" ? <>
      <div className="section-head"><div><h3>우리 아이 프로필</h3><p>공개 프로필을 등록하고 게시글에 연결할 수 있어요.</p></div><button className="primary" onClick={() => start("pet")}>우리 아이 등록</button></div>
      {compose === "pet" && <form className="room-panel dialog-content" onSubmit={(event) => void submit(event, "pet")}>
        <AccountPetFields publicDefault/>
        <button className="primary" disabled={busy}>반려동물 저장</button>
      </form>}
      <div className="candidate-grid">{feed.pets.map((item) => <article className="room-panel" key={item.id}>
        {item.photo && <img className="community-photo" src={item.photo} alt={`${item.name} 소개 사진`} loading="lazy"/>}
        <h3>{item.name}</h3><p>{item.breed || (item.species === "dog" ? "강아지" : "고양이")} · {item.author}</p><p className="community-body">{item.bio}</p>
      </article>)}</div>
      {loaded && !feed.pets.length && <div className="empty">등록된 반려동물 프로필이 없어요.</div>}
    </> : <>
      {pane === "missing" ? <>
        <div className="section-head"><div><h3>가족을 찾고 있어요</h3><p>전단지와 QR을 살펴보고, 작은 단서라도 ‘목격 제보하기’로 알려주세요. 제보는 보호자의 수색방으로 전달됩니다.</p></div>
          <button className="primary" onClick={() => { if (!feed.user) setAuth("login"); else setShowFlyer(!showFlyer); }}>{showFlyer ? "전단지 작성 닫기" : "실종 전단지 올리기"}</button></div>
        {showFlyer && feed.user && (pet && roomKey && reportToken ?
          <SearchFlyer key={roomKey} pet={pet} roomKey={roomKey} reportToken={reportToken} draft={flyerDraft} onDraftSaved={onFlyerSaved} initiallyOpen onPublished={() => { chooseTopic("실종 동물"); if (postPage === 1) void load(); }}/>
          : <div className="room-panel"><h3>먼저 우리 아이의 실종 정보를 등록해 주세요</h3><p>사진과 실종 정보를 등록하면 제보용 QR이 있는 전단지를 만들어 올릴 수 있어요.</p><button className="primary" onClick={onRegisterMissing}>실종 정보 등록하기</button></div>)}
      </> : <>
      <div className="community-topics" aria-label="커뮤니티 주제">{[["", "전체 이야기"], ...categories.slice(0, 4).map((item) => [item, item])].map(([value, label]) => <button key={value} className={filter === value ? "primary" : "secondary"} aria-pressed={filter === value} onClick={() => chooseTopic(value)}>{label}</button>)}</div>
      <div className="section-head"><div className="filters"><label>게시판 <select value={filter} onChange={(event) => chooseTopic(event.target.value)}><option value="">전체</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label></div>
        <button className="primary" onClick={() => start("post")}>{compose === "post" ? "글쓰기 닫기" : "글쓰기"}</button></div>
      </>}
      {compose === "post" && <form className="room-panel dialog-content" onSubmit={(event) => void submit(event, "post")}>
        <p>게시글과 첨부 사진은 다른 이용자에게 공개됩니다. 연락처나 상세 주소는 올리지 마세요.</p>
        <label>분류<select name="category" value={category} onChange={(event) => { setCategory(event.target.value); setPoint(undefined); }}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>제목<input name="title" maxLength={100} placeholder="어떤 이야기를 나누고 싶으세요?" required /></label>
        <label>내용<textarea name="body" maxLength={2000} placeholder="오늘 있었던 일이나 궁금한 점을 편하게 적어 주세요." required /></label>
        {["실종 동물", "목격 정보"].includes(category) && <>
          <div className="form-grid"><label>{category === "실종 동물" ? "실종 지역" : "목격 지역"}<input name="region" maxLength={80} placeholder="동네 이름까지만 입력" required /></label><label>{category === "실종 동물" ? "실종 시각" : "목격 시각"}<input name="observed" type="datetime-local" required /></label></div>
          {category === "목격 정보" && <label>이동 방향 (선택)<input name="direction" maxLength={100}/></label>}
          <SightingMap point={point} onChange={setPoint}/>
        </>}
        {feed.ownPets.length > 0 && <label>내 반려동물 프로필 (선택 시 이름·품종·대표 사진을 게시글에 공개)<select name="petId"><option value="">선택 안 함</option>{feed.ownPets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        <label>사진 첨부{category === "목격 정보" ? " (필수)" : " (선택)"}<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" required={category === "목격 정보"}/></label>
        {category === "실종 동물" && roomKey && pet && <label className="auto-option"><span><input type="checkbox" name="linkRoom"/>이 글의 목격 제보를 {pet.name} 수색방에 모으기</span><small>목격 제보가 내 수색 타임라인에도 들어옵니다. 비공개 수색방 링크는 게시되지 않아요.</small></label>}
        <button className="primary" disabled={busy}>커뮤니티에 글 올리기</button>
      </form>}
      {posts.map((post) => <article id={`post-${post.id}`} key={post.id} className="room-panel">
          <span className="tag">{post.kind}</span><h3>{post.title}</h3><p>{post.author} · {displayTime(post.created)}{post.region ? ` · ${post.region}` : ""}</p>
          <p className="community-body">{post.body}</p>
          {(post.photo || post.petPhoto) && <img className={post.flyer ? "community-flyer" : "community-photo"} src={post.photo || post.petPhoto} alt={post.flyer ? `${post.title} 실종 전단지와 시민 제보 QR` : "게시글의 반려동물"} loading="lazy"/>}
          {post.flyer && <div className="room-actions">
            {post.reportToken ? <a className="primary" href={`/#room=${post.reportToken}`} target="_blank" rel="noreferrer">목격 제보하기 ↗</a> : <p>현재 제보 링크를 사용할 수 없습니다.</p>}
            <a className="secondary" href={post.photo} download={`${post.title}-전단지.${post.photo?.startsWith("data:image/jpeg") ? "jpg" : "png"}`}>전단지 저장</a>
            <p>휴대전화는 제보 버튼을 누르거나, 다른 기기로 전단지의 QR을 스캔해 주세요. 로그인 없이 제보할 수 있어요.</p>
          </div>}
          {post.petName && <p>반려동물 프로필 · {post.petName}{post.petBreed ? ` · ${post.petBreed}` : ""}</p>}
          <button className="secondary" aria-expanded={active === post.id} onClick={() => { setActive(active === post.id ? "" : post.id); setWitness(false); setPoint(undefined); }}>{post.kind === "실종 동물" ? "댓글 · 목격 제보" : "댓글"} {feed.comments.filter((item) => item.parent === post.id).length}</button>
          {active === post.id && <div className="community-comments">
            {feed.comments.filter((item) => item.parent === post.id).map((item) => <div key={item.id} className="community-comment">
              <strong>{item.author}</strong>{item.observed && <span className="tag">목격 제보</span>}<p className="community-body">{item.body}</p>
              {item.photo && <img className="community-photo" src={item.photo} alt="댓글에서 공유한 사진" loading="lazy"/>}
              {item.observed && <p>{item.observed.replace("T", " ")} · {item.region}{item.direction ? ` · 이동 ${item.direction}` : ""}</p>}
              {typeof item.latitude === "number" && typeof item.longitude === "number" && <a href={locationUrl(item.latitude, item.longitude)} target="_blank" rel="noreferrer">목격 위치 지도에서 보기 ↗</a>}
            </div>)}
            {feed.user ? <form className="dialog-content" onSubmit={(event) => void submit(event, "comment", post.id)}>
              {post.kind === "실종 동물" && <button type="button" className={witness ? "primary" : "secondary"} aria-pressed={witness} onClick={() => { setWitness(!witness); setPoint(undefined); }}>{witness ? "일반 댓글로 전환" : "사진·위치로 목격 제보"}</button>}
              {witness && <><p>{post.linked ? "목격 위치와 사진은 이 글에 공개되며 보호자의 수색 기록에도 전달됩니다." : "목격 위치와 사진은 이 글의 댓글에 공개됩니다."}</p>
                <div className="form-grid"><label>목격 시각<input name="observed" type="datetime-local" required /></label><label>목격 동네<input name="region" maxLength={80} required /></label></div>
                <label>이동 방향 (선택)<input name="direction" maxLength={100} /></label><SightingMap point={point} onChange={setPoint}/>
              </>}
              <label>{witness ? "목격 내용" : "댓글"}<textarea name="body" maxLength={2000} required /></label>
              <label>사진 (선택)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></label>
              <button className="primary" disabled={busy}>{witness ? "목격 제보 올리기" : "댓글 남기기"}</button>
            </form> : <button className="secondary" onClick={() => { setAuth("login"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>로그인하고 참여하기</button>}
          </div>}
        </article>)}
      {feedLoading && <p role="status">이야기를 불러오고 있어요.</p>}
      {loaded && !feedLoading && !posts.length && <div className="empty community-empty"><h3>{pane === "missing" ? "아직 올라온 실종 전단지가 없어요" : filter ? `‘${filter}’에 올라온 글이 없어요` : "첫 이야기를 기다리고 있어요"}</h3><p>{pane === "missing" ? "실종 전단지를 올려 주변 이웃에게 도움을 요청해 보세요." : "오늘의 산책이나 우리 아이의 귀여운 순간을 나눠 주세요."}</p>{pane !== "missing" && <button className="primary" onClick={() => start("post")}>첫 이야기 쓰기</button>}</div>}
      {(postPage > 1 || feed.more) && <div className="room-actions"><button className="secondary" disabled={feedLoading || postPage === 1} onClick={() => setPostPage(postPage - 1)}>이전 이야기</button><span>{postPage}쪽 · {feed.total}개의 이야기</span><button className="secondary" disabled={feedLoading || !feed.more} onClick={() => setPostPage(postPage + 1)}>다음 이야기</button></div>}
    </>}
  </section>;
}
