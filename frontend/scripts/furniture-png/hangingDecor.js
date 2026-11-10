// 논현 가구 그림 [매다는 장식]: 원목 링 펜던트 · 실버 펜던트 · 나무 새 모빌 · 뻐꾸기 시계 · 수채화 풍경 액자 · 사진 액자
//  천장걸이는 위 천장 받침 → 줄 → 물건 (아래 끝 ≈ 940) · 벽걸이 · 탁상은 통째로 칸 안 · 조명은 가장자리만 빛 번짐 · 글자 · 숫자 없음
import { TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse, glow } from './kit.js';

const CX = 512;
// 은빛 · 짙은 물건 테두리 (차가운 회색)
const COOL = '#8e949c';
// 칠 + 테두리 (지금 경로)
const paint = (g, fill, c, w = 6) => { g.fillStyle = fill; g.fill(); if (c) { g.lineJoin = 'round'; g.strokeStyle = c; g.lineWidth = w; g.stroke(); } };
// 선 (둥근 끝)
const line = (g, pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
// 테두리 있는 줄 (끈 · 사슬)
const cord = (g, pts, w, c, o = OUTLINE(c)) => { line(g, pts, w + 6, o); line(g, pts, w, c); };
// 원기둥 옆면 가로 음영 (왼 그늘 → 밝음 → 오른 그늘)
const cylGrad = (g, x0, x1, c, k = 1) => hgrad(g, x0, x1, [[0, hex(c, Math.round(-30 * k))], [0.28, hex(c, Math.round(26 * k))], [0.6, c], [1, hex(c, Math.round(-50 * k))]]);
// 천장 받침 (둥근 판 · 작은 목) · 아래 끝 y = 96
function ceilingCap(g, x, c, o = OUTLINE(c)) {
  rrect(g, x - 46, 50, 92, 22, 8); paint(g, vgrad(g, 50, 72, [[0, hex(c, 40)], [1, c]]), o, 5);
  rrect(g, x - 13, 68, 26, 30, 8); paint(g, vgrad(g, 68, 98, [[0, hex(c, 30)], [1, hex(c, -12)]]), o, 5);
}

// ---------- ㉒ 원목 링 펜던트 ----------
//  원목 띠 셋 (위 좁음 · 가운데 넓음 · 아래 중간) 이 틈을 두고 쌓임 · 위 뚜껑 · 검은 줄 · 띠 안쪽 · 틈은 은은한 빛 · 띠 사이 받침 조각
function woodRingPendant(g, [WD, SH, CORD, LT]) {
  const O = OUTLINE(SH);
  // 띠: 가운데 x · 위 y0 · 아래 y1 · 가로 반지름 rx (타원 납작 0.2)
  const bands = [[CX, 420, 520, 205], [CX, 556, 690, 352], [CX, 728, 848, 286]];
  const ry = (rx) => rx * 0.2;
  // 빛 번짐 (뒤 · 가장자리만) · 빛 덩이 (틈 사이로 보이는 안쪽)
  glow(g, CX, 630, 380, LT, 0.6);
  glow(g, CX, 640, 320, '#ffe6b0', 0.3);
  // 줄 · 받침 · 줄 잡이
  ceilingCap(g, CX, CORD, '#121214');
  cord(g, [[CX, 96], [CX, 392]], 7, hex(CORD, 20), '#121214');
  rrect(g, CX - 26, 372, 52, 44, 10); paint(g, vgrad(g, 372, 416, [[0, hex(CORD, 40)], [1, CORD]]), '#121214', 5);
  // 안쪽 빛 덩이: 위 띠 ~ 아래 띠 사이 (틈으로 보임)
  g.beginPath(); g.ellipse(CX, 640, 250, 230, 0, 0, TAU);
  const lg = g.createRadialGradient(CX, 640, 20, CX, 640, 250); lg.addColorStop(0, '#ffffff'); lg.addColorStop(0.5, LT); lg.addColorStop(1, rgba(LT, 0));
  g.fillStyle = lg; g.fill();
  // 아래 띠부터 위로 (위 띠가 앞에 겹침)
  for (let i = bands.length - 1; i >= 0; i--) {
    const [x, y0, y1, rx] = bands[i], r = ry(rx);
    // 안쪽 (위 열린 곳 · 먼 안벽이 빛남) — 맨 위 띠는 뚜껑
    g.beginPath(); g.ellipse(x, y0, rx, r, 0, 0, TAU);
    if (i === 0) paint(g, vgrad(g, y0 - r, y0 + r, [[0, hex(WD, 34)], [1, hex(WD, 8)]]), O, 6);
    else {
      const ig = g.createRadialGradient(x, y0 + r * 0.4, 10, x, y0, rx); ig.addColorStop(0, '#fffaf0'); ig.addColorStop(0.6, LT); ig.addColorStop(1, mix(LT, WD, 0.45));
      paint(g, ig, O, 6);
      // 먼 안벽 두께 (테두리 안쪽 띠)
      g.save(); g.beginPath(); g.ellipse(x, y0, rx, r, 0, 0, TAU); g.clip();
      g.beginPath(); g.ellipse(x, y0 + 7, rx - 12, r - 4, 0, Math.PI, 0); g.strokeStyle = rgba(WD, 0.9); g.lineWidth = 10; g.stroke(); g.restore();
    }
    // 앞면: 위 타원 앞 반 → 오른 옆 → 아래 타원 앞 반
    g.beginPath(); g.ellipse(x, y0, rx, r, 0, 0, Math.PI); g.lineTo(x - rx, y1); g.ellipse(x, y1, rx, r, 0, Math.PI, 0, true); g.closePath();
    paint(g, cylGrad(g, x - rx, x + rx, WD, 0.8), O, 6);
    // 나뭇결 (가로 옅은 줄) · 아래 가장자리 그늘 · 위 가장자리 빛
    g.save(); g.clip();
    for (let k = 0; k < 4; k++) { const yy = y0 + (y1 - y0) * (0.25 + k * 0.18); g.beginPath(); g.ellipse(x, yy, rx, r, 0, 0.15, Math.PI - 0.15); g.strokeStyle = rgba(SH, 0.28); g.lineWidth = 3; g.stroke(); }
    g.beginPath(); g.ellipse(x, y1 - 4, rx, r, 0, 0, Math.PI); g.strokeStyle = rgba(hex(SH, -10), 0.6); g.lineWidth = 14; g.stroke();
    g.beginPath(); g.ellipse(x, y0 + 6, rx - 4, r, 0, 0.2, Math.PI - 0.2); g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 6; g.stroke();
    g.restore();
    // 띠 아래 끝이 빛을 받아 살짝 밝음 (가장자리 빛)
    g.save(); g.globalCompositeOperation = 'lighter'; g.beginPath(); g.ellipse(x, y1 + r * 0.6, rx * 0.8, r * 1.1, 0, 0, TAU); g.fillStyle = rgba(LT, 0.12); g.fill(); g.restore();
  }
  // 띠 사이 받침 조각 (틈마다 둘 · 앞쪽)
  for (const [y, xs, h] of [[566, 150, 60], [754, 210, 38]]) for (const s of [-1, 1]) {
    rrect(g, CX + s * xs - 13, y - h / 2, 26, h, 6); paint(g, cylGrad(g, CX + s * xs - 13, CX + s * xs + 13, SH, 0.6), O, 5);
  }
  // 뚜껑 위 반짝 · 줄 잡이 다시 (뚜껑 위)
  rrect(g, CX - 26, 372, 52, 50, 10); paint(g, vgrad(g, 372, 422, [[0, hex(CORD, 40)], [1, CORD]]), '#121214', 5);
  ellipse(g, CX - 110, 418, 40, 8, 'rgba(255,255,255,0.45)', 0);
}

// ---------- ㉓ 실버 펜던트 ----------
//  넓고 얕은 고깔 금속 갓 (작은 목 · 둥근 어깨 · 아래로 벌어짐 · 말린 테) · 아래로 은은한 빛 (갓 아래 가장자리 번짐)
function silverPendant(g, [MT, SH, LT]) {
  const O = mix(COOL, '#5e646c', 0.5), RY = 820, RX = 430, rr = 66;
  // 빛 번짐 (갓 아래 · 가장자리)
  glow(g, CX, RY - 120, 500, LT, 0.5);
  glow(g, CX, RY + 40, 150, '#ffffff', 0.35);
  ceilingCap(g, CX, SH, O);
  cord(g, [[CX, 96], [CX, 330]], 6, '#55555c', '#2e2e34');
  // 목 · 어깨
  rrect(g, CX - 40, 318, 80, 64, 14); paint(g, cylGrad(g, CX - 40, CX + 40, MT), O, 6);
  g.beginPath(); g.ellipse(CX, 384, 76, 18, 0, 0, TAU); paint(g, cylGrad(g, CX - 76, CX + 76, SH), O, 6);
  // 갓 몸: 어깨에서 아래로 벌어지는 곡선 → 테 타원 앞 반
  // 옆 윤곽 (반쪽 · 위 → 아래): 어깨 아래 살짝 오목 → 아래로 넓게 벌어짐
  const half = [[74, 392], [86, 430], [120, 488], [190, 560], [280, 640], [370, 730], [RX, RY]];
  const seg = (pts) => { for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2); g.lineTo(...pts[pts.length - 1]); };
  g.beginPath(); g.moveTo(CX - half[0][0], half[0][1]);
  seg(half.map(([x, y]) => [CX - x, y]));
  g.ellipse(CX, RY, RX, rr, 0, Math.PI, 0, true);
  seg(half.slice().reverse().map(([x, y]) => [CX + x, y]));
  g.closePath();
  const mg = hgrad(g, CX - RX, CX + RX, [[0, hex(SH, -10)], [0.18, MT], [0.34, hex(MT, 42)], [0.5, hex(MT, 14)], [0.78, MT], [1, hex(SH, -26)]]);
  paint(g, mg, O, 7);
  // 위 밝은 빛 · 아래로 그늘 (세로) · 반짝 줄
  g.save(); g.clip();
  g.fillStyle = vgrad(g, 390, RY + rr, [[0, 'rgba(255,255,255,0.28)'], [0.55, 'rgba(255,255,255,0)'], [1, rgba(hex(SH, -30), 0.25)]]); g.fillRect(CX - RX - 10, 380, RX * 2 + 20, RY - 300);
  line(g, [[CX - 70, 450], [CX - 180, 610], [CX - 270, 760]], 22, 'rgba(255,255,255,0.4)');
  line(g, [[CX - 52, 470], [CX - 120, 580]], 9, 'rgba(255,255,255,0.7)');
  g.restore();
  // 아래 테: 안쪽 빛 (테 아래로 살짝 보이는 밝은 속) · 말린 테
  g.beginPath(); g.ellipse(CX, RY + 4, RX - 8, rr - 10, 0, 0.05, Math.PI - 0.05); g.strokeStyle = rgba('#fffaf0', 0.9); g.lineWidth = 12; g.stroke();
  g.beginPath(); g.ellipse(CX, RY, RX, rr, 0, 0, Math.PI); g.strokeStyle = O; g.lineWidth = 26; g.stroke();
  g.beginPath(); g.ellipse(CX, RY, RX, rr, 0, 0, Math.PI); g.strokeStyle = hgrad(g, CX - RX, CX + RX, [[0, hex(SH, -10)], [0.35, hex(MT, 40)], [1, SH]]); g.lineWidth = 14; g.stroke();
  // 아래 가장자리 빛 (테 밑 · 은은히)
  g.save(); g.globalCompositeOperation = 'lighter'; g.beginPath(); g.ellipse(CX, RY + rr + 18, RX * 0.72, 30, 0, 0, TAU); g.fillStyle = rgba(LT, 0.22); g.fill(); g.restore();
}

