// 논현 가구 그림 [창문 · 러그]: 세이지 · 레드 깅엄 커튼 원목 창문 · 크림 크로셰 원형 러그 · 화이트 레이스 러그 · 낙엽 무늬 러그 · 크림 무지 러그
//  이 그림은 상점 카드 썸네일이면서 방 안 모형(furnitureModels/decor.js)에 그대로 붙이는 판 그림 — 그래서 음영 · 테두리선 없이 납작하게
//  창문: 정면 (1024px = 2 m · 창턱 아래 끝 y 912 = 바닥에서 1 m) · 러그: 위에서 본 모습 (가장 긴 쪽 880px = 러그 크기 — 원형 3 m · 레이스 3 × 2 m · 낙엽 · 크림 무지 4 × 3 m)
//  색은 참고 사진에서 뽑은 값 그대로 (그림자 · 햇빛은 넣지 않음)
import { TAU, rnd } from './kit.js';

// 원목 창문: 창틀 · 유리 cols × rows 칸 · 위 커튼 봉 · 왼쪽 깅엄 커튼 (tied: 가운데쯤 끈으로 묶음 · 아니면 곧게 늘어뜨림) · 아래 좁은 창턱
//  창문마다 색 C · 유리 칸 · 커튼 모양만 다르고 크기 · 자리는 같음 (방 안 모형 WINDOW 와 맞음)
const ginghamWindow = (C, { cols, rows, tied }) => (g, S) => {
  const L = 230, R = 822, T = 112, B = 852, bar = 34, mull = 16;
  g.clearRect(0, 0, S, S);
  // 창틀 바깥 · 안쪽 유리 칸
  g.fillStyle = C.frame; g.fillRect(L, T, R - L, B - T);
  const iw = (R - L - bar * 2 - mull * (cols - 1)) / cols, ih = (B - T - bar * 2 - mull * (rows - 1)) / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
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
  // 깅엄 커튼 (왼쪽): 묶으면 봉에서 내려와 가운데쯤 끈으로 모이고 아래로 퍼짐 · 아니면 봉에서 곧게 늘어뜨려 아래가 조금 퍼짐
  const tieY = 480;
  g.save();
  g.beginPath();
  if (tied) {
    g.moveTo(L - 66, 84); g.lineTo(L + 168, 84);
    g.bezierCurveTo(L + 150, 260, L + 70, 400, L + 46, tieY);
    g.bezierCurveTo(L + 70, 600, L + 140, 720, L + 128, 830);
    for (let k = 0; k <= 6; k++) g.quadraticCurveTo(L + 128 - (k + 0.5) * 34, 846 + (k % 2 ? -10 : 10), L + 128 - (k + 1) * 34, 830);
    g.bezierCurveTo(L - 92, 700, L - 60, 580, L - 34, tieY);
    g.bezierCurveTo(L - 60, 360, L - 70, 220, L - 66, 84);
  } else {
    g.moveTo(L - 66, 84); g.lineTo(L + 130, 84);
    g.bezierCurveTo(L + 124, 300, L + 132, 600, L + 140, 830);
    for (let k = 0; k <= 6; k++) g.quadraticCurveTo(L + 140 - (k + 0.5) * 31.4, 846 + (k % 2 ? -10 : 10), L + 140 - (k + 1) * 31.4, 830);
    g.bezierCurveTo(L - 84, 600, L - 72, 300, L - 66, 84);
  }
  g.closePath(); g.clip();
  // 깅엄: 짙은 칸(가로 · 세로 줄이 만남) · 중간 칸 · 밝은 칸
  const cell = 24;
  for (let i = 0; i * cell < S; i++) for (let j = 0; j * cell < S; j++) {
    g.fillStyle = i % 2 === 0 && j % 2 === 0 ? C.cshade : i % 2 === 0 || j % 2 === 0 ? C.curtain : C.check;
    g.fillRect(i * cell, j * cell, cell, cell);
  }
  // 주름: 세로로 옅은 그늘 줄 (묶으면 묶인 곳으로 모임 · 아니면 곧게)
  g.globalAlpha = 0.28; g.strokeStyle = C.cshade; g.lineWidth = 10;
  if (tied) for (const [top, bot] of [[L - 30, L - 60], [L + 30, L + 10], [L + 90, L + 70], [L + 140, L + 110]]) {
    g.beginPath(); g.moveTo(top, 84); g.quadraticCurveTo((top + L + 6) / 2, tieY - 40, L + 6, tieY); g.quadraticCurveTo((bot + L + 6) / 2, tieY + 60, bot, 840); g.stroke();
  } else for (const x of [L - 36, L + 4, L + 44, L + 88]) {
    g.beginPath(); g.moveTo(x, 84); g.quadraticCurveTo(x, 450, x + (x - L - 30) * 0.12, 840); g.stroke();
  }
  g.globalAlpha = 1;
  g.restore();
  if (!tied) return;
  // 묶은 끈 · 리본
  g.fillStyle = C.cshade;
  g.beginPath(); g.ellipse(L + 6, tieY, 48, 14, 0.05, 0, TAU); g.fill();
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(L + 6 + s * 30, tieY - 6, 24, 12, s * 0.5, 0, TAU); g.fill(); }
  g.fillStyle = C.curtain; g.beginPath(); g.arc(L + 6, tieY, 10, 0, TAU); g.fill();
  g.strokeStyle = C.cshade; g.lineWidth = 8; g.lineCap = 'round';
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(L + 6, tieY + 6); g.quadraticCurveTo(L + 6 + s * 14, tieY + 40, L + 6 + s * 22, tieY + 70); g.stroke(); }
};
// 세이지: 연한 원목 · 유리 6칸 · 세이지 깅엄 묶은 커튼 / 레드: 짙은 원목 · 유리 4칸 · 빨강 깅엄 늘어뜨린 커튼
const sageGinghamWindow = ginghamWindow({ frame: '#E6D2B0', fshade: '#C9B08A', glass: '#DCE8EC', shine: '#F2F6F8', curtain: '#B8C0AE', check: '#E8ECE2', cshade: '#98A08E' }, { cols: 2, rows: 3, tied: true });
const redGinghamWindow = ginghamWindow({ frame: '#8A5A3A', fshade: '#6A4428', glass: '#A8D0E8', shine: '#E2F0F8', curtain: '#C85A50', check: '#F2D8D0', cshade: '#A8443C' }, { cols: 2, rows: 2, tied: false });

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

