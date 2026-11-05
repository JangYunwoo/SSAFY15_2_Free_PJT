// 논현 가구 그림 6차 [거실 · 생활]: 화이트 라디에이터 · 컬러 포스터 액자 · 세이지 다이얼 전화기 · 올리브 개어 둔 옷 · 패턴 종이 쇼핑백 · 스크랩북 · 화이트 털 슬리퍼
//  정면에서 살짝 위로 · 바닥 y ≈ 940 · 벽걸이 액자는 통째로 · 라디에이터 · 쇼핑백은 오른쪽 옆면이 살짝 보이게 · 스크랩북 · 슬리퍼는 바닥 소품이라 더 위에서
//  흰 물건 (라디에이터 · 털 슬리퍼) 은 차가운 회색 선 · 원목 · 종이 · 옷 · 전화기는 따뜻한 짙은 선 · 글자 · 숫자 없음
import { TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse } from './kit.js';

const CX = 512;
const COOL = '#8e949c';
// 칠 + 테두리 (지금 경로)
const paint = (g, fill, c, w = 6) => { g.fillStyle = fill; g.fill(); if (c) { g.lineJoin = 'round'; g.strokeStyle = c; g.lineWidth = w; g.stroke(); } };
// 선 (둥근 끝)
const line = (g, pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
// 점 목록을 부드러운 곡선 경로로 (중점 2차 곡선)
function curve(g, pts) {
  g.beginPath(); g.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  g.lineTo(...pts[pts.length - 1]);
}
// 테두리 있는 굵은 줄 (끈 · 관 · 손잡이): 짙은 선 → 색 → 위 빛
function stick(g, pts, w, c, o = OUTLINE(c), hi = 0.3) {
  curve(g, pts); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = o; g.lineWidth = w + 10; g.stroke();
  g.strokeStyle = c; g.lineWidth = w; g.stroke();
  if (hi) { curve(g, pts.map(([x, y]) => [x - w * 0.18, y - w * 0.18])); g.strokeStyle = rgba('#ffffff', hi); g.lineWidth = w * 0.3; g.stroke(); }
}
// 돌린 타원 (가운데 (x, y) · 각 a)
function oval(g, x, y, rx, ry, a, fill, o, w = 6) { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, TAU); paint(g, fill, o, w); }
// 둥근 면 그라데이션 (왼쪽 위 밝음)
function ball(g, x, y, rx, ry, c, d = 30) {
  const r = g.createRadialGradient(x - rx * 0.35, y - ry * 0.45, Math.min(rx, ry) * 0.1, x, y, Math.max(rx, ry) * 1.05);
  r.addColorStop(0, hex(c, d)); r.addColorStop(0.55, c); r.addColorStop(1, hex(c, -d)); return r;
}

// ---------- ① 화이트 라디에이터 ----------
//  둥근 끝 세로 지느러미 열 (원기둥처럼 가운데 밝음 · 오른쪽 위로 두께) · 위아래 볼록 띠 · 가운데 홈 · 뒤 연결관 · 발 둘 · 오른쪽 아래 밸브 + 바닥 관 · 왼쪽 위 공기빼기 꼭지
function whiteRadiator(g, [W, SH]) {
  const k = 900, O = mix(COOL, SH, 0.2), N = 10, P = 0.078, FW = 0.058 * k, Y0 = 0.11, Y1 = 0.7, R = FW / 2;
  const X = (x) => CX + (x - 0.035) * k, Y = (y) => BASE_Y - y * k, DX = 22, DY = -30; // 두께 (뒤 → 오른쪽 위)
  const xs = Array.from({ length: N }, (_, i) => (i - (N - 1) / 2) * P);
  // 뒤 연결관 (지느러미 사이로 보임)
  for (const y of [Y0 + 0.04, Y1 - 0.04]) { rrect(g, X(xs[0]) + DX * 0.5, Y(y) - 20 + DY * 0.5, (xs[N - 1] - xs[0]) * k, 40, 20); paint(g, vgrad(g, Y(y) - 20, Y(y) + 20, [[0, hex(SH, 10)], [1, hex(SH, -14)]]), O, 5); }
  // 지느러미 (왼 → 오른: 다음 것이 앞 것의 옆 두께를 덮음)
  const fy0 = Y(Y1) - R, fh = (Y1 - Y0) * k + R * 2;
  for (const x of xs) {
    const x0 = X(x) - FW / 2;
    // 두께: 뒤로 밀린 같은 모양을 겹쳐 칠함 → 테두리
    rrect(g, x0 + DX, fy0 + DY, FW, fh, R); paint(g, hex(SH, -6), O, 6);
    for (let s = 5; s >= 1; s--) { rrect(g, x0 + (DX * s) / 6, fy0 + (DY * s) / 6, FW, fh, R); g.fillStyle = mix(hex(SH, -2), W, 1 - s / 6); g.fill(); }
    // 앞면: 원기둥 음영 (왼 밝음 → 오른 그늘) · 위아래 빛
    rrect(g, x0, fy0, FW, fh, R); paint(g, hgrad(g, x0, x0 + FW, [[0, hex(W, -8)], [0.35, hex(W, 6)], [0.7, hex(W, -6)], [1, hex(SH, -6)]]), O, 6);
    g.save(); rrect(g, x0, fy0, FW, fh, R); g.clip();
    g.fillStyle = vgrad(g, fy0, fy0 + fh, [[0, rgba('#ffffff', 0.35)], [0.3, rgba('#ffffff', 0)], [0.85, rgba(SH, 0)], [1, rgba(hex(SH, -20), 0.4)]]); g.fillRect(x0, fy0, FW, fh);
    // 볼록 띠 (위 · 아래) · 가운데 홈
    for (const y of [Y0 + 0.075, Y1 - 0.075]) { g.fillStyle = rgba(hex(SH, -24), 0.55); g.fillRect(x0, Y(y) + 4, FW, 5); g.fillStyle = rgba('#ffffff', 0.6); g.fillRect(x0, Y(y) - 5, FW, 6); }
    line(g, [[X(x) + 3, Y(Y1 - 0.11)], [X(x) + 3, Y(Y0 + 0.11)]], 5, rgba(hex(SH, -30), 0.55));
    g.restore();
    line(g, [[x0 + 12, fy0 + 26], [x0 + 12, fy0 + fh * 0.4]], 6, 'rgba(255,255,255,0.65)');
  }
  // 발 둘 (둘째 · 끝에서 둘째 지느러미 아래)
  for (const x of [xs[1], xs[N - 2]]) {
    rrect(g, X(x) - 24, Y(0.1), 48, Y(0) - Y(0.1) - 14, 8); paint(g, vgrad(g, Y(0.1), Y(0), [[0, hex(SH, -10)], [1, SH]]), O, 5);
    rrect(g, X(x) - 34, Y(0) - 18, 68, 18, 8); paint(g, hex(SH, -12), O, 5);
  }
  // 밸브: 옆 관 → 밸브 몸 · 바닥으로 내려가는 관 · 위 꼭지 · 둥근 손잡이 (윗면 보임)
  const vx = X(xs[N - 1] + 0.065), vy = Y(Y0 + 0.04);
  stick(g, [[X(xs[N - 1]) + 10, vy], [vx, vy]], 26, SH, O, 0.25);
  stick(g, [[vx, Y(0) - 4], [vx, vy]], 22, SH, O, 0.25);
  oval(g, vx, vy, 24, 24, 0, ball(g, vx, vy, 24, 24, W, 16), O, 5);
  stick(g, [[vx, vy], [vx, Y(Y0 + 0.1)]], 14, SH, O, 0);
  const ky = Y(Y0 + 0.11);
  rrect(g, vx - 32, ky - 6, 64, 22, 10); paint(g, vgrad(g, ky - 6, ky + 16, [[0, W], [1, hex(SH, -6)]]), O, 5);
  oval(g, vx, ky - 6, 32, 12, 0, hex(W, 8), O, 5);
  oval(g, vx, ky - 10, 12, 7, 0, ball(g, vx, ky - 10, 12, 7, W, 14), O, 4);
  // 공기빼기 꼭지 (왼쪽 위)
  const by = Y(Y1 - 0.04), bx = X(xs[0] - 0.05);
  stick(g, [[X(xs[0]) - 10, by], [bx + 6, by]], 16, SH, O, 0);
  rrect(g, bx - 8, by - 15, 14, 30, 5); paint(g, hex(SH, -18), O, 4);
}