// ---------- ㉘ 나무 새 모빌 ----------
//  천장에서 줄 하나 → 매듭 → 두 갈래 줄 · 옆모습 원목 새 (오른쪽을 봄) · 두 날개를 위로 펼침 (먼 날개 짙게 뒤 · 가까운 날개 앞) · 부채 꼬리
function wing(g, x, y, len, wid, a, c, o) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.beginPath(); g.moveTo(0, -wid * 0.5);
  g.bezierCurveTo(len * 0.35, -wid * 0.62, len * 0.8, -wid * 0.36, len, wid * 0.04);
  g.bezierCurveTo(len * 0.86, wid * 0.42, len * 0.4, wid * 0.58, 0, wid * 0.5); g.closePath();
  paint(g, hgrad(g, 0, len, [[0, hex(c, -14)], [0.5, hex(c, 10)], [1, hex(c, -6)]]), o, 6);
  // 깃 결 (옅은 줄)
  for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(len * (0.3 + k * 0.18), -wid * 0.3); g.quadraticCurveTo(len * (0.38 + k * 0.18), 0, len * (0.32 + k * 0.18), wid * 0.32); g.strokeStyle = rgba(hex(c, -50), 0.35); g.lineWidth = 3; g.stroke(); }
  g.beginPath(); g.moveTo(len * 0.1, -wid * 0.26); g.quadraticCurveTo(len * 0.5, -wid * 0.42, len * 0.85, -wid * 0.08); g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 6; g.lineCap = 'round'; g.stroke();
  g.restore();
}
function woodBirdMobile(g, [WD, SH, STR]) {
  const O = OUTLINE(SH), KY = 330, BY = 760;
  ceilingCap(g, CX, '#d8d2c6', mix(COOL, '#a89a88', 0.5));
  cord(g, [[CX, 96], [CX, KY]], 3, STR, hex(STR, -50));
  // 먼 날개 (뒤 · 짙음): 몸 가운데 위에서 왼위로
  wing(g, CX - 10, BY - 50, 330, 120, -2.2, mix(WD, SH, 0.6), O);
  // 꼬리: 몸 뒤 (왼) 로 부채
  g.save(); g.translate(CX - 230, BY + 18); g.rotate(Math.PI + 0.18);
  g.beginPath(); g.moveTo(0, -26); g.bezierCurveTo(60, -40, 130, -62, 160, -48); g.quadraticCurveTo(170, 0, 160, 48); g.bezierCurveTo(130, 62, 60, 40, 0, 26); g.closePath();
  paint(g, hgrad(g, 0, 160, [[0, SH], [1, hex(SH, 14)]]), O, 6);
  for (const t of [-0.5, 0, 0.5]) { g.beginPath(); g.moveTo(30, t * 18); g.lineTo(150, t * 70); g.strokeStyle = rgba(hex(SH, -45), 0.4); g.lineWidth = 3; g.stroke(); }
  g.restore();
  // 몸: 뒤가 가는 방추형 (오른쪽이 머리)
  g.beginPath(); g.moveTo(CX - 250, BY + 22);
  g.bezierCurveTo(CX - 150, BY - 40, CX + 40, BY - 78, CX + 170, BY - 66);
  g.bezierCurveTo(CX + 250, BY - 58, CX + 270, BY + 10, CX + 200, BY + 46);
  g.bezierCurveTo(CX + 100, BY + 96, CX - 120, BY + 90, CX - 250, BY + 22); g.closePath();
  paint(g, vgrad(g, BY - 80, BY + 96, [[0, hex(WD, 26)], [0.55, WD], [1, hex(SH, -6)]]), O, 7);
  // 머리 둥근 볼록 · 부리 · 눈
  g.beginPath(); g.arc(CX + 196, BY - 50, 74, 0, TAU); paint(g, vgrad(g, BY - 124, BY + 24, [[0, hex(WD, 30)], [1, WD]]), O, 7);
  g.save(); g.beginPath(); g.arc(CX + 196, BY - 50, 71, 0, TAU); g.clip(); g.beginPath(); g.ellipse(CX + 150, BY + 4, 110, 60, 0, 0, TAU); g.fillStyle = vgrad(g, BY - 70, BY + 60, [[0, hex(WD, 18)], [1, WD]]); g.fill(); g.restore();
  g.beginPath(); g.moveTo(CX + 258, BY - 72); g.quadraticCurveTo(CX + 312, BY - 58, CX + 334, BY - 44); g.quadraticCurveTo(CX + 300, BY - 30, CX + 262, BY - 26); g.closePath();
  paint(g, vgrad(g, BY - 72, BY - 26, [[0, hex(SH, 10)], [1, hex(SH, -24)]]), O, 6);
  g.beginPath(); g.arc(CX + 222, BY - 66, 11, 0, TAU); paint(g, '#3a2a20', null);
  ellipse(g, CX + 218, BY - 70, 4, 3.5, 'rgba(255,255,255,0.85)');
  // 몸 결 · 반짝
  for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(CX - 200 + k * 30, BY + 30 + k * 10); g.quadraticCurveTo(CX - 20, BY + 50 + k * 8, CX + 140, BY + 30 + k * 6); g.strokeStyle = rgba(hex(SH, -30), 0.22); g.lineWidth = 3; g.stroke(); }
  line(g, [[CX - 130, BY - 14], [CX + 20, BY - 52], [CX + 140, BY - 56]], 10, 'rgba(255,255,255,0.32)');
  ellipse(g, CX + 170, BY - 96, 20, 10, 'rgba(255,255,255,0.5)', -0.4);
  // 가까운 날개 (앞): 몸 가운데에서 오른위로 · 끝이 살짝 뒤로
  wing(g, CX - 40, BY - 30, 360, 130, -1.05, WD, O);
  // 두 갈래 줄: 매듭 → 몸 앞 · 뒤 (날개 위로 지나감)
  cord(g, [[CX, KY], [CX - 150, BY - 46]], 3, STR, hex(STR, -50));
  cord(g, [[CX, KY], [CX + 120, BY - 70]], 3, STR, hex(STR, -50));
  g.beginPath(); g.arc(CX, KY, 9, 0, TAU); paint(g, STR, hex(STR, -50), 4);
}

