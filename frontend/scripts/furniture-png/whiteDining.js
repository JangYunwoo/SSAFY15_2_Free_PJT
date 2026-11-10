// 논현 가구 그림 5차 [화이트 다이닝]: 화이트 다이닝 테이블 · 화이트 다이닝 의자 · 화이트 장식 식기장 · 피크닉 바구니 · 쿠키 그릇 · 유리 저장병 · 푸딩 케이크 스탠드 · 밀크티 잔 · 베이지 책 더미
//  가구 · 바구니는 정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 띠 + 오른쪽 옆면) · 둥근 소품은 똑바른 정면 (가로 원 → 납작한 타원) · 3D 모형과 같은 치수(m)
//  흰 가구 · 흰 그릇 · 유리는 차가운 회색 선 · 라탄 · 원목 · 쿠키는 따뜻한 갈색 선 · 유리는 반투명 (알파 0.25~0.45) + 흰 반짝 줄
import { S, TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine } from './kit.js';
import { CURIO_PAINTERS } from './curios.js';

// 시리즈 공통 색 · 선
const WD = { white: '#f6f2ea', shade: '#dcd6ca' };
const COOL = '#76828c'; // 흰 물건 · 유리 바깥 선
const WI = mix(COOL, WD.white, 0.4); // 흰 면 안쪽 선

// 투영 맞춤: 범위 (m) 가 그림 안 (가장 긴 쪽 max px) · 가로 가운데 · 바닥 앞 모서리가 BASE_Y · ox 옆으로 · oy 위로 (뒤로 갈수록)
function fit([x0, x1], [y0, y1], [z0, z1], { ox = 0.2, oy = 0.46, max = 860 } = {}) {
  const w = x1 - x0 + (z1 - z0) * ox, h = y1 - y0 + (z1 - z0) * oy, k = max / Math.max(w, h);
  const cx = S / 2 - (k * (x0 + x1 + (z1 - z0) * ox)) / 2;
  const P = (x, y, z) => [cx + k * (x + (z1 - z) * ox), BASE_Y - k * (y - y0 + (z1 - z) * oy)];
  P.k = k; P.ox = ox; P.oy = oy; return P;
}
// 면 색: 앞 (위 밝음 → 아래 그늘) · 윗면 (가장 밝음) · 옆 (어두움)
const tone = (c, line, d = 1) => ({ front: [hex(c, 14 * d), hex(c, -12 * d)], top: [hex(c, 34 * d), hex(c, 18 * d)], side: [hex(c, -20 * d), hex(c, -36 * d)], line });
const fillOf = (g, f, y0, y1) => (Array.isArray(f) ? vgrad(g, y0, y1, [[0, f[0]], [1, f[1]]]) : f);
const stroke = (g, line, lw) => { if (line) { g.lineJoin = 'round'; g.strokeStyle = line; g.lineWidth = lw; g.stroke(); } };
function facePath(g, pts, fill, line, lw = 2.5) {
  poly(g, pts);
  const ys = pts.map((p) => p[1]);
  g.fillStyle = fillOf(g, fill, Math.min(...ys), Math.max(...ys)); g.fill(); stroke(g, line, lw);
}
// 상자: 오른쪽 옆면 → 윗면 → 앞면 · M 은 투영 (P 또는 기운 등받이 좌표)
function cube(g, M, [x0, x1], [y0, y1], [z0, z1], c, { side = true, top = true, front = true, lw = 2.5, r = 0 } = {}) {
  if (side && M.ox > 0) facePath(g, [M(x1, y0, z1), M(x1, y0, z0), M(x1, y1, z0), M(x1, y1, z1)], c.side, c.line, lw);
  if (top) facePath(g, [M(x0, y1, z1), M(x1, y1, z1), M(x1, y1, z0), M(x0, y1, z0)], c.top, c.line, lw);
  if (front) {
    const pts = [M(x0, y0, z1), M(x1, y0, z1), M(x1, y1, z1), M(x0, y1, z1)];
    if (r) { const [ax, ay] = pts[3], [bx, by] = pts[1]; rrect(g, ax, ay, bx - ax, by - ay, r * M.k); g.fillStyle = fillOf(g, c.front, ay, by); g.fill(); stroke(g, c.line, lw); }
    else facePath(g, pts, c.front, c.line, lw);
  }
}
// 바깥 테두리: 따로 그린 그림을 둘레로 번지게 찍어 짙은 선 → 위에 원본
function outlined(g, color, w, draw) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const art = mk(), ring = mk(), r = ring.getContext('2d');
  draw(art.getContext('2d'));
  for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; r.drawImage(art, Math.cos(a) * w, Math.sin(a) * w); }
  r.globalCompositeOperation = 'source-in'; r.fillStyle = color; r.fillRect(0, 0, S, S);
  g.drawImage(ring, 0, 0); g.drawImage(art, 0, 0);
}
// 굵기가 줄어드는 막대 (다리 · 빨대): a 굵기 wa → b 굵기 wb · 짙은 선 · 왼쪽 밝은 줄
function taper(g, a, b, wa, wb, c, line = OUTLINE(c), lw = 2.5, hi = 0.35) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const pts = [[a[0] + nx * wa / 2, a[1] + ny * wa / 2], [b[0] + nx * wb / 2, b[1] + ny * wb / 2], [b[0] - nx * wb / 2, b[1] - ny * wb / 2], [a[0] - nx * wa / 2, a[1] - ny * wa / 2]];
  g.beginPath(); g.moveTo(...pts[0]); g.lineTo(...pts[1]); g.arc(b[0], b[1], wb / 2, Math.atan2(ny, nx), Math.atan2(-ny, -nx), true); g.lineTo(...pts[3]); g.arc(a[0], a[1], wa / 2, Math.atan2(-ny, -nx), Math.atan2(ny, nx), true); g.closePath();
  g.fillStyle = hgrad(g, Math.min(a[0], b[0]) - wa / 2, Math.max(a[0], b[0]) + wa / 2, [[0, hex(c, 16)], [1, hex(c, -22)]]); g.fill();
  if (lw) { g.strokeStyle = line; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); }
  if (hi && wa > 10) { const s = nx > 0 ? -1 : 1; shine(g, a[0] + s * nx * wa * 0.22, a[1] + s * ny * wa * 0.22, b[0] + s * nx * wb * 0.22, b[1] + s * ny * wb * 0.22, Math.max(2, wa * 0.16), hi); }
}
// 둥근 덩이 (곰 · 사과 · 크림 방울 · 손잡이): 위 왼쪽이 밝은 타원 + 테두리
function blob(g, cx, cy, rx, ry, c, line = OUTLINE(c), lw = 2.5) {
  g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  const gr = g.createRadialGradient(cx - rx * 0.35, cy - ry * 0.4, Math.min(rx, ry) * 0.1, cx, cy, Math.max(rx, ry) * 1.05);
  gr.addColorStop(0, hex(c, 30)); gr.addColorStop(0.6, c); gr.addColorStop(1, hex(c, -26));
  g.fillStyle = gr; g.fill(); if (lw) { g.strokeStyle = line; g.lineWidth = lw; g.stroke(); }
}
// 잎: 가운데 (cx, cy) · 길이 L · 각 a (화면) · 잎맥
function leafAt(g, cx, cy, L, a, c) {
  g.save(); g.translate(cx, cy); g.rotate(a);
  g.beginPath(); g.moveTo(-L / 2, 0); g.quadraticCurveTo(0, -L * 0.42, L / 2, 0); g.quadraticCurveTo(0, L * 0.42, -L / 2, 0); g.closePath();
  g.fillStyle = vgrad(g, -L * 0.25, L * 0.25, [[0, hex(c, 26)], [1, hex(c, -18)]]); g.fill();
  g.strokeStyle = OUTLINE(c); g.lineWidth = 2.5; g.stroke();
  g.strokeStyle = rgba(hex(c, 50), 0.7); g.lineWidth = 2; g.beginPath(); g.moveTo(-L * 0.4, 0); g.lineTo(L * 0.4, 0); g.stroke();
  g.restore();
}
// ── 똑바른 정면 (ox = 0) 둥근 것 도구
// 가로 원 (높이 y) 타원 경로
function ell(g, P, x, y, z, r) { const [cx, cy] = P(x, y, z); g.beginPath(); g.ellipse(cx, cy, r * P.k, r * P.k * P.oy, 0, 0, TAU); }
// 돌림 몸체: 윤곽 [[r, y]] (y 오름) 을 얇은 가로 타원으로 아래 → 위 쌓아 칠함 (왼 밝음 → 오른 그늘) · 둘레 짙은 선 · 윗면 타원
function solid(g, P, prof, c, { x = 0, z = 0, line = OUTLINE(c), lw = 3, top = hex(c, 22), shade = 1 } = {}) {
  outlined(g, line, lw, (gg) => {
    const y0 = prof[0][1], y1 = prof[prof.length - 1][1], step = 1.2 / P.k;
    const rAt = (y) => { for (let i = 1; i < prof.length; i++) { const [ra, ya] = prof[i - 1], [rb, yb] = prof[i]; if (y <= yb) return yb > ya ? ra + ((rb - ra) * (y - ya)) / (yb - ya) : rb; } return prof[prof.length - 1][0]; };
    for (let y = y0; y <= y1 + 1e-9; y += step) {
      const r = rAt(Math.min(y, y1)); if (r <= 0) continue;
      const [cx, cy] = P(x, y, z), rx = r * P.k, d = Math.round(((y - y0) / Math.max(1e-6, y1 - y0) - 0.5) * 14 * shade), sh = (v) => Math.round(v * shade) + d;
      gg.beginPath(); gg.ellipse(cx, cy, rx, rx * P.oy, 0, 0, TAU);
      gg.fillStyle = hgrad(gg, cx - rx, cx + rx, [[0, hex(c, sh(-12))], [0.3, hex(c, sh(18))], [0.62, hex(c, d)], [1, hex(c, sh(-38))]]); gg.fill();
    }
    const rT = prof[prof.length - 1][0];
    if (top && rT > 0) {
      ell(gg, P, x, y1, z, rT); const [, cy] = P(x, y1, z), ry = rT * P.k * P.oy;
      gg.fillStyle = Array.isArray(top) ? vgrad(gg, cy - ry, cy + ry, [[0, top[0]], [1, top[1]]]) : vgrad(gg, cy - ry, cy + ry, [[0, hex(top, 8)], [1, hex(top, -10)]]); gg.fill();
      gg.strokeStyle = rgba(line, 0.55); gg.lineWidth = 2; gg.stroke();
    }
  });
}
// 앞 반 타원 줄 (띠 · 테)
function band(g, P, x, y, z, r, color, w, line) {
  const [cx, cy] = P(x, y, z), rx = r * P.k, ry = rx * P.oy;
  for (const [c, lw] of line ? [[line, w + 4], [color, w]] : [[color, w]]) { g.strokeStyle = c; g.lineWidth = lw; g.lineCap = 'round'; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0.04, Math.PI - 0.04); g.stroke(); }
}
// 유리 몸 (윤곽 [[r, y]] 돌림 · 똑바른 정면): 옆 실루엣 + 아래 앞 반 타원 + 위 뒤 반 타원 · 반투명 (가장자리 짙고 가운데 옅게) · 입 테 · 반짝 줄
function glassBody(g, P, prof, c, { a = 0.3, x = 0, rim = true, shineA = 0.7 } = {}) {
  const k = P.k, y0 = prof[0][1], y1 = prof[prof.length - 1][1], r0 = prof[0][0], r1 = prof[prof.length - 1][0], pts = [];
  for (let i = prof.length - 1; i >= 0; i--) pts.push(P(x - prof[i][0], prof[i][1], 0));
  for (let i = 0; i <= 24; i++) { const t = Math.PI - (i / 24) * Math.PI; pts.push(P(x + r0 * Math.cos(t), y0, r0 * Math.sin(t))); }
  for (const [r, y] of prof) pts.push(P(x + r, y, 0));
  for (let i = 0; i <= 24; i++) { const t = -(i / 24) * Math.PI; pts.push(P(x + r1 * Math.cos(t), y1, r1 * Math.sin(t))); }
  poly(g, pts);
  const R = Math.max(...prof.map((p) => p[0])), [cx] = P(x, y0, 0);
  g.fillStyle = hgrad(g, cx - R * k, cx + R * k, [[0, rgba(hex(c, -40), a + 0.14)], [0.16, rgba(c, a - 0.04)], [0.5, rgba(c, a - 0.08)], [0.84, rgba(c, a)], [1, rgba(hex(c, -50), a + 0.14)]]); g.fill();
  stroke(g, rgba(COOL, 0.9), 3);
  if (rim) { ell(g, P, x, y1, 0, r1); stroke(g, rgba(COOL, 0.85), 3); ell(g, P, x, y1, 0, r1 * 0.95); stroke(g, 'rgba(255,255,255,0.7)', 2); }
  // 반짝: 왼쪽 긴 줄 · 오른쪽 짧은 줄
  const [ax, ay] = P(x - R * 0.62, y1, 0.0), [, by] = P(x, y0, 0);
  shine(g, ax, ay + 0.03 * k, ax, by - 0.03 * k, Math.max(4, R * k * 0.12), shineA);
  const [bx] = P(x + R * 0.72, y1, 0);
  shine(g, bx, ay + 0.05 * k, bx, ay + (by - ay) * 0.45, Math.max(3, R * k * 0.06), shineA * 0.6);
}
// 둘레에 놓인 것 (각 t): 뒤 → 앞 순서로
const around = (n, off = 0) => Array.from({ length: n }, (_, i) => (i / n) * TAU + off).sort((a, b) => Math.sin(a) - Math.sin(b));

