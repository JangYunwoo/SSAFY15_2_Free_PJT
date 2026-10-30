// 논현 가구 그림 [테이블·책상·생활]: 시스템 키친 · 변기 · 사무용 책상 · 전신거울
//  정면에서 살짝 위로 · 윗면은 앞 모서리 위 띠 (뒤 모서리는 조금 안쪽 · 깊이는 약 0.4 배로 눌림)
import { TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, face, OUTLINE, shine, ellipse } from './kit.js';

// 흰 가구 테두리: 차가운 회색 (따뜻한 선은 흰색을 더러워 보이게 함)
const COOL = '#76828c';
const FLAT = 0.32; // 윗면 깊이 눌림

// 윗면 띠 좌표: u 0 → 1 (왼 → 오) · v 0 → 1 (앞 → 뒤) · 앞 모서리 (x, y, w) · 띠 높이 t · 뒤 안쪽 k
const topAt = (x, y, w, t, k) => (u, v) => [x + k * v + u * (w - 2 * k * v), y - t * v];
// 윗면 띠 위 사각형 (u0..u1 × v0..v1) 경로
const quadOn = (g, P, u0, u1, v0, v1) => poly(g, [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)]);
// 상자 한 개: 윗면 띠 + 앞면 (둥근 모서리)
function slab(g, x, y, w, h, t, k, { top, front, line = COOL, lw = 6, r = 8, frontShade = -24 }) {
  poly(g, [[x, y], [x + k, y - t], [x + w - k, y - t], [x + w, y]]);
  face(g, y - t, y, { light: hex(top, -10), shade: hex(top, 4), outline: line, width: lw });
  rrect(g, x, y, w, h, r); face(g, y, y + h, { light: front, shade: hex(front, frontShade), outline: line, width: lw });
}
// 둥근 막대 손잡이 (은색 · 위 밝은 줄)
function bar(g, cx, cy, w, h, col, line) {
  rrect(g, cx - w / 2, cy - h / 2, w, h, h / 2); face(g, cy - h / 2, cy + h / 2, { light: hex(col, 30), shade: hex(col, -30), outline: line, width: 3 });
  if (h > w) shine(g, cx - w * 0.18, cy - h / 2 + w * 0.6, cx - w * 0.18, cy + h / 2 - w * 0.6, Math.max(2, w * 0.2), 0.7); // 세로 손잡이
  else shine(g, cx - w / 2 + h * 0.6, cy - h * 0.18, cx + w / 2 - h * 0.6, cy - h * 0.18, Math.max(2, h * 0.2), 0.7);
}