// ---------- ㉗ 뻐꾸기 시계 ----------
//  뾰족 지붕 (처마가 나온 두 판 · 박공) · 네모 몸통 · 흰 문자판 (눈금 · 바늘 · 숫자 없음) · 아래 좁아지는 추 상자 · 사슬 둘 + 솔방울 추 · 진자
function cuckooClock(g, [WD, SH, DL, HD]) {
  const O = OUTLINE(SH), K = 820, Y = (m) => BASE_Y - (m - 1.38) * K, X = (m) => CX + m * K;
  const CY = Y(2.0), BT = Y(2.18), BB = Y(1.82), HW = 0.18 * K;
  // 사슬 · 추 · 진자 (몸 뒤에서 내려옴)
  for (const [x, y] of [[-0.075, 1.48], [0.075, 1.56]]) {
    const px = X(x), wy = Y(y);
    for (let yy = Y(1.66); yy < wy - 50; yy += 16) { g.beginPath(); g.ellipse(px, yy, 5, 8, 0, 0, TAU); g.strokeStyle = HD; g.lineWidth = 3.5; g.stroke(); }
    // 솔방울 추 (둥근 끝 원기둥 · 비늘 줄)
    rrect(g, px - 22, wy - 54, 44, 108, 20); paint(g, cylGrad(g, px - 22, px + 22, SH, 0.9), O, 6);
    for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(px - 18, wy - 36 + k * 22); g.quadraticCurveTo(px, wy - 26 + k * 22, px + 18, wy - 36 + k * 22); g.strokeStyle = rgba(hex(SH, -50), 0.45); g.lineWidth = 3; g.stroke(); }
    rrect(g, px - 10, wy - 66, 20, 14, 4); paint(g, HD, '#1e1e22', 3);
  }
  line(g, [[CX, Y(1.64)], [CX, Y(1.47)]], 12, O); line(g, [[CX, Y(1.64)], [CX, Y(1.47)]], 6, SH);
  g.beginPath(); g.arc(CX, Y(1.45), 34, 0, TAU); paint(g, vgrad(g, Y(1.45) - 34, Y(1.45) + 34, [[0, hex(SH, 26)], [1, hex(SH, -20)]]), O, 6);
  ellipse(g, CX - 10, Y(1.45) - 12, 10, 6, 'rgba(255,255,255,0.55)', -0.5);
  // 추 상자: 위 넓고 아래로 좁아지는 육각
  const pb = BB, pts = [[-0.14, 0], [0.14, 0], [0.12, -0.13], [0.05, -0.2], [-0.05, -0.2], [-0.12, -0.13]].map(([x, y]) => [X(x), pb - y * K]);
  poly(g, pts); paint(g, vgrad(g, pb, pb + 0.2 * K, [[0, hex(WD, 4)], [1, hex(WD, -22)]]), O, 6);
  g.save(); poly(g, pts); g.clip(); line(g, [[X(-0.09), pb + 20], [X(-0.06), pb + 0.16 * K]], 8, 'rgba(255,255,255,0.3)'); g.restore();
  // 몸통 (오른 옆 두께 살짝) · 앞판
  rrect(g, CX - HW + 10, BT + 4, HW * 2, BB - BT, 12); paint(g, hex(SH, -10), O, 6);
  rrect(g, CX - HW, BT, HW * 2, BB - BT, 12); paint(g, hgrad(g, CX - HW, CX + HW, [[0, hex(WD, -8)], [0.3, hex(WD, 18)], [0.7, WD], [1, hex(WD, -20)]]), O, 6);
  // 아래 받침 띠
  rrect(g, CX - HW - 10, BB - 14, HW * 2 + 20, 26, 8); paint(g, vgrad(g, BB - 14, BB + 12, [[0, hex(SH, 16)], [1, hex(SH, -16)]]), O, 6);
  // 지붕: 박공 삼각 → 두 지붕판 (처마 · 두께) · 용마루 구슬
  const PK = Y(2.395), EV = Y(2.15), EX = 0.25 * K;
  poly(g, [[CX - HW + 4, BT + 4], [CX + HW - 4, BT + 4], [CX, PK + 36]]); paint(g, vgrad(g, PK, BT, [[0, hex(WD, 10)], [1, hex(WD, -14)]]), O, 6);
  for (const s of [-1, 1]) {
    const p = [[CX, PK - 14], [CX + s * (EX + 40), EV - 4], [CX + s * (EX + 40), EV + 48], [CX, PK + 40]];
    poly(g, p); paint(g, vgrad(g, PK, EV + 48, [[0, hex(SH, 22)], [1, hex(SH, -12)]]), O, 6);
    line(g, [[CX + s * (EX + 36), EV + 42], [CX, PK + 34]], 8, rgba(hex(SH, -40), 0.35)); // 처마 아래 그늘
    // 지붕판 위 빛 · 판 결
    line(g, [[CX + s * 30, PK + 2], [CX + s * (EX + 20), EV + 8]], 7, 'rgba(255,255,255,0.35)');
    for (let k = 1; k < 4; k++) { const t = k / 4; line(g, [[CX + s * (EX + 40) * t + s * 8, PK + (EV - PK) * t - 2], [CX + s * (EX + 40) * t + s * 8, PK + (EV - PK) * t + 40]], 3, rgba(hex(SH, -40), 0.3)); }
  }
  g.beginPath(); g.arc(CX, PK - 14, 20, 0, TAU); paint(g, vgrad(g, PK - 34, PK + 6, [[0, hex(SH, 30)], [1, SH]]), O, 5);
  // 문자판: 테 · 흰 판 · 눈금 열둘 · 바늘 둘 · 가운데 꼭지
  const R = 0.135 * K;
  g.beginPath(); g.arc(CX, CY, R, 0, TAU); paint(g, vgrad(g, CY - R, CY + R, [[0, hex(SH, 14)], [1, hex(SH, -18)]]), O, 6);
  g.beginPath(); g.arc(CX, CY, R - 14, 0, TAU);
  const fg = g.createRadialGradient(CX - 30, CY - 36, 10, CX, CY, R - 14); fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.75, DL); fg.addColorStop(1, mix(DL, SH, 0.3));
  paint(g, fg, mix(SH, DL, 0.3), 4);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU, big = k % 3 === 0, r1 = R - 26, r0 = r1 - (big ? 18 : 9);
    line(g, [[CX + Math.sin(a) * r0, CY - Math.cos(a) * r0], [CX + Math.sin(a) * r1, CY - Math.cos(a) * r1]], big ? 7 : 4, mix(DL, HD, 0.55));
  }
  const hand = (a, len, w) => { g.beginPath(); g.moveTo(CX + Math.cos(a) * w, CY + Math.sin(a) * w); g.lineTo(CX + Math.sin(a) * len, CY - Math.cos(a) * len); g.lineTo(CX - Math.cos(a) * w, CY - Math.sin(a) * w); g.closePath(); g.fillStyle = HD; g.fill(); };
  hand(-TAU * 0.18, 50, 7); hand(TAU * 0.37, 72, 5);
  g.beginPath(); g.arc(CX, CY, 9, 0, TAU); paint(g, HD, '#1e1e22', 2);
  ellipse(g, CX - 40, CY - 44, 22, 9, 'rgba(255,255,255,0.6)', -0.7);
  // 몸통 반짝
  line(g, [[CX - HW + 22, BT + 30], [CX - HW + 22, BB - 34]], 7, 'rgba(255,255,255,0.3)');
}