// ---------- ⑬ 화이트 다이닝 테이블: 둥근 모서리 흰 상판 · 아래 띠 · 살짝 벌어진 가는 다리 넷 · 낮은 H 버팀대 ----------
function diningTable(g, [W, SH]) {
  const P = fit([-0.97, 0.97], [0, 0.62], [-0.47, 0.47]), k = P.k;
  outlined(g, COOL, 6, (gg) => {
    const leg = (sx, sz) => taper(gg, P(sx * 0.8, 0.53, sz * 0.31), P(sx * 0.86, 0.012, sz * 0.38), 0.066 * k, 0.05 * k, W, WI, 2.5, 0.5);
    for (const sx of [-1, 1]) leg(sx, -1);
    // 버팀대: 양 끝 (앞뒤) · 가운데 긴 막대
    for (const sx of [-1, 1]) taper(gg, P(sx * 0.845, 0.15, -0.36), P(sx * 0.845, 0.15, 0.36), 0.036 * k, 0.036 * k, SH, WI, 2, 0.3);
    taper(gg, P(-0.845, 0.15, 0), P(0.845, 0.15, 0), 0.04 * k, 0.04 * k, SH, WI, 2, 0.35);
    for (const sx of [-1, 1]) leg(sx, 1);
    cube(gg, P, [-0.87, 0.87], [0.5, 0.572], [-0.38, 0.38], tone(hex(W, -8), WI));
    cube(gg, P, [-0.97, 0.97], [0.57, 0.62], [-0.47, 0.47], tone(W, WI), { r: 0.014 });
    shine(gg, ...P(-0.92, 0.62, 0.45), ...P(0.6, 0.62, 0.45), 4, 0.9);
    // 윗면 은은한 반짝 (왼쪽 앞)
    gg.save(); poly(gg, [P(-0.97, 0.62, 0.47), P(0.97, 0.62, 0.47), P(0.97, 0.62, -0.47), P(-0.97, 0.62, -0.47)]); gg.clip();
    for (const [x, w] of [[-0.55, 0.16], [-0.32, 0.06]]) { gg.fillStyle = 'rgba(255,255,255,0.55)'; poly(gg, [P(x, 0.62, 0.47), P(x + w, 0.62, 0.47), P(x + w + 0.25, 0.62, -0.47), P(x + 0.25, 0.62, -0.47)]); gg.fill(); }
    gg.restore();
  });
}