// ⑮ 화이트 시스템 키친: 흰 상판 (왼 스테인리스 개수대 + 수도꼭지 · 오른 검정 전기레인지) · 앞 수납장 (문 둘 · 서랍 둘)
function whiteSystemKitchen(g) {
  const TOP = '#f7f7f5', FRONT = '#e6e6e2', SINK = '#b8bcc2', RANGE = '#2a2a2e';
  const M = 455, W = 1.88 * M, x0 = 512 - W / 2, t = 0.86 * M * FLAT, k = 26;
  const yTop = BASE_Y - 0.7 * M, slabH = 0.07 * M;
  // 몸통 (상판보다 조금 안쪽) · 걸레받이 그늘
  const bx = 512 - 0.89 * M, bw = 1.78 * M, by = yTop + slabH - 6;
  rrect(g, bx + 14, BASE_Y - 36, bw - 28, 36, 6); face(g, BASE_Y - 36, BASE_Y, { light: '#c4c4be', shade: '#a9aaa5', outline: COOL, width: 6 });
  rrect(g, bx, by, bw, BASE_Y - 34 - by, 6); face(g, by, BASE_Y - 34, { light: FRONT, shade: hex(FRONT, -20), outline: COOL, width: 6 });
  // 상판 아래 손잡이 홈 (가로 그늘 띠)
  g.fillStyle = vgrad(g, by + 4, by + 26, [[0, '#a9aba7'], [1, '#c9cac5']]); g.fillRect(bx + 8, by + 4, bw - 16, 20);
  g.strokeStyle = rgba(COOL, 0.6); g.lineWidth = 2; g.beginPath(); g.moveTo(bx + 8, by + 24); g.lineTo(bx + bw - 8, by + 24); g.stroke();
  // 앞 문 둘 (왼) · 서랍 둘 (오른): 판 + 은색 손잡이
  const fy0 = by + 34, fy1 = BASE_Y - 46, half = bw * 0.48;
  for (let i = 0; i < 2; i++) {
    const dx = bx + 12 + i * (half / 2), dw = half / 2 - 10;
    rrect(g, dx, fy0, dw, fy1 - fy0, 8); face(g, fy0, fy1, { light: hex(FRONT, 6), shade: hex(FRONT, -16), outline: rgba(COOL, 0.75), width: 3 });
    bar(g, dx + (i ? 26 : dw - 26), fy0 + 46, 14, 58, SINK, COOL);
  }
  const rx = bx + 12 + half + 6, rw = bw - 24 - half - 6, rh = (fy1 - fy0 - 10) / 2;
  for (let i = 0; i < 2; i++) {
    const dy = fy0 + i * (rh + 10);
    rrect(g, rx, dy, rw, rh, 8); face(g, dy, dy + rh, { light: hex(FRONT, 6), shade: hex(FRONT, -16), outline: rgba(COOL, 0.75), width: 3 });
    bar(g, rx + rw / 2, dy + 30, 120, 14, SINK, COOL);
  }
  // 상판
  slab(g, x0, yTop, W, slabH, t, k, { top: TOP, front: TOP, frontShade: -14, r: 10 });
  const P = topAt(x0, yTop, W, t, k);
  // 개수대: 스테인리스 테 → 깊은 통 (뒤가 어두움) → 배수구
  quadOn(g, P, 0.07, 0.43, 0.14, 0.88); face(g, P(0, 0.88)[1], P(0, 0.14)[1], { light: hex(SINK, 14), shade: hex(SINK, -6), outline: hex(SINK, -60), width: 4 });
  quadOn(g, P, 0.1, 0.4, 0.22, 0.8); face(g, P(0, 0.8)[1], P(0, 0.22)[1], { light: hex(SINK, -60), shade: hex(SINK, -18), outline: hex(SINK, -70), width: 3 });
  // 앞 벽 안쪽 밝은 결 (깊이감)
  const [sx0, sy0] = P(0.1, 0.22), [sx1] = P(0.4, 0.22);
  g.fillStyle = rgba('#ffffff', 0.35); g.fillRect(sx0 + 4, sy0 - 12, sx1 - sx0 - 8, 8);
  const [dcx, dcy] = P(0.25, 0.48); ellipse(g, dcx, dcy, 16, 16 * 0.45, hex(SINK, -80)); ellipse(g, dcx, dcy - 2, 9, 4, hex(SINK, -40));
  // 레인지: 검정 유리판 + 화구 셋 (테 · 가운데 점) + 앞 조작 점 + 유리 반사
  quadOn(g, P, 0.53, 0.94, 0.12, 0.9); face(g, P(0, 0.9)[1], P(0, 0.12)[1], { light: hex(RANGE, 22), shade: RANGE, outline: '#141416', width: 4 });
  const burner = (u, v, r) => {
    const [cx, cy] = P(u, v), rr = r * (W - 2 * k * v);
    g.lineWidth = 6; g.strokeStyle = '#5a5a62'; g.beginPath(); g.ellipse(cx, cy, rr, rr * 0.42, 0, 0, TAU); g.stroke();
    g.lineWidth = 2; g.strokeStyle = rgba('#ffffff', 0.25); g.beginPath(); g.ellipse(cx, cy - 2, rr * 0.92, rr * 0.38, 0, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    g.lineWidth = 3; g.strokeStyle = '#46464e'; g.beginPath(); g.ellipse(cx, cy, rr * 0.55, rr * 0.55 * 0.42, 0, 0, TAU); g.stroke();
  };
  burner(0.63, 0.6, 0.065); burner(0.84, 0.6, 0.065); burner(0.735, 0.27, 0.045);
  for (const u of [0.86, 0.9]) { const [cx, cy] = P(u, 0.2); ellipse(g, cx, cy, 6, 3, '#9a9aa2'); }
  const [gx0, gy0] = P(0.58, 0.32), [gx1, gy1] = P(0.62, 0.18); shine(g, gx0, gy0, gx1, gy1, 5, 0.25);
  // 수도꼭지: 개수대 뒤 기둥 → 위에서 휘어 내려오는 목 (스테인리스) · 옆 손잡이
  const [fx, fy] = P(0.22, 0.93), hgt = 118, reach = 52;
  ellipse(g, fx, fy + 2, 24, 9, hex(SINK, -24));
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx, fy - hgt + 24); g.quadraticCurveTo(fx, fy - hgt, fx + reach / 2, fy - hgt); g.quadraticCurveTo(fx + reach, fy - hgt, fx + reach, fy - hgt + 30);
  g.strokeStyle = hex(SINK, -70); g.lineWidth = 24; g.stroke();
  g.strokeStyle = hgrad(g, fx - 10, fx + reach, [[0, hex(SINK, 30)], [1, hex(SINK, -20)]]); g.lineWidth = 15; g.stroke();
  shine(g, fx - 3, fy - 12, fx - 3, fy - hgt + 26, 3, 0.75);
  rrect(g, fx - 40, fy - 44, 34, 12, 6); face(g, fy - 44, fy - 32, { light: hex(SINK, 24), shade: hex(SINK, -24), outline: hex(SINK, -70), width: 3 });
  // 상판 앞 모서리 반짝 · 윗면 은은한 반사
  shine(g, x0 + 30, yTop + 5, x0 + W - 30, yTop + 5, 3, 0.8);
  const [hx0, hy0] = P(0.48, 0.15), [hx1, hy1] = P(0.5, 0.85); shine(g, hx0, hy0, hx1, hy1, 6, 0.5);
}