// ---------- ② 컬러 포스터 액자 ----------
//  옅은 원목 세로 액자 (둥근 테 · 안쪽 홈 · 아래 오른 두께) · 흰 여백 판 · 소박한 그림 (하늘 · 해 · 구름 · 언덕 · 작은 집 · 나무 · 꽃 줄) · 글자 없음
function posterArt(x, [OR, BL, YE, GR]) { // 220 × 300 좌표
  const sk = x.createLinearGradient(0, 0, 0, 190); sk.addColorStop(0, mix(BL, '#ffffff', 0.15)); sk.addColorStop(1, mix(BL, '#ffffff', 0.55));
  x.fillStyle = '#fbf7ee'; x.fillRect(0, 0, 220, 300); x.fillStyle = sk; x.fillRect(0, 0, 220, 200);
  x.fillStyle = YE; x.beginPath(); x.arc(160, 62, 30, 0, TAU); x.fill();
  x.strokeStyle = YE; x.lineWidth = 6; x.lineCap = 'round';
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; x.beginPath(); x.moveTo(160 + Math.cos(a) * 38, 62 + Math.sin(a) * 38); x.lineTo(160 + Math.cos(a) * 50, 62 + Math.sin(a) * 50); x.stroke(); }
  x.fillStyle = '#ffffff';
  for (const [cx, cy, k] of [[52, 52, 1], [96, 104, 0.75]]) for (const [dx, dy, r] of [[-16, 4, 14], [0, -4, 18], [17, 4, 13]]) { x.beginPath(); x.arc(cx + dx * k, cy + dy * k, r * k, 0, TAU); x.fill(); }
  x.fillStyle = mix(GR, '#ffffff', 0.35); x.beginPath(); x.moveTo(0, 190); x.quadraticCurveTo(70, 130, 150, 176); x.quadraticCurveTo(190, 160, 220, 168); x.lineTo(220, 300); x.lineTo(0, 300); x.fill();
  x.fillStyle = GR; x.beginPath(); x.moveTo(0, 222); x.quadraticCurveTo(110, 170, 220, 214); x.lineTo(220, 300); x.lineTo(0, 300); x.fill();
  x.fillStyle = mix(OR, '#ffffff', 0.25); x.fillRect(48, 160, 58, 44);
  x.fillStyle = mix(OR, '#a04a2a', 0.35); x.beginPath(); x.moveTo(40, 162); x.lineTo(77, 128); x.lineTo(114, 162); x.closePath(); x.fill();
  x.fillStyle = mix(OR, '#6a3a20', 0.45); x.fillRect(70, 178, 14, 26);
  x.fillStyle = BL; x.fillRect(54, 170, 11, 11); x.fillRect(90, 170, 11, 11);
  x.fillStyle = '#a88060'; x.fillRect(170, 168, 7, 30);
  x.fillStyle = mix(GR, '#3a5a3a', 0.3); x.beginPath(); x.arc(173, 158, 20, 0, TAU); x.fill();
  const fc = [OR, YE, BL, OR, YE, OR, BL, YE];
  for (let i = 0; i < 8; i++) {
    const fx = 16 + i * 27, fy = 248 + (i % 3) * 12;
    x.strokeStyle = mix(GR, '#3a5a3a', 0.4); x.lineWidth = 3; x.beginPath(); x.moveTo(fx, fy); x.lineTo(fx, fy + 30); x.stroke();
    x.fillStyle = fc[i];
    for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; x.beginPath(); x.arc(fx + Math.cos(a) * 6, fy + Math.sin(a) * 6, 5.5, 0, TAU); x.fill(); }
    x.fillStyle = '#fff4d0'; x.beginPath(); x.arc(fx, fy, 4, 0, TAU); x.fill();
  }
}
function colorPosterFrame(g, [FR, ...art]) {
  const O = OUTLINE(FR), H = 830, W = Math.round((H * 0.55) / 0.75), x0 = CX - W / 2 - 4, y0 = BASE_Y - H - 6, T = 62;
  // 아래 · 오른 두께 · 테
  rrect(g, x0 + 8, y0 + 10, W, H, 16); paint(g, hex(FR, -50), O, 6);
  rrect(g, x0, y0, W, H, 16); paint(g, vgrad(g, y0, y0 + H, [[0, hex(FR, 30)], [0.5, FR], [1, hex(FR, -22)]]), O, 6);
  // 나뭇결 (옅은 세로 · 가로 줄)
  g.save(); rrect(g, x0, y0, W, H, 16); g.clip();
  for (let i = 0; i < 9; i++) { const yy = y0 + 14 + rnd(i) * (T - 26); line(g, [[x0 + 30 + rnd(i, 1) * 100, yy], [x0 + W - 40 - rnd(i, 2) * 120, yy + 2]], 3, rgba(hex(FR, -40), 0.28)); }
  for (let i = 0; i < 9; i++) { const xx = x0 + 14 + rnd(i, 3) * (T - 26); line(g, [[xx, y0 + 90 + rnd(i, 4) * 120], [xx + 2, y0 + H - 90 - rnd(i, 5) * 160]], 3, rgba(hex(FR, -40), 0.28)); }
  g.restore();
  rrect(g, x0 + 14, y0 + 14, W - 28, H - 28, 10); g.strokeStyle = rgba('#ffffff', 0.4); g.lineWidth = 5; g.stroke();
  // 안쪽 턱 (그늘) · 흰 여백 판
  rrect(g, x0 + T - 12, y0 + T - 12, W - (T - 12) * 2, H - (T - 12) * 2, 6); paint(g, vgrad(g, y0 + T, y0 + H - T, [[0, hex(FR, -40)], [1, hex(FR, -14)]]), O, 5);
  const mx = x0 + T, my = y0 + T, mw = W - T * 2, mh = H - T * 2;
  rrect(g, mx, my, mw, mh, 3); paint(g, vgrad(g, my, my + mh, [[0, '#f2ece0'], [0.08, '#faf6ee'], [1, '#f4efe4']]), null);
  // 그림 (여백 안쪽)
  const M = 32, px = mx + M, py = my + M, pw = mw - M * 2, ph = mh - M * 2;
  g.save(); rrect(g, px, py, pw, ph, 2); g.clip(); g.translate(px, py); g.scale(pw / 220, ph / 300); posterArt(g, art); g.restore();
  rrect(g, px, py, pw, ph, 2); g.strokeStyle = rgba('#8a7a64', 0.45); g.lineWidth = 3; g.stroke();
  // 테 반짝
  line(g, [[x0 + 36, y0 + 22], [x0 + W * 0.5, y0 + 22]], 7, 'rgba(255,255,255,0.5)');
  line(g, [[x0 + 22, y0 + 46], [x0 + 22, y0 + H * 0.35]], 6, 'rgba(255,255,255,0.4)');
}

