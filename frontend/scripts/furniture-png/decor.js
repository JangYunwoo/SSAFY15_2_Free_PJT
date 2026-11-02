// 논현 가구 그림 [창문 · 러그]: 세이지 깅엄 커튼 원목 창문 · 크림 크로셰 원형 러그 · 화이트 레이스 러그
//  이 그림은 상점 카드 썸네일이면서 방 안 모형(furnitureModels/decor.js)에 그대로 붙이는 판 그림 — 그래서 음영 · 테두리선 없이 납작하게
//  창문: 정면 (1024px = 2 m · 창턱 아래 끝 y 912 = 바닥에서 1 m) · 러그: 위에서 본 모습 (가장 긴 쪽 880px = 러그 크기 — 원형 3 m · 레이스 3 × 2 m)
//  색은 참고 사진에서 뽑은 값 그대로 (그림자 · 햇빛은 넣지 않음)
import { TAU } from './kit.js';

// 원목 창문: 창틀 · 유리 6칸 (가로 2 × 세로 3) · 위 커튼 봉 · 왼쪽에 묶은 깅엄 커튼 · 아래 좁은 창턱
function sageGinghamWindow(g, S) {
  const C = { frame: '#E6D2B0', fshade: '#C9B08A', glass: '#DCE8EC', shine: '#F2F6F8', curtain: '#B8C0AE', check: '#E8ECE2', cshade: '#98A08E' };
  const L = 230, R = 822, T = 112, B = 852, bar = 34, mull = 16;
  g.clearRect(0, 0, S, S);
  // 창틀 바깥 · 안쪽 유리 6칸
  g.fillStyle = C.frame; g.fillRect(L, T, R - L, B - T);
  const iw = (R - L - bar * 2 - mull) / 2, ih = (B - T - bar * 2 - mull * 2) / 3;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
    const x = L + bar + i * (iw + mull), y = T + bar + j * (ih + mull);
    g.fillStyle = C.glass; g.fillRect(x, y, iw, ih);
    // 유리 반사: 비스듬한 밝은 띠 두 줄
    g.save(); g.beginPath(); g.rect(x, y, iw, ih); g.clip();
    g.fillStyle = C.shine;
    for (const [k, w] of [[0.18, 26], [0.42, 12]]) { g.beginPath(); g.moveTo(x + iw * k, y + ih); g.lineTo(x + iw * k + w, y + ih); g.lineTo(x + iw * k + w + ih * 0.7, y); g.lineTo(x + iw * k + ih * 0.7, y); g.closePath(); g.fill(); }
    g.restore();
    // 창틀 안쪽 턱: 위 · 왼쪽 음영 (깊이)
    g.fillStyle = C.fshade; g.fillRect(x, y, iw, 6); g.fillRect(x, y, 6, ih);
  }
  // 창틀 바깥 테 (음영 선) · 위 몰딩
  g.strokeStyle = C.fshade; g.lineWidth = 4; g.strokeRect(L + 2, T + 2, R - L - 4, B - T - 4);
  g.fillStyle = C.fshade; g.fillRect(L - 14, T - 10, R - L + 28, 10);
  // 창턱: 윗면 · 앞 턱
  g.fillStyle = C.frame; g.fillRect(L - 46, B, R - L + 92, 30);
  g.fillStyle = C.fshade; g.fillRect(L - 46, B + 30, R - L + 92, 30); g.fillRect(L - 46, B, R - L + 92, 4);
  // 커튼 봉 (양끝 둥근 마개)
  g.fillStyle = C.fshade; g.fillRect(L - 70, 72, R - L + 140, 14);
  g.fillStyle = C.frame; g.fillRect(L - 70, 74, R - L + 140, 5);
  for (const x of [L - 74, R + 74]) { g.fillStyle = C.fshade; g.beginPath(); g.arc(x, 79, 15, 0, TAU); g.fill(); g.fillStyle = C.frame; g.beginPath(); g.arc(x - 3, 75, 6, 0, TAU); g.fill(); }
  // 깅엄 커튼 (왼쪽): 봉에서 내려와 가운데쯤 끈으로 묶이고 아래로 퍼짐
  const tieY = 480;
  g.save();
  g.beginPath();
  g.moveTo(L - 66, 84); g.lineTo(L + 168, 84);
  g.bezierCurveTo(L + 150, 260, L + 70, 400, L + 46, tieY);
  g.bezierCurveTo(L + 70, 600, L + 140, 720, L + 128, 830);
  for (let k = 0; k <= 6; k++) g.quadraticCurveTo(L + 128 - (k + 0.5) * 34, 846 + (k % 2 ? -10 : 10), L + 128 - (k + 1) * 34, 830);
  g.bezierCurveTo(L - 92, 700, L - 60, 580, L - 34, tieY);
  g.bezierCurveTo(L - 60, 360, L - 70, 220, L - 66, 84);
  g.closePath(); g.clip();
  // 깅엄: 짙은 칸(가로 · 세로 줄이 만남) · 중간 칸 · 밝은 칸
  const cell = 24;
  for (let i = 0; i * cell < S; i++) for (let j = 0; j * cell < S; j++) {
    g.fillStyle = i % 2 === 0 && j % 2 === 0 ? C.cshade : i % 2 === 0 || j % 2 === 0 ? C.curtain : C.check;
    g.fillRect(i * cell, j * cell, cell, cell);
  }
  // 주름: 세로로 옅은 그늘 줄 (묶인 곳으로 모임)
  g.globalAlpha = 0.28; g.strokeStyle = C.cshade; g.lineWidth = 10;
  for (const [top, bot] of [[L - 30, L - 60], [L + 30, L + 10], [L + 90, L + 70], [L + 140, L + 110]]) {
    g.beginPath(); g.moveTo(top, 84); g.quadraticCurveTo((top + L + 6) / 2, tieY - 40, L + 6, tieY); g.quadraticCurveTo((bot + L + 6) / 2, tieY + 60, bot, 840); g.stroke();
  }
  g.globalAlpha = 1;
  g.restore();
  // 묶은 끈 · 리본
  g.fillStyle = C.cshade;
  g.beginPath(); g.ellipse(L + 6, tieY, 48, 14, 0.05, 0, TAU); g.fill();
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(L + 6 + s * 30, tieY - 6, 24, 12, s * 0.5, 0, TAU); g.fill(); }
  g.fillStyle = C.curtain; g.beginPath(); g.arc(L + 6, tieY, 10, 0, TAU); g.fill();
  g.strokeStyle = C.cshade; g.lineWidth = 8; g.lineCap = 'round';
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(L + 6, tieY + 6); g.quadraticCurveTo(L + 6 + s * 14, tieY + 40, L + 6 + s * 22, tieY + 70); g.stroke(); }
}