// 낙엽 무늬 러그 (880 × 660px = 4 × 3 m · 양쪽 짧은 변 술 20px 포함): 크림 바탕 · 가운데 초록 · 연두 · 노랑 · 주황 낙엽과 잎 · 테두리 고사리 덩굴 · 짧은 술
function autumnLeafRug(g, S) {
  const C = { base: '#F6F0E2', shade: '#E6DCC8', leaves: ['#8EA878', '#A8B898', '#E8D07A', '#E8A060'], vein: '#6E8A5E', vine: '#7E9A6A', fringe: '#EDE4D0' };
  const W = 840, H = 630, x0 = (S - W) / 2, y0 = (S - H) / 2;
  g.clearRect(0, 0, S, S);
  // 술: 짧은 변(왼쪽 · 오른쪽)을 따라 짧은 실 가닥
  g.strokeStyle = C.fringe; g.lineWidth = 4; g.lineCap = 'round';
  for (let y = y0 + 10; y <= y0 + H - 10; y += 9) for (const [x, d] of [[x0, -1], [x0 + W, 1]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + d * (16 + rnd(y, d) * 6), y + (rnd(y, 3) - 0.5) * 4); g.stroke(); }
  // 바탕 · 가장자리 음영 테 · 안쪽 테 선
  g.fillStyle = C.base; g.beginPath(); g.roundRect(x0, y0, W, H, 10); g.fill();
  g.strokeStyle = C.shade; g.lineWidth = 10; g.beginPath(); g.roundRect(x0 + 5, y0 + 5, W - 10, H - 10, 8); g.stroke();
  g.lineWidth = 3; g.strokeRect(x0 + 28, y0 + 28, W - 56, H - 56); g.strokeRect(x0 + 80, y0 + 80, W - 160, H - 160);
  // 잎 한 장 (가운데 x, y · 길이 len · 폭 wid · 방향 a): 잎몸 · 가운데 잎맥 · 옆 잎맥
  const leaf = (x, y, len, wid, a, color, veins = 3) => {
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = color; g.beginPath(); g.moveTo(-len / 2, 0); g.quadraticCurveTo(0, -wid, len / 2, 0); g.quadraticCurveTo(0, wid, -len / 2, 0); g.fill();
    g.strokeStyle = C.vein; g.lineWidth = 2; g.globalAlpha = 0.75;
    g.beginPath(); g.moveTo(-len / 2 - 6, 0); g.lineTo(len / 2 - 4, 0); g.stroke();
    for (let i = 1; i <= veins; i++) { const t = -len / 2 + len * i / (veins + 1); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(t, 0); g.lineTo(t + len * 0.12, s * wid * 0.45); g.stroke(); } }
    g.globalAlpha = 1; g.restore();
  };
  // 손바닥 모양 큰 잎 (잎 다섯 장이 한 점에서 펼쳐짐)
  const palm = (x, y, r, a, color) => { for (let i = 0; i < 5; i++) { const t = a + (i - 2) * 0.62; leaf(x + Math.cos(t) * r / 2, y + Math.sin(t) * r / 2, r, r * 0.32, t, color, 2); } };
  // 테두리 고사리 덩굴: 안쪽 테 사이(inset 54) 를 따라 물결 줄기 · 양쪽으로 작은 잎
  const vine = (ax, ay, bx, by) => {
    const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len, n = Math.floor(len / 18);
    g.strokeStyle = C.vine; g.lineWidth = 3; g.beginPath();
    for (let i = 0; i <= n; i++) { const t = i / n * len, w = Math.sin(i * 0.7) * 4; const px = ax + ux * t - uy * w, py = ay + uy * t + ux * w; i ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.stroke();
    g.fillStyle = C.vine;
    for (let i = 1; i < n; i++) {
      const t = i / n * len, px = ax + ux * t, py = ay + uy * t, s = i % 2 ? 1 : -1, a = Math.atan2(uy, ux) + s * 0.9;
      g.beginPath(); g.ellipse(px + Math.cos(a) * 8, py + Math.sin(a) * 8, 9, 3.5, a, 0, TAU); g.fill();
    }
  };
  const I = 54;
  vine(x0 + I, y0 + I, x0 + W - I, y0 + I); vine(x0 + W - I, y0 + I, x0 + W - I, y0 + H - I);
  vine(x0 + W - I, y0 + H - I, x0 + I, y0 + H - I); vine(x0 + I, y0 + H - I, x0 + I, y0 + I);
  // 가운데: 7 × 5 칸에 하나씩 (칸 안에서 조금씩 흔들림 · 이웃과 살짝 겹침) — 손바닥 잎 · 둥근 잎 · 긴 잎을 섞음
  const fx = x0 + 100, fy = y0 + 100, cw = (W - 200) / 7, ch = (H - 200) / 5;
  for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) {
    const k = i * 5 + j, x = fx + (i + 0.5) * cw + (rnd(k, 1) - 0.5) * cw * 0.35, y = fy + (j + 0.5) * ch + (rnd(k, 2) - 0.5) * ch * 0.35, a = rnd(k, 3) * TAU;
    const color = C.leaves[Math.floor(rnd(k, 4) * 4)];
    if (k % 4 === 0) palm(x, y, 62, a, C.leaves[k % 8 ? 0 : 1]);
    else if (k % 3 === 0) leaf(x, y, 88, 24, a, color, 5);
    else leaf(x, y, 66, 36, a, color, 4);
  }
}

