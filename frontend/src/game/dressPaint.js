// ============================================================
//  원피스 그림 (동물의 숲 마이디자인처럼 옷 겉면에 그림을 입힘)
//  몸통 · 허리선 주름치마 · 치마를 한 장에 펼친 그림: 가로 = 몸 둘레 각도 (가운데 = 정면, 양 끝 = 등 가운데) · 세로 = 높이 (몸 관절 기준 칸)
//  그리는 쪽은 겉면 거리(칸)로 그림 → T.X(d, y): 정면 가운데에서 둘레 따라 d 칸 · 그 높이 반지름으로 각도로 바꿈 (위아래로 둘레가 달라도 모양이 안 늘어남)
// ============================================================
export const PAINT_Y0 = -2.45, PAINT_Y1 = 6.6;
const TAU = Math.PI * 2;

// 1 프린세스 (참고 사진): 모브 바탕 잔 세로줄 · 가슴 아이보리 레이스 요크 + 짙은 갈색 리본 · 가슴부터 밑단까지 넓어지는 짙은 앞판에 분홍 마름모 레이스업 (양옆 분홍 파이핑)
//  허리 짙은 띠 (등에서 리본으로 묶음) · 밑단 위 물결 짙은 띠 · 맨 아래 아이보리 레이스
function princess(g, T, [base, stripe, dark, ivory, pink, bow]) {
  const { W, H, X, XA, Y, dx } = T;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  // 잔 세로줄 (둘레 각도로 같은 간격) · 아주 작은 아이보리 꽃점
  g.fillStyle = stripe;
  for (let a = -Math.PI; a < Math.PI; a += 0.13) g.fillRect(XA(a) - 1.5, 0, 3, H);
  g.fillStyle = ivory;
  for (let i = 0; i < 90; i++) {
    const a = ((i * 2.399) % TAU) - Math.PI, y = -1.2 + ((i * 0.617) % 1) * 3.9;
    g.beginPath(); g.arc(XA(a), Y(y), 2.6, 0, TAU); g.fill();
  }
  // 허리 짙은 띠 (한 바퀴) · 가장자리 밝은 선
  g.fillStyle = dark; g.fillRect(0, Y(3.32), W, Y(2.95) - Y(3.32));
  g.fillStyle = pink; g.fillRect(0, Y(3.32), W, 3); g.fillRect(0, Y(2.95) - 3, W, 3);
  // 가슴 아이보리 레이스 요크: 앞 둘레 ±1.05 라디안 · 아랫단 레이스 물결 · 결 (작은 동그라미 무늬)
  const yokeY = 4.55;
  g.fillStyle = ivory;
  g.fillRect(XA(-1.05), 0, XA(1.05) - XA(-1.05), Y(yokeY));
  for (let a = -1.05; a < 1.05; a += 0.09) { g.beginPath(); g.arc(XA(a + 0.045), Y(yokeY), (XA(0.09) - XA(0)) / 2, 0, Math.PI); g.fill(); }
  g.strokeStyle = shadeHex(ivory, -10); g.lineWidth = 1.5;
  for (let y = 4.75; y < 6.5; y += 0.22) for (let a = -1.0; a < 1.0; a += 0.07) { g.beginPath(); g.arc(XA(a + (Math.round(y * 10) % 2 ? 0.035 : 0)), Y(y), 3.2, 0, TAU); g.stroke(); }
  // 짙은 앞판: 가슴(±0.42 칸) → 밑단 띠(±1.05 칸)로 넓어짐 · 양옆 분홍 파이핑
  const top = 4.6, bot = -1.4, half = (y) => 0.42 + (1.05 - 0.42) * ((top - y) / (top - bot));
  const edge = (s) => { const pts = []; for (let y = top; y >= bot - 1e-6; y -= 0.1) pts.push([X(s * half(y), y), Y(y)]); return pts; };
  const L = edge(-1), R = edge(1);
  g.fillStyle = dark; g.beginPath(); [...L, ...R.reverse()].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); R.reverse();
  g.strokeStyle = pink; g.lineWidth = 6;
  for (const side of [L, R]) { g.beginPath(); side.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
  // 분홍 마름모 레이스업: 위에서 아래로 7칸 (아래로 갈수록 큼) · 마름모 테두리는 짙은 끈 · 칸 사이 양옆 아이보리 고리
  const n = 7, y0 = 4.35, y1 = -1.2;
  for (let i = 0; i < n; i++) {
    const ya = y0 + ((y1 - y0) * i) / n, yb = y0 + ((y1 - y0) * (i + 1)) / n, ym = (ya + yb) / 2, w = half(ym) * 0.78;
    g.fillStyle = pink; g.strokeStyle = shadeHex(dark, -18); g.lineWidth = 4;
    g.beginPath(); g.moveTo(X(0, ya), Y(ya) + 3); g.lineTo(X(w, ym), Y(ym)); g.lineTo(X(0, yb), Y(yb) - 3); g.lineTo(X(-w, ym), Y(ym)); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = ivory;
    for (const s of [-1, 1]) { g.beginPath(); g.arc(X(s * half(ya) * 0.86, ya), Y(ya), 4.5, 0, TAU); g.fill(); }
  }
  // 밑단 위 짙은 띠: 윗선은 둥근 물결 · 아래는 아이보리 레이스 (아랫단 레이스 회전체로 이어짐)
  const bandTop = -1.38, bandBot = -1.86;
  g.fillStyle = dark; g.fillRect(0, Y(bandTop) + 10, W, Y(bandBot) - Y(bandTop) - 10);
  const step = 0.32;
  for (let a = -Math.PI; a < Math.PI + step; a += step) { g.beginPath(); g.ellipse(XA(a), Y(bandTop) + 10, (XA(step) - XA(0)) / 2, 12, 0, Math.PI, 0); g.fill(); }
  g.fillStyle = ivory; g.fillRect(0, Y(bandBot), W, H - Y(bandBot));
  for (let a = -Math.PI; a < Math.PI + 0.16; a += 0.16) { g.beginPath(); g.ellipse(XA(a), Y(bandBot), (XA(0.16) - XA(0)) / 2, 8, 0, Math.PI, 0); g.fill(); }
  g.fillStyle = shadeHex(ivory, -14);
  for (let a = -Math.PI; a < Math.PI; a += 0.08) { g.beginPath(); g.arc(XA(a), Y(-2.0), 2.4, 0, TAU); g.fill(); }
  // 가슴 가운데 짙은 갈색 리본 (고리 둘은 테두리만 · 매듭 · 늘어진 끈 둘)
  g.strokeStyle = bow; g.fillStyle = bow; g.lineWidth = 7;
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(X(s * 0.3, 5.95), Y(5.95), dx(0.27, 5.95), 22, s * 0.25, 0, TAU); g.stroke(); }
  g.beginPath(); g.ellipse(X(0, 5.95), Y(5.95), dx(0.08, 5.95), 12, 0, 0, TAU); g.fill();
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X(s * 0.04, 5.9), Y(5.9)); g.lineTo(X(s * 0.16, 5.2), Y(5.2)); g.stroke(); }
  // 등: 허리 띠를 묶은 리본 (등 가운데 = 그림 양 끝)
  for (const cx of [0, W]) {
    g.fillStyle = dark;
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * dx(0.62, 3.1), Y(3.2), dx(0.55, 3.1), 44, s * 0.3, 0, TAU); g.fill(); }
    g.beginPath(); g.ellipse(cx, Y(3.13), dx(0.16, 3.1), 24, 0, 0, TAU); g.fillStyle = shadeHex(dark, -14); g.fill();
    g.strokeStyle = dark; g.lineWidth = 18;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * dx(0.05, 3), Y(3.0)); g.lineTo(cx + s * dx(0.4, 0.9), Y(0.9)); g.stroke(); }
  }
}

