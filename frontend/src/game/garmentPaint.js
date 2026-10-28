// ============================================================
//  옷 그림 (원피스 그림 dressPaint.js 와 같은 방식): 옷 겉면을 한 장으로 펼친 그림을 입힘
//  T.X(d, y) · T.XA(a) · T.Y(y) · T.dx(d, y): 가로 = 몸 둘레 각도 (가운데 = 정면) · 세로 = 높이 (몸 관절 기준 칸) · d = 정면 가운데에서 겉면 거리(칸)
//  클래식 스쿨룩: 리본 타이 블라우스 · 니트 가디건 · 체크 플리츠 스커트 · 볼륨 베레모
// ============================================================
import { band, vlines, dot, shadeHex } from './dressPaint.js';

const TAU = Math.PI * 2;
const hline = (g, T, y, px, c) => { g.fillStyle = c; g.fillRect(0, T.Y(y) - px / 2, T.W, px); };

// 리본 타이 블라우스 [바탕 · 리본 · 세로 줄 (없으면 무지)]: 앞 여밈 단 + 작은 단추 · 목에 리본 (고리 둘 · 매듭 · 아래로 벌어지는 꼬리 둘)
function ribbonBlouse(g, T, [base, ribbon, pin]) {
  g.fillStyle = base; g.fillRect(0, 0, T.W, T.H);
  if (pin) { vlines(g, T, 0.085, 3, pin); vlines(g, T, 0.085, 1, shadeHex(pin, 30), -3, 7, 0.03); }
  // 앞 여밈 단 (두 줄 솔기) · 단추
  const seam = shadeHex(base, -26);
  for (const s of [-1, 1]) { g.fillStyle = seam; g.fillRect(T.X(s * 0.11, 3) - 1.5, T.Y(6.3), 3, T.Y(-0.3) - T.Y(6.3)); }
  for (let y = 4.75; y > -0.2; y -= 0.85) { dot(g, T, 0, y, 6, shadeHex(base, -18)); dot(g, T, 0, y, 3.5, shadeHex(base, -40)); }
  // 셔츠 깃 (그림): 목둘레에서 양쪽으로 젖혀진 뾰족한 깃 · 가장자리 그늘
  for (const s of [-1, 1]) {
    const pts = [[s * 0.05, 6.4], [s * 0.7, 6.36], [s * 0.62, 5.85], [s * 0.34, 5.32], [s * 0.05, 5.95]];
    g.fillStyle = shadeHex(base, -30); g.beginPath(); pts.forEach(([d, y], i) => (i ? g.lineTo(T.X(d * 1.06, y - 0.03), T.Y(y - 0.03)) : g.moveTo(T.X(d * 1.06, y - 0.03), T.Y(y - 0.03)))); g.closePath(); g.fill();
    g.fillStyle = shadeHex(base, 6); g.beginPath(); pts.forEach(([d, y], i) => (i ? g.lineTo(T.X(d, y), T.Y(y)) : g.moveTo(T.X(d, y), T.Y(y)))); g.closePath(); g.fill();
    g.strokeStyle = shadeHex(base, -38); g.lineWidth = 3; g.stroke();
  }
  // 리본 타이: 깃 아래 매듭 · 고리는 가로로 넓게 · 꼬리 둘은 아래로 벌어짐 (끝은 V)
  const dark = shadeHex(ribbon, -36), ky = 5.95, Z = 1.45; // Z: 리본 크기
  g.lineJoin = 'round';
  for (const s of [-1, 1]) {
    g.fillStyle = ribbon; g.strokeStyle = dark; g.lineWidth = 4;
    g.beginPath(); g.moveTo(T.X(s * 0.06, ky), T.Y(ky)); g.lineTo(T.X(s * 0.2 * Z, ky - 0.75 * Z), T.Y(ky - 0.75 * Z)); g.lineTo(T.X(s * 0.36 * Z, ky - 1.35 * Z), T.Y(ky - 1.35 * Z));
    g.lineTo(T.X(s * 0.27 * Z, ky - 1.22 * Z), T.Y(ky - 1.22 * Z)); g.lineTo(T.X(s * 0.2 * Z, ky - 1.42 * Z), T.Y(ky - 1.42 * Z)); g.lineTo(T.X(s * 0.0 * Z, ky - 0.1 * Z), T.Y(ky - 0.1 * Z)); g.closePath(); g.fill(); g.stroke();
  }
  for (const s of [-1, 1]) {
    g.fillStyle = ribbon; g.beginPath();
    g.moveTo(T.X(0, ky), T.Y(ky)); g.quadraticCurveTo(T.X(s * 0.32 * Z, ky + 0.42 * Z), T.Y(ky + 0.42 * Z), T.X(s * 0.52 * Z, ky + 0.12 * Z), T.Y(ky + 0.12 * Z));
    g.quadraticCurveTo(T.X(s * 0.58 * Z, ky - 0.2 * Z), T.Y(ky - 0.2 * Z), T.X(s * 0.4 * Z, ky - 0.26 * Z), T.Y(ky - 0.26 * Z)); g.quadraticCurveTo(T.X(s * 0.2 * Z, ky - 0.2 * Z), T.Y(ky - 0.2 * Z), T.X(0, ky), T.Y(ky));
    g.fill(); g.strokeStyle = dark; g.lineWidth = 4; g.stroke();
    g.strokeStyle = dark; g.lineWidth = 2.5; g.beginPath(); g.moveTo(T.X(s * 0.08, ky), T.Y(ky)); g.lineTo(T.X(s * 0.36 * Z, ky + 0.06 * Z), T.Y(ky + 0.06 * Z)); g.stroke(); // 고리 안 주름
  }
  g.fillStyle = shadeHex(ribbon, -14); g.beginPath(); g.ellipse(T.X(0, ky), T.Y(ky), T.dx(0.09 * Z, ky), 11 * Z, 0, 0, TAU); g.fill(); g.strokeStyle = dark; g.lineWidth = 3; g.stroke();
}

