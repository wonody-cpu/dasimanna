"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useState, type FormEvent } from "react";
import type { AccountPet, CommunityUser } from "@/lib/community";
import { AccountPetFields, readAccountPet } from "./account-pet-fields";

export default function AccountSettings({ resizePhoto, onSession, onLogout }: {
  resizePhoto: (file: File) => Promise<string>;
  onSession: (user: CommunityUser | null) => void;
  onLogout: () => Promise<void>;
}) {
  const [user, setUser] = useState<CommunityUser | null>(null);
  const [pets, setPets] = useState<AccountPet[]>([]);
  const [editor, setEditor] = useState<AccountPet | "new" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load(signal?: AbortSignal) {
    try {
      const result = await fetch("/api/community?scope=profiles", { cache: "no-store", signal });
      if (!result.ok) throw new Error((await result.json()).error);
      const data: { user: CommunityUser; pets: AccountPet[] } = await result.json();
      if (!signal?.aborted) {
        setUser(data.user);
        setPets(data.pets);
        onSession(data.user);
      }
    } catch (failure) { if (!signal?.aborted) setError(failure instanceof Error ? failure.message : "내 정보를 불러오지 못했어요."); }
  }

  useEffect(() => {
    const controller = new AbortController();
    const kickoff = window.setTimeout(() => void load(controller.signal), 0);
    return () => { window.clearTimeout(kickoff); controller.abort(); };
    // The parent passes its stable session setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSession]);

  async function send(body: unknown) {
    const result = await fetch("/api/community", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!result.ok) throw new Error((await result.json()).error);
  }

  async function submit(event: FormEvent<HTMLFormElement>, action: "account" | "pet") {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (action === "pet") {
        const current = editor && editor !== "new" ? editor : undefined;
        await send({ action, id: current?.id, pet: await readAccountPet(fields, resizePhoto, current?.photos) });
        setEditor(null);
      } else {
        await send({ ...Object.fromEntries(fields), action });
        form.reset();
      }
      setMessage(action === "pet" ? "반려동물 정보를 저장했어요." : "계정 정보를 저장했어요.");
      await load();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "저장하지 못했어요."); }
    finally { setBusy(false); }
  }

  return <section className="candidates" aria-label="내 계정">
    {error && <p className="error-banner" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {user && <>
      <form key={user.nickname + ":" + user.handle} className="room-panel dialog-content" onSubmit={(event) => void submit(event, "account")}>
        <h2>계정 정보</h2>
        <div className="form-grid">
          <label>닉네임<input name="nickname" defaultValue={user.nickname} maxLength={24} required /></label>
          <label>로그인 아이디<input name="handle" defaultValue={user.handle} minLength={3} maxLength={24} pattern="[a-zA-Z0-9_\-]+" autoComplete="username" required /></label>
        </div>
        <details><summary>아이디·비밀번호 변경 확인</summary>
          <p>닉네임만 바꿀 때는 비밀번호 입력이 필요 없어요. 아이디나 비밀번호 변경 시 현재 비밀번호를 입력해 주세요.</p>
          <div className="form-grid">
            <label>현재 비밀번호<input name="currentPassword" type="password" maxLength={128} autoComplete="current-password" /></label>
            <label>새 비밀번호 (선택)<input name="newPassword" type="password" minLength={8} maxLength={128} autoComplete="new-password" /></label>
          </div>
        </details>
        <div className="room-actions"><button className="primary" disabled={busy}>계정 정보 저장</button>
          <button type="button" className="secondary" onClick={async () => {
            try { await onLogout(); }
            catch { setError("로그아웃하지 못했어요."); }
          }}>로그아웃</button></div>
      </form>
      <div className="room-panel">
        <div className="section-head"><div><h2>내 반려동물 <span>{pets.length}마리</span></h2><p>강아지와 고양이를 각각 등록하고 실종 등록에서 불러올 수 있어요.</p></div>
          <button className="primary" onClick={() => setEditor("new")}>반려동물 추가</button></div>
        <div className="candidate-grid">{pets.map((pet) => <article className="notice-card notice-body" key={pet.id}>
          {pet.photos[0] && <img className="community-photo" src={pet.photos[0]} alt={`${pet.name} 대표 사진`} loading="lazy"/>}
          <h3>{pet.name}</h3><p>{pet.breed || (pet.species === "dog" ? "강아지" : "고양이")} · {pet.public ? "공개" : "비공개"}</p>
          <button className="secondary" onClick={() => setEditor(pet)}>정보 수정</button>
        </article>)}</div>
        {editor && <form key={editor === "new" ? "new" : editor.id} className="dialog-content" onSubmit={(event) => void submit(event, "pet")}>
          <h3>{editor === "new" ? "반려동물 추가" : `${editor.name} 정보 수정`}</h3>
          <AccountPetFields pet={editor === "new" ? undefined : editor}/>
          <div className="room-actions"><button className="primary" disabled={busy}>반려동물 저장</button><button type="button" className="secondary" onClick={() => setEditor(null)}>닫기</button></div>
        </form>}
      </div>
    </>}
  </section>;
}