// ---------- ㉙ 수채화 풍경 액자 ----------
//  금빛 액자 (둥근 테 · 안쪽 홈 · 아래 두께) · 미색 바탕에 번진 수채 풍경 (하늘 · 언덕 · 나무 둘 · 작은 집 · 꽃 점)
function watercolorFrame(g, [FR, PB, GR, SK, RF]) {
  const O = OUTLINE(FR), W = 820, H = 666, x0 = CX - W / 2, y0 = BASE_Y - H, T = 78;
  // 아래 · 오른 두께 · 테
  rrect(g, x0 + 8, y0 + 10, W, H, 18); paint(g, hex(FR, -50), O, 6);
  rrect(g, x0, y0, W, H, 18); paint(g, vgrad(g, y0, y0 + H, [[0, hex(FR, 30)], [0.5, FR], [1, hex(FR, -24)]]), O, 6);
  // 테 볼록 (안쪽 · 바깥 빛 줄) · 안쪽 홈
  rrect(g, x0 + 16, y0 + 16, W - 32, H - 32, 12); g.strokeStyle = rgba('#ffffff', 0.4); g.lineWidth = 6; g.stroke();
  rrect(g, x0 + 34, y0 + 34, W - 68, H - 68, 10); g.strokeStyle = rgba(hex(FR, -40), 0.45); g.lineWidth = 5; g.stroke();
  rrect(g, x0 + T - 14, y0 + T - 14, W - (T - 14) * 2, H - (T - 14) * 2, 6); paint(g, vgrad(g, y0 + T, y0 + H - T, [[0, hex(FR, -36)], [1, hex(FR, -10)]]), O, 5);
  // 그림: 바탕 · 번진 얼룩 (안쪽 잘라 칠함)
  const px = x0 + T, py = y0 + T, pw = W - T * 2, ph = H - T * 2;
  rrect(g, px, py, pw, ph, 4); g.fillStyle = PB; g.fill();
  g.save(); rrect(g, px, py, pw, ph, 4); g.clip();
  const blob = (x, y, rx, ry, c, a) => { g.globalAlpha = a; ellipse(g, px + x * pw, py + y * ph, rx * pw, ry * ph, c); };
  for (let i = 0; i < 9; i++) blob(0.12 + i * 0.1, 0.18 + (i % 3) * 0.05, 0.13, 0.12, SK, 0.22);
  for (let i = 0; i < 8; i++) blob(i * 0.14, 0.76 + (i % 2) * 0.03, 0.2, 0.14, GR, 0.3);
  blob(0.5, 0.96, 0.62, 0.15, GR, 0.36);
  // 작은 집 (벽 · 지붕 · 문 · 창)
  g.globalAlpha = 0.9; g.fillStyle = '#f2ead8'; g.fillRect(px + 0.52 * pw, py + 0.52 * ph, 0.19 * pw, 0.21 * ph);
  poly(g, [[px + 0.495 * pw, py + 0.54 * ph], [px + 0.615 * pw, py + 0.39 * ph], [px + 0.735 * pw, py + 0.54 * ph]]); g.fillStyle = RF; g.fill();
  g.fillStyle = 'rgba(150,120,100,0.65)'; g.fillRect(px + 0.585 * pw, py + 0.61 * ph, 0.05 * pw, 0.12 * ph);
  g.fillStyle = rgba(SK, 0.95); g.fillRect(px + 0.54 * pw, py + 0.58 * ph, 0.035 * pw, 0.05 * ph);
  // 나무 둘 (줄기 · 번진 잎 덩이)
  g.globalAlpha = 0.8; g.fillStyle = '#a88a68'; g.fillRect(px + 0.255 * pw, py + 0.48 * ph, 0.026 * pw, 0.28 * ph); g.fillRect(px + 0.81 * pw, py + 0.55 * ph, 0.022 * pw, 0.22 * ph);
  for (let i = 0; i < 6; i++) blob(0.27 + Math.cos(i) * 0.07, 0.38 + Math.sin(i * 2) * 0.07, 0.095, 0.11, GR, 0.42);
  for (let i = 0; i < 5; i++) blob(0.82 + Math.cos(i * 1.7) * 0.05, 0.47 + Math.sin(i * 2.3) * 0.05, 0.065, 0.08, GR, 0.45);
  blob(0.26, 0.33, 0.055, 0.05, '#c8dca8', 0.55);
  for (let i = 0; i < 12; i++) blob(0.06 + i * 0.08, 0.86 + (i % 3) * 0.035, 0.012, 0.016, RF, 0.85);
  g.globalAlpha = 1;
  // 종이 결 (옅은 얼룩 테)
  rrect(g, px, py, pw, ph, 4); g.strokeStyle = rgba(hex(PB, -30), 0.5); g.lineWidth = 10; g.stroke();
  g.restore();
  // 테 반짝
  line(g, [[x0 + 40, y0 + 22], [x0 + W * 0.45, y0 + 22]], 7, 'rgba(255,255,255,0.5)');
  line(g, [[x0 + 22, y0 + 50], [x0 + 22, y0 + H * 0.4]], 6, 'rgba(255,255,255,0.4)');
}

