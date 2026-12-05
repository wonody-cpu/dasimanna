"use client";

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Community from "./community";
import { SearchTabs, type SearchTab } from "./search-tabs";
import { SearchSightings } from "./search-sightings";
import { SightingContact } from "./sighting-contact";
import { clearDeviceSearch, disconnectDeviceNotifications, logoutSignal } from "@/lib/device-session";
import { SearchFlyer } from "./search-flyer";
import { FeatureKeywords } from "./feature-keywords";
import { FamilyEntrance, RoomCollaboration } from "./room-collaboration";
import type { AccountPet, CommunityUser } from "@/lib/community";
import AccountSettings from "./account-settings";
import { NoticeInquiry } from "./notice-inquiry";
import { matchesShelterRegion } from "@/lib/rescue-regions";
import { afterDisappearance, clueTime, ended, groupNoticePhotos, isActiveCare, isSearchClue, scorePercent } from "@/lib/rescue-feed";
import { RoomLinks, ReportForm, SearchMap, roomRequest } from "./room-tools";
import { sightingNotice, type RoomData } from "@/lib/search-room";
import { compare, sameBreed, statusOptions, type Notice, type Pet, type Review } from "@/lib/rescue";

const emptyPet: Pet = { name: "", species: "dog", breed: "", sex: "미상", color: "", place: "", date: "", features: "", photos: [] };
const emptyReview: Review = { status: "확인 전", by: "", note: "" };
const storageKey = "dasimanna.case.v1";
const roomStorage = "dasimanna.room.v1";
type Saved = { pet: Pet | null; reviews: Record<string, Review>; seen: string[]; recorded?: Record<string, Notice> };
type View = "home" | "notices" | "timeline" | "community" | "account";
type IconName = "paw" | "home" | "search" | "time" | "pin" | "arrow" | "plus" | "edit" | "bell";

const paths: Record<IconName, ReactNode> = {
  paw: <><ellipse cx="5" cy="10" rx="2" ry="3" transform="rotate(-25 5 10)"/><ellipse cx="9.5" cy="6" rx="2" ry="3"/><ellipse cx="15" cy="6" rx="2" ry="3"/><ellipse cx="19.5" cy="10" rx="2" ry="3" transform="rotate(25 19.5 10)"/><path d="M7 18c0-2 3-6 5-6s5 4 5 6c0 3-3 2-5 2s-5 1-5-2Z"/></>,
  home: <path d="m3 10 9-7 9 7v10H3z M9 20v-7h6v7"/>,
  search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
  time: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  pin: <><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/></>,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  plus: <path d="M12 5v14M5 12h14"/>,
  edit: <path d="m14 5 5 5M4 20l4-.6L21 6l-3-3L5 16z"/>,
  bell: <path d="M6 9a6 6 0 1 1 12 0c0 5 3 6 3 8H3c0-2 3-3 3-8Zm4 11h4"/>,
};
function Icon({ name, size = 19 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill={name === "paw" ? "currentColor" : "none"} stroke={name === "paw" ? "none" : "currentColor"} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Picture({ src, alt }: { src?: string; alt: string }) {
  return <div className="picture"><Icon name="paw" size={48}/>{src && <img key={src} src={src} alt={alt} loading="lazy" onError={(event) => { event.currentTarget.hidden = true; }} />}</div>;
}

function dateLabel(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.replaceAll("-", ". ") : "날짜 미상";
}

async function resizePhoto(file: File) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 15_000_000) throw new Error("15MB 이하 JPG, PNG, WebP 사진을 선택해 주세요.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 650 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.76);
  } finally {
    bitmap.close();
  }
}

