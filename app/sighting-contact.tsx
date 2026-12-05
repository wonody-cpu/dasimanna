import type { Sighting } from "@/lib/search-room";

export function SightingContact({ sighting }: { sighting: Sighting }) {
  return <div className="sighting-contact">
    {sighting.reporterName && <p>제보자 · {sighting.reporterName}</p>}
    {sighting.contact && <div className="room-actions"><a className="secondary" href={`tel:${sighting.contact.replace(/[^0-9+]/g, "")}`}>제보자에게 전화</a><a className="secondary" href={`sms:${sighting.contact.replace(/[^0-9+]/g, "")}`}>문자 보내기</a><span>{sighting.contact}</span></div>}
    {sighting.point && <a className="notice-link" href={`https://www.openstreetmap.org/?mlat=${sighting.point[0]}&mlon=${sighting.point[1]}#map=14/${sighting.point.join("/")}`} target="_blank" rel="noreferrer">제보 위치 지도에서 보기 ↗ <small>약 1km 단위</small></a>}
  </div>;
}