// 니트 짜임: 작은 V 코 (세로 줄마다 엇갈림) · 바탕보다 살짝 어둡고 밝은 결
function knitStitches(g, T, base, y0, y1) {
  const dk = shadeHex(base, -16), lt = shadeHex(base, 12), rows = Math.round((y1 - y0) / 0.13);
  g.lineWidth = 2;
  for (let i = 0; i < rows; i++) {
    const y = y0 + i * 0.13, py = T.Y(y), h = T.Y(y) - T.Y(y + 0.11);
    for (let a = -Math.PI + (i % 2) * 0.022; a < Math.PI; a += 0.044) {
      const x = T.XA(a), w = (T.XA(0.044) - T.XA(0)) / 2;
      g.strokeStyle = dk; g.beginPath(); g.moveTo(x - w, py - h); g.lineTo(x, py); g.lineTo(x + w, py - h); g.stroke();
      g.strokeStyle = lt; g.beginPath(); g.moveTo(x - w * 0.6, py - h * 0.9); g.lineTo(x, py - h * 0.25); g.stroke();
    }
  }
}
// 니트 가디건 [바탕 · 골지 단 · 체크 줄 (없으면 무지) · 단추]: 니트 짜임 · (체크) · 열린 앞섶 가장자리 골지 단 + 단추 (입은 사람 오른쪽) · 밑단 골지 · 뒷목 골지
//  T.gap(y): 그 높이 앞섶이 열린 반각 (라디안 · 몸 쪽 가디건 껍질과 같은 값) · T.hem: 밑단 높이
function cardigan(g, T, [base, rib, check, button]) {
  g.fillStyle = base; g.fillRect(0, 0, T.W, T.H);
  knitStitches(g, T, base, T.hem - 0.2, 6.7);
  if (check) { // 잔잔한 체크 짜임: 굵은 밝은 줄 + 가는 어두운 줄
    for (let a = -Math.PI; a < Math.PI; a += 0.36) { g.fillStyle = check; g.globalAlpha = 0.45; g.fillRect(T.XA(a) - 5, 0, 10, T.H); g.globalAlpha = 0.6; g.fillStyle = shadeHex(base, -30); g.fillRect(T.XA(a + 0.12) - 1.5, 0, 3, T.H); }
    for (let y = T.hem + 0.4; y < 6.6; y += 0.62) { g.globalAlpha = 0.45; hline(g, T, y, 10, check); g.globalAlpha = 0.6; hline(g, T, y + 0.2, 3, shadeHex(base, -30)); }
    g.globalAlpha = 1;
  }
  // 밑단 골지 (세로 결 촘촘) · 뒷목 골지
  band(g, T, T.hem - 0.3, T.hem + 0.45, rib); vlines(g, T, 0.035, 2, shadeHex(rib, -18), T.hem - 0.3, T.hem + 0.45);
  band(g, T, 6.05, 6.8, rib); vlines(g, T, 0.035, 2, shadeHex(rib, -18), 6.05, 6.8);
  // 앞섶 골지 단: 열린 가장자리를 따라 폭 0.12 라디안 · 가로 결
  for (const s of [-1, 1]) {
    g.fillStyle = rib; g.beginPath();
    for (let y = T.hem - 0.3; y <= 6.8; y += 0.05) g.lineTo(T.XA(s * T.gap(y)), T.Y(y));
    for (let y = 6.8; y >= T.hem - 0.3; y -= 0.05) g.lineTo(T.XA(s * (T.gap(y) + 0.13)), T.Y(y));
    g.closePath(); g.fill();
    g.strokeStyle = shadeHex(rib, -18); g.lineWidth = 2;
    for (let y = T.hem - 0.2; y < 6.8; y += 0.09) { g.beginPath(); g.moveTo(T.XA(s * T.gap(y)), T.Y(y)); g.lineTo(T.XA(s * (T.gap(y) + 0.13)), T.Y(y)); g.stroke(); }
  }
  // 단추: 입은 사람 오른쪽 앞섶 (정면에서 보면 왼쪽 · 각도 음수)
  for (let y = 4.9; y > T.hem + 0.3; y -= 1.05) {
    const x = T.XA(-(T.gap(y) + 0.065)), yy = T.Y(y);
    g.fillStyle = button; g.beginPath(); g.arc(x, yy, 9, 0, TAU); g.fill();
    g.fillStyle = shadeHex(button, -40); for (const [dx, dy] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5]]) { g.beginPath(); g.arc(x + dx, yy + dy, 1.4, 0, TAU); g.fill(); }
  }
}