// ⑲ 화이트 변기: 뒤 물탱크 (뚜껑 · 옆 은색 레버) · 탱크에 세워 기댄 덮개 · 열린 시트와 그릇 · 잘록한 받침
function whiteToilet(g) {
  const W = '#f8f8f6', SH = '#d8dcde', LEVER = '#b8bcc2', L = COOL;
  const cx = 512;
  // 물탱크: 뚜껑 띠 + 몸통
  const tw = 400, ty = 250;
  rrect(g, cx - tw / 2, ty + 30, tw, 330, 22); face(g, ty + 30, ty + 360, { light: W, shade: hex(SH, -6), outline: L, width: 6 });
  g.fillStyle = hgrad(g, cx - tw / 2, cx + tw / 2, [[0, rgba(SH, 0.55)], [0.25, rgba(SH, 0)], [0.8, rgba(SH, 0)], [1, rgba(SH, 0.7)]]);
  rrect(g, cx - tw / 2 + 3, ty + 33, tw - 6, 324, 20); g.fill();
  slab(g, cx - tw / 2 - 18, ty, tw + 36, 40, 50, 18, { top: W, front: W, line: L, r: 14, frontShade: -16 });
  shine(g, cx - tw / 2 + 10, ty + 6, cx + tw / 2 - 10, ty + 6, 4, 0.9);
  // 레버: 탱크 왼쪽 위 (둥근 받침 + 옆으로 뻗은 손잡이)
  rrect(g, cx - tw / 2 - 64, ty + 74, 86, 20, 10); face(g, ty + 74, ty + 94, { light: hex(LEVER, 30), shade: hex(LEVER, -30), outline: hex(LEVER, -80), width: 4 });
  g.beginPath(); g.arc(cx - tw / 2 + 22, ty + 84, 22, 0, TAU); face(g, ty + 62, ty + 106, { light: hex(LEVER, 34), shade: hex(LEVER, -34), outline: hex(LEVER, -80), width: 4 });
  ellipse(g, cx - tw / 2 + 16, ty + 76, 7, 5, rgba('#ffffff', 0.8));
  // 그릇 몸통: 시트 아래 넓게 → 잘록한 허리 → 바닥에서 살짝 벌어짐
  const sy = 640, srx = 186, sry = 74;
  g.beginPath();
  g.moveTo(cx - srx + 6, sy + 10);
  g.bezierCurveTo(cx - srx + 10, sy + 120, cx - 110, sy + 150, cx - 108, sy + 210);
  g.bezierCurveTo(cx - 108, BASE_Y - 40, cx - 122, BASE_Y - 20, cx - 124, BASE_Y - 4);
  g.quadraticCurveTo(cx - 124, BASE_Y, cx - 112, BASE_Y);
  g.lineTo(cx + 112, BASE_Y);
  g.quadraticCurveTo(cx + 124, BASE_Y, cx + 124, BASE_Y - 4);
  g.bezierCurveTo(cx + 122, BASE_Y - 20, cx + 108, BASE_Y - 40, cx + 108, sy + 210);
  g.bezierCurveTo(cx + 110, sy + 150, cx + srx - 10, sy + 120, cx + srx - 6, sy + 10);
  g.closePath();
  face(g, sy, BASE_Y, { light: W, shade: hex(SH, -4), outline: L, width: 6 });
  g.save(); g.clip();
  g.fillStyle = hgrad(g, cx - srx, cx + srx, [[0, rgba(SH, 0.9)], [0.3, rgba(SH, 0)], [0.72, rgba(SH, 0)], [1, rgba(hex(SH, -16), 0.9)]]); g.fillRect(cx - srx, sy, srx * 2, BASE_Y - sy);
  g.fillStyle = vgrad(g, sy + 10, sy + 70, [[0, rgba(hex(SH, -20), 0.8)], [1, rgba(SH, 0)]]); g.fillRect(cx - srx, sy, srx * 2, 70);
  g.restore();
  shine(g, cx - 120, sy + 70, cx - 76, sy + 160, 10, 0.55);
  // 덮개: 탱크 앞에 세움 (타원판 + 안쪽 테 그늘)
  const ly = 470, lrx = 158, lry = 190;
  ellipse(g, cx, ly + 6, lrx + 4, lry + 4, rgba(SH, 0.8));
  g.beginPath(); g.ellipse(cx, ly, lrx, lry, 0, 0, TAU); face(g, ly - lry, ly + lry, { light: W, shade: hex(SH, -2), outline: L, width: 6 });
  g.strokeStyle = rgba(SH, 0.95); g.lineWidth = 10; g.beginPath(); g.ellipse(cx, ly + 6, lrx - 28, lry - 30, 0, 0, TAU); g.stroke();
  shine(g, cx - 92, ly - 90, cx - 110, ly + 10, 10, 0.75);
  // 시트: 두께 (그늘 띠) → 윗면 고리 → 안쪽 구멍 (뒤 어둡게 · 앞 물)
  g.beginPath(); g.ellipse(cx, sy + 16, srx, sry, 0, 0, TAU); face(g, sy - sry, sy + sry + 16, { light: SH, shade: hex(SH, -18), outline: L, width: 6 });
  g.beginPath(); g.ellipse(cx, sy, srx, sry, 0, 0, TAU); face(g, sy - sry, sy + sry, { light: hex(W, -6), shade: W, outline: L, width: 6 });
  g.beginPath(); g.ellipse(cx, sy + 6, srx - 44, sry - 22, 0, 0, TAU);
  g.fillStyle = vgrad(g, sy - sry + 22, sy + sry - 16, [[0, hex(SH, -46)], [0.55, hex(SH, -14)], [1, SH]]); g.fill();
  g.strokeStyle = rgba(L, 0.8); g.lineWidth = 4; g.stroke();
  ellipse(g, cx, sy + 26, 56, 18, rgba('#c6dfe8', 0.9));
  ellipse(g, cx - 18, sy + 22, 18, 5, rgba('#ffffff', 0.7));
  shine(g, cx + 70, sy - sry + 12, cx + 130, sy - sry + 26, 6, 0.9);
}