// ---------- ⑭ 화이트 다이닝 의자: 흰 앉는 판 · 뒤 세로 살 등받이 (살 넷 · 둥근 윗 가로대) · 가는 다리 넷 + 낮은 버팀대 ----------
function diningChair(g, [W, SH]) {
  const P = fit([-0.25, 0.25], [0, 0.93], [-0.24, 0.28]), sz = 0.05, zf = sz + 0.17, zb = sz - 0.18, a = -0.1;
  // 등받이 좌표 (판 뒤 · 뒤로 기움)
  const B = (lx, ly, lz) => P(lx, 0.38 + ly * Math.cos(a) - lz * Math.sin(a), zb + ly * Math.sin(a) + lz * Math.cos(a));
  B.k = P.k; B.ox = P.ox;
  const Tw = tone(W, WI), Ts = tone(SH, WI);
  outlined(g, COOL, 6, (gg) => {
    for (const sx of [-1, 1]) cube(gg, P, [sx * 0.18 - 0.0225, sx * 0.18 + 0.0225], [0, 0.4], [zb - 0.0225, zb + 0.0225], Tw);
    // 등받이: 세로 살 → 가로대 → 기둥 (앞으로 나온 순서)
    for (const x of [-0.105, -0.035, 0.035, 0.105]) cube(gg, B, [x - 0.017, x + 0.017], [0.12, 0.44], [-0.011, 0.011], Tw);
    cube(gg, B, [-0.18, 0.18], [0.1, 0.14], [-0.0175, 0.0175], Tw);
    cube(gg, B, [-0.22, 0.22], [0.43, 0.51], [-0.0225, 0.0225], Tw, { r: 0.02 });
    shine(gg, ...B(-0.19, 0.5, 0.0225), ...B(0.12, 0.5, 0.0225), 3, 0.85);
    for (const sx of [-1, 1]) {
      cube(gg, B, [sx * 0.18 - 0.024, sx * 0.18 + 0.024], [0, 0.54], [-0.024, 0.024], Tw);
      const [cx, cy] = B(sx * 0.18, 0.548, 0.01); blob(gg, cx, cy, 0.03 * P.k, 0.02 * P.k, W, WI, 2);
    }
    // 버팀대 (옆 · 앞) · 판 아래 띠 · 앞다리 · 앉는 판
    for (const sx of [-1, 1]) cube(gg, P, [sx * 0.18 - 0.014, sx * 0.18 + 0.014], [0.106, 0.134], [zb, zf], Ts, { lw: 2 });
    cube(gg, P, [-0.17, 0.17], [0.146, 0.174], [zf - 0.014, zf + 0.014], Ts, { lw: 2 });
    cube(gg, P, [-0.2, 0.2], [0.305, 0.355], [sz - 0.185, sz + 0.185], Ts);
    for (const sx of [-1, 1]) cube(gg, P, [sx * 0.18 - 0.0225, sx * 0.18 + 0.0225], [0, 0.355], [zf - 0.0225, zf + 0.0225], Tw);
    cube(gg, P, [-0.23, 0.23], [0.355, 0.4], [sz - 0.215, sz + 0.215], tone(W, WI), { r: 0.02 });
    shine(gg, ...P(-0.2, 0.4, sz + 0.21), ...P(0.12, 0.4, sz + 0.21), 4, 0.9);
  });
}