// ---------- 그리기 도구 (겉면 거리 d 칸 · 높이 y 칸) ----------
export const band = (g, T, y0, y1, c) => { g.fillStyle = c; g.fillRect(0, T.Y(y1), T.W, T.Y(y0) - T.Y(y1)); };
// 둘레 각도 step 마다 세로줄 (폭 px) · y0~y1 높이만 · off: 시작 각도
export const vlines = (g, T, step, px, c, y0 = -3, y1 = 7, off = 0) => { g.fillStyle = c; for (let a = -Math.PI + off; a < Math.PI + step; a += step) g.fillRect(T.XA(a) - px / 2, T.Y(y1), px, T.Y(y0) - T.Y(y1)); };
// 높이 y 를 따라 반원 물결 (step 각도 · h px · up 이면 위로 볼록)
export const scallops = (g, T, y, step, h, c, up = true) => { g.fillStyle = c; for (let a = -Math.PI; a < Math.PI + step; a += step) { g.beginPath(); g.ellipse(T.XA(a), T.Y(y), (T.XA(step) - T.XA(0)) / 2, h, 0, up ? Math.PI : 0, up ? 0 : Math.PI); g.fill(); } };
export const poly = (g, T, pts, c) => { g.fillStyle = c; g.beginPath(); pts.forEach(([d, y], i) => (i ? g.lineTo(T.X(d, y), T.Y(y)) : g.moveTo(T.X(d, y), T.Y(y)))); g.closePath(); g.fill(); };
export const dot = (g, T, d, y, rpx, c) => { g.fillStyle = c; g.beginPath(); g.arc(T.X(d, y), T.Y(y), rpx, 0, TAU); g.fill(); };
// 리본 (고리 둘 · 매듭 · 늘어진 끈): 가운데 (d, y) · w 칸 · tails 칸
function bowShape(g, T, d, y, w, c, line, tails = 0) {
  g.fillStyle = c; g.strokeStyle = line; g.lineWidth = 3;
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(T.X(d + s * w * 0.55, y), T.Y(y), T.dx(w * 0.5, y), T.dx(w * 0.34, y) * 0.95, s * 0.25, 0, TAU); g.fill(); g.stroke(); }
  if (tails) for (const s of [-1, 1]) { g.lineWidth = T.dx(w * 0.22, y); g.strokeStyle = c; g.beginPath(); g.moveTo(T.X(d + s * 0.04, y), T.Y(y)); g.lineTo(T.X(d + s * w * 0.4, y - tails), T.Y(y - tails)); g.stroke(); }
  g.fillStyle = shadeHex(c, -24); g.beginPath(); g.ellipse(T.X(d, y), T.Y(y), T.dx(w * 0.16, y), T.dx(w * 0.18, y), 0, 0, TAU); g.fill();
}

