"use client";

import { useState } from "react";
import type { Notice, Pet } from "@/lib/rescue";

export function NoticeInquiry({ notice, pet, unknown, onRecord }: {
  notice: Notice; pet: Pet; unknown: string[]; onRecord: (draft: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const phone = notice.phone.replace(/[^0-9+]/g, "");
  const draft = `안녕하세요. 구조 공고 ${notice.id}의 반려동물과 실종된 ${pet.name}의 특징을 비교하고 있습니다. 현재 보호 중인지 확인 부탁드립니다. 가능하다면 정면·옆모습${unknown.length ? `과 ${unknown.slice(0, 2).join(", ")} 확인에 도움이 되는` : "이 담긴"} 사진을 추가로 받을 수 있을까요? 사진을 받을 수 있는 방법도 알려 주시면 감사하겠습니다.`;
  return <section className="question inquiry">
    <h3>보호소 문의 · 추가 사진 요청</h3>
    <p>{notice.shelter || "보호소 정보는 공고 원문에서 확인해 주세요."} {phone && <a href={`tel:${phone}`}>{notice.phone}</a>}</p>
    <button className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "문의 문구 닫기" : "문의 문구 준비"}</button>
    {open && <>
      <p>아래 문구를 보고 보호소에 직접 문의하세요. 연락 후 요청한 내용을 수색 기록에 남길 수 있어요.</p>
      <label>복사할 문의 문구<textarea readOnly rows={4} value={draft}/></label>
      <div className="room-actions"><button className="secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(draft); setStatus("문의 문구를 복사했어요."); }
        catch { setStatus("문구를 선택해 직접 복사해 주세요."); }
      }}>문구 복사</button>
      {phone && <a className="secondary" href={`tel:${phone}`}>보호소 전화</a>}
      <button className="secondary" onClick={() => { onRecord(draft); setStatus("아래 확인 결과 기록에 문구를 넣었어요. 연락 후 내용을 확인하고 저장하세요."); }}>기록에 넣기</button></div>
      {status && <p role="status">{status}</p>}
    </>}
  </section>;
}