// ---------- ⑮ 화이트 장식 식기장: 아래 흰 장 (서랍 둘 · 판 문 둘 · 원목 손잡이) · 넓은 조리대 · 뒤 둥근 장식 머리판 + 곡선 옆판 · 작은 선반 위 접시 · 곰 · 회녹색 통 ----------
function decoCupboard(g, [W, SH, WOOD, SAGE]) {
  const P = fit([-0.49, 0.49], [0, 1.74], [-0.48, 0.465]), k = P.k, Tw = tone(W, WI), WS = hex(W, -10), WL = OUTLINE(WOOD);
  const zb = -0.465;
  outlined(g, COOL, 6, (gg) => {
    // 아래 장: 받침 · 몸
    cube(gg, P, [-0.44, 0.44], [0, 0.07], [-0.43, 0.37], tone(SH, WI));
    cube(gg, P, [-0.46, 0.46], [0.07, 0.81], [-0.45, 0.39], Tw);
    const zf = 0.39;
    for (const s of [-1, 1]) {
      const x = s * 0.225;
      // 서랍 · 손잡이
      cube(gg, P, [x - 0.21, x + 0.21], [0.64, 0.77], [zf, zf + 0.025], Tw, { r: 0.012 });
      { const [hx, hy] = P(x, 0.705, zf + 0.04); blob(gg, hx, hy, 0.022 * k, 0.022 * k, WOOD, WL, 2.5); }
      // 판 문: 문 · 오목한 테 · 도드라진 판 · 손잡이
      cube(gg, P, [x - 0.21, x + 0.21], [0.11, 0.61], [zf, zf + 0.025], Tw, { r: 0.012 });
      cube(gg, P, [x - 0.16, x + 0.16], [0.17, 0.55], [zf + 0.025, zf + 0.035], tone(WS, WI), { top: false, side: false });
      cube(gg, P, [x - 0.14, x + 0.14], [0.19, 0.53], [zf + 0.035, zf + 0.045], tone(W, WI), { top: true, lw: 2 });
      shine(gg, ...P(x - 0.12, 0.52, zf + 0.045), ...P(x - 0.12, 0.3, zf + 0.045), 3, 0.7);
      { const [hx, hy] = P(s * 0.05, 0.42, zf + 0.05); blob(gg, hx, hy, 0.022 * k, 0.022 * k, WOOD, WL, 2.5); }
    }
    // 조리대 (윗면 0.85) · 아래 그늘 줄
    cube(gg, P, [-0.47, 0.47], [0.79, 0.81], [0.39, 0.46], tone(WS, WI), { top: false });
    cube(gg, P, [-0.49, 0.49], [0.81, 0.85], [-0.465, 0.465], Tw, { r: 0.012 });
    shine(gg, ...P(-0.45, 0.85, 0.455), ...P(0.25, 0.85, 0.455), 4, 0.9);
    // 머리판: 바깥 그늘 테 → 흰 판 (곡선 꼭대기) — 도형 (sx, sy) → 판 앞면
    const crown = (kk, z) => {
      const M = (sx, sy) => P(sx, 0.85 + sy, z), w = 0.44 + kk, top = 0.88 + kk;
      const bz = (c1, c2, e) => gg.bezierCurveTo(...M(...c1), ...M(...c2), ...M(...e));
      gg.beginPath(); gg.moveTo(...M(-w, 0)); gg.lineTo(...M(w, 0)); gg.lineTo(...M(w, 0.52 + kk));
      bz([w, 0.62 + kk], [0.3, 0.6 + kk], [0.24, 0.7 + kk]); bz([0.18, 0.82 + kk], [0.08, top], [0, top]);
      bz([-0.08, top], [-0.18, 0.82 + kk], [-0.24, 0.7 + kk]); bz([-0.3, 0.6 + kk], [-w, 0.62 + kk], [-w, 0.52 + kk]);
      gg.closePath();
    };
    crown(0.022, zb - 0.004); gg.fillStyle = vgrad(gg, P(0, 1.75, zb)[1], P(0, 0.85, zb)[1], [[0, hex(SH, 6)], [1, hex(SH, -12)]]); gg.fill(); stroke(gg, WI, 2.5);
    crown(0, zb + 0.03); gg.fillStyle = vgrad(gg, P(0, 1.73, zb)[1], P(0, 0.85, zb)[1], [[0, hex(W, 22)], [0.6, hex(W, 6)], [1, hex(W, -14)]]); gg.fill(); stroke(gg, WI, 2.5);
    // 가운데 꽃 장식
    { const [cx, cy] = P(0, 1.6, zb + 0.04), r = 0.03 * k;
      for (let i = 0; i < 6; i++) { const t = (i / 6) * TAU; blob(gg, cx + Math.cos(t) * r, cy + Math.sin(t) * r, 0.022 * k, 0.022 * k, WS, WI, 2); }
      blob(gg, cx, cy, 0.02 * k, 0.02 * k, WOOD, WL, 2); }
    // 옆판 (곡선 · 아래 깊음): 오른쪽 보는 면 + 앞 모서리
    const side = (x) => {
      const M = (u, v) => P(x, 0.85 + v, zb + 0.02 + u);
      const bz = (c1, c2, e) => gg.bezierCurveTo(...M(...c1), ...M(...c2), ...M(...e));
      const path = () => { gg.beginPath(); gg.moveTo(...M(0, 0)); gg.lineTo(...M(0.2, 0)); gg.lineTo(...M(0.2, 0.05)); bz([0.2, 0.22], [0.06, 0.26], [0.07, 0.42]); bz([0.075, 0.5], [0.05, 0.56], [0.03, 0.6]); gg.lineTo(...M(0, 0.6)); gg.closePath(); };
      // 앞 모서리 (두께): 조금 왼쪽에 밝은 판 → 옆면
      gg.save(); gg.translate(-0.035 * k, 0); path(); gg.fillStyle = hex(W, 18); gg.fill(); stroke(gg, WI, 2.5); gg.restore();
      path(); gg.fillStyle = vgrad(gg, M(0, 0.6)[1], M(0, 0)[1], [[0, hex(W, -6)], [1, hex(W, -26)]]); gg.fill(); stroke(gg, WI, 2.5);
    };
    side(-0.4025);
    // 선반 (윗면 1.25) · 받침 띠
    cube(gg, P, [-0.4, 0.4], [1.19, 1.22], [zb + 0.17, zb + 0.19], tone(WS, WI), { top: false, lw: 2 });
    cube(gg, P, [-0.42, 0.42], [1.22, 1.25], [zb + 0.02, zb + 0.19], Tw, { r: 0.008 });
    // 선반 소품: 세운 접시 둘 · 곰 둘 · 회녹색 통
    const sy = 1.25, iz = zb + 0.09;
    for (const [x, r] of [[-0.25, 0.085], [0.27, 0.075]]) {
      const [cx, cy] = P(x, sy + r + 0.004, iz - 0.02);
      gg.beginPath(); gg.ellipse(cx, cy, r * k, r * k * 0.97, 0, 0, TAU);
      gg.fillStyle = vgrad(gg, cy - r * k, cy + r * k, [[0, '#ffffff'], [1, hex(W, -14)]]); gg.fill(); stroke(gg, COOL, 2.5);
      gg.beginPath(); gg.ellipse(cx, cy, r * k * 0.72, r * k * 0.7, 0, 0, TAU); stroke(gg, WOOD, 4);
      gg.beginPath(); gg.ellipse(cx, cy, r * k * 0.5, r * k * 0.48, 0, 0, TAU); stroke(gg, rgba(SH, 0.8), 2);
    }
    const bear = (x, sc) => {
      const p = (dx, dy, dz) => P(x + dx * sc, sy + dy * sc, iz + dz), R = (v) => v * sc * k;
      for (const s of [-1, 1]) { const [ex, ey] = p(s * 0.03, 0.155, 0.02); blob(gg, ex, ey, R(0.017), R(0.017), hex(WOOD, -14), WL, 2); }
      { const [bx, by] = p(0, 0.045, 0.02); blob(gg, bx, by, R(0.05), R(0.047), WOOD, WL, 2.5); }
      { const [bx, by] = p(0, 0.04, 0.05); blob(gg, bx, by, R(0.026), R(0.024), hex(WOOD, 26), rgba(WL, 0.6), 1.5); }
      for (const s of [-1, 1]) { const [fx, fy] = p(s * 0.04, 0.015, 0.055); blob(gg, fx, fy, R(0.017), R(0.015), hex(WOOD, -8), WL, 2); }
      const [hx, hy] = p(0, 0.12, 0.025); blob(gg, hx, hy, R(0.042), R(0.04), WOOD, WL, 2.5);
      { const [mx, my] = p(0, 0.108, 0.06); blob(gg, mx, my, R(0.018), R(0.013), hex(WOOD, 34), rgba(WL, 0.6), 1.5); gg.fillStyle = '#4a3428'; gg.beginPath(); gg.ellipse(mx, my - R(0.004), R(0.006), R(0.004), 0, 0, TAU); gg.fill(); }
      for (const s of [-1, 1]) { gg.fillStyle = '#3a2a22'; gg.beginPath(); gg.arc(hx + s * R(0.016), hy - R(0.008), Math.max(2.5, R(0.0055)), 0, TAU); gg.fill(); }
    };
    bear(-0.1, 1); bear(0.06, 0.85);
    { const x = 0.18, z = iz + 0.01, SL = OUTLINE(SAGE);
      const body = [P(x - 0.04, sy, z), P(x + 0.04, sy, z), P(x + 0.04, sy + 0.09, z), P(x - 0.04, sy + 0.09, z)];
      gg.beginPath(); gg.moveTo(...body[3]); gg.lineTo(...body[0]); gg.ellipse(P(x, sy, z)[0], P(x, sy, z)[1], 0.04 * k, 0.04 * k * 0.46, 0, Math.PI, 0, true); gg.lineTo(...body[2]); gg.closePath();
      gg.fillStyle = hgrad(gg, body[0][0], body[1][0], [[0, hex(SAGE, -6)], [0.3, hex(SAGE, 22)], [1, hex(SAGE, -30)]]); gg.fill(); stroke(gg, SL, 2.5);
      const [lx, ly] = P(x, sy + 0.1, z); rrect(gg, lx - 0.044 * k, ly - 0.012 * k, 0.088 * k, 0.024 * k, 0.01 * k);
      gg.fillStyle = vgrad(gg, ly - 0.012 * k, ly + 0.012 * k, [[0, hex(SAGE, 4)], [1, hex(SAGE, -28)]]); gg.fill(); stroke(gg, SL, 2.5);
      blob(gg, lx, ly - 0.016 * k, 0.012 * k, 0.009 * k, hex(SAGE, -30), SL, 2);
      shine(gg, lx - 0.024 * k, ly + 0.03 * k, lx - 0.024 * k, ly + 0.08 * k, 3, 0.6); }
    side(0.4375);
  });
}

