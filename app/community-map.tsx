"use client";

import { useState, type MouseEvent } from "react";
import type { Point } from "@/lib/community";

const project = ([lat, lon]: Point, scale: number): Point => [
  (lon + 180) / 360 * scale,
  (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * scale,
];
const unproject = (x: number, y: number, scale: number): Point => [
  Math.atan(Math.sinh(Math.PI * (1 - 2 * y / scale))) * 180 / Math.PI,
  x / scale * 360 - 180,
];
const round = ([lat, lon]: Point): Point => [Math.round(lat * 100) / 100, Math.round(lon * 100) / 100];

export function SightingMap({ point, onChange }: { point?: Point; onChange: (point: Point) => void }) {
  const [center, setCenter] = useState<Point>([36.4, 127.8]);
  const [zoom, setZoom] = useState(6);
  const [message, setMessage] = useState("");
  const width = 420;
  const height = 240;
  const scale = 256 * 2 ** zoom;
  const [cx, cy] = project(center, scale);
  const left = cx - width / 2;
  const top = cy - height / 2;
  const tiles: { x: number; y: number }[] = [];
  for (let x = Math.floor(left / 256); x <= Math.floor((left + width) / 256); x++) {
    for (let y = Math.floor(top / 256); y <= Math.floor((top + height) / 256); y++) tiles.push({ x, y });
  }
  const pin = point ? project(point, scale) : null;

  function choose(value: Point) {
    const next = round(value);
    if (next[0] < 32 || next[0] > 40 || next[1] < 123 || next[1] > 133) {
      setMessage("대한민국 주변의 위치를 선택해 주세요.");
      return;
    }
    setCenter(next);
    setZoom((current) => Math.max(current, 10));
    onChange(next);
    setMessage("대략적인 위치를 선택했어요. 지도를 다시 눌러 수정할 수 있어요.");
  }

  function click(event: MouseEvent<SVGSVGElement>) {
    const svg = event.currentTarget;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    choose(unproject(left + local.x, top + local.y, scale));
  }

  return <div className="community-map">
    <p>지도를 눌러 목격 위치를 선택하세요. 선택한 지점은 약 1km 단위로 공개됩니다.</p>
    <svg viewBox={`0 0 ${width} ${height}`} role="button" tabIndex={0} aria-label="목격 지도에서 위치 선택. 방향키로 이동하고 Enter로 선택"
      onClick={click} onKeyDown={(event) => {
        const offset: Record<string, Point> = { ArrowUp: [0, -30], ArrowDown: [0, 30], ArrowLeft: [-30, 0], ArrowRight: [30, 0] };
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(center); }
        else if (offset[event.key]) {
          event.preventDefault();
          const [dx, dy] = offset[event.key];
          const next = unproject(cx + dx, cy + dy, scale);
          if (next[0] >= 32 && next[0] <= 40 && next[1] >= 123 && next[1] <= 133) setCenter(next);
        }
      }}>
      <rect width={width} height={height} fill="#dfebe3"/>
      {tiles.map(({ x, y }) => <image key={`${x}/${y}`} href={`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`} x={x * 256 - left} y={y * 256 - top} width="256" height="256"/>)}
      <path d={`M ${width / 2 - 7} ${height / 2} h14 M ${width / 2} ${height / 2 - 7} v14`} stroke="#192f29" strokeWidth="2"/>
      {pin && <circle cx={pin[0] - left} cy={pin[1] - top} r="8" fill="#9c492f" stroke="white" strokeWidth="2"/>}
    </svg>
    <p className="map-credit"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></p>
    <div className="room-actions">
      <button type="button" className="secondary" onClick={() => setZoom(Math.min(14, zoom + 1))}>확대 +</button>
      <button type="button" className="secondary" onClick={() => setZoom(Math.max(6, zoom - 1))}>축소 −</button>
      <button type="button" className="secondary" onClick={() => {
        if (!navigator.geolocation) { setMessage("현재 위치를 사용할 수 없어요. 지도에서 위치를 선택해 주세요."); return; }
        navigator.geolocation.getCurrentPosition(({ coords }) => choose([coords.latitude, coords.longitude]),
          () => setMessage("현재 위치를 가져오지 못했어요. 지도에서 위치를 선택해 주세요."));
      }}>현재 위치 선택</button>
    </div>
    {message && <p role="status">{message}</p>}
  </div>;
}