// 둥근 물결 테두리 경로 (가운데 cx, cy · 반지름 r · 물결 n 개 · 깊이 amp px)
function wavyCircle(g, cx, cy, r, n, amp) {
  g.beginPath();
  for (let i = 0; i <= 360; i++) {
    const a = i / 360 * TAU, rr = r + amp * Math.cos(n * a);
    i ? g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr) : g.moveTo(cx + rr, cy);
  }
  g.closePath();
}

// 크림 크로셰 원형 러그 (지름 880px = 3 m): 물결 가장자리 · 둥글게 짠 코 무늬 · 바깥 둘레 갈색 점 한 줄
function creamCrochetRug(g, S) {
  const C = { base: '#F2ECE0', knit: '#E2DACA', dot: '#B89A78' }, cx = S / 2, cy = S / 2, R = 426;
  g.clearRect(0, 0, S, S);
  g.fillStyle = C.base; wavyCircle(g, cx, cy, R, 30, 14); g.fill();
  // 가장자리 안쪽 물결 선 (짠 테두리)
  g.strokeStyle = C.knit; g.lineWidth = 5; wavyCircle(g, cx, cy, R - 26, 30, 9); g.stroke();
  // 둥글게 짠 코: 고리마다 작은 V 자 코를 둘레 따라 (안쪽일수록 촘촘한 수)
  g.lineWidth = 3.5; g.lineCap = 'round';
  for (let r = 40, k = 0; r < R - 60; r += 26, k++) {
    if (r > 300 && r < 350) continue; // 점무늬 띠 자리는 비움
    const n = Math.round(TAU * r / 22);
    for (let i = 0; i < n; i++) {
      const a = (i + (k % 2) * 0.5) / n * TAU, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, t = a + Math.PI / 2;
      const ux = Math.cos(t) * 5, uy = Math.sin(t) * 5, ox = Math.cos(a) * 8, oy = Math.sin(a) * 8;
      g.beginPath(); g.moveTo(x - ux + ox, y - uy + oy); g.lineTo(x - ox * 0.6, y - oy * 0.6); g.lineTo(x + ux + ox, y + uy + oy); g.strokeStyle = C.knit; g.stroke();
    }
  }
  // 고리 경계 선 몇 줄 (짠 단이 보이게)
  g.lineWidth = 2.5;
  for (const r of [92, 196, 300, 352]) { g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke(); }
  // 갈색 점무늬: 바깥 둘레를 따라 한 줄
  g.fillStyle = C.dot;
  const n = 34;
  for (let i = 0; i < n; i++) { const a = i / n * TAU; g.beginPath(); g.ellipse(cx + Math.cos(a) * 326, cy + Math.sin(a) * 326, 15, 12, a, 0, TAU); g.fill(); }
  // 가운데 꽃 (짠 무늬 색)
  g.fillStyle = C.knit;
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; g.beginPath(); g.ellipse(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20, 14, 8, a, 0, TAU); g.fill(); }
  g.fillStyle = C.base; g.beginPath(); g.arc(cx, cy, 8, 0, TAU); g.fill();
}