// ---------- ⑯ 피크닉 바구니: 라탄 상자 (엮은 칸 · 윗테) · 뒤로 열린 뚜껑 (안쪽 체크 천 · 흰 접시 · 포크 나이프) · 안에 사과 셋 · 빵 · 샌드위치 ----------
function picnicBasket(g, [R, RS, CK, CK2, APPLE]) {
  const P = fit([-0.225, 0.225], [0, 0.49], [-0.2, 0.15]), k = P.k, RL = OUTLINE(R), W = 0.42, D = 0.28, H = 0.2, a = -1.72;
  const L = (lx, ly, lz) => P(lx, H + 0.01 + ly * Math.cos(a) - lz * Math.sin(a), -D / 2 + ly * Math.sin(a) + lz * Math.cos(a));
  const quad = (M, x0, x1, z0, z1, y) => [M(x0, y, z0), M(x1, y, z0), M(x1, y, z1), M(x0, y, z1)];
  // 엮은 칸: 면 (u 가로 · v 세로 → 화면) 에 줄마다 반 칸 어긋난 둥근 칸
  const weave = (gg, M, u0, u1, v0, v1, rows, cw) => {
    const rh = (v1 - v0) / rows;
    for (let i = 0; i < rows; i++) {
      const off = i % 2 ? cw / 2 : 0;
      for (let u = u0 - off; u < u1; u += cw) {
        const a0 = Math.max(u0, u + 0.004), a1 = Math.min(u1, u + cw - 0.004); if (a1 - a0 < 0.008) continue;
        const p0 = M(a0, v0 + i * rh + 0.004), p1 = M(a1, v0 + (i + 1) * rh - 0.004);
        const x = Math.min(p0[0], p1[0]), y = Math.min(p0[1], p1[1]), w = Math.abs(p1[0] - p0[0]), h = Math.abs(p1[1] - p0[1]);
        rrect(gg, x, y, w, h, Math.min(w, h) * 0.45);
        gg.fillStyle = vgrad(gg, y, y + h, [[0, hex(R, 22)], [0.5, R], [1, hex(R, -22)]]); gg.fill();
        gg.strokeStyle = rgba(RS, 0.9); gg.lineWidth = 2; gg.stroke();
      }
    }
  };
  outlined(g, RL, 6, (gg) => {
    // 뚜껑: 위 두께 모서리 → 안쪽 면 (라탄 테 · 체크 천 · 접시 · 포크 나이프 · 끈)
    facePath(gg, [L(-W / 2 - 0.01, 0.011, D + 0.005), L(W / 2 + 0.01, 0.011, D + 0.005), L(W / 2 + 0.01, -0.011, D + 0.005), L(-W / 2 - 0.01, -0.011, D + 0.005)], hex(R, 16), RL, 3);
    facePath(gg, [L(-W / 2 - 0.01, -0.011, 0), L(W / 2 + 0.01, -0.011, 0), L(W / 2 + 0.01, -0.011, D + 0.005), L(-W / 2 - 0.01, -0.011, D + 0.005)], [hex(R, 10), hex(R, -10)], RL, 3);
    const cloth = [L(-W / 2 + 0.015, -0.016, 0.015), L(W / 2 - 0.015, -0.016, 0.015), L(W / 2 - 0.015, -0.016, D - 0.015), L(-W / 2 + 0.015, -0.016, D - 0.015)];
    poly(gg, cloth); gg.fillStyle = CK2; gg.fill();
    gg.save(); poly(gg, cloth); gg.clip();
    gg.fillStyle = rgba(CK, 0.62);
    for (let i = 0; i < 7; i++) { const x = -W / 2 + 0.012 + i * 0.066; poly(gg, [L(x, -0.016, 0), L(x + 0.03, -0.016, 0), L(x + 0.03, -0.016, D), L(x, -0.016, D)]); gg.fill(); }
    for (let i = 0; i < 5; i++) { const z = 0.012 + i * 0.064; poly(gg, [L(-W / 2, -0.016, z), L(W / 2, -0.016, z), L(W / 2, -0.016, z + 0.03), L(-W / 2, -0.016, z + 0.03)]); gg.fill(); }
    // 천 결 (가는 흰 줄)
    gg.strokeStyle = 'rgba(255,255,255,0.35)'; gg.lineWidth = 1.5;
    for (let i = 0; i < 7; i++) { const x = -W / 2 + 0.027 + i * 0.066; gg.beginPath(); gg.moveTo(...L(x, -0.016, 0)); gg.lineTo(...L(x, -0.016, D)); gg.stroke(); }
    gg.restore();
    poly(gg, cloth); stroke(gg, rgba(hex(CK, -40), 0.6), 2);
    // 접시 · 테 줄
    const circle = (r, ly) => poly(gg, Array.from({ length: 40 }, (_, i) => L(Math.cos((i / 40) * TAU) * r, ly, D / 2 + Math.sin((i / 40) * TAU) * r)));
    circle(0.075, -0.026); { const [, ty] = L(0, -0.026, D / 2 + 0.075), [, by] = L(0, -0.026, D / 2 - 0.075); gg.fillStyle = vgrad(gg, Math.min(ty, by), Math.max(ty, by), [[0, '#ffffff'], [1, '#e8e6e0']]); } gg.fill(); stroke(gg, COOL, 2.5);
    circle(0.055, -0.03); stroke(gg, rgba(CK, 0.85), 3);
    // 포크 · 나이프 (엇갈림)
    for (const s of [-1, 1]) {
      const c = Math.cos(s * 0.7), sn = Math.sin(s * 0.7), at = (u, v) => L(u * c + v * sn, -0.034, D / 2 - u * sn + v * c);
      facePath(gg, [at(-0.008, -0.1), at(0.008, -0.1), at(0.008, 0.1), at(-0.008, 0.1)], ['#f2f4f4', '#c8ced2'], COOL, 2);
    }
    facePath(gg, [L(-W / 2 + 0.02, -0.045, D / 2 + 0.05), L(W / 2 - 0.02, -0.045, D / 2 + 0.05), L(W / 2 - 0.02, -0.045, D / 2 + 0.07), L(-W / 2 + 0.02, -0.045, D / 2 + 0.07)], [hex(RS, 10), hex(RS, -10)], RL, 2);
    // 몸: 오른 옆면 (엮은 띠) → 안쪽 (그늘) → 뒤 · 옆 윗테
    facePath(gg, [P(W / 2, 0, D / 2), P(W / 2, 0, -D / 2), P(W / 2, H, -D / 2), P(W / 2, H, D / 2)], [hex(R, -14), hex(R, -34)], RL, 3);
    for (let i = 1; i < 5; i++) { const y = (i * H) / 5; gg.strokeStyle = rgba(RS, 0.9); gg.lineWidth = 2.5; gg.beginPath(); gg.moveTo(...P(W / 2, y, D / 2)); gg.lineTo(...P(W / 2, y, -D / 2)); gg.stroke(); }
    facePath(gg, quad(P, -W / 2, W / 2, -D / 2, D / 2, H), [hex(RS, -34), hex(RS, -14)], RL, 3);
    // 안: 체크 천 · 빵 · 샌드위치 · 사과 셋 (뒤 → 앞)
    facePath(gg, quad(P, -W / 2 + 0.02, W / 2 - 0.02, -D / 2 + 0.02, D / 2 - 0.02, H - 0.01), [hex(CK2, 8), hex(CK2, -10)], rgba(hex(CK, -30), 0.5), 2);
    { const [bx, by] = P(-0.09, H + 0.02, -0.03); gg.save(); gg.translate(bx, by); gg.rotate(-0.28); blob(gg, 0, 0, 0.085 * k, 0.034 * k, '#e8c890', OUTLINE('#e8c890'), 2.5);
      gg.strokeStyle = rgba('#a87a48', 0.8); gg.lineWidth = 3; for (const dx of [-0.04, 0, 0.04]) { gg.beginPath(); gg.moveTo((dx - 0.012) * k, 0.012 * k); gg.lineTo((dx + 0.012) * k, -0.014 * k); gg.stroke(); } gg.restore(); }
    { const [sx, sy] = P(-0.08, H + 0.02, 0.07), w = 0.1 * k, h = 0.014 * k;
      gg.save(); gg.translate(sx, sy); gg.rotate(0.18);
      for (const [dy, c] of [[h, '#f6ead2'], [0, '#9ac070'], [-h, '#f6ead2']]) { rrect(gg, -w / 2, dy - h * 0.6, w, h * 1.2, h * 0.5); gg.fillStyle = vgrad(gg, dy - h, dy + h, [[0, hex(c, 10)], [1, hex(c, -16)]]); gg.fill(); stroke(gg, OUTLINE(c), 2); }
      gg.restore(); }
    // 천 끝자락 (왼쪽 앞)
    { const [fx, fy] = P(-0.15, H, 0.08); gg.beginPath(); gg.moveTo(fx - 0.05 * k, fy + 0.01 * k); gg.quadraticCurveTo(fx, fy - 0.04 * k, fx + 0.05 * k, fy + 0.005 * k); gg.lineTo(fx + 0.04 * k, fy + 0.03 * k); gg.lineTo(fx - 0.045 * k, fy + 0.03 * k); gg.closePath(); gg.fillStyle = CK; gg.fill(); stroke(gg, OUTLINE(CK), 2.5);
      gg.strokeStyle = rgba(CK2, 0.8); gg.lineWidth = 3; for (const dx of [-0.02, 0.015]) { gg.beginPath(); gg.moveTo(fx + dx * k, fy - 0.02 * k); gg.lineTo(fx + dx * k, fy + 0.028 * k); gg.stroke(); } }
    for (const [x, z, r] of [[0.12, -0.02, 0.045], [0.04, 0.05, 0.048], [0.14, 0.07, 0.042]]) {
      const [ax, ay] = P(x, H + 0.012, z);
      blob(gg, ax, ay, r * k * 1.05, r * k * 0.95, APPLE, OUTLINE(APPLE), 2.5);
      shine(gg, ax - r * k * 0.45, ay - r * k * 0.3, ax - r * k * 0.25, ay - r * k * 0.6, Math.max(3, r * k * 0.2), 0.7);
      gg.strokeStyle = '#6a4a2e'; gg.lineWidth = 4; gg.lineCap = 'round'; gg.beginPath(); gg.moveTo(ax, ay - r * k * 0.8); gg.lineTo(ax + 0.008 * k, ay - r * k * 1.2); gg.stroke();
      leafAt(gg, ax + 0.022 * k, ay - r * k * 1.05, 0.032 * k, -0.4, '#7ab85a');
    }
    // 앞면 (엮은 칸 · 세운 살) · 윗테 (앞 · 오른쪽) · 걸쇠
    facePath(gg, [P(-W / 2, 0, D / 2), P(W / 2, 0, D / 2), P(W / 2, H, D / 2), P(-W / 2, H, D / 2)], [hex(R, -4), hex(R, -24)], RL, 3);
    weave(gg, (u, v) => P(u, v, D / 2), -W / 2, W / 2, 0.01, H - 0.012, 5, 0.06);
    facePath(gg, [P(-W / 2 - 0.01, H - 0.013, D / 2 + 0.015), P(W / 2 + 0.01, H - 0.013, D / 2 + 0.015), P(W / 2 + 0.01, H + 0.013, D / 2 + 0.015), P(-W / 2 - 0.01, H + 0.013, D / 2 + 0.015)], [hex(R, 26), hex(R, 0)], RL, 3);
    facePath(gg, [P(W / 2 + 0.01, H + 0.013, D / 2 + 0.015), P(W / 2 + 0.01, H + 0.013, -D / 2), P(W / 2 + 0.01, H - 0.013, -D / 2), P(W / 2 + 0.01, H - 0.013, D / 2 + 0.015)], [hex(R, 4), hex(R, -16)], RL, 2.5);
    shine(gg, ...P(-W / 2 + 0.02, H + 0.006, D / 2 + 0.015), ...P(W / 2 - 0.1, H + 0.006, D / 2 + 0.015), 3, 0.7);
    { const [lx, ly] = P(0, H - 0.035, D / 2 + 0.02); rrect(gg, lx - 0.026 * k, ly - 0.026 * k, 0.052 * k, 0.05 * k, 0.012 * k); gg.fillStyle = vgrad(gg, ly - 0.026 * k, ly + 0.026 * k, [[0, hex(RS, 14)], [1, hex(RS, -16)]]); gg.fill(); stroke(gg, RL, 2.5); }
  });
}