// ⑳ 화이트 사무용 책상: 흰 상판 · 하늘빛 회색 몸체 · 양쪽 서랍 3단 · 가운데 서랍 · 다리 공간 그늘
function whiteOfficeDesk(g) {
  const TOP = '#f4f4f2', BODY = '#dce6ea', SH = '#b9c7ce', HANDLE = '#8a969c', L = mix(COOL, '#5f7480', 0.4);
  const M = 455, W = 1.88 * M, x0 = 512 - W / 2, t = 0.88 * M * FLAT, k = 26;
  const yTop = BASE_Y - 0.62 * M, slabH = 0.06 * M, by = yTop + slabH - 6;
  const pw = 0.62 * M, gap = 0.58 * M, px = [512 - gap / 2 - pw, 512 + gap / 2];
  // 다리 공간: 뒤 가림판 (그늘) + 가운데 서랍
  g.fillStyle = vgrad(g, by, BASE_Y, [[0, hex(SH, -40)], [1, hex(SH, -10)]]); g.fillRect(px[0] + pw - 10, by, gap + 20, BASE_Y - 60 - by);
  const cy0 = by + 4, ch = 0.11 * M;
  rrect(g, px[0] + pw - 6, cy0, gap + 12, ch, 6); face(g, cy0, cy0 + ch, { light: BODY, shade: hex(BODY, -18), outline: L, width: 5 });
  const drawer = (x, y, w, h, hw) => {
    rrect(g, x, y, w, h, 8); face(g, y, y + h, { light: hex(BODY, 8), shade: hex(BODY, -14), outline: rgba(L, 0.85), width: 3 });
    // 안쪽 판 테두리: 위 · 왼 밝게 · 아래 · 오른 그늘
    const ix = x + 16, iy = y + 12, iw = w - 32, ih = h - 24;
    g.lineWidth = 4; g.lineCap = 'round';
    g.strokeStyle = rgba(hex(SH, -10), 0.9); g.beginPath(); g.moveTo(ix, iy + ih); g.lineTo(ix + iw, iy + ih); g.lineTo(ix + iw, iy); g.stroke();
    g.strokeStyle = rgba('#ffffff', 0.8); g.beginPath(); g.moveTo(ix, iy + ih); g.lineTo(ix, iy); g.lineTo(ix + iw, iy); g.stroke();
    bar(g, x + w / 2, y + h / 2, hw, 15, HANDLE, hex(HANDLE, -50));
  };
  drawer(px[0] + pw + 8, cy0 + 6, gap - 16, ch - 12, 110);
  // 양쪽 서랍장: 걸레받이 + 몸통 + 서랍 3단
  for (const x of px) {
    rrect(g, x + 8, BASE_Y - 30, pw - 16, 30, 6); face(g, BASE_Y - 30, BASE_Y, { light: SH, shade: hex(SH, -22), outline: L, width: 6 });
    rrect(g, x, by, pw, BASE_Y - 26 - by, 8); face(g, by, BASE_Y - 26, { light: BODY, shade: hex(BODY, -22), outline: L, width: 6 });
    const dh = (BASE_Y - 26 - by - 24) / 3;
    for (let i = 0; i < 3; i++) drawer(x + 12, by + 10 + i * (dh + 2), pw - 24, dh - 4, 70);
  }
  // 상판
  slab(g, x0, yTop, W, slabH, t, k, { top: TOP, front: TOP, line: L, frontShade: -16, r: 10 });
  shine(g, x0 + 30, yTop + 5, x0 + W - 30, yTop + 5, 3, 0.85);
  const P = topAt(x0, yTop, W, t, k);
  const [hx0, hy0] = P(0.12, 0.2), [hx1, hy1] = P(0.2, 0.8); shine(g, hx0, hy0, hx1, hy1, 8, 0.6);
  const [ix0, iy0] = P(0.2, 0.25), [ix1, iy1] = P(0.26, 0.7); shine(g, ix0, iy0, ix1, iy1, 4, 0.5);
}

