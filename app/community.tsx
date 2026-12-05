"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { communityTabs, tabForKind, type CommunityComment, type CommunityPost, type CommunityUser, type CommunityTab, type Point } from "@/lib/community";
import type { Pet } from "@/lib/rescue";
import { AccountPetFields, readAccountPet } from "./account-pet-fields";
import { SightingMap } from "./community-map";
import { SearchFlyer } from "./search-flyer";

type Highlights = { popular: CommunityPost[]; missing: CommunityPost[]; moments: CommunityPost[]; lessons: CommunityPost[] };
type Feed = { user: CommunityUser | null; posts: CommunityPost[]; comments: CommunityComment[]; ownPets: { id: string; name: string }[]; total: number; more: boolean; highlights?: Highlights };
const empty: Feed = { user: null, posts: [], comments: [], ownPets: [], total: 0, more: false };
const timeSince = (value: string) => {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60_000));
  return minutes < 1 ? "방금 전" : minutes < 60 ? `${minutes}분 전` : minutes < 1440 ? `${Math.floor(minutes / 60)}시간 전` : `${Math.floor(minutes / 1440)}일 전`;
};
const priceLabel = (post: CommunityPost) => post.kind === "나눔" ? "무료 나눔" : typeof post.price === "number" ? `${post.price.toLocaleString("ko-KR")}원` : "";
const headings = {
  all: ["이웃들의 이야기를 한눈에", "지금 나누는 고민, 새로 올라온 실종 소식과 우리 아이의 일상을 만나보세요."],
  talk: ["고민은 나누고, 물건은 이어 쓰고", "궁금한 점은 함께 이야기하고, 필요한 반려용품은 이웃과 나누거나 거래해요."],
  moments: ["오늘도 사랑스러운 우리 아이", "사진 한 장과 짧은 이야기로 아이의 일상을 자랑해 주세요."],
  find: ["우리 아이를 함께 찾아주세요", "실종 전단지를 공유하고, 목격한 장소와 시각을 이웃에게 알려주세요."],
  learn: ["처음 함께하는 반려생활", "다시만나 운영팀이 준비한 기초 정보와 공공기관의 교육 자료를 살펴보세요."],
};