// ---------- ⑰ 쿠키 그릇: 둥근 원목 그릇 · 둥근 쿠키 수북이 (밝은 · 진한 · 초코 칩) ----------
function cookieBowl(g, [BW, CK, CK2]) {
  const P = fit([-0.152, 0.152], [0, 0.13], [-0.152, 0.152], { ox: 0, oy: 0.42, max: 760 }), k = P.k, BL = OUTLINE(BW);
  const outer = [[0.07, 0], [0.075, 0.008], [0.12, 0.03], [0.148, 0.065], [0.15, 0.075]];
  const list = [[0, 0.05, 0, 0, 0], [-0.06, 0.055, -0.04, 1, 1], [0.06, 0.055, -0.035, 0, 2], [-0.07, 0.06, 0.04, 0, 3], [0.065, 0.06, 0.045, 1, 4], [0, 0.06, 0.07, 0, 5], [0, 0.065, -0.075, 1, 6],
    [-0.03, 0.085, 0, 1, 7], [0.035, 0.088, 0.015, 0, 8], [0.005, 0.1, -0.03, 0, 9], [0, 0.112, 0.03, 1, 10]];
  const cookie = (gg, x, y, z, c, i) => {
    const [cx, cy] = P(x, y, z), rx = 0.043 * k, ry = rx * (0.42 + (rnd(i) - 0.3) * 0.25), rot = (rnd(i, 2) - 0.5) * 0.5 - x * 3, th = 0.016 * k, col = c ? CK2 : CK, CL = OUTLINE(col);
    gg.save(); gg.translate(cx, cy); gg.rotate(rot);
    gg.beginPath(); gg.ellipse(0, th * 0.55, rx, ry, 0, 0, TAU); gg.fillStyle = hex(col, -30); gg.fill(); gg.strokeStyle = CL; gg.lineWidth = 2.5; gg.stroke();
    gg.fillStyle = hex(col, -30); gg.fillRect(-rx, 0, rx * 2, th * 0.55);
    gg.beginPath(); gg.ellipse(0, 0, rx, ry, 0, 0, TAU);
    gg.fillStyle = vgrad(gg, -ry, ry, [[0, hex(col, 22)], [1, hex(col, -8)]]); gg.fill(); gg.strokeStyle = CL; gg.lineWidth = 2.5; gg.stroke();
    // 옆선 (두께 · 왼 오른)
    gg.strokeStyle = CL; gg.lineWidth = 2.5; gg.beginPath(); gg.moveTo(-rx, 0); gg.lineTo(-rx, th * 0.55); gg.moveTo(rx, 0); gg.lineTo(rx, th * 0.55); gg.stroke();
    // 초코 칩 · 갈라진 결
    for (let j = 0; j < 5; j++) { const t = (j / 5) * TAU + rnd(i, j), d = 0.25 + rnd(i, j + 5) * 0.45; blob(gg, Math.cos(t) * rx * d, Math.sin(t) * ry * d, Math.max(3, rx * 0.12), Math.max(2, rx * 0.08), '#6a4a32', '#4a3020', 1); }
    gg.strokeStyle = rgba(hex(col, 40), 0.7); gg.lineWidth = 2; gg.beginPath(); gg.ellipse(-rx * 0.15, -ry * 0.2, rx * 0.55, ry * 0.45, 0, Math.PI * 1.1, Math.PI * 1.6); gg.stroke();
    gg.restore();
  };
  // 그릇 (안쪽 그늘 윗면)
  solid(g, P, outer, BW, { line: BL, lw: 4, top: [hex(BW, -44), hex(BW, -10)] });
  outlined(g, OUTLINE(CK2), 4, (gg) => {
    [...list].sort((a, b) => a[2] - b[2] || a[1] - b[1]).forEach(([x, y, z, c, i]) => cookie(gg, x, y, z, c, i));
  });
  // 그릇 앞 벽: 앞 반 윗테 아래만 다시 칠해 쿠키 아랫부분을 가림 · 윗테 띠
  { const [cx, cy] = P(0, 0.075, 0), rx = 0.15 * k, ry = rx * P.oy;
    g.save(); g.beginPath(); g.ellipse(cx, cy, rx + 8, ry, 0, 0, Math.PI); g.lineTo(cx - rx - 8, S); g.lineTo(cx + rx + 8, S); g.closePath(); g.clip();
    solid(g, P, outer, BW, { line: BL, lw: 4, top: false });
    g.restore(); }
  band(g, P, 0, 0.075, 0, 0.147, hex(BW, 20), 0.012 * k, BL);
}