// 2 컨트리 걸: 빨간 몸판 · 네모난 목선 안 아이보리 슈미즈 (레이스 가장자리) + 큰 주황 리본 + 금 브로치
//  가슴 아래 ~ 허리 갈색 코르셋 (윗선 물결 · 금 테두리 · 가운데 금 X 와 양옆 금 점 줄) · 빨간 치마 밑단 짙은 띠 + 아이보리 가장자리
function dirndl(g, T, [red, skirt, darkRed, ivory, corset, gold, orange]) {
  g.fillStyle = red; g.fillRect(0, 0, T.W, T.H);
  band(g, T, -0.12, 2.1, skirt);
  band(g, T, -2.5, -1.55, darkRed); band(g, T, -2.5, -1.92, ivory); scallops(g, T, -1.92, 0.12, 6, ivory);
  // 코르셋: 2.1 ~ 4.35 (윗선은 둥근 물결) · 금 테두리
  band(g, T, 2.1, 4.25, corset); scallops(g, T, 4.25, 0.5, 14, corset);
  g.fillStyle = gold; g.fillRect(0, T.Y(2.18), T.W, 4); g.fillRect(0, T.Y(2.1), T.W, 3);
  // 금 X (가운데) · 가운데 작은 마름모 · 양옆 금 점 두 줄 · 끝마다 점
  g.strokeStyle = gold; g.lineWidth = 7;
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(T.X(-0.32 * s, 3.95), T.Y(3.95)); g.lineTo(T.X(0.32 * s, 2.45), T.Y(2.45)); g.stroke(); }
  poly(g, T, [[0, 3.42], [0.12, 3.2], [0, 2.98], [-0.12, 3.2]], shadeHex(gold, 24));
  for (const s of [-1, 1]) for (const dd of [0.6, 0.82]) for (const y of [2.55, 3.05, 3.55, 4.0]) dot(g, T, s * dd, y, 5, gold);
  for (const s of [-1, 1]) for (const y of [2.45, 3.95]) dot(g, T, s * 0.32, y, 6, gold);
  // 슈미즈: 목선(±0.7) → 코르셋 윗선(±0.42) 사다리꼴 · 양옆 레이스 물결
  poly(g, T, [[-0.72, 6.5], [0.72, 6.5], [0.44, 4.2], [-0.44, 4.2]], ivory);
  g.fillStyle = ivory; for (let y = 4.3; y < 6.4; y += 0.22) for (const s of [-1, 1]) { const d = s * (0.44 + (0.28 * (y - 4.2)) / 2.3); g.beginPath(); g.arc(T.X(d, y), T.Y(y), 7, 0, TAU); g.fill(); }
  // 주황 리본 + 금 브로치
  bowShape(g, T, 0, 5.85, 0.72, orange, shadeHex(orange, -40));
  g.fillStyle = shadeHex(gold, -20); g.fillRect(T.X(-0.17, 5.2), T.Y(5.38), T.dx(0.34, 5.2), T.Y(5.0) - T.Y(5.38));
  g.fillStyle = shadeHex(gold, 20); g.fillRect(T.X(-0.1, 5.2), T.Y(5.3), T.dx(0.2, 5.2), T.Y(5.08) - T.Y(5.3));
}

