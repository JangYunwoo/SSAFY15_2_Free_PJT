// ============================================================
//  논현 가구 그림 PNG 공통 도구 (브라우저 캔버스 2D)
//  규격: 1024×1024 · 배경 투명 · 정면에서 살짝 위로 내려다본 한 장 (가구 카드 썸네일 · 비교 시트)
//   가구는 가운데 · 바닥(맨 아래 닿는 곳)이 y ≈ 940 · 가장 긴 쪽이 880px 안 · 바닥 그림자 없음
//   부드러운 음영: 면마다 위 밝음 → 아래 그늘 그라데이션 + 가장자리 짙은 선(OUTLINE) · 유리는 알파 0.25~0.45
// ============================================================
export const S = 1024;
export const TAU = Math.PI * 2;
export const BASE_Y = 940;

// 색 밝기 조절 (#rrggbb, -255..255) · 반투명
export const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
export const rgba = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
// 두 색 섞기 (t 0 → a, 1 → b)
export const mix = (a, b, t) => { const p = (h) => [16, 8, 0].map((s) => (parseInt(h.slice(1), 16) >> s) & 255); const A = p(a), B = p(b); return `#${A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('')}`; };
// 결정적 난수 (같은 그림이 매번 같게)
export const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

// 둥근 사각형 경로
export function rrect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
// 점 목록 경로 (닫음)
export function poly(g, pts) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }
// 세로 그라데이션 (위 → 아래)
export function vgrad(g, y0, y1, stops) { const gr = g.createLinearGradient(0, y0, 0, y1); stops.forEach(([t, c]) => gr.addColorStop(t, c)); return gr; }
export function hgrad(g, x0, x1, stops) { const gr = g.createLinearGradient(x0, 0, x1, 0); stops.forEach(([t, c]) => gr.addColorStop(t, c)); return gr; }
// 지금 경로를 면처럼 칠함: 위 밝음(light) → 아래 그늘(shade) · 짙은 테두리
export function face(g, top, bottom, { light, shade, outline, width = 6, y0, y1 } = {}) {
  g.fillStyle = vgrad(g, y0 ?? top, y1 ?? bottom, [[0, light], [1, shade]]); g.fill();
  if (outline) { g.lineJoin = 'round'; g.strokeStyle = outline; g.lineWidth = width; g.stroke(); }
}
// 짙은 테두리 색 (그림체 공통: 몸 색보다 많이 어둡고 살짝 따뜻하게)
export const OUTLINE = (c) => mix(hex(c, -90), '#2a1e18', 0.35);
// 빛 반사 한 줄 (유리 · 거울 · 광택)
export function shine(g, x0, y0, x1, y1, w, a = 0.55) {
  g.save(); g.strokeStyle = `rgba(255,255,255,${a})`; g.lineCap = 'round'; g.lineWidth = w;
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.restore();
}
// 타원 (채우기만)
export function ellipse(g, x, y, rx, ry, fill, rot = 0) { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); if (fill) { g.fillStyle = fill; g.fill(); } }
// 조명 가장자리 빛 번짐: (x, y) 가운데 반지름 r 까지 color 가 옅어짐 · 물체보다 먼저 그려 뒤에 깔거나 위에 살짝 덮음
export function glow(g, x, y, r, color, alpha = 0.55) {
  const gr = g.createRadialGradient(x, y, r * 0.2, x, y, r);
  gr.addColorStop(0, rgba(color, alpha)); gr.addColorStop(0.55, rgba(color, alpha * 0.35)); gr.addColorStop(1, rgba(color, 0));
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
}