export default function Community({ resizePhoto, roomKey, reportToken, flyerDraft, onFlyerSaved, pet, initialAuth, initialPost, onSession, onRegisterMissing }: {
  resizePhoto: (file: File) => Promise<string>; roomKey: string; pet: Pet | null;
  reportToken?: string; onRegisterMissing: () => void;
  flyerDraft?: { place: string; contact: string }; onFlyerSaved: (draft: { place: string; contact: string }, token: string) => void;
  initialAuth?: "login" | "register"; initialPost?: string; onSession: (user: CommunityUser | null) => void; onLogout: () => Promise<void>;
}) {
  const [focusedPost, setFocusedPost] = useState(initialPost || "");
  const requestId = useRef(0);
  const [feed, setFeed] = useState(empty);
  const [tab, setTab] = useState<CommunityTab>("all");
  const [page, setPage] = useState(1);
  const [compose, setCompose] = useState(false);
  const [showFlyer, setShowFlyer] = useState(false);
  const [category, setCategory] = useState("고민");
  const [active, setActive] = useState(initialPost || "");
  const [auth, setAuth] = useState<"login" | "register" | null>(initialAuth ?? null);
  const [witness, setWitness] = useState(false);
  const [point, setPoint] = useState<Point>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load(signal?: AbortSignal) {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const query = new URLSearchParams({ page: String(page), tab });
      if (focusedPost) query.set("post", focusedPost);
      const response = await fetch(`/api/community?${query}`, { signal, cache: "no-store" });
      if (!response.ok) throw new Error("이야기를 불러오지 못했어요.");
      const data: Feed = await response.json();
      if (!signal?.aborted && id === requestId.current) { setFeed(data); onSession(data.user); setLoaded(true); setError(""); }
    } catch (fault) { if (!signal?.aborted && id === requestId.current) setError(fault instanceof Error ? fault.message : "다시 불러와 주세요."); }
    finally { if (!signal?.aborted && id === requestId.current) setLoading(false); }
  }
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal).then(() => {
      if (focusedPost) window.setTimeout(() => document.getElementById(`post-${focusedPost}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
    }), 0);
    const poll = window.setInterval(() => void load(controller.signal), 30_000);
    return () => { controller.abort(); window.clearTimeout(timer); window.clearInterval(poll); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, page, onSession, focusedPost]);
  async function save(data: unknown) {
    const result = await fetch("/api/community", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    const value = await result.json();
    if (!result.ok) throw new Error(value.error || "저장하지 못했어요.");
    return value;
  }
  function selectTab(value: CommunityTab) {
    setFocusedPost(""); setTab(value); setPage(1); setActive(""); setCompose(false); setShowFlyer(false); setPoint(undefined); setWitness(false); setMessage("");
  }
  function openPost(post: CommunityPost) {
    setFocusedPost(post.id); setActive(post.id); setWitness(false); setPoint(undefined); setPage(1);
    const next = tabForKind(post.kind);
    if (next === tab && page === 1) { window.setTimeout(() => document.getElementById(`post-${post.id}`)?.scrollIntoView({ behavior: "smooth" }), 0); }
    else setTab(next);
  }
  function write(kind: string) {
    if (!feed.user) { setAuth("login"); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    setCategory(kind); setCompose(true); setPoint(undefined); setShowFlyer(false); setMessage("");
  }
  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!auth || busy) return;
    const form = new FormData(event.currentTarget); setBusy(true); setError("");
    try {
      await save({ action: auth, handle: form.get("handle"), password: form.get("password"), ...(auth === "register" ? { nickname: form.get("nickname"), pet: await readAccountPet(form, resizePhoto) } : {}) });
      setAuth(null); await load();
    } catch (fault) { setError(fault instanceof Error ? fault.message : "로그인하지 못했어요."); }
    finally { setBusy(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>, parent?: CommunityPost) {
    event.preventDefault(); if (busy) return;
    const form = event.currentTarget, data = Object.fromEntries(new FormData(form));
    setBusy(true); setError(""); setMessage("");
    try {
      if (parent && witness && !point) throw new Error("목격 위치를 지도에서 선택해 주세요.");
      const photo = data.photo instanceof File && data.photo.size ? await resizePhoto(data.photo) : undefined;
      const observed = (parent ? witness : ["실종 동물", "목격 정보"].includes(category)) ? data.observed : undefined;
      await save({ ...data, action: parent ? "comment" : "post", parent: parent?.id, category,
        title: category === "우리 아이 자랑" ? String(data.body).split("\n")[0].slice(0, 70) : data.title,
        photo, petId: data.petId || undefined, sourceUrl: data.sourceUrl || undefined,
        price: category === "판매" ? Number(data.price) : undefined,
        roomKey: !parent && category === "실종 동물" && data.linkRoom === "on" ? roomKey : undefined,
        observed, point: observed ? point : undefined });
      form.reset(); setPoint(undefined); setWitness(false); setCompose(false);
      setMessage(parent ? observed ? "목격 제보를 남겼어요. 알려주셔서 감사합니다." : "댓글을 남겼어요." : "이야기를 올렸어요.");
      if (!parent && page !== 1) setPage(1); else await load();
    } catch (fault) { setError(fault instanceof Error ? fault.message : "글을 저장하지 못했어요."); }
    finally { setBusy(false); }
  }
  async function react(post: CommunityPost) {
    if (!feed.user) { setAuth("login"); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (busy) return; setBusy(true);
    try { await save({ action: "react", parent: post.id, liked: !post.liked }); await load(); }
    catch (fault) { setError(fault instanceof Error ? fault.message : "공감을 저장하지 못했어요."); }
    finally { setBusy(false); }
  }
  const groups = tab === "talk" ? ["고민", "나눔", "판매"] : tab === "moments" ? ["우리 아이 자랑"] : tab === "learn" ? ["교육"] : ["실종 동물", "목격 정보", "수색 도움"];
  function mini(post: CommunityPost) {
    return <button className="community-summary-item" key={post.id} onClick={() => openPost(post)}>
      {(post.photo || post.petPhoto) ? <img src={post.photo || post.petPhoto} alt="" loading="lazy"/> : <span className="community-thumb-placeholder" aria-hidden="true">{post.kind === "나눔" ? "나눔" : post.kind === "판매" ? "장터" : "이야기"}</span>}
      <span><span className="community-eyebrow">{post.demo ? "시연용 · " : ""}{post.kind} · {timeSince(post.created)}</span><strong>{post.title}</strong><span className="community-card-meta">{post.author} · 댓글 {post.commentCount} · 공감 {post.likes}</span></span>
    </button>;
  }
  return <section className="candidates community-hub" aria-label="반려동물 커뮤니티">
    <div className="section-head"><div><p className="kicker">함께 나누고, 함께 돌보는 반려생활</p><h2>{headings[tab][0]}</h2><p>{headings[tab][1]}</p></div>
      <button className="secondary" onClick={() => void load()} disabled={loading}>새로고침</button></div>
    <nav className="community-navigation" aria-label="커뮤니티 탭">{communityTabs.map((item) => <button className={tab === item.id ? "selected" : ""} key={item.id} aria-pressed={tab === item.id} onClick={() => selectTab(item.id)}>{item.label}</button>)}</nav>
    <p className="community-demo-note">‘시연용’ 표시가 있는 글·댓글·사진은 활용 예시입니다. 실제 거래나 목격 제보가 아니며 실제 수색 단서에 반영되지 않습니다.</p>
    {error && <p className="error-banner" role="alert">{error}</p>}{message && <p className="community-success" role="status">{message}</p>}
    {auth && <form className="room-panel dialog-content" onSubmit={(event) => void authenticate(event)}>
      <h3>{auth === "login" ? "커뮤니티 로그인" : "커뮤니티 가입"}</h3>
      {auth === "register" && <label>공개 닉네임<input name="nickname" maxLength={24} required/></label>}
      <div className="form-grid"><label>아이디<input name="handle" autoComplete="username" minLength={3} maxLength={24} required/></label><label>비밀번호<input name="password" type="password" autoComplete={auth === "login" ? "current-password" : "new-password"} minLength={8} maxLength={128} required/></label></div>
      {auth === "register" && <AccountPetFields/>}
      <div className="room-actions"><button className="primary" disabled={busy}>{auth === "login" ? "로그인" : "가입하고 시작"}</button><button type="button" className="secondary" onClick={() => setAuth(auth === "login" ? "register" : "login")}>{auth === "login" ? "처음이라면 가입하기" : "계정이 있으면 로그인"}</button><button type="button" className="secondary" onClick={() => setAuth(null)}>닫기</button></div>
    </form>}
    {tab === "all" && !focusedPost && feed.highlights && <>
      <div className="community-summary-grid">
        <section className="community-summary-block"><div className="section-head"><div><h3>지금 인기 있는 이야기</h3><p>최근 7일의 댓글·공감 순으로 모았어요.</p></div><button className="text-action" onClick={() => selectTab("talk")}>고민·장터 보기</button></div>{feed.highlights.popular.map(mini)}</section>
        <section className="community-summary-block"><div className="section-head"><div><h3>새로 올라온 수색 소식</h3><p>전단지와 이웃의 목격 이야기를 확인해 주세요.</p></div><button className="text-action" onClick={() => selectTab("find")}>모두 보기</button></div>{feed.highlights.missing.map(mini)}</section>
      </div>
      <section className="community-section"><div className="section-head"><h3>오늘의 우리 아이</h3><button className="text-action" onClick={() => selectTab("moments")}>사진 더 보기</button></div><div className="community-preview-grid">{feed.highlights.moments.map((post) => <button className="community-photo-teaser" key={post.id} onClick={() => openPost(post)}><img src={post.photo || post.petPhoto} alt={post.title}/><span>{post.demo ? "시연용 · " : ""}{post.title}</span></button>)}</div></section>
      <section className="community-section"><div className="section-head"><h3>처음 키운다면 읽어보세요</h3><button className="text-action" onClick={() => selectTab("learn")}>정보 더 보기</button></div><div className="community-preview-grid">{feed.highlights.lessons.map(mini)}</div></section>
    </>}
    {tab !== "all" && <div className="section-head community-board-actions"><p>{tab === "talk" ? "[고민] [나눔] [판매] 말머리로 이야기를 구분해요." : tab === "moments" ? "사진과 400자 이내의 짧은 이야기를 나눠요." : tab === "learn" ? "정보 글은 운영팀이 제공합니다. 궁금한 점은 댓글로 남겨주세요." : "전단지 게시와 목격 글, 댓글 제보를 함께 나누는 공간이에요."}</p>
      <div className="room-actions">{tab === "find" ? <><button className="primary" onClick={() => { if (!feed.user) setAuth("login"); else { setShowFlyer(!showFlyer); setCompose(false); } }}>{showFlyer ? "전단지 작성 닫기" : "실종 전단지 올리기"}</button><button className="secondary" onClick={() => write("목격 정보")}>목격 이야기 쓰기</button></> : tab !== "learn" || feed.user?.admin ? <button className="primary" onClick={() => compose ? setCompose(false) : write(groups[0])}>{compose ? "작성 닫기" : tab === "moments" ? "우리 아이 자랑하기" : tab === "learn" ? "교육 글 작성" : "이야기 쓰기"}</button> : <span className="tag">관리자 교육 콘텐츠</span>}</div>
    </div>}
    {showFlyer && feed.user && (pet && roomKey && reportToken ? <SearchFlyer key={roomKey} pet={pet} roomKey={roomKey} reportToken={reportToken} draft={flyerDraft} onDraftSaved={onFlyerSaved} initiallyOpen onPublished={() => { if (page === 1) void load(); else setPage(1); }}/>
      : <div className="room-panel"><h3>먼저 우리 아이의 실종 정보를 등록해 주세요</h3><p>등록 사진과 실종 정보로 QR 전단지를 만들어 게시할 수 있어요.</p><button className="primary" onClick={onRegisterMissing}>실종 정보 등록하기</button></div>)}
    {compose && <form className="room-panel dialog-content community-compose" onSubmit={(event) => void submit(event)}>
      <h3>{tab === "moments" ? "우리 아이의 오늘을 남겨주세요" : "새 이야기 작성"}</h3>
      {groups.length > 1 && <label>말머리<select value={category} onChange={(event) => { setCategory(event.target.value); setPoint(undefined); }}>{groups.map((kind) => <option key={kind} value={kind}>[{kind === "목격 정보" ? "목격" : kind}]</option>)}</select></label>}
      {category !== "우리 아이 자랑" && <label>제목<input name="title" maxLength={100} required placeholder="이웃에게 어떤 이야기를 전할까요?"/></label>}
      <label>{category === "우리 아이 자랑" ? "짧은 이야기" : "내용"}<textarea name="body" maxLength={category === "우리 아이 자랑" ? 400 : 2000} required placeholder={category === "우리 아이 자랑" ? "오늘 우리 아이는 어떤 하루를 보냈나요?" : "궁금한 점이나 전하고 싶은 내용을 적어주세요."}/></label>
      {["나눔", "판매", "실종 동물", "목격 정보"].includes(category) && <div className="form-grid"><label>{["나눔", "판매"].includes(category) ? "거래할 동네" : "목격·실종 동네"}<input name="region" maxLength={80} required placeholder="예 · 서울 은평구"/></label>{category === "판매" && <label>판매 가격 (원)<input name="price" type="number" min={1} max={100000000} required/></label>}{["실종 동물", "목격 정보"].includes(category) && <label>시각<input name="observed" type="datetime-local" required/></label>}</div>}
      {category === "목격 정보" && <label>이동 방향 (선택)<input name="direction" maxLength={100}/></label>}
      {["실종 동물", "목격 정보"].includes(category) && <details><summary>지도 위치 추가 (선택)</summary><SightingMap point={point} onChange={setPoint}/></details>}
      {category === "실종 동물" && roomKey && <label className="auto-option"><span><input name="linkRoom" type="checkbox"/>이 글의 제보를 {pet?.name || "우리 아이"} 수색방에 모으기</span></label>}
      {category === "교육" && <label>공공기관·교육 자료 원문 주소 (선택)<input name="sourceUrl" type="url" placeholder="https://"/></label>}
      <label>사진 {category === "우리 아이 자랑" ? "(필수)" : "(선택)"}<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" required={category === "우리 아이 자랑"}/></label>
      <p>게시글과 사진은 공개됩니다. 개인 연락처와 자세한 주소는 올리지 마세요.</p><button className="primary" disabled={busy}>{busy ? "올리는 중" : "이야기 올리기"}</button>
    </form>}
    {(tab !== "all" || focusedPost) && <div className={`community-posts ${tab === "moments" ? "community-social-feed" : tab === "learn" ? "community-lesson-grid" : ""}`}>
      {feed.posts.map((post) => <article key={post.id} id={`post-${post.id}`} className={`community-post ${active === post.id ? "expanded" : ""} ${post.flyer ? "flyer-post" : ""}`}>
        <div className="community-post-header"><span className="community-avatar" aria-hidden="true">{post.author.slice(0, 1)}</span><div><strong>{post.author}</strong><span className="community-card-meta">{timeSince(post.created)}{post.region ? ` · ${post.region}` : ""}</span></div><span className={`tag ${post.demo ? "demo-tag" : ""}`}>{post.demo ? "시연용" : post.editorial ? "관리자" : post.kind}</span></div>
        {(post.photo || post.petPhoto) && <button className="community-post-picture" onClick={() => setActive(active === post.id ? "" : post.id)} aria-label={`${post.title} 자세히 보기`}><img className={post.flyer ? "community-flyer" : ""} src={post.photo || post.petPhoto} alt={post.flyer ? `${post.title} 전단지와 제보 QR` : post.title} loading="lazy"/></button>}
        <div className="community-post-copy"><h3>{["고민", "나눔", "판매"].includes(post.kind) && <span className="community-prefix">[{post.kind}] </span>}{post.title}</h3>{priceLabel(post) && <strong className="community-price">{priceLabel(post)}</strong>}
          <p className="community-body">{active === post.id || tab === "moments" ? post.body : post.body.length > 105 ? post.body.slice(0, 105) + "…" : post.body}</p>
          {Boolean(post.demo) && tab === "find" && <p className="community-demo-note">시연용 상황이며 실제 실종·목격 신고가 아닙니다.</p>}
          {Boolean(post.flyer) && <div className="room-actions">{post.reportToken && <a className="primary" href={`/#room=${post.reportToken}`} target="_blank" rel="noreferrer">목격 제보하기 ↗</a>}<a className="secondary" href={post.photo} download={`${post.title}-전단지.${post.photo?.startsWith("data:image/jpeg") ? "jpg" : "png"}`}>전단지 저장</a></div>}
          {post.sourceUrl && <a className="community-source" href={post.sourceUrl} target="_blank" rel="noreferrer">교육 자료 원문 확인 ↗</a>}
          <div className="community-post-actions"><button className="text-action" aria-pressed={Boolean(post.liked)} disabled={busy} onClick={() => void react(post)}>{post.liked ? "♥" : "♡"} 공감 {post.likes}</button><button className="text-action" aria-expanded={active === post.id} onClick={() => { setActive(active === post.id ? "" : post.id); setWitness(false); setPoint(undefined); }}>{active === post.id ? "접기" : tab === "learn" ? "읽고 댓글 보기" : "댓글"} {post.commentCount}</button></div>
          {active === post.id && <div className="community-comments">
            {feed.comments.filter((item) => item.parent === post.id).map((item) => <div className="community-comment" key={item.id}><strong>{item.author}</strong><span className="community-card-meta">{timeSince(item.created)}{item.observed ? " · 목격 제보" : ""}</span><p className="community-body">{item.body}</p>{item.photo && <img className="community-photo" src={item.photo} alt="댓글 사진" loading="lazy"/>}{item.observed && <p>{item.observed.replace("T", " ")} · {item.region} {item.direction}</p>}</div>)}
            {feed.user ? <form className="dialog-content" onSubmit={(event) => void submit(event, post)}>
              {post.kind === "실종 동물" && <button type="button" className="secondary" onClick={() => { setWitness(!witness); setPoint(undefined); }}>{witness ? "일반 댓글로 전환" : "목격 정보로 댓글 남기기"}</button>}
              {witness && <><p>목격 댓글은 공개되며, 수색방과 연결된 글이면 보호자에게도 전달돼요.</p><div className="form-grid"><label>목격 시각<input name="observed" type="datetime-local" required/></label><label>목격 동네<input name="region" maxLength={80} required/></label></div><label>이동 방향<input name="direction" maxLength={100}/></label><SightingMap point={point} onChange={setPoint}/></>}
              <label>댓글<textarea name="body" maxLength={2000} required placeholder="이웃에게 따뜻한 이야기를 남겨주세요."/></label><label>사진 (선택)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"/></label><button className="primary" disabled={busy}>{busy ? "남기는 중" : witness ? "목격 제보 남기기" : "댓글 남기기"}</button>
            </form> : <button className="secondary" onClick={() => { setAuth("login"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>로그인하고 참여하기</button>}
          </div>}
        </div>
      </article>)}
    </div>}
    {loading && <p role="status">이야기를 불러오고 있어요.</p>}
    {loaded && !loading && tab !== "all" && !feed.posts.length && <div className="empty"><h3>새 이야기를 기다리고 있어요</h3><p>이웃과 나눌 이야기를 남겨주세요.</p></div>}
    {tab !== "all" && (page > 1 || feed.more) && <div className="room-actions"><button className="secondary" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>이전</button><span>{page}쪽 · {feed.total}개의 이야기</span><button className="secondary" disabled={!feed.more || loading} onClick={() => setPage(page + 1)}>다음</button></div>}
  </section>;
}