// 화이트 레이스 러그 (880 × 587px = 3 × 2 m): 둥근 물결(스캘럽) 가장자리 · 테두리를 따라 작은 구멍 레이스 · 안쪽 옅은 레이스 테
function whiteLaceRug(g, S) {
  const C = { base: '#FBF8F2', lace: '#E8E2D6' }, W = 840, H = 548, x0 = (S - W) / 2, y0 = (S - H) / 2, sc = 21;
  g.clearRect(0, 0, S, S);
  // 바탕 + 스캘럽: 네 변을 따라 반원 (모서리는 1/4 원 하나 더)
  g.fillStyle = C.base;
  g.fillRect(x0, y0, W, H);
  const along = (len) => Math.round(len / (sc * 2));
  const bumps = [];
  for (let i = 0, n = along(W); i <= n; i++) { const x = x0 + i * W / n; bumps.push([x, y0], [x, y0 + H]); }
  for (let i = 1, n = along(H); i < n; i++) { const y = y0 + i * H / n; bumps.push([x0, y], [x0 + W, y]); }
  for (const [x, y] of bumps) { g.beginPath(); g.arc(x, y, sc, 0, TAU); g.fill(); }
  // 스캘럽 안 작은 구멍 (가장자리 레이스) — 구멍은 비워 바닥이 보이게
  const hole = (x, y, r) => { g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.restore(); g.strokeStyle = C.lace; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r + 2.5, 0, TAU); g.stroke(); };
  for (const [x, y] of bumps) hole(x, y, 5);
  // 테두리 띠: 안쪽 두 줄 사이에 작은 구멍 한 줄 · 꽃잎 모양 고리
  const band = (inset) => { g.strokeStyle = C.lace; g.lineWidth = 4; g.strokeRect(x0 + inset, y0 + inset, W - inset * 2, H - inset * 2); };
  band(30); band(78);
  const ring = (inset, step, fn) => {
    const xs = x0 + inset, ys = y0 + inset, w = W - inset * 2, h = H - inset * 2;
    for (let i = 0, n = Math.round(w / step); i <= n; i++) { fn(xs + i * w / n, ys); fn(xs + i * w / n, ys + h); }
    for (let i = 1, n = Math.round(h / step); i < n; i++) { fn(xs, ys + i * h / n); fn(xs + w, ys + i * h / n); }
  };
  ring(54, 30, (x, y) => hole(x, y, 6));
  ring(54, 30, (x, y) => { g.fillStyle = C.lace; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; g.beginPath(); g.arc(x + Math.cos(a) * 12, y + Math.sin(a) * 12, 2.6, 0, TAU); g.fill(); } });
  // 안쪽 레이스 테 (물결 선) · 네 모서리 꽃 무늬
  g.strokeStyle = C.lace; g.lineWidth = 3;
  const ix = x0 + 104, iy = y0 + 104, iw = W - 208, ih = H - 208;
  g.beginPath();
  for (let t = 0; t <= 1; t += 0.005) { const x = ix + t * iw; const y = iy + Math.sin(t * iw / 18) * 5; t ? g.lineTo(x, y) : g.moveTo(x, y); }
  for (let t = 0; t <= 1; t += 0.005) { const y = iy + t * ih; g.lineTo(ix + iw + Math.sin(t * ih / 18) * 5, y); }
  for (let t = 0; t <= 1; t += 0.005) { const x = ix + iw - t * iw; g.lineTo(x, iy + ih + Math.sin(t * iw / 18) * 5); }
  for (let t = 0; t <= 1; t += 0.005) { const y = iy + ih - t * ih; g.lineTo(ix + Math.sin(t * ih / 18) * 5, y); }
  g.stroke();
  for (const [x, y] of [[ix, iy], [ix + iw, iy], [ix, iy + ih], [ix + iw, iy + ih], [x0 + W / 2, y0 + H / 2]]) {
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; g.beginPath(); g.ellipse(x + Math.cos(a) * 18, y + Math.sin(a) * 18, 11, 5, a, 0, TAU); g.stroke(); }
    hole(x, y, 6);
  }
}

export const DECOR_PAINTERS = {
  sage_gingham_window: sageGinghamWindow,
  cream_crochet_rug: creamCrochetRug,
  white_lace_rug: whiteLaceRug,
};