// 체크 플리츠 스커트 [바탕 · 굵은 줄 · 가는 줄 · 허리 띠]: 세로 · 가로 체크 (굵은 밝은 줄 + 가는 어두운 줄 · 겹친 칸은 진하게) · 주름 그늘 · 하이웨이스트 띠
function checkSkirt(g, T, [base, bold, thin, waist]) {
  g.fillStyle = base; g.fillRect(0, 0, T.W, T.H);
  g.globalAlpha = 0.55;
  for (let a = -Math.PI; a < Math.PI; a += 0.42) { g.fillStyle = bold; g.fillRect(T.XA(a) - 9, 0, 18, T.H); }
  for (let y = -2.4; y < 2; y += 0.62) hline(g, T, y, 16, bold);
  g.globalAlpha = 0.8;
  for (let a = -Math.PI + 0.21; a < Math.PI; a += 0.42) { g.fillStyle = thin; g.fillRect(T.XA(a) - 2, 0, 4, T.H); }
  for (let y = -2.1; y < 2; y += 0.62) hline(g, T, y, 4, thin);
  g.globalAlpha = 0.25;
  for (let a = -Math.PI; a < Math.PI; a += 0.42) { g.fillStyle = thin; g.fillRect(T.XA(a + 0.11) - 1, 0, 2, T.H); }
  g.globalAlpha = 1;
  // 주름 그늘: 주름 접힌 자리마다 가는 어두운 선 (허리 띠 아래부터)
  vlines(g, T, TAU / 28, 3, shadeHex(base, -22), -2.5, 1.2);
  // 하이웨이스트 띠 (단추 하나) · 밑단 어두운 테
  band(g, T, 1.18, 2.1, waist); hline(g, T, 1.2, 3, shadeHex(waist, -24));
  dot(g, T, -0.9, 1.6, 7, shadeHex(waist, -30));
  band(g, T, -2.5, -1.7, shadeHex(base, -8));
}

// 볼륨 베레모 (회전체 uv: 가로 = 둘레 · 세로 = 띠 0 → 정수리 1): 여덟 조각 솔기 · 부푼 곳 밝은 결 · 아래 띠는 조금 어둡게 · 펠트 결 점
export function paintBeret(g, W, H, [base, seam]) {
  const grad = g.createLinearGradient(0, H, 0, 0);
  grad.addColorStop(0, shadeHex(base, -18)); grad.addColorStop(0.16, shadeHex(base, -12)); grad.addColorStop(0.18, base); grad.addColorStop(0.45, shadeHex(base, 14)); grad.addColorStop(1, base);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  g.fillStyle = shadeHex(base, -6);
  for (let i = 0; i < 900; i++) { const x = (i * 97.31) % W, y = (i * 53.77) % H; g.fillRect(x, y, 2, 2); }
  g.strokeStyle = seam || shadeHex(base, -30); g.lineWidth = 4;
  for (let i = 0; i < 8; i++) { const x = (i / 8) * W; g.beginPath(); g.moveTo(x, H * 0.82); g.lineTo(x, 0); g.stroke(); }
  g.fillStyle = shadeHex(base, -22); g.fillRect(0, H * 0.83, W, 3);
}

export const GARMENT_PAINTERS = { ribbonBlouse, cardigan, checkSkirt };