// 3 블루 에이프런: 하늘색 원피스 (흰 가슴판 · 앞치마 · 검정 리본은 입체) · 치마 아래 짙은 물결 밑단
function pinafore(g, T, [blue, , , , dark]) {
  g.fillStyle = blue; g.fillRect(0, 0, T.W, T.H);
  vlines(g, T, 0.28, 3, shadeHex(blue, -10), -2.5, 2.4);
  band(g, T, -2.5, -1.85, dark); scallops(g, T, -1.85, 0.3, 10, dark);
}

// 4 레드 리본: 파란 몸판 (세로 주름 · 밝은 결) · 빨간 칼라 날개 + 흰 목 띠 · 흰 하트 단추 둘
//  노란 치마 (촘촘한 주름 선) · 밑단 위 짙은 갈색 줄 + 연한 띠 (큰 빨간 허리 리본은 입체)
function snowdress(g, T, [blue, yellow, white, red, blueDark, yellowDark, hemDark]) {
  g.fillStyle = yellow; g.fillRect(0, 0, T.W, T.H);
  vlines(g, T, 0.11, 4, yellowDark, -2.5, 2.5);
  vlines(g, T, 0.11, 2, shadeHex(yellow, 14), -2.5, 2.5, 0.03);
  band(g, T, -1.76, -1.62, hemDark); band(g, T, -2.5, -1.76, shadeHex(yellow, -6)); band(g, T, -2.5, -1.98, hemDark);
  band(g, T, 2.45, 7, blue);
  vlines(g, T, 0.16, 5, blueDark, 2.45, 5.9); vlines(g, T, 0.16, 2, shadeHex(blue, 22), 2.45, 5.9, 0.05);
  band(g, T, 2.45, 2.62, blueDark);
  // 흰 목 띠 + 빨간 칼라 날개 (앞)
  g.fillStyle = white; g.fillRect(T.XA(-0.9), T.Y(6.6), T.XA(0.9) - T.XA(-0.9), T.Y(6.12) - T.Y(6.6));
  for (const s of [-1, 1]) { g.fillStyle = red; g.beginPath(); g.ellipse(T.X(s * 0.5, 6.32), T.Y(6.32), T.dx(0.56, 6.1), 78, s * -0.18, 0, Math.PI); g.fill(); }
  // 하트 단추
  for (const y of [5.05, 4.3]) {
    const x = T.X(0, y), yy = T.Y(y), r = T.dx(0.2, y);
    g.fillStyle = white; g.beginPath(); g.arc(x - r * 0.55, yy - r * 0.3, r * 0.6, 0, TAU); g.arc(x + r * 0.55, yy - r * 0.3, r * 0.6, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(x - r * 1.1, yy - r * 0.1); g.lineTo(x + r * 1.1, yy - r * 0.1); g.lineTo(x, yy + r * 1.1); g.closePath(); g.fill();
  }
}

// 5 미드나잇 도트: 남색 몸판 (밝은 세로줄) · 네모난 목선 위 흰 슈미즈 (레이스 아랫단) + 짙은 가는 어깨끈 · 가운데 흰 단추 넷 · 흰 허리 띠
//  치마는 네 가지 파랑 세로 판이 번갈아 · 아래쪽에 큰 흰 물방울 (밑단 흰 레이스는 입체)
function dotdress(g, T, [navy, stripe, white, belt, p1, p2, p3]) {
  const panels = [navy, p1, p2, p3], step = TAU / 16;
  for (let i = 0; i < 16; i++) { g.fillStyle = panels[i % 4]; g.fillRect(T.XA(-Math.PI + i * step), 0, T.XA(step) - T.XA(0) + 1, T.H); }
  vlines(g, T, step, 2, shadeHex(navy, -20), -2.5, 2.5);
  const seeded = (i, k) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  g.fillStyle = white;
  for (let i = 0; i < 46; i++) { const a = -Math.PI + seeded(i, 1) * TAU, y = -1.9 + seeded(i, 2) ** 1.6 * 1.7; g.beginPath(); g.arc(T.XA(a), T.Y(y), 6 + seeded(i, 3) * 5, 0, TAU); g.fill(); }
  band(g, T, 2.3, 7, navy); vlines(g, T, 0.2, 4, stripe, 2.3, 7); vlines(g, T, 0.2, 2, shadeHex(stripe, 18), 2.3, 7, 0.06);
  band(g, T, 2.3, 2.72, belt); g.fillStyle = shadeHex(belt, -18); g.fillRect(0, T.Y(2.72), T.W, 3); g.fillRect(0, T.Y(2.3) - 3, T.W, 3);
  // 흰 슈미즈 (목선 ~ 5.55) 아랫단 레이스 · 어깨끈
  band(g, T, 5.6, 7, white); scallops(g, T, 5.6, 0.14, 8, white, false);
  g.fillStyle = shadeHex(navy, -10); for (const s of [-1, 1]) for (const a of [0.78, Math.PI - 0.78]) g.fillRect(T.XA(s * a) - 3, T.Y(6.6), 6, T.Y(5.55) - T.Y(6.6));
  for (const y of [5.25, 4.75, 4.25, 3.75]) dot(g, T, 0, y, 7, white);
}

// 6 브라운 클래식: 짙은 갈색 조끼 (가운데 크림 레이스업 · 아래 크림 말굽 장식 · 가슴 양옆 크림 삼각) · 목까지 흰 블라우스 (단추 둘)
//  올리브 치마에 굵은 크림 줄 · 가는 짙은 줄이 번갈아 · 밑단 짙은 꽃잎 물결 띠
function stripedress(g, T, [vest, , cream, white, laceDark, olive, darkStripe]) {
  g.fillStyle = olive; g.fillRect(0, 0, T.W, T.H);
  vlines(g, T, 0.5, 14, cream, -2.5, 2.4); vlines(g, T, 0.5, 6, darkStripe, -2.5, 2.4, 0.25);
  band(g, T, -2.5, -1.82, shadeHex(olive, -30)); scallops(g, T, -1.82, 0.45, 18, shadeHex(olive, -30));
  band(g, T, 2.3, 7, vest); band(g, T, 2.3, 2.55, shadeHex(vest, -16));
  // 흰 블라우스: 목 ~ 4.7 · 앞 ±0.5 · 아랫단 둥근 레이스 · 단추 둘
  poly(g, T, [[-0.62, 6.6], [0.62, 6.6], [0.5, 4.75], [-0.5, 4.75]], white);
  scallops(g, T, 6.38, 0.1, 6, white, false);
  for (const y of [6.0, 5.55]) dot(g, T, 0, y, 5, laceDark);
  // 크림 레이스업 (블라우스 아래 ~ 허리) · 끝 고리 · 말굽 장식 · 양옆 삼각
  g.strokeStyle = cream; g.lineWidth = 6;
  const n = 3, y0 = 4.7, y1 = 2.85;
  for (let i = 0; i < n; i++) {
    const ya = y0 + ((y1 - y0) * i) / n, yb = y0 + ((y1 - y0) * (i + 1)) / n;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(T.X(-0.32 * s, ya), T.Y(ya)); g.lineTo(T.X(0.32 * s, yb), T.Y(yb)); g.stroke(); }
    for (const s of [-1, 1]) dot(g, T, s * 0.34, ya, 6, shadeHex(cream, -20));
  }
  g.lineWidth = 9; g.beginPath(); g.arc(T.X(0, 2.65), T.Y(2.65), T.dx(0.24, 2.65), Math.PI * 1.05, Math.PI * 1.95); g.stroke();
  for (const s of [-1, 1]) poly(g, T, [[s * 0.62, 4.55], [s * 0.95, 4.7], [s * 0.85, 4.25]], cream);
}

export function shadeHex(hex, d) {
  const n = parseInt(hex.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
}

export const DRESS_PAINTERS = { princess, dirndl, pinafore, snowdress, dotdress, stripedress };