// 크림 무지 러그 (880 × 660px = 4 × 3 m): 무늬 없는 크림 · 부드러운 털 질감 (짧은 털 결) · 가장자리 음영 · 모서리 살짝 둥글게
function creamPlainRug(g, S) {
  const C = { base: '#F2EADA', pile: '#E6DCC8', edge: '#D8CCB4' }, W = 880, H = 660, x0 = (S - W) / 2, y0 = (S - H) / 2, R = 36;
  g.clearRect(0, 0, S, S);
  g.save(); g.beginPath(); g.roundRect(x0, y0, W, H, R); g.clip();
  g.fillStyle = C.base; g.fillRect(x0, y0, W, H);
  // 털 결: 짧고 흐린 털 줄을 촘촘히 (방향은 조금씩 흔들림)
  g.lineCap = 'round';
  for (let i = 0; i < 5200; i++) {
    const x = x0 + rnd(i, 1) * W, y = y0 + rnd(i, 2) * H, a = -0.9 + (rnd(i, 3) - 0.5) * 0.8, l = 5 + rnd(i, 4) * 7;
    g.strokeStyle = rnd(i, 5) < 0.7 ? C.pile : '#FFFFFF'; g.globalAlpha = 0.35 + rnd(i, 6) * 0.35; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  g.globalAlpha = 1;
  // 가장자리 음영: 안쪽으로 갈수록 옅어지는 테 여러 겹
  for (let k = 0; k < 8; k++) { g.strokeStyle = C.edge; g.globalAlpha = 0.5 * (1 - k / 8); g.lineWidth = 4; g.beginPath(); g.roundRect(x0 + 2 + k * 3, y0 + 2 + k * 3, W - 4 - k * 6, H - 4 - k * 6, R - k * 2); g.stroke(); }
  g.globalAlpha = 1; g.restore();
}

export const DECOR_PAINTERS = {
  sage_gingham_window: sageGinghamWindow,
  red_gingham_window: redGinghamWindow,
  cream_crochet_rug: creamCrochetRug,
  white_lace_rug: whiteLaceRug,
  autumn_leaf_rug: autumnLeafRug,
  cream_plain_rug: creamPlainRug,
};