// ---------- ③ 세이지 다이얼 전화기 ----------
//  넓적한 받침 · 둥근 몸통 (위 납작 면 · 앞 비탈 면 · 아래 세운 띠) · 비탈 가운데 다이얼 (바깥 턱 · 구멍 열 · 가운데 단추 · 멈춤쇠)
//  위 받침 갈퀴 둘 · 가로로 얹힌 수화기 (휜 손잡이 · 양 끝 둥근 컵) · 왼쪽으로 늘어진 꼬인 선
function sageDialPhone(g, [B, SH, DL]) {
  const O = OUTLINE(B);
  // 받침
  rrect(g, CX - 326, 842, 652, 98, 28); paint(g, vgrad(g, 842, 940, [[0, hex(SH, 12)], [0.4, SH], [1, hex(SH, -18)]]), O, 6);
  line(g, [[CX - 296, 858], [CX + 296, 858]], 5, rgba('#ffffff', 0.3));
  // 몸통 윤곽 (아래 넓고 위 좁음 · 둥근 어깨)
  const body = () => {
    g.beginPath(); g.moveTo(CX - 282, 884);
    g.lineTo(CX - 276, 640); g.bezierCurveTo(CX - 272, 560, CX - 250, 520, CX - 190, 516);
    g.lineTo(CX + 190, 516); g.bezierCurveTo(CX + 250, 520, CX + 272, 560, CX + 276, 640);
    g.lineTo(CX + 282, 884); g.quadraticCurveTo(CX + 282, 896, CX + 266, 896); g.lineTo(CX - 266, 896); g.quadraticCurveTo(CX - 282, 896, CX - 282, 884); g.closePath();
  };
  body(); paint(g, vgrad(g, 516, 896, [[0, hex(B, 30)], [0.18, hex(B, 22)], [0.2, hex(B, 8)], [0.78, hex(B, -6)], [0.8, hex(B, -22)], [1, hex(B, -30)]]), O, 7);
  g.save(); body(); g.clip();
  g.fillStyle = hgrad(g, CX - 282, CX + 282, [[0, rgba(hex(SH, -20), 0.45)], [0.18, rgba(SH, 0)], [0.8, rgba(SH, 0)], [1, rgba(hex(SH, -20), 0.5)]]); g.fillRect(CX - 300, 500, 600, 420);
  // 면 사이 접힘 (위 납작 → 비탈 · 비탈 → 세운 띠)
  line(g, [[CX - 250, 584], [CX + 250, 584]], 4, rgba('#ffffff', 0.45));
  line(g, [[CX - 280, 820], [CX + 280, 820]], 5, rgba(hex(SH, -30), 0.5));
  g.restore();
  // 다이얼: 바깥 턱 · 판 · 손가락 구멍 (테) · 가운데 단추 · 멈춤쇠
  const dx = CX, dy = 702, rx = 128, ry = 104;
  oval(g, dx, dy + 6, rx + 16, ry + 14, 0, hex(B, -16), O, 6);
  oval(g, dx, dy, rx, ry, 0, vgrad(g, dy - ry, dy + ry, [[0, hex(DL, 14)], [1, hex(DL, -16)]]), mix(O, DL, 0.3), 5);
  for (let i = 0; i < 10; i++) {
    const a = -2.5 + i * 0.47, hx = dx + Math.cos(a) * rx * 0.68, hy = dy + Math.sin(a) * ry * 0.68;
    oval(g, hx, hy, 21, 17, 0, vgrad(g, hy - 17, hy + 17, [[0, mix(SH, '#2a3a26', 0.5)], [1, mix(SH, '#3a4a34', 0.2)]]), hex(DL, -40), 4);
  }
  oval(g, dx, dy, 44, 36, 0, ball(g, dx, dy, 44, 36, B, 24), O, 5);
  oval(g, dx - 12, dy - 12, 14, 8, -0.4, rgba('#ffffff', 0.5), null);
  const sa = 2.2, sx = dx + Math.cos(sa) * rx * 0.94, sy = dy + Math.sin(sa) * ry * 0.94;
  g.save(); g.translate(sx, sy); g.rotate(sa + Math.PI / 2); rrect(g, -7, -22, 14, 44, 6); paint(g, '#d8dcd4', COOL, 4); g.restore();
  shine(g, dx - rx * 0.6, dy - ry * 0.45, dx - rx * 0.2, dy - ry * 0.85, 10, 0.4);
  // 받침 갈퀴 둘
  for (const s of [-1, 1]) { rrect(g, CX + s * 168 - 46, 488, 92, 46, 18); paint(g, vgrad(g, 488, 534, [[0, hex(B, 22)], [1, hex(B, -6)]]), O, 6); }
  // 수화기: 양 끝 컵 (아래 볼록 · 위 납작) → 휜 손잡이
  for (const s of [-1, 1]) {
    const cx = CX + s * 296;
    g.beginPath(); g.moveTo(cx - 84, 446); g.lineTo(cx - 90, 470); g.bezierCurveTo(cx - 92, 520, cx + 92, 520, cx + 90, 470); g.lineTo(cx + 84, 446); g.closePath();
    paint(g, vgrad(g, 446, 516, [[0, hex(B, 10)], [1, hex(B, -22)]]), O, 6);
    oval(g, cx, 446, 84, 26, 0, vgrad(g, 420, 472, [[0, hex(B, 36)], [1, hex(B, 14)]]), O, 6);
  }
  stick(g, [[CX - 250, 452], [CX - 130, 420], [CX, 412], [CX + 130, 420], [CX + 250, 452]], 50, B, O, 0.35);
  // 컵 위 반짝
  for (const s of [-1, 1]) ellipse(g, CX + s * 296 - 26, 440, 30, 8, rgba('#ffffff', 0.45), -0.08);
  // 꼬인 전화선: 왼쪽 컵 아래 → 늘어짐 → 몸통 왼쪽 옆 (길 둘레로 고리)
  const path = [[CX - 330, 500], [CX - 352, 600], [CX - 356, 720], [CX - 342, 840], [CX - 310, 870], [CX - 290, 800]];
  const pts = [];
  for (let i = 0; i < path.length - 1; i++) for (let t = 0; t < 1; t += 0.02) { const [a, b] = [path[i], path[i + 1]]; pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  const coil = pts.map(([x, y], i) => {
    const [nx, ny] = pts[Math.min(i + 1, pts.length - 1)], [px, py] = pts[Math.max(i - 1, 0)];
    let tx = nx - px, ty = ny - py; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const a = i * 0.9;
    return [x - ty * Math.sin(a) * 15 + tx * Math.cos(a) * 7, y + tx * Math.sin(a) * 15 + ty * Math.cos(a) * 7];
  });
  line(g, coil, 12, O); line(g, coil, 6, hex(B, -4));
}

// ---------- ④ 올리브 개어 둔 옷 ----------
//  개어 쌓은 옷 넷 (아래 올리브 · 베이지 · 옅은 베이지 · 위 올리브 니트) · 층마다 어긋남 · 층 = 아래 판 + 접어 올린 윗판 · 앞 접힘 틈
//  맨 위 윗면: 파인 목 · 목 둘레 테 · 소매 접힌 줄 · 가운데 잎 무늬
function oliveFoldedClothes(g, [OL, BE, LB, SH]) {
  const k = 2050, layers = [[OL, 0.36, 0.05], [BE, 0.35, 0.048], [LB, 0.342, 0.048], [OL, 0.336, 0.054]], TD = 0.26 * 0.34 * k;
  let yb = BASE_Y;
  layers.forEach(([C, w, h], i) => {
    const O = OUTLINE(C), cx = CX + (rnd(i, 1) - 0.5) * 0.03 * k, hw = (w * k) / 2, hp = h * k, yt = yb - hp, top = i === layers.length - 1;
    // 윗면 (뒤로 갈수록 살짝 좁음 · 둥근 모서리) → 다음 층이 대부분 덮음
    const T = (u, v) => [cx + u * (hw - 14) * (0.94 + 0.06 * v), yt + 6 - TD * (1 - v)];
    curve(g, [T(0, 0), T(0.98, 0), T(1, 0.08), T(1, 0.92), T(0.98, 1), T(-0.98, 1), T(-1, 0.92), T(-1, 0.08), T(-0.98, 0), T(0, 0)]); g.closePath();
    paint(g, vgrad(g, yt - TD, yt, [[0, hex(C, 16)], [1, hex(C, 30)]]), O, 6);
    // 앞: 둥근 접힘 한 덩이 (위 밝음 → 아래 그늘) · 접힌 틈 (아래쪽 그늘 줄 · 양끝 말림)
    rrect(g, cx - hw, yt, hw * 2, hp, hp * 0.42); paint(g, vgrad(g, yt, yb, [[0, hex(C, 20)], [0.5, C], [1, hex(C, -26)]]), O, 6);
    g.beginPath(); g.moveTo(cx - hw + 34, yt + hp * 0.66); g.quadraticCurveTo(cx, yt + hp * 0.6, cx + hw - 34, yt + hp * 0.66);
    g.strokeStyle = rgba(mix(C, SH, 0.7), 0.75); g.lineWidth = 5; g.lineCap = 'round'; g.stroke();
    for (const s of [-1, 1]) { g.beginPath(); g.arc(cx + s * (hw - 30), yt + hp * 0.5, hp * 0.22, s > 0 ? -1.2 : Math.PI - 0.4, s > 0 ? 0.4 : Math.PI + 1.2); g.strokeStyle = rgba(mix(C, SH, 0.6), 0.6); g.lineWidth = 4; g.stroke(); }
    line(g, [[cx - hw + 40, yt + 9], [cx + hw - 90, yt + 9]], 5, rgba('#ffffff', 0.3));
    if (top) {
      // 소매 접힌 줄 · 파인 목 (뒤 가운데 반타원) · 목 둘레 테
      for (const s of [-1, 1]) line(g, [T(s * 0.54, 0.16), T(s * 0.54, 0.94)], 6, rgba(mix(C, SH, 0.5), 0.75));
      const [nx, ny] = T(0, 0.02);
      g.beginPath(); g.ellipse(nx, ny, 96, 46, 0, 0, Math.PI); g.closePath(); paint(g, vgrad(g, ny, ny + 46, [[0, mix(C, SH, 0.95)], [1, mix(C, SH, 0.6)]]), null);
      g.beginPath(); g.ellipse(nx, ny, 96, 46, 0, 0, Math.PI); g.lineCap = 'round'; g.strokeStyle = O; g.lineWidth = 30; g.stroke(); g.strokeStyle = hex(C, 14); g.lineWidth = 20; g.stroke();
      g.beginPath(); g.ellipse(nx, ny, 96, 46, 0, 0.3, Math.PI - 0.3); g.strokeStyle = rgba(mix(C, SH, 0.5), 0.6); g.lineWidth = 3; g.setLineDash([3, 9]); g.stroke(); g.setLineDash([]);
      // 잎 무늬: 줄기 · 잎 다섯
      const [sx0, sy0] = T(0, 0.38), [sx1, sy1] = T(0, 0.92);
      line(g, [[sx0, sy0], [sx1, sy1]], 6, BE);
      for (let q = 0; q < 5; q++) {
        const s = q === 4 ? 0 : q % 2 ? 1 : -1, t = q === 4 ? 0 : 0.25 + Math.floor(q / 2) * 0.32;
        const lx = sx0 + (sx1 - sx0) * t + s * 22, ly = sy0 + (sy1 - sy0) * t - (q === 4 ? 14 : 0);
        oval(g, lx, ly, 26, 11, s ? s * -0.5 : Math.PI / 2, LB, rgba(mix(C, SH, 0.5), 0.7), 3);
      }
    }
    yb = yt + 6;
  });
}

// ---------- ⑤ 패턴 종이 쇼핑백 ----------
//  크라프트 종이 쇼핑백 · 오른쪽 옆면 (세로 V 접힘) · 열린 입 (안 그늘) · 위 접어 넘긴 띠 · 앞면 세로 잎 넝쿨 · 점 레이스 무늬 · 끈 손잡이 둘 (뒤 · 앞)
function patternPaperShoppingBag(g, [PA, P1, P2, HD]) {
  const k = 1700, O = OUTLINE(PA), HO = OUTLINE(HD), W = 0.28 * k, H = 0.34 * k, BD = 0.045 * k, DX = 0.13 * 0.55 * k, DY = -0.13 * 0.35 * k;
  const x0 = CX - (W + DX) / 2, x1 = x0 + W, yT = BASE_Y - H, yB = BASE_Y;
  const hx = 0.055 * k, hy = yT + 0.022 * k, HT = 0.115 * k, CX0 = (x0 + x1) / 2;
  const handle = (ox, oy, w, c) => stick(g, [[CX0 - hx + ox, hy + oy], [CX0 - hx - 8 + ox, yT - 0.05 * k + oy], [CX0 - 40 + ox, yT - HT + oy], [CX0 + 40 + ox, yT - HT + oy], [CX0 + hx + 8 + ox, yT - 0.05 * k + oy], [CX0 + hx + ox, hy + oy]], w, c, HO, 0.3);
  // 뒤 손잡이 (뒷벽에 달림)
  handle(DX, DY, 13, hex(HD, -14));
  // 옆면 (그늘 · 가운데 V 접힘)
  poly(g, [[x1, yB], [x1 + DX, yB + DY], [x1 + DX, yT + DY], [x1, yT]]); paint(g, vgrad(g, yT, yB, [[0, hex(PA, -22)], [1, hex(PA, -40)]]), O, 6);
  line(g, [[x1 + DX / 2, yT + DY / 2 + 4], [x1 + DX / 2, yB + DY / 2 - 40]], 4, rgba(hex(PA, -70), 0.6));
  line(g, [[x1 + 4, yB - 40], [x1 + DX / 2, yB + DY / 2 - 40], [x1 + DX - 4, yB + DY - 40]], 4, rgba(hex(PA, -70), 0.45));
  // 열린 입: 안 (짙음) · 뒷벽 안쪽 (옅은 그늘)
  poly(g, [[x0, yT], [x1, yT], [x1 + DX, yT + DY], [x0 + DX, yT + DY]]); paint(g, hex(PA, -76), O, 6);
  poly(g, [[x0 + DX, yT + DY], [x1 + DX, yT + DY], [x1 + DX - 6, yT + DY + 40], [x0 + DX + 6, yT + DY + 40]]); g.fillStyle = rgba(hex(PA, -30), 0.9); g.fill();
  // 앞면 (위 접은 띠 아래로 무늬)
  rrect(g, x0, yT, W, H, 6); paint(g, vgrad(g, yT, yB, [[0, hex(PA, 12)], [1, hex(PA, -14)]]), O, 6);
  g.save(); rrect(g, x0, yT + BD, W, H - BD, 4); g.clip();
  for (let c = 0; c < 4; c++) {
    const cx = x0 + 34 + c * ((W - 68) / 3);
    if (c % 2 === 0) {
      line(g, [[cx, yT + BD], [cx, yB]], 6, P2);
      for (let y = yT + BD + 10, n = 0; y < yB; y += 36, n++) for (const s of [-1, 1]) oval(g, cx + s * 15, y + (s > 0 ? 18 : 0), 17, 8, s * 0.7, P2, null);
    } else {
      for (let y = yT + BD + 8; y < yB; y += 28) { oval(g, cx, y, 9, 9, 0, P1, null); for (const s of [-1, 1]) oval(g, cx + s * 18, y + 14, 5, 5, 0, P1, null); }
      for (const s of [-1, 1]) line(g, [[cx + s * 30, yT + BD], [cx + s * 30, yB]], 3, P1);
    }
  }
  g.fillStyle = hgrad(g, x0, x1, [[0, rgba('#ffffff', 0.12)], [0.4, rgba('#ffffff', 0)], [1, rgba(hex(PA, -40), 0.18)]]); g.fillRect(x0, yT, W, H);
  g.restore();
  // 위 접은 띠 · 띠 아래 그늘 · 바닥 접힘 줄
  rrect(g, x0, yT, W, BD, 6); paint(g, vgrad(g, yT, yT + BD, [[0, hex(PA, 18)], [1, hex(PA, 4)]]), O, 6);
  line(g, [[x0 + 8, yT + BD + 5], [x1 - 8, yT + BD + 5]], 5, rgba(hex(PA, -50), 0.35));
  line(g, [[x0 + 12, yB - 40], [x1 - 12, yB - 40]], 4, rgba(hex(PA, -50), 0.35));
  shine(g, x0 + 18, yT + 10, x0 + W * 0.5, yT + 10, 5, 0.4);
  // 앞 손잡이: 구멍 테 → 끈 · 매듭
  for (const s of [-1, 1]) oval(g, CX0 + s * hx, hy, 13, 12, 0, hex(PA, -70), O, 4);
  handle(0, 0, 15, HD);
  for (const s of [-1, 1]) oval(g, CX0 + s * hx, hy + 2, 11, 10, 0, ball(g, CX0 + s * hx, hy + 2, 11, 10, HD, 20), HO, 4);
}

// ---------- ⑥ 스크랩북 ----------
//  펼쳐 눕힌 앨범 (위에서 비스듬히): 세이지 표지 (가장자리 · 앞 두께) · 양쪽 종이 장 (앞 장 줄 · 가운데 골 그늘)
//  흰 테 사진 넷 (갈색 · 하늘색) · 쪽지 줄 · 마스킹 테이프 · 잎 스티커 · 가름끈
function scrapbook(g, [CV, PP, PH1, PH2, NL]) {
  const k = 1780, Y0 = 754, P = (x, y, z) => [CX + x * k, Y0 - y * k + z * k * 0.56];
  const O = OUTLINE(CV), PO = mix(OUTLINE(PP), COOL, 0.3);
  const quad = (pts) => poly(g, pts.map((p) => P(...p)));
  // 표지 (양쪽) · 앞 두께
  for (const s of [-1, 1]) {
    const xa = s * 0.004, xb = s * 0.23, z0 = -0.16, z1 = 0.16, yt = 0.012;
    quad([[xa, 0, z1], [xb, 0, z1], [xb, yt, z1], [xa, yt, z1]]); paint(g, hex(CV, -24), O, 5);
    quad([[xa, yt, z0], [xb, yt, z0], [xb, yt, z1], [xa, yt, z1]]); paint(g, vgrad(g, P(0, yt, z0)[1], P(0, yt, z1)[1], [[0, hex(CV, 10)], [1, hex(CV, -6)]]), O, 6);
  }
  // 종이 장 덩이 (앞 두께 · 윗면) · 윗면 ≈0.036
  const YT = 0.036, ZB = -0.148, ZF = 0.148;
  for (const s of [-1, 1]) {
    const xa = s * 0.008, xb = s * 0.208;
    quad([[xa, 0.012, ZF], [xb, 0.012, ZF], [xb, YT, ZF], [xa, YT, ZF]]); paint(g, hex(PP, -18), PO, 4);
    for (let q = 1; q < 4; q++) { const yy = 0.012 + q * 0.006; line(g, [P(xa + s * 0.01, yy, ZF), P(xb - s * 0.004, yy, ZF)], 2, rgba(hex(PP, -50), 0.45)); }
    quad([[xa, YT, ZB], [xb, YT, ZB], [xb, YT, ZF], [xa, YT, ZF]]); paint(g, vgrad(g, P(0, YT, ZB)[1], P(0, YT, ZF)[1], [[0, hex(PP, 4)], [1, hex(PP, -8)]]), PO, 5);
  }
  // 가운데 골 그늘
  g.save(); quad([[-0.208, YT, ZB], [0.208, YT, ZB], [0.208, YT, ZF], [-0.208, YT, ZF]]); g.clip();
  const [gx] = P(0, 0, 0);
  g.fillStyle = hgrad(g, gx - 60, gx + 60, [[0, rgba(hex(PP, -40), 0)], [0.45, rgba(hex(PP, -60), 0.5)], [0.55, rgba(hex(PP, -60), 0.5)], [1, rgba(hex(PP, -40), 0)]]); g.fillRect(gx - 60, 0, 120, 1024);
  g.restore();
  line(g, [P(0, YT, ZB), P(0, YT, ZF)], 4, rgba(hex(PP, -70), 0.6));
  // 윗면 위 물건: 가운데 (x, z) · 크기 (w, d) · 돌림 a 의 네모
  const rect = (x, z, w, d, a, fill, o, lw = 4) => {
    const c = Math.cos(a), s = Math.sin(a), pt = (u, v) => P(x + u * c - v * s, YT, z + u * s + v * c);
    poly(g, [pt(-w / 2, -d / 2), pt(w / 2, -d / 2), pt(w / 2, d / 2), pt(-w / 2, d / 2)]); paint(g, fill, o, lw);
  };
  const photo = (x, z, w, d, a, C) => {
    rect(x + 0.003, z + 0.004, w, d, a, rgba(hex(PP, -60), 0.3), null);
    rect(x, z, w, d, a, '#fdfbf6', PO, 4);
    const c = Math.cos(a), s = Math.sin(a), off = (u, v) => [x + u * c - v * s, z + u * s + v * c];
    rect(...off(0, -d * 0.1), w - 0.014, d * 0.62, a, mix(C, '#ffffff', 0.15), null);
    rect(...off(0, d * 0.12), w - 0.014, d * 0.2, a, hex(C, -30), null);
    const [sx, sz] = off(-w * 0.18, -d * 0.18), [ex, ey] = P(sx, YT, sz); ellipse(g, ex, ey, 8, 5, mix(C, '#ffffff', 0.6));
  };
  photo(-0.128, -0.066, 0.1, 0.09, -0.12, PH1);
  photo(-0.073, 0.064, 0.08, 0.07, 0.18, PH2);
  photo(0.128, -0.055, 0.12, 0.1, 0.06, PH2);
  photo(0.068, 0.078, 0.06, 0.06, -0.2, PH1);
  // 쪽지 줄 (왼 장 · 오른 장)
  for (let q = 0; q < 3; q++) { const x = -0.158 + (q === 2 ? -0.005 : 0), z = 0.02 + q * 0.016, l = 0.055 - q * 0.01; line(g, [P(x - l / 2, YT, z), P(x + l / 2, YT, z)], 4, NL); }
  for (let q = 0; q < 4; q++) { const x = 0.155, z = 0.04 + q * 0.016, l = 0.07 - (q % 2) * 0.016; line(g, [P(x - l / 2, YT, z), P(x + l / 2, YT, z)], 4, NL); }
  // 마스킹 테이프 (반투명) · 잎 스티커
  rect(-0.128, -0.112, 0.04, 0.014, -0.3, rgba(mix(PH1, '#ffe8d0', 0.45), 0.85), null);
  rect(0.178, -0.1, 0.036, 0.014, 0.4, rgba(mix(PH1, '#ffe8d0', 0.45), 0.85), null);
  for (const [x, z, a] of [[0.168, 0.07, -0.6], [0.18, 0.096, 0.4]]) { const [lx, ly] = P(x, YT, z); oval(g, lx, ly, 26, 11, a, CV, O, 3); line(g, [[lx - Math.cos(a) * 18, ly - Math.sin(a) * 18], [lx + Math.cos(a) * 18, ly + Math.sin(a) * 18]], 2, rgba(hex(CV, -40), 0.6)); }
  { const [lx, ly] = P(-0.172, YT, -0.1); oval(g, lx, ly, 15, 9, 0, hex(CV, -20), O, 3); }
  // 가름끈 (등에서 앞 두께를 넘어 늘어짐)
  stick(g, [P(0.004, YT, 0.02), P(0.006, YT, 0.12), P(0.012, 0.024, 0.162), P(0.02, 0.006, 0.19)], 12, hex(CV, -34), O, 0.2);
}

// ---------- ⑦ 화이트 털 슬리퍼 ----------
//  나란한 한 켤레 (앞코가 앞 · 위에서 비스듬히) · 옅은 회베이지 밑창 두께 · 털 깔창 · 몽실한 털 등 (뭉게 테두리 · 털 결) · 뒤 입 둘레 털 테 (뒤꿈치 열림)
function whiteFurSlippers(g, [F, SH]) {
  const O = mix(COOL, SH, 0.25), IN = mix(F, SH, 0.45);
  const sole = (k = 1, dy = 0) => {
    const P = (x, y) => [x * k, y * k + dy];
    g.beginPath(); g.moveTo(...P(0, -222));
    g.bezierCurveTo(...P(62, -222), ...P(70, -175), ...P(68, -125));
    g.bezierCurveTo(...P(66, -55), ...P(62, -5), ...P(74, 60));
    g.bezierCurveTo(...P(84, 130), ...P(78, 224), ...P(0, 224));
    g.bezierCurveTo(...P(-78, 224), ...P(-84, 130), ...P(-74, 60));
    g.bezierCurveTo(...P(-62, -5), ...P(-66, -55), ...P(-68, -125));
    g.bezierCurveTo(...P(-70, -175), ...P(-62, -222), ...P(0, -222));
    g.closePath();
  };
  // 등 테두리 점: 입 아치 (뒤) → 오른쪽 옆 → 앞코 → 왼쪽 옆
  const edge = [];
  for (let i = 0; i <= 8; i++) { const a = Math.PI + (i / 8) * Math.PI; edge.push([Math.cos(a) * 82, Math.sin(a) * 56 + 4]); }
  for (let i = 1; i <= 3; i++) edge.push([84, 4 + i * 26]);
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI; edge.push([Math.cos(a) * 84, 82 + Math.sin(a) * 124]); }
  for (let i = 3; i >= 1; i--) edge.push([-84, 4 + i * 26]);
  const core = () => { g.beginPath(); edge.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  const furG = () => vgrad(g, -60, 210, [[0, hex(F, 6)], [0.5, F], [1, mix(F, SH, 0.55)]]);
  const one = (x, y, rot, sc) => {
    g.save(); g.translate(x, y); g.rotate(rot); g.scale(sc, sc);
    // 밑창 두께 → 밑창 윗면 → 털 깔창 (뒤꿈치 눌림)
    sole(1, 16); paint(g, hex(SH, -22), O, 6);
    sole(); paint(g, vgrad(g, -222, 224, [[0, hex(SH, 14)], [1, hex(SH, -4)]]), O, 6);
    sole(0.86, -12); paint(g, vgrad(g, -200, 100, [[0, hex(IN, 14)], [1, hex(IN, -10)]]), rgba(hex(SH, -16), 0.7), 3);
    for (let i = 0; i < 10; i++) { const fx = (rnd(i, 7) - 0.5) * 80, fy = -190 + rnd(i, 8) * 170; line(g, [[fx, fy], [fx + 6, fy + 12]], 4, rgba('#ffffff', 0.5)); }
    ellipse(g, 0, -150, 32, 38, rgba(hex(IN, -22), 0.3));
    // 털 등: 뭉게 테두리 (테두리 원 → 속 · 원 채움)
    for (const [ex, ey] of edge) { g.beginPath(); g.arc(ex, ey, 30, 0, TAU); g.fillStyle = O; g.fill(); }
    core(); g.fillStyle = furG(); g.fill();
    for (const [ex, ey] of edge) { g.beginPath(); g.arc(ex, ey, 25, 0, TAU); g.fillStyle = furG(); g.fill(); }
    core(); g.fillStyle = furG(); g.fill();
    // 털 결 (짧은 굽은 줄 · 옅은 그늘) · 몽실 반짝
    g.save(); core(); g.clip();
    for (let i = 0; i < 26; i++) {
      const fx = (rnd(i, 1) - 0.5) * 150, fy = 10 + rnd(i, 2) * 190, a = rnd(i, 3) * 6;
      g.beginPath(); g.arc(fx, fy, 14, a, a + 1.8); g.strokeStyle = rgba(hex(SH, -10), 0.55); g.lineWidth = 4; g.lineCap = 'round'; g.stroke();
    }
    g.fillStyle = hgrad(g, -100, 100, [[0, rgba(hex(SH, -10), 0.35)], [0.3, rgba(SH, 0)], [0.75, rgba(SH, 0)], [1, rgba(hex(SH, -10), 0.4)]]); g.fillRect(-120, -80, 240, 320);
    g.restore();
    ellipse(g, -34, 70, 26, 16, rgba('#ffffff', 0.55), -0.4);
    // 입 둘레 털 테 (아치 따라 뭉치 · 테두리 먼저)
    const rim = [];
    for (let i = 0; i <= 9; i++) { const a = Math.PI + (i / 9) * Math.PI; rim.push([Math.cos(a) * 80, Math.sin(a) * 54 + 6]); }
    for (const [rx, ry] of rim) { g.beginPath(); g.arc(rx, ry, 26, 0, TAU); g.fillStyle = O; g.fill(); }
    for (const [rx, ry] of rim) { g.beginPath(); g.arc(rx, ry, 21, 0, TAU); g.fillStyle = ball(g, rx, ry, 21, 21, F, 10); g.fill(); }
    g.restore();
  };
  one(CX - 172, 626, 0.07, 1.26);
  one(CX + 172, 604, -0.07, 1.26);
}

export const SAGE_LIVING_PAINTERS = {
  white_radiator: (g, S_, item) => whiteRadiator(g, item?.colors ?? ['#f6f4ee', '#d8d4ca']),
  color_poster_frame: (g, S_, item) => colorPosterFrame(g, item?.colors ?? ['#d8a870', '#e8a060', '#7ea8c8', '#e8c04a', '#8ea878']),
  sage_dial_phone: (g, S_, item) => sageDialPhone(g, item?.colors ?? ['#a8bc98', '#86a076', '#e6ece0']),
  olive_folded_clothes: (g, S_, item) => oliveFoldedClothes(g, item?.colors ?? ['#7e7a54', '#a8a27a', '#c8bc98', '#5e5a3e']),
  pattern_paper_shopping_bag: (g, S_, item) => patternPaperShoppingBag(g, item?.colors ?? ['#e2d2b2', '#c8b490', '#8ea878', '#c9a26a']),
  scrapbook: (g, S_, item) => scrapbook(g, item?.colors ?? ['#8ea87a', '#f6f2e6', '#c8a070', '#a8c0d0', '#3a3a3e']),
  white_fur_slippers: (g, S_, item) => whiteFurSlippers(g, item?.colors ?? ['#fbf8f2', '#dcd6ca']),
};