export default function Home() {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [ready, setReady] = useState(false);
  const [searchTab, setSearchTab] = useState<SearchTab>("summary");
  const [communityPost, setCommunityPost] = useState("");
  const [recommendationFilter, setRecommendationFilter] = useState("all");
  const [candidateBusy, setCandidateBusy] = useState(false);
  const [candidateError, setCandidateError] = useState("");
  const openedRoom = useRef("");
  const leavingSession = useRef(false);
  const [view, setView] = useState<View>("notices");
  const [notices, setNotices] = useState<Notice[]>([]);
  const [mode, setMode] = useState("loading");
  const [browseSpecies, setBrowseSpecies] = useState<Pet["species"] | "all">("all");
  const [breeds, setBreeds] = useState<{ code: string; name: string; species: Pet["species"] }[]>([]);
  const [breedValue, setBreedValue] = useState("");
  const [breedText, setBreedText] = useState("");
  const [accountUser, setAccountUser] = useState<CommunityUser | null>(null);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [sessionMessage, setSessionMessage] = useState("");
  const [authPanel, setAuthPanel] = useState<{ mode: "login" | "register"; version: number }>();
  const [last, setLast] = useState("");
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [days, setDays] = useState("30");
  const [filter, setFilter] = useState("all");
  const [regionFilter, setRegionFilter] = useState("");
  const [province, setProvince] = useState("");
  const [regions, setRegions] = useState<{ code: string; name: string }[]>([]);
  const [firstPage, setFirstPage] = useState<Notice[]>([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [recentOnly, setRecentOnly] = useState(false);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [visibleMatches, setVisibleMatches] = useState(12);
  const [autoSearch, setAutoSearch] = useState(false);
  const [supplemental, setSupplemental] = useState("");
  const [supplementalBusy, setSupplementalBusy] = useState(false);
  const [reportedNow, setReportedNow] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState<Pet | null>(null);
  const [accountPets, setAccountPets] = useState<AccountPet[]>([]);
  const [profileStatus, setProfileStatus] = useState<"loading" | "ready" | "guest" | "error">("loading");
  const [pickedProfile, setPickedProfile] = useState("");
  const [editError, setEditError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [detail, setDetail] = useState<Notice | null>(null);
  const [review, setReview] = useState<Review>(emptyReview);
  const [reviewError, setReviewError] = useState("");
  const [photoAnalysis, setPhotoAnalysis] = useState<{ text: string; error?: boolean } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const analysisRequest = useRef<AbortController | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const [roomKey, setRoomKey] = useState("");
  const [room, setRoom] = useState<RoomData | null>(null);
  const saveFlyerDraft = useCallback((flyerDraft: { place: string; contact: string }, reportToken: string) => {
    setRoom((current) => current?.reportToken === reportToken ? { ...current, flyerDraft } : current);
  }, []);
  const [roomPet, setRoomPet] = useState<Pet | null>(null);
  const [roomError, setRoomError] = useState("");
  const [roomBusy, setRoomBusy] = useState(false);
  const [joinFor, setJoinFor] = useState<{ name: string } | null>(null);
  const [reportFor, setReportFor] = useState<{ name: string } | null>(null);
  const pet = roomPet ?? saved?.pet ?? null;
  const species = pet?.species ?? "dog";
  const selectedBreed = breeds.find(({ code, species }) => breedValue === `${species}:${code}`);
  const feedSpecies = selectedBreed?.species ?? browseSpecies;
  const filterBreedCode = selectedBreed?.code ?? "";
  const reviews = room?.reviews ?? saved?.reviews ?? {};

  useEffect(() => {
    const initialLogout = localStorage.getItem(logoutSignal);
    const reset = () => {
      leavingSession.current = true;
      clearDeviceSearch(localStorage, sessionStorage);
      window.location.replace("/");
    };
    const onStorage = (event: StorageEvent) => { if (event.key === logoutSignal && event.newValue) reset(); };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && localStorage.getItem(logoutSignal) !== initialLogout) reset();
      else if (event.persisted) window.location.reload();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("pageshow", onPageShow); };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = localStorage.getItem(storageKey);
        if (stored) setSaved(JSON.parse(stored));
        const invited = new URLSearchParams(window.location.hash.slice(1)).get("room");
        const restoredRoom = invited || sessionStorage.getItem(roomStorage) || localStorage.getItem(roomStorage) || "";
        setRoomKey(restoredRoom);
        if (restoredRoom) setView("home");
        setReportedNow(Date.now());
      } catch { setError("이 브라우저의 저장 기록을 읽을 수 없어요."); }
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready || window.location.protocol === "file:") return;
    const controller = new AbortController();
    let active = false;
    async function load() {
      if (active) return;
      active = true;
      setLoading(true);
      try {
        const response = await fetch(`/api/rescues?species=${feedSpecies}&days=${days}&page=${page}&province=${province}&breed=${filterBreedCode}`, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (controller.signal.aborted) return;
        setNotices(data.notices);
        if (page === 1) setFirstPage(data.notices);
        setMode(data.mode);
        setTotal(data.total ?? data.notices.length);
        setMore(data.more);
        setReportedNow(Date.now());
        setLast(new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }));
        setError("");
      } catch (failure) {
        if (controller.signal.aborted) return;
        setError(failure instanceof Error ? failure.message : "공고를 불러오지 못했어요.");
      } finally {
        active = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [ready, feedSpecies, days, page, province, filterBreedCode, refresh]);

  useEffect(() => {
    if (!ready || window.location.protocol === "file:") return;
    const controller = new AbortController();
    void fetch("/api/rescues?scope=regions", { signal: controller.signal }).then(async (response) => {
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted) setRegions(data.regions);
    }).catch(() => {});
    return () => controller.abort();
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    void fetch("/api/community?scope=session", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => { if (response.ok && !controller.signal.aborted) setAccountUser((await response.json()).user); }).catch(() => {});
    void fetch("/api/rescues?scope=breeds&species=all", { signal: controller.signal })
      .then(async (response) => { if (response.ok && !controller.signal.aborted) setBreeds((await response.json()).breeds); }).catch(() => {});
    return () => controller.abort();
  }, [ready]);

  useEffect(() => {
    if (!ready || !accountUser || leavingSession.current) return;
    if (roomKey && room?.role !== "owner") return;
    const controller = new AbortController();
    async function connect() {
      try {
        const response = await fetch(roomKey ? "/api/community" : "/api/community?scope=rooms", {
          method: roomKey ? "POST" : "GET", cache: "no-store", signal: controller.signal,
          ...(roomKey ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "link-room", roomKey }) } : {}),
        });
        const data = await response.json();
        if (controller.signal.aborted || leavingSession.current) return;
        if (!response.ok) throw new Error(data.error || "계정의 수색방을 연결하지 못했어요.");
        if (!roomKey && data.rooms?.[0]?.key) {
          const key = data.rooms[0].key;
          localStorage.setItem(roomStorage, key);
          setRoomKey(key);
          setView("home");
        }
      } catch (failure) {
        if (!controller.signal.aborted && !leavingSession.current) setRoomError(failure instanceof Error ? failure.message : "수색방을 불러오지 못했어요.");
      }
    }
    void connect();
    return () => controller.abort();
  }, [ready, accountUser, roomKey, room?.role]);

  async function refreshRoom(key: string, signal?: AbortSignal) {
    if (leavingSession.current) return;
    const response = await roomRequest(key, undefined, signal, openedRoom.current === key);
    if (signal?.aborted || leavingSession.current) return;
    if (response.unchanged) { setRoomError(""); return; }
    if (response.joinFor) {
      setJoinFor(response.joinFor);
      setRoom(null);
      setRoomPet(null);
      return;
    }
    setJoinFor(null);
    if (response.reportFor) {
      setReportFor(response.reportFor);
      return;
    }
    setReportFor(null);
    if (openedRoom.current !== key) {
      openedRoom.current = key;
      if (response.room.role === "family") setSearchTab("family");
    }
    setRoom(response.room);
    setRoomPet(response.pet);
    if (response.room.role === "owner" || !localStorage.getItem(roomStorage)) localStorage.setItem(roomStorage, key);
    sessionStorage.setItem(roomStorage, key);
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setRoomError("");
  }

  useEffect(() => {
    if (!roomKey) return;
    const controller = new AbortController();
    const load = () => void refreshRoom(roomKey, controller.signal).catch((failure) => {
      if (!controller.signal.aborted) setRoomError(failure.message);
    });
    load();
    const clock = window.setInterval(load, 3_000);
    return () => { controller.abort(); window.clearInterval(clock); };
  }, [roomKey]);

  async function createSharedRoom(ai = false) {
    if (!pet || roomBusy) return;
    setRoomBusy(true);
    try {
      const result = await roomRequest("", { action: "create", pet, ai });
      localStorage.setItem(roomStorage, result.key);
      setRoomKey(result.key);
    } catch (failure) {
      setRoomError(failure instanceof Error ? failure.message : "수색방을 만들지 못했습니다.");
    } finally { setRoomBusy(false); }
  }

  const editorOpen = Boolean(editor);
  useEffect(() => {
    if (!editorOpen) return;
    const controller = new AbortController();
    void fetch("/api/community?scope=profiles", { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      if (controller.signal.aborted) return;
      if (response.status === 401) { setProfileStatus("guest"); return; }
      if (!response.ok) throw new Error("Profile retrieval");
      const data: { pets: AccountPet[] } = await response.json();
      if (!controller.signal.aborted) { setAccountPets(data.pets); setProfileStatus("ready"); }
    }).catch(() => { if (!controller.signal.aborted) setProfileStatus("error"); });
    return () => controller.abort();
  }, [editorOpen]);

  const showModal = Boolean(editor || detail || confirmDelete);
  useEffect(() => {
    if (showModal && !modal.current?.open) modal.current?.showModal();
    if (!showModal && modal.current?.open) modal.current.close();
  }, [showModal]);

  const sourceNotices = [...new Map([
    ...(room?.notices ?? []),
    ...notices,
    ...(room?.sightings ?? []).map((item) => sightingNotice(item, species)),
  ].map((item) => [item.id, item])).values()];
  const ranked = sourceNotices.filter((item) => item.species === species).map((item) => ({
    item, comparison: pet ? compare(pet, item, room?.results[item.id]?.similarity) : null,
  })).sort((a, b) => (b.comparison?.score ?? 0) - (a.comparison?.score ?? 0) || b.item.date.localeCompare(a.item.date));
  const pending = ranked.filter(({ item }) => !["다른 동물", "확인 완료"].includes(reviews[item.id]?.status ?? ""));
  const relevant = pet ? pending.filter(({ item }) =>
    afterDisappearance(item, pet) && (isActiveCare(item) || item.id.startsWith("sighting-"))) : [];
  const relevantClues = relevant.filter(({ item, comparison }) => isSearchClue(item, comparison?.score, Boolean(room?.results[item.id])));
  const currentIds = room?.searchInfo ? new Set(room.searchInfo.candidateIds) : null;
  const recommendations = relevant.filter(({ item }) => !item.id.startsWith("sighting-") && (!currentIds || currentIds.has(item.id)))
    .sort((a, b) => Number(sameBreed(pet?.breed || "", b.item.title)) - Number(sameBreed(pet?.breed || "", a.item.title)) ||
      Number(Boolean(room?.results[b.item.id])) - Number(Boolean(room?.results[a.item.id])) || (b.comparison?.score || 0) - (a.comparison?.score || 0));
  const matching = recommendations.filter(({ item }) => Boolean(room?.results[item.id]));
  const waiting = recommendations.filter(({ item }) => !room?.results[item.id]);
  const sameBreedCount = recommendations.filter(({ item }) => sameBreed(pet?.breed || "", item.title)).length;
  const excludedCandidates = ranked.filter(({ item }) => !item.id.startsWith("sighting-") && ["다른 동물", "확인 완료"].includes(reviews[item.id]?.status ?? ""));
  const visibleRecommendations = recommendationFilter === "excluded" ? excludedCandidates : recommendations.filter(({ item }) =>
    recommendationFilter === "all" || (recommendationFilter === "same" && sameBreed(pet?.breed || "", item.title)) ||
    (recommendationFilter === "analyzed" && Boolean(room?.results[item.id])) || (recommendationFilter === "waiting" && !room?.results[item.id]));
  const latestSighting = relevant.filter(({ item }) => item.id.startsWith("sighting-")).sort((a, b) => clueTime(b.item) - clueTime(a.item))[0];
  const next = latestSighting || recommendations[0];
  const activeReviews = Object.values(reviews).filter((review) => ["확인 중", "추가 사진 요청", "현장 확인 필요"].includes(review.status)).length;
  const finishedReviews = Object.values(reviews).filter((review) => ["확인 완료", "다른 동물"].includes(review.status)).length;

  const unseen = room ? relevant.filter(({ item }) => room.alerts.includes(item.id)) : pet && mode === "live" ? relevant.filter(({ item }) => !saved?.seen.includes(item.id)) : [];

  function store(value: Saved) {
    localStorage.setItem(storageKey, JSON.stringify(value));
    setSaved(value);
  }

  function edit() {
    setEditError("");
    setProfileStatus("loading");
    setPickedProfile("");
    setAccountPets([]);
    setAutoSearch(room?.ai ?? !pet);
    setEditor({ ...(pet ?? emptyPet) });
  }

  function dismiss() {
    setEditor(null);
    analysisRequest.current?.abort();
    setAnalyzing(false);
    setDetail(null);
    setConfirmDelete(false);
  }

  async function submitPet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || uploading || roomBusy) return;
    if (editor.photos.length < 2) { setEditError("사진을 2장 이상 추가해 주세요."); return; }
    if (![editor.name, editor.place, editor.features].every((value) => value.trim())) {
      setEditError("이름, 실종 지역, 특징을 입력해 주세요.");
      return;
    }
    setRoomBusy(true);
    try {
      if (roomKey && room) {
        await roomRequest(roomKey, { action: "edit", pet: editor, ai: autoSearch });
        await refreshRoom(roomKey);
      }
      if (!room) {
        const created = await roomRequest("", { action: "create", pet: editor, ai: autoSearch });
        localStorage.setItem(roomStorage, created.key);
        setRoomKey(created.key);
        await refreshRoom(created.key);
      }
      const sameCase = saved?.pet?.species === editor.species;
      store({ pet: editor, reviews: sameCase ? reviews : {}, seen: sameCase ? saved.seen : [], recorded: sameCase ? saved.recorded : {} });
      dismiss();
      setView("home");
    } catch (failure) { setEditError(failure instanceof Error ? failure.message : "등록 정보를 저장하지 못했어요."); }
    finally { setRoomBusy(false); }
  }

  function openNotice(item: Notice) {
    setReview(reviews[item.id] ?? { ...emptyReview, by: room?.me.name ?? "" });
    setReviewError("");
    setPhotoAnalysis(null);
    setSupplemental("");
    setDetail(item);
  }

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    if (!pet) return;
    try {
      if (room) {
        await roomRequest(roomKey, { action: "review", id: detail.id, review });
        await refreshRoom(roomKey);
        dismiss();
        return;
      }
      if (!saved?.pet) return;
      store({ pet, reviews: { ...reviews, [detail.id]: review }, seen: [...new Set([...saved.seen, detail.id])], recorded: { ...saved.recorded, [detail.id]: { ...detail, photo: "" } } });
      dismiss();
    } catch { setReviewError("확인 기록을 저장할 수 없어요."); }
  }

  async function analyzePhotos() {
    if (!detail || !pet || analyzing) return;
    const controller = new AbortController();
    analysisRequest.current = controller;
    setAnalyzing(true);
    setPhotoAnalysis(null);
    try {
      if (room) {
        const data = await roomRequest(roomKey, { action: "analyze", id: detail.id, photo: supplemental || detail.photo }, controller.signal);
        if (!controller.signal.aborted) {
          setPhotoAnalysis({ text: data.text });
          await refreshRoom(roomKey, controller.signal);
        }
        return;
      }
      if (process.env.NODE_ENV === "production") throw new Error("공동 수색방을 연 뒤 사진 비교를 요청해 주세요.");
      const response = await fetch("/api/compare-photos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ photos: pet.photos, noticePhoto: supplemental || detail.photo }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (!controller.signal.aborted) setPhotoAnalysis({ text: data.text });
    } catch (failure) {
      if (!controller.signal.aborted) setPhotoAnalysis({ text: failure instanceof Error ? failure.message : "사진 비교에 실패했어요.", error: true });
    } finally {
      if (!controller.signal.aborted) setAnalyzing(false);
    }
  }

  async function excludeAnimal() {
    if (!detail || !pet) return;
    const excluded: Review = { ...review, status: "다른 동물" };
    try {
      if (room) {
        await roomRequest(roomKey, { action: "review", id: detail.id, review: excluded });
        await refreshRoom(roomKey);
      } else if (saved) {
        store({ ...saved, reviews: { ...reviews, [detail.id]: excluded }, recorded: { ...saved.recorded, [detail.id]: detail } });
      }
      dismiss();
    } catch { setReviewError("제외 상태를 저장하지 못했어요. 다시 시도해 주세요."); }
  }

  function changeView(value: View) {
    setView(value);
    setAlerts(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function changeSearchTab(value: SearchTab) {
    setSearchTab(value);
    changeView("home");
  }

  async function refreshCandidates() {
    if (!room) { await createSharedRoom(); return; }
    setCandidateBusy(true); setCandidateError("");
    try {
      await roomRequest(roomKey, { action: "refresh-candidates" });
      await refreshRoom(roomKey);
    } catch (failure) { setCandidateError(failure instanceof Error ? failure.message : "대상 공고를 조회하지 못했습니다."); }
    finally { setCandidateBusy(false); }
  }

  function openCommunityPost(id: string) {
    setCommunityPost(id);
    changeView("community");
  }

  function openAuth(mode: "login" | "register") {
    setAuthPanel((previous) => ({ mode, version: (previous?.version ?? 0) + 1 }));
    changeView("community");
  }

  async function signedOut() {
    leavingSession.current = true;
    analysisRequest.current?.abort();
    clearDeviceSearch(localStorage, sessionStorage);
    localStorage.setItem(logoutSignal, crypto.randomUUID());
    setAccountUser(null);
    setSaved(null);
    setRoom(null);
    setRoomPet(null);
    setRoomKey("");
    setReportFor(null);
    setJoinFor(null);
    dismiss();
    setAuthPanel(undefined);
    changeView("notices");
    await Promise.race([disconnectDeviceNotifications().catch(() => {}), new Promise((resolve) => window.setTimeout(resolve, 1500))]);
    window.location.replace("/");
  }

  async function logout() {
    if (logoutBusy) return;
    setLogoutBusy(true); setSessionMessage("");
    try {
      const response = await fetch("/api/community", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) });
      if (!response.ok) throw new Error("로그아웃하지 못했어요. 다시 시도해 주세요.");
      await signedOut();
    } catch (failure) { setSessionMessage(failure instanceof Error ? failure.message : "로그아웃하지 못했어요."); }
    finally { setLogoutBusy(false); }
  }

  const navItems: { value: View; title: string; icon: IconName }[] = [
    { value: "notices", title: "보호 공고", icon: "search" },
    { value: "home", title: "우리집 아기 찾기", icon: "home" },
    { value: "community", title: "커뮤니티", icon: "paw" },
  ];
  const selectedProvince = regions.find(({ code }) => code === province)?.name ?? "";
  const breedName = (name: string) => name.trim().replace(/[\s·_-]/g, "").toLowerCase();
  const filterNotice = (item: Notice) =>
    (feedSpecies === "all" || item.species === feedSpecies) &&
    (!selectedBreed || item.breedCode === selectedBreed.code || breedName(item.title) === breedName(selectedBreed.name)) &&
    (!breedText.trim() || breedName(item.title).includes(breedName(breedText))) &&
    matchesShelterRegion(item.shelterRegion || (!province ? item.region : ""), selectedProvince, regionFilter) &&
    (filter === "all" || (filter === "ended" ? ended(item) : !ended(item)));
  const filtered = notices.filter(filterNotice).sort((a, b) => (b.postedAt || b.noticeStart || b.date).localeCompare(a.postedAt || a.noticeStart || a.date));
  const latest = firstPage.filter(filterNotice).filter((item) => {
    const time = Date.parse(item.postedAt || item.firstSeen || "");
    return time <= reportedNow && time >= reportedNow - 3_600_000;
  }).sort((a, b) => (b.postedAt || b.firstSeen || "").localeCompare(a.postedAt || a.firstSeen || ""));
  const feedRows = recentOnly ? latest : filtered;
  const groups = includeDuplicates ? feedRows.map((item) => ({ item, duplicates: [] as Notice[] })) : groupNoticePhotos(feedRows);
  const comparison = detail && pet ? compare(pet, detail, room?.results[detail.id]?.similarity) : null;
  const sighting = detail && room?.sightings.find((item) => item.id === detail.id);
  const timelineItems = [...new Map([
    ...Object.entries(saved?.recorded ?? {}),
    ...ranked.filter(({ item, comparison }) => reviews[item.id] ||
      (pet && afterDisappearance(item, pet) && isSearchClue(item, comparison?.score, Boolean(room?.results[item.id]))))
      .map(({ item }) => [item.id, item] as const),
  ]).values()].sort((a, b) => clueTime(b) - clueTime(a));

  if (joinFor) return <FamilyEntrance name={joinFor.name} roomKey={roomKey} entered={() => refreshRoom(roomKey)}/>;
  if (reportFor) return <ReportForm name={reportFor.name} roomKey={roomKey} resizePhoto={resizePhoto}/>;

  return (
    <div className="rescue-app">
      <aside className="sidebar">
        <button className="brand-lockup" onClick={() => changeView("home")}><span className="brand-icon"><Icon name="paw" size={23}/></span><span>다시만나</span></button>
        <nav aria-label="수색 메뉴">
          {navItems.map(({ value, title, icon }) => <button key={value} className={(view === value || (view === "timeline" && value === "home")) ? "selected" : ""} aria-current={view === value ? "page" : undefined} onClick={() => changeView(value)}><Icon name={icon}/><span>{title}</span></button>)}
        </nav>
        <div className="side-footer"><span className="signal"/> {mode === "live" ? "공공데이터 연동" : "공공데이터 조회 대기"}<small>{last ? `최근 조회 ${last}` : "실종 반려동물 수색 지원"}</small></div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <span>{navItems.find((item) => item.value === view)?.title ?? (view === "account" ? "내 정보" : "수색 기록")}</span>
          <div className="top-actions">
            <button className="icon-button bell-button" aria-label={`알림 ${unseen.length}건`} aria-expanded={alerts} onClick={() => setAlerts(!alerts)}><Icon name="bell"/>{unseen.length > 0 && <i/>}</button>
            {accountUser ? <button className="secondary" onClick={() => changeView("account")}>내 정보</button> :
              <><button className="secondary" onClick={() => openAuth("login")}>로그인</button><button className="secondary" onClick={() => openAuth("register")}>회원가입</button></>}
            {(accountUser || pet || roomKey) && <button className="secondary" disabled={logoutBusy} onClick={() => void logout()}>{logoutBusy ? "로그아웃 중" : "로그아웃"}</button>}
            {room?.role !== "family" && <button className="primary" onClick={edit}><Icon name={pet ? "edit" : "plus"} size={16}/>{pet ? "실종 정보 수정" : "실종 등록"}</button>}
            {alerts && <div className="alert-panel"><h3>새 후보 알림</h3>{unseen.length ? <><ul>{unseen.map(({ item }) => <li key={item.id}><button onClick={() => { setAlerts(false); openNotice(item); }}>{item.region} · {item.title}</button></li>)}</ul><button className="secondary" onClick={async () => {
              try {
                if (room) { await roomRequest(roomKey, { action: "seen", ids: unseen.map(({ item }) => item.id) }); await refreshRoom(roomKey); }
                else if (saved) store({ ...saved, seen: [...new Set([...saved.seen, ...unseen.map(({ item }) => item.id)])] }); }
              catch { setError("알림 확인 상태를 저장할 수 없어요."); }
            }}>모두 읽음</button></> : <p>새로 확인할 후보가 없어요.</p>}</div>}
          </div>
        </header>

        <main className="dashboard">
          {sessionMessage && <p className="session-message" role="status">{sessionMessage}</p>}
          {view === "home" && <>
            <div className="page-heading search-heading"><div><p className="kicker"><Icon name="paw" size={17}/> 함께 찾는 소중한 가족</p><h1>{pet ? `${pet.name} 찾기` : "우리집 아기 찾기"}</h1><p>혼자 다 확인하지 않아도 괜찮아요. 작은 단서부터 가족과 함께 살펴봐요.</p></div></div>
            <SearchTabs value={searchTab} onChange={changeSearchTab}/>
          </>}
          <div id="search-tab-panel" role={view === "home" ? "tabpanel" : undefined} aria-labelledby={view === "home" ? `search-tab-${searchTab}` : undefined}>
          {view === "home" && searchTab === "summary" && <>
            {!pet && room?.role !== "family" && <section className="register-banner"><div><h2>실종 반려동물을 등록해 주세요</h2><p>사진과 실종 정보를 기반으로 보호 공고를 비교할 수 있어요.</p></div><button className="primary" onClick={edit}><Icon name="plus" size={21}/>실종 정보 등록</button></section>}
            {pet && <section className="search-progress" aria-label="수색 진척 상황">
              <button onClick={() => changeSearchTab("recommendations")}><strong>{matching.length}</strong><span>AI 사진 분석 완료</span><small>대기 {waiting.length}건</small></button>
              <button onClick={() => changeSearchTab("family")}><strong>{activeReviews}</strong><span>가족이 확인 중</span><small>확인 완료·제외 {finishedReviews}건</small></button>
              <button onClick={() => changeSearchTab("sightings")}><strong>{room?.sightings.length || 0}</strong><span>우리 아이 목격 제보</span><small>커뮤니티 제보 함께 보기</small></button>
            </section>}
            {pet && <section className="overview summary-overview" aria-label="수색 현황">
              <article className="pet-card">
                <Picture src={pet.photos[0]} alt={`${pet.name}의 등록 사진`}/>
                <div className="pet-info"><span className="tag">{"실종 등록"}</span><h2>{pet.name}</h2><p>{[pet.breed || (pet.species === "dog" ? "개" : "고양이"), pet.sex, pet.color].filter(Boolean).join(" · ")}</p><div><Icon name="pin" size={16}/>{pet.place}</div><div><Icon name="time" size={16}/>{dateLabel(pet.date)}{pet.time ? ` ${pet.time.slice(0, 5)}` : ""} 실종</div></div>
              </article>
              <article className="next-card"><div className="next-label"><span className="next-icon"><Icon name="pin" size={19}/></span> 다음 확인</div>
                <h2>{next ? next.item.region || next.item.shelter || next.item.title : "확인할 우선 후보가 없어요"}</h2>
                <p>{(next?.item.id.startsWith("sighting-") ? "목격 시각과 이동 방향을 먼저 확인하세요." : next?.comparison?.question) ?? ("전체 공고를 열어 검색 범위를 넓혀 보세요.")}</p>
                <button onClick={() => next ? openNotice(next.item) : changeView("notices")}>{next ? "우선 후보 확인" : "보호 공고 보기"}<Icon name="arrow" size={17}/></button>
              </article>
            </section>}
            {room && <div className="summary-status"><p>{room.lastSync ? `최근 자동 수색 ${new Date(room.lastSync).toLocaleString("ko-KR")}` : "첫 자동 수색을 진행하고 있어요."}</p><button className="secondary" onClick={() => changeView("timeline")}>지도·시간순 확인 기록</button></div>}
          </>}
          {view !== "home" && <div className="page-heading"><div><h1>{view === "notices" ? "보호 공고" : view === "community" ? "커뮤니티" : view === "account" ? "내 정보" : "수색 기록"}</h1><p>{view === "notices" ? "국가동물보호정보시스템의 구조·보호 공고를 확인하세요." : view === "community" ? "견주들이 모여 일상과 경험을 나누고 서로 이야기를 건네는 공간이에요." : view === "account" ? "계정 정보와 내 반려동물을 관리하세요." : "후보별 연락, 사진 요청, 확인 결과를 시간순으로 보는 공간입니다."}</p></div></div>}

          {roomError && view === "home" && <p className="error-banner" role="status">{roomError}</p>}
          {error && view === "notices" && <p className="error-banner" role="status">{error}</p>}
          {view === "notices" && <section className="candidates" aria-label="보호 공고 목록">
            <div className="recent-section">
              <div className="section-head"><div><h2>최근 1시간 <span>{latest.length}</span></h2><p>게시 시각이 없으면 계속 조회하는 동안 새로 발견한 시각을 표시합니다. 1분마다 새 공고를 확인해요.</p></div>
              <button className={recentOnly ? "primary" : "secondary"} aria-pressed={recentOnly} onClick={() => { setRecentOnly(!recentOnly); setPage(1); }}>{recentOnly ? "전체 공고 보기" : "최근 1시간만 보기"}</button></div>
            </div>
            <div className="section-head"><div><h2>{recentOnly ? "최근 1시간 공고" : "공고 목록"} <span>{groups.length}</span></h2><p>{last && `최근 조회 ${last} · `}{page}쪽{total > 0 && ` · API 조회 대상 ${total.toLocaleString()}건`}</p></div><button className="secondary" disabled={loading} onClick={() => setRefresh(refresh + 1)}>새로고침</button></div>
            <div className="filters">
              {regions.length > 0 && <label>시·도 <select value={province} onChange={(event) => { setProvince(event.target.value); setPage(1); setFirstPage([]); }}><option value="">전국</option>{regions.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}</select></label>}
              <label>보호 지역 <input value={regionFilter} onChange={(event) => setRegionFilter(event.target.value)} placeholder="예 · 경기 부천시" /></label>
              <label>구조 기간 <select value={days} onChange={(event) => { setDays(event.target.value); setPage(1); }}><option value="7">최근 7일</option><option value="30">최근 30일</option><option value="90">최근 90일</option></select></label>
              <label>공고 상태 <select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">전체</option><option value="open">진행 중</option><option value="ended">종료</option></select></label>
              <label>축종 <select value={browseSpecies} onChange={(event) => { setBrowseSpecies(event.target.value as Pet["species"] | "all"); setBreedValue(""); setBreedText(""); setPage(1); }}><option value="all">전체</option><option value="dog">강아지</option><option value="cat">고양이</option></select></label>
              <label>품종 {breeds.some((item) => browseSpecies === "all" || item.species === browseSpecies) ?
                <select value={breedValue} onChange={(event) => { setBreedValue(event.target.value); setPage(1); setFirstPage([]); }}>
                  <option value="">전체 품종</option>
                  {(["dog", "cat"] as const).filter((item) => browseSpecies === "all" || item === browseSpecies).map((species) =>
                    <optgroup key={species} label={species === "dog" ? "강아지" : "고양이"}>
                      {breeds.filter((item) => item.species === species).sort((a, b) => a.name.localeCompare(b.name, "ko")).map(({ code, name }) =>
                        <option key={code} value={`${species}:${code}`}>{name}</option>)}
                    </optgroup>)}
                </select> : <input value={breedText} onChange={(event) => setBreedText(event.target.value)} placeholder="말티즈, 푸들 등" />}</label>
              <label><input type="checkbox" checked={includeDuplicates} onChange={(event) => setIncludeDuplicates(event.target.checked)}/> 같은 사진의 공고 펼치기</label>
            </div>
            {groups.length ? <div className="candidate-grid">{groups.map(({ item, duplicates }) => <article className="notice-card" key={item.id}>
              <div className="notice-photo"><Picture src={item.photo} alt={`${item.title} 공고 사진`}/><span className="tag">{item.state || (ended(item) ? "종료" : "상태 미상")}</span></div>
              <div className="notice-body"><h3>{item.title}</h3><p className="notice-meta"><Icon name="pin" size={15}/>{item.shelterRegion || item.region || "지역 미상"}</p>
              <p className="notice-meta">{item.postedAt ? `게시 ${new Date(item.postedAt).toLocaleString("ko-KR")}` : item.noticeStart ? `공고 시작 ${dateLabel(item.noticeStart)}` : `구조 ${dateLabel(item.date)}`}</p>
              {recentOnly && !item.postedAt && item.firstSeen && <p className="match-line">앱에서 발견 {new Date(item.firstSeen).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}</p>}
              <p className="match-line">{item.shelter || "보호소 정보 확인 필요"}{duplicates.length > 0 && ` · 같은 사진 ${duplicates.length + 1}건`}</p>
              <button className="notice-link" onClick={() => openNotice(item)}>공고 상세 <Icon name="arrow" size={16}/></button></div>
            </article>)}</div> : <div className="empty" role="status">{loading ? "공고를 조회하고 있어요." : recentOnly ? "최근 1시간에 확인된 새 공고가 없어요." : "이 페이지에 조건에 맞는 공고가 없어요."}</div>}
            {!recentOnly && <div className="room-actions"><button className="secondary" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>이전 공고</button><button className="secondary" disabled={!more || loading} onClick={() => setPage(page + 1)}>다음 공고</button></div>}
          </section>}
          {view === "community" && <Community key={`${authPanel?.version ?? 0}:${communityPost}`} initialAuth={authPanel?.mode} initialPost={communityPost || undefined} onSession={setAccountUser} onLogout={logout} resizePhoto={resizePhoto} roomKey={room?.role === "owner" ? roomKey : ""} reportToken={room?.role === "owner" ? room.reportToken : undefined} flyerDraft={room?.flyerDraft} onFlyerSaved={saveFlyerDraft} pet={pet} onRegisterMissing={edit}/>}
          {view === "account" && <AccountSettings resizePhoto={resizePhoto} onSession={setAccountUser} onLogout={logout}/>}
          {view === "home" && searchTab === "recommendations" && <section id="ai-candidates" className="candidates" aria-label="AI로 찾는 닮은 아이 공고">
            <div className="section-head"><div><h2>AI로 찾는 닮은 아이 공고 <span>{recommendations.length}</span></h2><p>{pet ? `${pet.breed || "등록 정보"}와 실종 날짜로 후보를 모으고, AI 사진 비교로 닮은 정도와 주요 특징을 확인해요. 아직 사진을 비교하지 않은 공고는 ‘분석 대기’로 표시됩니다.` : "실종 정보와 사진을 등록하면 AI 사진 비교로 닮은 아이를 찾을 수 있어요."}</p></div>
              {pet && <button className="secondary" disabled={candidateBusy || roomBusy} onClick={() => void refreshCandidates()}>{candidateBusy ? "대상 공고 조회 중" : room ? "대상 공고 새로 찾기" : "맞춤 수색방 열기"}</button>}
            </div>
            {pet && <>
              <p className="recommendation-status">사진 분석 완료 {matching.length}건 · 분석 대기 {waiting.length}건 · 같은 품종 {sameBreedCount}건</p>
              {room?.searchInfo && <p className="notice-meta">{room.searchInfo.breedTotal > 0 && `${room.searchInfo.breed} 공고 ${room.searchInfo.breedRetrieved}/${room.searchInfo.breedTotal}건 조회 · `}대상 조회 {new Date(room.searchInfo.checkedAt).toLocaleString("ko-KR")}</p>}
              {room?.searchInfo?.warning && <p role="status">{room.searchInfo.warning}</p>}
              {candidateError && <p role="alert">{candidateError}</p>}
              <div className="recommendation-filters" aria-label="닮은 아이 공고 보기">{[["all", "살펴볼 아이"], ["same", "같은 품종"], ["analyzed", "사진 분석 완료"], ["waiting", "분석 대기"], ["excluded", `확인·제외 기록 ${excludedCandidates.length}`]].map(([value, label]) => <button key={value} className={recommendationFilter === value ? "primary" : "secondary"} aria-pressed={recommendationFilter === value} onClick={() => {setRecommendationFilter(value);setVisibleMatches(12);}}>{label}</button>)}</div>
              <p className="notice-meta">‘우리 아이 아님’으로 표시한 공고는 가족 모두의 기본 목록에서 숨겨집니다. 확인·제외 기록에서 상세를 열고 ‘확인 전’으로 바꾸면 다시 나타나요.</p>
              {!room?.ai && room?.role !== "family" && <div className="ai-enable"><p>자동 사진 비교를 켜면 등록 사진과 후보 사진을 OpenAI에 보내 비교합니다.</p><button className="primary" disabled={roomBusy} onClick={async () => {
                if (!room) { await createSharedRoom(true); return; }
                setRoomBusy(true);
                try { await roomRequest(roomKey, { action: "edit", pet, ai: true }); await refreshRoom(roomKey); }
                catch (failure) { setRoomError(failure instanceof Error ? failure.message : "자동 비교를 시작하지 못했어요."); }
                finally { setRoomBusy(false); }
              }}>AI 자동 비교 시작</button></div>}
              {waiting.length > 0 && <p className="notice-meta">분석 대기는 품종·특징으로 찾은 후보이며 아직 사진을 AI로 비교하지 않았습니다. 상세에서 직접 사진 비교를 요청할 수 있어요.</p>}
              {visibleRecommendations.length ? <div className="candidate-grid ai-candidate-grid">{visibleRecommendations.slice(0, visibleMatches).map(({ item, comparison }) => <article className="notice-card" key={item.id}>
                <div className="notice-photo"><Picture src={item.photo} alt={`${item.title} 후보 사진`}/><span className="tag">{recommendationFilter === "excluded" ? reviews[item.id]?.status === "다른 동물" ? "우리 아이 아님 · 제외됨" : "확인 완료" : room?.results[item.id] ? `AI 비교 완료 · ${scorePercent(comparison!.score)}점` : "사진 분석 대기"}</span></div>
                <div className="notice-body"><h3>{item.title}</h3><p className="notice-meta">{item.shelterRegion || item.region} · {dateLabel(item.noticeStart || item.date)}</p>
                  {room?.results[item.id] ? <FeatureKeywords result={room.results[item.id]}/> : <div className="pending-features">{[item.color, item.sex, sameBreed(pet.breed, item.title) ? "등록 품종과 일치" : "품종 차이 확인 필요"].filter(Boolean).map((text) => <span key={text}>{text}</span>)}</div>}
                  <button className="notice-link" onClick={() => openNotice(item)}>{room?.results[item.id] ? "분석 근거·보호소 문의" : "공고 확인·사진 비교"}<Icon name="arrow" size={16}/></button>
                </div></article>)}</div> : <div className="empty">{candidateBusy || (room?.ai && !room.searchInfo) ? "맞춤 공고를 수집하고 있어요." : "선택한 조건의 후보가 없습니다. 대상 공고를 새로 찾거나 전체 보호 공고에서 확인해 주세요."}</div>}
              {visibleRecommendations.length > visibleMatches && <button className="secondary" onClick={() => setVisibleMatches(visibleMatches + 12)}>후보 더 보기</button>}
            </>}
          </section>}
          {view === "home" && searchTab === "sightings" && <SearchSightings pet={pet} room={room} roomKey={roomKey} update={() => refreshRoom(roomKey)} openNotice={openNotice} openPost={openCommunityPost}/>}
          {view === "home" && searchTab === "family" && room && <RoomCollaboration room={room} roomKey={roomKey} notices={sourceNotices} candidates={relevant.map(({ item }) => item)} update={() => refreshRoom(roomKey)} openNotice={openNotice}/>}
          {view === "home" && searchTab === "summary" && pet && room?.reportToken && <SearchFlyer key={pet.photos[0] + pet.name + pet.date} pet={pet} reportToken={room.reportToken} roomKey={room.role === "owner" ? roomKey : undefined} draft={room.flyerDraft} onDraftSaved={saveFlyerDraft}/>}
          {view === "home" && searchTab === "family" && room && <RoomLinks room={room} roomKey={roomKey} update={() => refreshRoom(roomKey)} toggleAI={async () => {
            if (!pet) return;
            await roomRequest(roomKey, { action: "edit", pet, ai: !room.ai });
            await refreshRoom(roomKey);
          }}/>}
          {view === "home" && searchTab === "family" && pet && !room && <section className="room-panel"><h2>가족과 함께 찾기</h2><p>수색방을 열면 가족이 함께 공고를 확인하고, 누구에게 연락했는지 기록할 수 있어요. 목격 제보용 링크도 만들 수 있어요.</p><button className="primary" disabled={roomBusy} onClick={() => void createSharedRoom()}>공동 수색방 열기</button></section>}
          {view === "timeline" && <section className="candidates" aria-label="시간순 수색 기록">
            <button className="secondary" onClick={() => changeSearchTab("summary")}>← 수색 요약</button>
            {pet && <SearchMap sightings={(room?.sightings ?? []).filter((item) => relevantClues.some(({ item: clue }) => clue.id === item.id))} candidates={relevantClues.filter(({ item }) => !item.id.startsWith("sighting-")).slice(0, 7).map(({ item }) => item)}
              reviews={reviews} onOpen={(id) => {
                const item = sourceNotices.find((notice) => notice.id === id);
                if (item) openNotice(item);
              }}/>}
            <div className="section-head"><div><h2>시간순 확인 기록</h2><p>유사도가 높은 후보, 이 아이에 대한 목격 제보, 내가 남긴 연락과 확인 결과를 볼 수 있어요.</p></div></div>
            {pet ? <ol className="timeline">{timelineItems.map((item) => <li key={item.id}><time>{dateLabel(item.date)}</time><div><h3>{item.region || item.title}</h3><p>{item.shelter || item.place} · {reviews[item.id]?.status ?? "확인 전"}{ended(item) ? " · 보호 종료" : ""}</p>{reviews[item.id]?.by && <p>담당 {reviews[item.id].by}</p>}{reviews[item.id]?.note && <p>{reviews[item.id].note}</p>}<button className="notice-link" onClick={() => openNotice(item)}>공고 보기 <Icon name="arrow" size={15}/></button></div></li>)}<li><time>{dateLabel(pet.date)}</time><div><h3>{pet.name} 실종</h3><p>{pet.place}</p></div></li></ol> : <div className="empty">실종 정보를 등록하면 수색 기록을 볼 수 있어요.</div>}
          </section>}
          </div>
          <footer className="dashboard-footer">{view === "community" ? "우리 아이와 함께하는 일상, 이웃 견주들과 나눠요." : "후보는 확인 우선순위입니다. 동일 개체 여부는 보호소나 제보자에게 직접 확인해 주세요."}</footer>
        </main>
      </div>

      <dialog ref={modal} onCancel={(event) => { event.preventDefault(); dismiss(); }} aria-labelledby="dialog-title">
        {showModal && <button className="close" aria-label="닫기" onClick={dismiss}>×</button>}
        {editor && <form className="dialog-content" onSubmit={submitPet}>
          <h2 id="dialog-title">{!pet ? "실종 반려동물 등록" : "실종 정보 수정"}</h2>
          <p>저장해 둔 반려동물을 선택하면 사진과 특징을 채워드려요. 실종 날짜와 장소만 추가하면 됩니다.</p>
          <div className="profile-import">
            {profileStatus === "loading" && <p role="status">저장된 반려동물을 확인하고 있어요.</p>}
            {profileStatus === "ready" && accountPets.length > 0 && <label>내 반려동물 불러오기<select value={pickedProfile} disabled={uploading || roomBusy} onChange={(event) => {
              const id = event.target.value;
              setPickedProfile(id);
              const profile = accountPets.find((item) => item.id === id);
              if (profile) {
                const { name, species, breed, sex, color, features, photos } = profile;
                setEditor((current) => current ? { ...current, name, species, breed, sex, color, features, photos } : null);
                setEditError("");
              }
            }}><option value="">반려동물 선택</option>{accountPets.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} · 사진 {profile.photos.length}장</option>)}</select></label>}
            {profileStatus === "guest" && <div><p>계정에 저장한 사진과 특징은 로그인한 뒤 불러올 수 있어요.</p><button type="button" className="secondary" onClick={() => { dismiss(); changeView("community"); }}>커뮤니티에서 로그인 또는 가입</button></div>}
            {profileStatus === "ready" && !accountPets.length && <div><p>계정에 저장된 반려동물이 없어요.</p><button type="button" className="secondary" onClick={() => { dismiss(); changeView("community"); }}>커뮤니티에서 반려동물 등록</button></div>}
            {profileStatus === "error" && <p role="status">저장된 반려동물을 불러오지 못했어요. 직접 입력을 계속할 수 있어요.</p>}
          </div>
          <label className="upload">사진 추가 · {editor.photos.length}/5<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploading || editor.photos.length >= 5} onChange={async (event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (!files.length) return;
            if (files.length + editor.photos.length > 5) { setEditError("사진은 최대 5장까지 추가할 수 있어요."); return; }
            setEditError("");
            setUploading(true);
            try {
              const photos = await Promise.all(files.map(resizePhoto));
              setEditor((current) => current ? { ...current, photos: [...current.photos, ...photos] } : null);
            } catch (failure) { if (modal.current?.open) setEditError(failure instanceof Error ? failure.message : "사진을 열 수 없어요."); }
            finally { setUploading(false); }
          }}/><small>정면과 측면 사진을 2~5장 추가해 주세요.</small></label>
          <div className="thumbs">{editor.photos.map((src, index) => <div key={index}><Picture src={src} alt={`등록 사진 ${index + 1}`}/><button type="button" aria-label={`사진 ${index + 1} 삭제`} onClick={() => setEditor({ ...editor, photos: editor.photos.filter((_, i) => i !== index) })}>×</button></div>)}</div>
          <div className="form-grid">
            <label>이름<input required maxLength={35} value={editor.name} onChange={(event) => setEditor({ ...editor, name: event.target.value })}/></label>
            <label>축종<select value={editor.species} onChange={(event) => setEditor({ ...editor, species: event.target.value as Pet["species"] })}><option value="dog">개</option><option value="cat">고양이</option></select></label>
            <label>품종<input maxLength={50} value={editor.breed} onChange={(event) => setEditor({ ...editor, breed: event.target.value })}/></label>
            <label>성별<select value={editor.sex} onChange={(event) => setEditor({ ...editor, sex: event.target.value })}><option>미상</option><option>수컷</option><option>암컷</option></select></label>
            <label>털색<input maxLength={60} value={editor.color} onChange={(event) => setEditor({ ...editor, color: event.target.value })}/></label>
            <label>실종 날짜<input required type="date" value={editor.date} onChange={(event) => setEditor({ ...editor, date: event.target.value })}/></label>
          </div>
          <label>실종 시각 (선택)<input type="time" value={editor.time ?? ""} onChange={(event) => setEditor({ ...editor, time: event.target.value })}/></label>
          <label>실종 지역<input required maxLength={80} placeholder="예시 · 서울 강서구" value={editor.place} onChange={(event) => setEditor({ ...editor, place: event.target.value })}/></label>
          <label>특징<textarea required maxLength={400} placeholder="예시 · 접힌 왼쪽 귀, 가슴 흰색 무늬" value={editor.features} onChange={(event) => setEditor({ ...editor, features: event.target.value })}/></label>
          <label className="auto-option"><span><input type="checkbox" checked={autoSearch} onChange={(event) => setAutoSearch(event.target.checked)}/> 등록하면 AI가 자동으로 후보 찾기</span><small>저장하면 앱이 등록 사진을 OpenAI에 보내 구조 공고 사진과 자동으로 비교합니다. 체크를 해제하면 사진을 보내지 않습니다.</small></label>
          {editError && <p className="error-banner" role="alert">{editError}</p>}
          <div className="dialog-actions">{pet && <button className="danger" type="button" onClick={() => { setEditor(null); setEditError(""); setConfirmDelete(true); }}>실종 정보 삭제</button>}<button className="primary" disabled={uploading || roomBusy}>{uploading ? "사진 처리 중" : roomBusy ? "저장 중" : autoSearch ? "저장하고 자동 수색 시작" : "실종 정보 저장"}</button></div>
        </form>}
        {confirmDelete && <div className="dialog-content"><h2 id="dialog-title">실종 정보를 삭제할까요?</h2><p>{room ? "수색방, 공유 링크, 서버에 저장된 사진과 확인 기록이 삭제됩니다." : "이 브라우저에 저장된 사진과 확인 기록도 삭제됩니다."}</p>{editError && <p role="alert">{editError}</p>}<div className="dialog-actions"><button className="secondary" onClick={dismiss}>취소</button><button className="primary" onClick={async () => {
          try {
            if (room) {
              await roomRequest(roomKey, { action: "delete" });
              localStorage.removeItem(roomStorage);
              sessionStorage.removeItem(roomStorage);
              setRoom(null);
              setRoomPet(null);
              setRoomKey("");
            }
            store({ pet: null, reviews: {}, seen: [] }); dismiss(); setView("home"); }
          catch { setEditError("저장된 정보를 삭제할 수 없어요."); }
        }}>삭제</button></div></div>}
        {detail && <div className="dialog-content">
          <p className="kicker">{sighting ? "시민 목격 제보" : "공공 구조 공고"} · {detail.id}</p>
          <h2 id="dialog-title">{detail.title}</h2>
          <p>{[detail.region, detail.place, dateLabel(detail.date)].filter(Boolean).join(" · ")}</p>
          <div className="compare-photos">{pet?.photos.map((src, index) => <figure key={index}><Picture src={src} alt={`${pet.name} 등록 사진 ${index + 1}`}/><figcaption>등록 사진 {index + 1}</figcaption></figure>)}<figure><Picture src={detail.photo} alt={sighting ? "목격 제보 사진" : "공고 사진"}/><figcaption>{sighting ? "목격 제보 사진" : "보호소 공고 사진"}</figcaption></figure></div>
          <h3>{sighting ? "목격 정보" : "공고 특징"}</h3><p>{detail.features || "공고에 기록된 특징이 없어요."}</p>
          {sighting && <p>목격 시각 {sighting.time.slice(0, 5)}{sighting.direction ? ` · 이동 방향 ${sighting.direction}` : ""}</p>}
          {sighting && <SightingContact sighting={sighting}/>}
          {pet && !sighting && <div className="exclude-animal"><button type="button" className="secondary" onClick={() => void excludeAnimal()}>우리 아이가 아니에요 · 목록에서 제외</button><p>가족의 목록에서도 함께 숨겨져요. 기록은 남아 있어 나중에 되돌릴 수 있습니다.</p></div>}
          {detail && room?.results[detail.id] && <div className="question"><h3>자동 사진 비교 · 유사도 {comparison ? scorePercent(comparison.score) : "—"}%</h3><FeatureKeywords result={room.results[detail.id]}/><details><summary>전체 분석 근거</summary><p>{room.results[detail.id].evidence}</p></details></div>}
          {comparison && <div className="evidence">{[["일치하는 기록", comparison.matches], ["다른 기록", comparison.differences], ["확인할 특징", comparison.unknown]].map(([title, items]) => <div key={String(title)}><strong>{title}</strong><p>{Array.isArray(items) && items.length ? items.join(", ") : "기록 없음"}</p></div>)}</div>}
          {comparison && <div className="question"><h3>다음 확인</h3><p>{sighting ? "목격 시각과 이동 방향을 참고해 추가 목격이 있었는지 확인하세요." : comparison.question}</p></div>}
          {pet && !sighting ? <NoticeInquiry notice={detail} pet={pet} unknown={comparison?.unknown ?? []} onRecord={(draft) => setReview({ ...review, status: "추가 사진 요청", note: review.note || draft })}/> :
            <p>{detail.shelter} {detail.phone && <a href={`tel:${detail.phone.replace(/[^0-9+]/g, "")}`}>{detail.phone}</a>}</p>}
          {!sighting && <p><a href="https://www.animal.go.kr/front/awtis/public/publicList.do" target="_blank" rel="noreferrer">국가동물보호정보시스템에서 공고번호 검색 ↗</a></p>}
          {pet && !sighting && <div className="question">
            <h3>AI 사진 비교</h3>
            <p>등록 사진과 공고 사진을 AI로 비교합니다. 보호소에서 추가 사진을 받았다면 그 사진으로 다시 비교할 수 있어요. 비교 요청 시 사진이 OpenAI에 전달됩니다.</p>
            <label>보호소에서 받은 추가 사진 (선택)<input type="file" accept="image/jpeg,image/png,image/webp" disabled={analyzing || supplementalBusy} onChange={async (event) => {
              const file = event.currentTarget.files?.[0];
              if (!file) { setSupplemental(""); return; }
              setSupplementalBusy(true);
              setPhotoAnalysis(null);
              try { setSupplemental(await resizePhoto(file)); }
              catch (failure) { setSupplemental(""); setPhotoAnalysis({ text: failure instanceof Error ? failure.message : "사진을 열 수 없어요.", error: true }); }
              finally { setSupplementalBusy(false); }
            }}/></label>
            <button className="secondary" disabled={analyzing || supplementalBusy || (!detail.photo && !supplemental)} onClick={analyzePhotos}>{analyzing ? "사진 비교 중" : "AI로 사진 비교하기"}</button>
            {photoAnalysis && <p className="photo-analysis" role={photoAnalysis.error ? "alert" : "status"}>{photoAnalysis.text}</p>}
          </div>}
          {pet && <form onSubmit={submitReview}><h3>확인 결과 기록</h3><button type="button" className="secondary" onClick={() => setReview({ ...review, status: "확인 중" })}>내가 확인할게요</button><div className="form-grid"><label>상태<select value={review.status} onChange={(event) => setReview({ ...review, status: event.target.value as Review["status"] })}>{statusOptions.map((status) => <option key={status}>{status}</option>)}</select></label><label>{room ? "기록한 사람" : "확인할 사람"}<input readOnly={Boolean(room)} maxLength={40} value={room ? room.me.name : review.by} onChange={(event) => setReview({ ...review, by: event.target.value })}/></label></div><label>확인 내용<textarea maxLength={600} value={review.note} onChange={(event) => setReview({ ...review, note: event.target.value })}/></label>{reviewError && <p className="error-banner" role="alert">{reviewError}</p>}<div className="dialog-actions"><button className="primary">확인 기록 저장</button></div></form>}
        </div>}
      </dialog>
    </div>
  );
}
