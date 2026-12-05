"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import type { Pet } from "@/lib/rescue";

const publicPlace = (place: string) => place.split(/\s+/).filter((part) => /^[가-힣]+[시군구동읍면리]$/.test(part)).slice(0, 3).join(" ");


type FlyerDraft = { place: string; contact: string };
async function renderFlyer(pet: Pet, reportToken: string, place: string, contact: string) {
      const url = `${window.location.origin}/#room=${reportToken}`;
      const qr = await QRCode.toDataURL(url, { width: 260, margin: 4, errorCorrectionLevel: "M" });
      const load = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("사진을 열 수 없습니다."));
        image.src = src;
      });
      const [photo, code] = await Promise.all([load(pet.photos[0]), load(qr)]);
      const canvas = document.createElement("canvas");
      canvas.width = 1000;
      canvas.height = 1414;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("이미지를 생성할 수 없습니다.");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, 1000, 1414);
      ctx.fillStyle = "#17654e";
      ctx.fillRect(0, 0, 1000, 170);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.font = "bold 64px sans-serif";
      ctx.fillText("가족을 찾습니다", 500, 108);
      const scale = Math.min(880 / photo.width, 550 / photo.height);
      ctx.drawImage(photo, 500 - photo.width * scale / 2, 200, photo.width * scale, photo.height * scale);
      ctx.fillStyle = "#172c24";
      ctx.font = "bold 48px sans-serif";
      ctx.fillText(pet.name, 500, 825, 880);
      ctx.font = "30px sans-serif";
      ctx.fillText([pet.breed || (pet.species === "dog" ? "강아지" : "고양이"), pet.sex, pet.color].filter(Boolean).join(" · "), 500, 880, 880);
      ctx.fillText(`실종 ${pet.date}${pet.time ? ' ' + pet.time.slice(0, 5) : ''}`, 500, 936, 880);
      ctx.fillText(place || "실종 지역은 제보 시 확인해 주세요", 500, 985, 880);
      const features = pet.features.replace(/\s+/g, " ").trim();
      ctx.font = "26px sans-serif";
      for (let line = 0; line < 2; line++) ctx.fillText(features.slice(line * 30, (line + 1) * 30), 500, 1035 + line * 38, 880);
      ctx.drawImage(code, 670, 1090, 260, 260);
      ctx.textAlign = "left";
      ctx.font = "bold 32px sans-serif";
      ctx.fillText("사진·장소·시간을 알려주세요", 70, 1160, 570);
      ctx.font = "26px sans-serif";
      ctx.fillText("오른쪽 QR을 스캔하면 바로 제보할 수 있어요", 70, 1210, 570);
      if (contact.trim()) ctx.fillText(`연락 ${contact.trim()}`, 70, 1260, 570);
      ctx.font = "22px sans-serif";
      ctx.fillStyle = "#53665c";
      ctx.fillText("발견하면 쫓아가지 말고 안전한 거리에서 제보해 주세요.", 70, 1390, 840);
      return { preview: canvas.toDataURL("image/png"), postPhoto: canvas.toDataURL("image/jpeg", 0.92) };
}