// ---------- ㉝ 사진 액자 (탁상) ----------
//  짙은 작은 액자가 뒤로 살짝 기대 섬 (위가 조금 좁음 · 아래 두께) · 흑백 사진 (흐린 사람 모양 · 글자 없음) · 사진 위 유리 반짝
function photoFrame(g, [FR, P]) {
  const O = '#1c1c20', BW = 300, TW = 284, TOP = 160, BOT = BASE_Y - 22, T = 70;
  const pt = (u, v) => { const w = BW + (TW - BW) * (1 - v); return [CX + u * w, TOP + (BOT - TOP) * v]; }; // u -1..1 · v 0(위)..1(아래)
  const quad = (u0, v0, u1, v1) => poly(g, [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)]);
  // 받침 발 (뒤 · 양옆으로 살짝) · 아래 두께
  rrect(g, CX - 70, BASE_Y - 26, 140, 26, 8); paint(g, hex(FR, -10), O, 5);
  poly(g, [pt(-1, 1), pt(1, 1), [CX + BW + 4, BASE_Y + 2], [CX - BW - 4, BASE_Y + 2]]); paint(g, hex(FR, -16), O, 6);
  // 테
  quad(-1, 0, 1, 1); paint(g, vgrad(g, TOP, BOT, [[0, hex(FR, 30)], [0.5, FR], [1, hex(FR, -10)]]), O, 7);
  // 안쪽 턱 (그늘)
  const iu = 1 - T / BW, iv = T / (BOT - TOP);
  quad(-iu - 0.03, iv - 0.02, iu + 0.03, 1 - iv + 0.02); paint(g, hex(FR, -18), O, 4);
  // 사진: 회색 그라데이션 · 흐린 사람 (머리 · 어깨) · 양옆 기둥 그늘
  quad(-iu, iv, iu, 1 - iv);
  const [, py0] = pt(0, iv), [, py1] = pt(0, 1 - iv), [lx] = pt(-iu, 0.5), [rx] = pt(iu, 0.5), pw = rx - lx, ph = py1 - py0;
  paint(g, vgrad(g, py0, py1, [[0, '#d8d8da'], [1, P]]), null);
  g.save(); quad(-iu, iv, iu, 1 - iv); g.clip();
  g.fillStyle = rgba('#5a5a60', 0.5); g.fillRect(lx, py0, pw * 0.1, ph); g.fillRect(rx - pw * 0.1, py0 + ph * 0.06, pw * 0.1, ph);
  g.fillStyle = rgba(FR, 0.75); ellipse(g, CX, py0 + ph * 0.36, pw * 0.16, ph * 0.13, rgba(FR, 0.75));
  g.beginPath(); g.moveTo(CX - pw * 0.34, py1); g.quadraticCurveTo(CX - pw * 0.3, py0 + ph * 0.56, CX, py0 + ph * 0.55); g.quadraticCurveTo(CX + pw * 0.3, py0 + ph * 0.56, CX + pw * 0.34, py1); g.closePath(); g.fill();
  // 유리 반짝 (사선 두 줄)
  shine(g, lx + pw * 0.62, py0 + 10, lx + pw * 0.2, py0 + ph * 0.5, 34, 0.22);
  shine(g, lx + pw * 0.86, py0 + 30, lx + pw * 0.52, py0 + ph * 0.55, 14, 0.25);
  g.restore();
  // 테 반짝 (위 · 왼)
  line(g, [pt(-0.8, 0.03), pt(0.4, 0.03)], 6, 'rgba(255,255,255,0.3)');
  line(g, [pt(-0.95, 0.08), pt(-0.95, 0.6)], 6, 'rgba(255,255,255,0.22)');
}

export const HANGING_DECOR_PAINTERS = {
  wood_ring_pendant: (g, S_, item) => woodRingPendant(g, item.colors),
  silver_pendant_lamp: (g, S_, item) => silverPendant(g, item.colors),
  wood_bird_mobile: (g, S_, item) => woodBirdMobile(g, item.colors),
  cuckoo_clock: (g, S_, item) => cuckooClock(g, item.colors),
  watercolor_frame: (g, S_, item) => watercolorFrame(g, item.colors),
  photo_frame: (g, S_, item) => photoFrame(g, item.colors),
};