// ⑩ 원목 전신거울: 얇은 원목 틀 · 회청색 거울 (대각선 반사 한 줄) · 뒤 받침다리 · 앞 작은 발
function woodFullMirror(g) {
  const FRAME = '#e3c27a', MIRROR = '#8e93a3', REFLECT = '#b8bdcb', L = OUTLINE(FRAME);
  const cx = 512, fw = 290, top = 96, bot = BASE_Y - 22, bw = 26;
  // 받침다리: 틀 뒤 경첩에서 오른쪽 뒤 바닥으로 (옆으로 살짝 보임)
  g.lineCap = 'round';
  g.strokeStyle = L; g.lineWidth = 36; g.beginPath(); g.moveTo(cx + 60, 380); g.lineTo(cx + fw / 2 + 64, BASE_Y - 12); g.stroke();
  g.strokeStyle = hgrad(g, cx + 120, cx + 240, [[0, hex(FRAME, -40)], [1, hex(FRAME, -10)]]); g.lineWidth = 24; g.stroke();
  // 앞 발: 틀 아래 양쪽
  for (const s of [-1, 1]) {
    rrect(g, cx + s * (fw / 2 - bw / 2) - 30, BASE_Y - 30, 60, 30, 10); face(g, BASE_Y - 30, BASE_Y, { light: hex(FRAME, -6), shade: hex(FRAME, -40), outline: L, width: 6 });
  }
  // 틀: 윗면 얇은 띠 + 앞면
  poly(g, [[cx - fw / 2, top], [cx - fw / 2 + 6, top - 16], [cx + fw / 2 - 6, top - 16], [cx + fw / 2, top]]);
  face(g, top - 16, top, { light: hex(FRAME, 20), shade: hex(FRAME, 6), outline: L, width: 6 });
  rrect(g, cx - fw / 2, top, fw, bot - top, 10); face(g, top, bot, { light: hex(FRAME, 14), shade: hex(FRAME, -22), outline: L, width: 6 });
  // 나뭇결: 옆 기둥 따라 가는 세로 줄
  for (let i = 0; i < 6; i++) {
    const s = i % 2 ? 1 : -1, x = cx + s * (fw / 2 - bw / 2) + (rnd(i, 1) - 0.5) * 14, y0 = top + 30 + rnd(i, 2) * 300, y1 = y0 + 120 + rnd(i, 3) * 260;
    g.strokeStyle = rgba(hex(FRAME, -50), 0.35); g.lineWidth = 2.5; g.beginPath(); g.moveTo(x, y0); g.quadraticCurveTo(x + 4, (y0 + y1) / 2, x, y1); g.stroke();
  }
  // 거울: 회청색 (위 살짝 밝음) · 틀 안쪽 그늘
  const mx = cx - fw / 2 + bw, my = top + bw + 4, mw = fw - bw * 2, mh = bot - top - bw * 2 - 10;
  rrect(g, mx, my, mw, mh, 6);
  g.fillStyle = vgrad(g, my, my + mh, [[0, hex(MIRROR, 14)], [1, hex(MIRROR, -16)]]); g.fill();
  g.save(); g.clip();
  g.fillStyle = hgrad(g, mx, mx + 40, [[0, rgba('#3a3f4c', 0.35)], [1, rgba('#3a3f4c', 0)]]); g.fillRect(mx, my, 40, mh);
  g.fillStyle = vgrad(g, my, my + 30, [[0, rgba('#3a3f4c', 0.35)], [1, rgba('#3a3f4c', 0)]]); g.fillRect(mx, my, mw, 30);
  // 반사 한 줄: 오른쪽 위 → 왼쪽 아래로 비스듬한 띠
  poly(g, [[mx + mw * 1.1, my + mh * 0.04], [mx + mw * 1.1, my + mh * 0.13], [mx - mw * 0.1, my + mh * 0.62], [mx - mw * 0.1, my + mh * 0.53]]);
  g.fillStyle = vgrad(g, my, my + mh * 0.6, [[0, rgba(REFLECT, 0.95)], [1, rgba(REFLECT, 0.75)]]); g.fill();
  shine(g, mx + mw * 1.1, my + mh * 0.13, mx - mw * 0.1, my + mh * 0.62, 3, 0.5);
  g.restore();
  g.strokeStyle = hex(FRAME, -70); g.lineWidth = 4; rrect(g, mx, my, mw, mh, 6); g.stroke();
  // 틀 위 모서리 반짝
  shine(g, cx - fw / 2 + 12, top + 7, cx - fw / 2 + 12, bot - 60, 4, 0.55);
  shine(g, cx - fw / 2 + 14, top + 6, cx + fw / 2 - 14, top + 6, 4, 0.6);
}

export const LIVING_PAINTERS = {
  white_system_kitchen: whiteSystemKitchen,
  white_toilet: whiteToilet,
  white_office_desk: whiteOfficeDesk,
  wood_full_mirror: woodFullMirror,
};