// ---------- ⑱ 유리 저장병: 큰 원통 유리병 · 흰 가루 (위 볼록) · 유리 뚜껑 (볼록 · 둥근 꼭지) ----------
function storageJar(g, [GL, FILL, KNOB]) {
  const P = fit([-0.152, 0.152], [0, 0.425], [-0.152, 0.152], { ox: 0, oy: 0.36, max: 800 }), k = P.k;
  // 안 가루: 몸 · 위 볼록 (알갱이 점)
  solid(g, P, [[0.126, 0.016], [0.126, 0.206]], FILL, { line: rgba(hex(FILL, -70), 0.7), lw: 2.5, top: false, shade: 0.6 });
  { const [cx, cy] = P(0, 0.206, 0), rx = 0.126 * k;
    g.beginPath(); g.ellipse(cx, cy, rx, rx * P.oy, 0, 0, Math.PI); g.ellipse(cx, cy - 0.006 * k, rx, rx * P.oy + 0.028 * k, 0, Math.PI, TAU);
    g.fillStyle = vgrad(g, cy - rx * P.oy - 0.03 * k, cy + rx * P.oy, [[0, '#ffffff'], [1, hex(FILL, -10)]]); g.fill(); g.strokeStyle = rgba(hex(FILL, -70), 0.6); g.lineWidth = 2.5; g.stroke();
    g.fillStyle = rgba(hex(FILL, -50), 0.45); for (let i = 0; i < 26; i++) { const t = rnd(i) * TAU, d = Math.sqrt(rnd(i, 3)) * 0.9; g.beginPath(); g.arc(cx + Math.cos(t) * rx * d, cy - 0.01 * k + Math.sin(t) * rx * P.oy * d, 1.8, 0, TAU); g.fill(); } }
  // 유리 몸 · 두꺼운 바닥 · 입 테
  glassBody(g, P, [[0.14, 0], [0.142, 0.03], [0.142, 0.28], [0.136, 0.3]], GL, { a: 0.3 });
  band(g, P, 0, 0.016, 0, 0.135, rgba('#ffffff', 0.6), 3);
  // 뚜껑: 판 (두께) → 볼록 덮개 → 꼭지 목 → 둥근 꼭지
  { const y0 = 0.3, y1 = 0.32, r = 0.15, [cx, c0] = P(0, y0, 0), [, c1] = P(0, y1, 0), rx = r * k, ry = rx * P.oy;
    g.beginPath(); g.ellipse(cx, c0, rx, ry, 0, 0, Math.PI); g.lineTo(cx - rx, c1); g.ellipse(cx, c1, rx, ry, 0, Math.PI, TAU); g.lineTo(cx + rx, c0); g.closePath();
    g.fillStyle = hgrad(g, cx - rx, cx + rx, [[0, rgba(hex(KNOB, -50), 0.6)], [0.3, rgba(KNOB, 0.42)], [1, rgba(hex(KNOB, -60), 0.6)]]); g.fill(); stroke(g, rgba(COOL, 0.9), 3);
    // 덮개: 판 윗면 타원 + 볼록 (반 타원 위로)
    const dh = 0.053 * k, r2 = 0.135 * k;
    g.beginPath(); g.ellipse(cx, c1, r2, r2 * P.oy, 0, 0, Math.PI); g.bezierCurveTo(cx - r2, c1 - dh * 0.9, cx - r2 * 0.5, c1 - dh * 1.25, cx, c1 - dh * 1.25); g.bezierCurveTo(cx + r2 * 0.5, c1 - dh * 1.25, cx + r2, c1 - dh * 0.9, cx + r2, c1); g.closePath();
    g.fillStyle = hgrad(g, cx - r2, cx + r2, [[0, rgba(hex(GL, -40), 0.5)], [0.25, rgba(GL, 0.3)], [0.7, rgba(GL, 0.26)], [1, rgba(hex(GL, -50), 0.5)]]); g.fill(); stroke(g, rgba(COOL, 0.9), 3);
    ell(g, P, 0, y1, 0, 0.15); stroke(g, rgba(COOL, 0.6), 2);
    shine(g, cx - r2 * 0.55, c1 - dh * 0.55, cx - r2 * 0.2, c1 - dh * 1.05, 5, 0.75);
    const [nx, ny] = P(0, 0.385, 0);
    rrect(g, nx - 0.017 * k, ny - 0.012 * k, 0.034 * k, 0.03 * k, 0.008 * k); g.fillStyle = rgba(KNOB, 0.7); g.fill(); stroke(g, rgba(COOL, 0.9), 2.5);
    blob(g, nx, ny - 0.018 * k, 0.028 * k, 0.024 * k, KNOB, rgba(COOL, 0.95), 3);
    shine(g, nx - 0.012 * k, ny - 0.03 * k, nx - 0.002 * k, ny - 0.036 * k, 4, 0.9); }
}

