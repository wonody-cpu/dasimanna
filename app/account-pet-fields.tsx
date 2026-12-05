import type { AccountPet } from "@/lib/community";

export function AccountPetFields({ publicDefault = false, pet }: { publicDefault?: boolean; pet?: AccountPet }) {
  return <fieldset className="account-pet-fields">
    <legend>반려동물 정보</legend>
    <p>지금 저장한 사진과 특징은 나중에 실종 등록에서 그대로 불러올 수 있어요.</p>
    <div className="form-grid">
      <label>반려동물 이름<input name="petName" defaultValue={pet?.name} maxLength={35} required /></label>
      <label>축종<select name="petSpecies" defaultValue={pet?.species ?? "dog"}><option value="dog">강아지</option><option value="cat">고양이</option></select></label>
      <label>품종<input name="petBreed" defaultValue={pet?.breed} maxLength={50} placeholder="모르면 비워 두세요" /></label>
      <label>성별<select name="petSex" defaultValue={pet?.sex ?? "미상"}><option>미상</option><option>수컷</option><option>암컷</option></select></label>
      <label>털색<input name="petColor" defaultValue={pet?.color} maxLength={60} /></label>
    </div>
    <label>특징<textarea name="petFeatures" defaultValue={pet?.features} maxLength={400} placeholder="예 · 왼쪽 귀가 접혀 있고 가슴에 흰 무늬가 있어요" required /></label>
    <label>{pet ? `사진 교체 (현재 ${pet.photos.length}장)` : "사진 2~5장"}<input name="petPhotos" type="file" accept="image/jpeg,image/png,image/webp" multiple required={!pet || pet.photos.length < 2} /></label>
    <label>커뮤니티 소개 (선택)<textarea name="petBio" defaultValue={pet?.bio} maxLength={400} /></label>
    <label className="auto-option"><span><input name="petPublic" type="checkbox" defaultChecked={pet?.public ?? publicDefault}/> 커뮤니티 ‘우리 아이 소개’에 공개</span><small>선택하면 이름, 대표 사진, 품종과 소개가 다른 사람에게 보여요.</small></label>
  </fieldset>;
}

export async function readAccountPet(form: FormData, resizePhoto: (file: File) => Promise<string>, existingPhotos: string[] = []) {
  const files = form.getAll("petPhotos").filter((value): value is File => value instanceof File && value.size > 0);
  const photos = files.length ? await Promise.all(files.map(resizePhoto)) : existingPhotos;
  if (photos.length < 2 || photos.length > 5) throw new Error("반려동물 사진을 2~5장 추가해 주세요.");
  return {
    name: form.get("petName"), species: form.get("petSpecies"), breed: form.get("petBreed"), sex: form.get("petSex"),
    color: form.get("petColor"), features: form.get("petFeatures"), photos,
    bio: form.get("petBio"), public: form.get("petPublic") === "on",
  };
}