export function SearchFlyer({ pet, reportToken, roomKey, onPublished, draft, onDraftSaved, initiallyOpen = false }: {
  pet: Pet; reportToken: string; roomKey?: string; onPublished?: () => void; initiallyOpen?: boolean;
  draft?: FlyerDraft; onDraftSaved?: (draft: FlyerDraft, reportToken: string) => void;
}) {
  const [open, setOpen] = useState(initiallyOpen || Boolean(draft));
  const [place, setPlace] = useState(draft?.place ?? publicPlace(pet.place));
  const [contact, setContact] = useState(draft?.contact ?? "");
  const [publishing, setPublishing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState("");
  const [images, setImages] = useState({ preview: "", postPhoto: "", key: "" });
  const { preview, postPhoto } = images;
  const savedDraft = useRef(JSON.stringify(draft));
  const source = JSON.stringify(pet);
  const renderKey = JSON.stringify([source, reportToken, place, contact, version]);
  const rendering = open && images.key !== renderKey;
  const busy = publishing || rendering || saving;
  const [published, setPublished] = useState(false);
  const [title, setTitle] = useState(`${pet.name}를 찾습니다`);
  const [body, setBody] = useState(`${pet.name}를 보셨다면 목격 제보하기 또는 전단지의 QR로 알려주세요. 작은 단서도 큰 도움이 됩니다.`);
  useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const next = await renderFlyer(JSON.parse(source) as Pet, reportToken, place, contact);
          if (!active) return;
          setImages({ ...next, key: renderKey });
          setPublished(false);
          const settings = { place, contact };
          if (roomKey && savedDraft.current !== JSON.stringify(settings)) {
            setSaving(true);
            const response = await fetch("/api/search-room", { method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${roomKey}` },
              body: JSON.stringify({ action: "save-flyer", ...settings }) });
            if (!response.ok) throw new Error("전단지 설정을 저장하지 못했어요. 다시 만들기를 눌러 재시도해 주세요.");
            savedDraft.current = JSON.stringify(settings);
            onDraftSaved?.(settings, reportToken);
          }
          if (active) setMessage("전단지와 QR이 준비됐어요. 화면을 다시 열어도 저장된 설정으로 복원됩니다.");
        } catch (error) {
          if (active) setMessage(error instanceof Error ? error.message : "전단지를 만들지 못했어요. 다시 시도해 주세요.");
        } finally { if (active) setSaving(false); }
      })();
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [open, source, reportToken, place, contact, version, renderKey, roomKey, onDraftSaved]);
  async function publish() {
    if (!roomKey || !preview || busy || published) return;
    setPublishing(true); setMessage("");
    try {
      const response = await fetch("/api/community", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "flyer", roomKey, photo: postPhoto, title, body, region: place }) });
      const result = await response.json();
      if (response.status === 401) throw new Error("커뮤니티에 로그인한 뒤 다시 게시해 주세요.");
      if (!response.ok) throw new Error(result.error || "전단지를 게시하지 못했어요.");
      setPublished(true);
      setMessage("커뮤니티 ‘실종 전단지’에 게시했어요. 방문자는 로그인 없이 목격 제보를 보낼 수 있어요.");
      onPublished?.();
    } catch (error) { setMessage(error instanceof Error ? error.message : "전단지를 게시하지 못했어요."); }
    finally { setPublishing(false); }
  }
  async function share() {
    if (!preview) return;
    try {
      const blob = await (await fetch(preview)).blob();
      const file = new File([blob], `${pet.name}-실종전단지.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: `${pet.name}를 찾습니다` });
      else {
        const link = document.createElement("a");
        link.href = preview;
        link.download = file.name;
        link.click();
      }
    } catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) setMessage("공유하지 못했습니다. 이미지 저장을 이용해 주세요."); }
  }
  return <section className="room-panel search-flyer"><div className="section-head"><div><h2>실종 전단지 · QR 공유</h2><p>시민이 설치 없이 목격 사진과 위치를 보낼 수 있어요.</p></div><button className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "닫기" : "전단지 만들기"}</button></div>
    {open && <><div className="form-grid"><label>전단지에 공개할 동네<input value={place} onChange={(event) => { setPlace(event.target.value); }} maxLength={80}/></label><label>공개 연락처 (선택)<input value={contact} onChange={(event) => { setContact(event.target.value); }} maxLength={60} placeholder="비워두면 QR로 제보받아요"/></label></div>
      <p>아래 사진·특징·동네와 입력한 연락처가 전단지에 공개됩니다.</p><button className="primary" disabled={publishing} onClick={() => { setVersion((value) => value + 1); setMessage(""); }}>{rendering ? "전단지 갱신 중" : "전단지 다시 만들기"}</button>
      {preview && <div className="flyer-preview" aria-busy={rendering}><img src={preview} alt={`${pet.name} 실종 전단지와 시민 제보 QR`}/><div className="room-actions"><a className="secondary" href={preview} download={`${pet.name}-실종전단지.png`}>전단지 이미지 저장</a><button className="secondary" disabled={rendering} onClick={() => void share()}>전단지 공유</button></div></div>}
      {preview && roomKey && <div className="dialog-content">
        <h3>커뮤니티에 전단지 올리기</h3>
        <label>게시글 제목<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100}/></label>
        <label>함께 전할 내용<textarea value={body} onChange={(event) => setBody(event.target.value)} maxLength={2000}/></label>
        <p>전단지의 사진·특징·동네·공개 연락처와 시민 제보용 QR이 모든 방문자에게 공개됩니다. 제보는 우리 아이 수색방으로 전달돼요.</p>
        <button className="primary" disabled={busy || published || !title.trim() || !body.trim()} onClick={() => void publish()}>{published ? "게시 완료" : busy ? "게시 중" : "실종 전단지 게시하기"}</button>
      </div>}
      {message && <p role="status">{message}</p>}
    </>}
  </section>;
}