// ---------- ⑲ 푸딩 케이크 스탠드: 흰 케이크 스탠드 · 흰 크림 푸딩 케이크 (세로 골 · 가운데 구멍 · 크림 흐름) · 초록 잎 둘 ----------
function puddingStand(g, [ST, CAKE, SH, LF]) {
  const P = fit([-0.172, 0.172], [0, 0.31], [-0.172, 0.172], { ox: 0, oy: 0.4, max: 800 }), k = P.k, CL = mix(COOL, OUTLINE(SH), 0.4);
  outlined(g, COOL, 6, (gg) => {
    solid(gg, P, [[0.085, 0], [0.087, 0.012], [0.06, 0.024], [0.03, 0.04], [0.02, 0.05]], ST, { line: COOL, lw: 3, top: false });
    solid(gg, P, [[0.02, 0.05], [0.019, 0.078], [0.03, 0.088], [0.03, 0.1], [0.019, 0.11], [0.018, 0.15]], ST, { line: COOL, lw: 3, top: false });
    solid(gg, P, [[0.035, 0.145], [0.15, 0.158], [0.17, 0.166], [0.17, 0.172]], ST, { line: COOL, lw: 3, top: hex(ST, 4) });
    // 케이크 몸 (세로 골 그림자 줄) · 아래 그늘 띠
    const cy = 0.172, prof = [[0.12, 0], [0.128, 0.006], [0.13, 0.04], [0.122, 0.085], [0.105, 0.108], [0.075, 0.118]];
    solid(gg, P, prof.map(([r, y]) => [r, cy + y]), CAKE, { line: CL, lw: 3, top: [hex(CAKE, 6), hex(SH, 6)] });
    const rAt = (y) => { for (let i = 1; i < prof.length; i++) if (y <= prof[i][1]) { const [ra, ya] = prof[i - 1], [rb, yb] = prof[i]; return ra + ((rb - ra) * (y - ya)) / (yb - ya); } return 0.075; };
    for (let i = 0; i < 12; i++) {
      const t = (i / 12) * TAU + Math.PI / 24; if (Math.sin(t) < 0.12) continue;
      const pts = []; for (let y = 0.006; y <= 0.112; y += 0.006) { const r = rAt(y) * 0.985; pts.push(P(Math.cos(t) * r, cy + y, Math.sin(t) * r)); }
      gg.lineCap = 'round'; gg.lineJoin = 'round';
      gg.strokeStyle = rgba(hex(SH, -16), 0.8); gg.lineWidth = Math.max(2, 0.008 * k * Math.sin(t)); gg.beginPath(); pts.forEach(([x, y], j) => (j ? gg.lineTo(x, y) : gg.moveTo(x, y))); gg.stroke();
      gg.strokeStyle = 'rgba(255,255,255,0.75)'; gg.lineWidth = Math.max(1.5, 0.005 * k); gg.beginPath(); pts.forEach(([x, y], j) => (j ? gg.lineTo(x - 0.012 * k * Math.sin(t), y) : gg.moveTo(x - 0.012 * k * Math.sin(t), y))); gg.stroke();
    }
    band(gg, P, 0, cy + 0.006, 0, 0.126, SH, 0.012 * k, rgba(CL, 0.6));
    // 위: 윗면을 덮은 크림 (뒤는 윗테 · 앞 가장자리는 방울지어 흘러내림) → 가운데 구멍
    { const R0 = 0.108, yT = cy + 0.11, drip = (t) => { let d = 0; for (let j = 0; j < 8; j++) { const c = (j / 8) * TAU + 0.2, e = Math.cos(t - c); if (e > 0) d = Math.max(d, Math.pow(e, 40) * (0.022 + (j % 2) * 0.016)); } return d; };
      const pts = [];
      for (let i = 0; i <= 64; i++) { const t = -(i / 64) * Math.PI; pts.push(P(Math.cos(t) * R0, yT, Math.sin(t) * R0)); }
      for (let i = 0; i <= 96; i++) { const t = Math.PI - (i / 96) * Math.PI, r = R0 + 0.006 + drip(t) * 0.12; pts.push(P(Math.cos(t) * r, yT - 0.008 - drip(t) * Math.sin(t), Math.sin(t) * r)); }
      poly(gg, pts); const [, ty] = P(0, yT, -R0), [, by] = P(0, yT - 0.05, R0);
      gg.fillStyle = vgrad(gg, ty, by, [[0, '#ffffff'], [0.7, hex(CAKE, 4)], [1, hex(CAKE, -6)]]); gg.fill(); stroke(gg, rgba(CL, 0.55), 2.5);
      for (let j = 0; j < 8; j++) { const c = (j / 8) * TAU + 0.2; if (Math.sin(c) < 0.25) continue; const [hx, hy] = P(Math.cos(c) * (R0 + 0.01), yT - 0.012 - (0.012 + (j % 2) * 0.012) * Math.sin(c), Math.sin(c) * (R0 + 0.01)); shine(gg, hx - 0.004 * k, hy - 0.006 * k, hx - 0.004 * k, hy + 0.004 * k, 3, 0.8); }
    }
    ell(gg, P, 0, cy + 0.118, 0, 0.03); gg.fillStyle = hex(SH, -20); gg.fill(); stroke(gg, rgba(CL, 0.6), 2);
    // 꼭대기 크림 방울 · 잎 둘
    { const [mx, my] = P(0, cy + 0.13, 0); blob(gg, mx, my, 0.03 * k, 0.022 * k, CAKE, CL, 2.5); shine(gg, mx - 0.014 * k, my - 0.006 * k, mx - 0.004 * k, my - 0.014 * k, 3, 0.9);
      for (const s of [-1, 1]) leafAt(gg, mx + s * 0.024 * k, my - 0.026 * k, 0.05 * k, s * -0.55, LF); }
  });
}

// ---------- ⑳ 밀크티 잔: 손잡이 없는 키 큰 유리잔 · 밀크티 (위 거품) · 주황 빨대 (끝 꺾임) ----------
function milkTea(g, [GL, TEA, STRAW]) {
  const P = fit([-0.07, 0.07], [0, 0.272], [-0.07, 0.07], { ox: 0, oy: 0.36, max: 740 }), k = P.k;
  solid(g, P, [[0.05, 0.018], [0.058, 0.163]], TEA, { line: rgba(OUTLINE(TEA), 0.7), lw: 2.5, top: [hex(TEA, 24), hex(TEA, 10)], shade: 0.8 });
  // 거품 결 · 빨대 (거품 위로 나온 데부터)
  { const [cx, cy] = P(0, 0.163, 0); g.fillStyle = 'rgba(255,255,255,0.5)'; for (let i = 0; i < 8; i++) { const t = rnd(i) * TAU, d = rnd(i, 2) * 0.7; g.beginPath(); g.ellipse(cx + Math.cos(t) * d * 0.05 * k, cy + Math.sin(t) * d * 0.05 * k * P.oy, 0.008 * k, 0.004 * k, 0, 0, TAU); g.fill(); } }
  const SL = OUTLINE(STRAW), s0 = P(0.023, 0.165, -0.007), s1 = P(0.03, 0.23, -0.012), s2 = P(0.06, 0.265, -0.016);
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [c, w] of [[SL, 0.017 * k + 5], [STRAW, 0.017 * k]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(...s0); g.lineTo(...s1); g.lineTo(...s2); g.stroke(); }
  shine(g, s0[0] - 0.004 * k, s0[1] - 0.01 * k, s1[0] - 0.004 * k, s1[1] + 0.004 * k, 0.004 * k, 0.55);
  { g.beginPath(); g.ellipse(s2[0], s2[1], 0.008 * k, 0.005 * k, -0.7, 0, TAU); g.fillStyle = hex(STRAW, -40); g.fill(); g.strokeStyle = SL; g.lineWidth = 2; g.stroke(); }
  // 유리: 몸 (위로 벌어짐) · 두꺼운 바닥
  glassBody(g, P, [[0.055, 0], [0.058, 0.06], [0.066, 0.2]], GL, { a: 0.32 });
  band(g, P, 0, 0.018, 0, 0.052, rgba('#ffffff', 0.7), 3);
}

export const WHITE_DINING_PAINTERS = {
  white_dining_table: (g, S_, item) => diningTable(g, item?.colors ?? [WD.white, WD.shade]),
  white_dining_chair: (g, S_, item) => diningChair(g, item?.colors ?? [WD.white, WD.shade]),
  white_deco_cupboard: (g, S_, item) => decoCupboard(g, item?.colors ?? [WD.white, WD.shade, '#c9a26a', '#8a9a8e']),
  picnic_basket: (g, S_, item) => picnicBasket(g, item?.colors ?? ['#d8b880', '#b8985e', '#c85a50', '#f2d8d0', '#d8403a']),
  cookie_bowl: (g, S_, item) => cookieBowl(g, item?.colors ?? ['#c9a26a', '#e8c890', '#b8864e']),
  glass_storage_jar: (g, S_, item) => storageJar(g, item?.colors ?? ['#e6eef0', '#fbf8f2', '#dce4e6']),
  pudding_cake_stand: (g, S_, item) => puddingStand(g, item?.colors ?? ['#f6f2ea', '#fbf6ec', '#e6dcc8', '#7ab85a']),
  milk_tea_glass: (g, S_, item) => milkTea(g, item?.colors ?? ['#f2f4f2', '#f2e2c4', '#e8a060']),
  // ㉑ 베이지 책 더미: 3D 는 책 더미 (book_pile) 모형 그대로 · 그림도 책 더미 그림에 베이지 색만
  beige_book_pile: (g, S_, item) => CURIO_PAINTERS.book_pile(g, S_, item),
};
