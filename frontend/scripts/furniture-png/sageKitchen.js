// 논현 가구 그림 6차 [세이지 주방]: 원목 화이트 싱크대 · 원목 화이트 키친 아일랜드 · 화이트 미니 냉장고 · 깅엄 바 스툴 · 화이트 토스터 · 플라워 법랑 냄비 · 세이지 저장 용기 · 개구리 케이크
//  가구 · 토스터는 정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 띠 + 오른쪽 옆면) · 둥근 소품 · 스툴은 똑바른 정면 (가로 원 → 납작한 타원) · 3D 모형과 같은 치수(m)
//  흰 몸 · 흰 그릇은 차가운 회색 선 · 원목 · 갈색 냄비는 따뜻한 갈색 선 · 초록 (개구리 · 세이지) 은 짙은 초록 선
import { S, TAU, BASE_Y, hex, rgba, mix, rrect, poly, vgrad, hgrad, OUTLINE, shine } from './kit.js';

const COOL = '#76828c'; // 흰 물건 바깥 선
const WI = mix(COOL, '#f6f2ea', 0.4); // 흰 면 안쪽 선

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
// 상자: 오른쪽 옆면 → 윗면 → 앞면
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
// 굵기가 줄어드는 막대 (다리 · 손잡이): a 굵기 wa → b 굵기 wb · 짙은 선 · 왼쪽 밝은 줄
function taper(g, a, b, wa, wb, c, line = OUTLINE(c), lw = 2.5, hi = 0.35) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const pts = [[a[0] + nx * wa / 2, a[1] + ny * wa / 2], [b[0] + nx * wb / 2, b[1] + ny * wb / 2], [b[0] - nx * wb / 2, b[1] - ny * wb / 2], [a[0] - nx * wa / 2, a[1] - ny * wa / 2]];
  g.beginPath(); g.moveTo(...pts[0]); g.lineTo(...pts[1]); g.arc(b[0], b[1], wb / 2, Math.atan2(ny, nx), Math.atan2(-ny, -nx), true); g.lineTo(...pts[3]); g.arc(a[0], a[1], wa / 2, Math.atan2(-ny, -nx), Math.atan2(ny, nx), true); g.closePath();
  g.fillStyle = hgrad(g, Math.min(a[0], b[0]) - wa / 2, Math.max(a[0], b[0]) + wa / 2, [[0, hex(c, 16)], [1, hex(c, -22)]]); g.fill();
  if (lw) { g.strokeStyle = line; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); }
  if (hi && wa > 10) { const s = nx > 0 ? -1 : 1; shine(g, a[0] + s * nx * wa * 0.22, a[1] + s * ny * wa * 0.22, b[0] + s * nx * wb * 0.22, b[1] + s * ny * wb * 0.22, Math.max(2, wa * 0.16), hi); }
}
// 둥근 덩이 (손잡이 · 꼭지 · 눈): 위 왼쪽이 밝은 타원 + 테두리
function blob(g, cx, cy, rx, ry, c, line = OUTLINE(c), lw = 2.5) {
  g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  const gr = g.createRadialGradient(cx - rx * 0.35, cy - ry * 0.4, Math.min(rx, ry) * 0.1, cx, cy, Math.max(rx, ry) * 1.05);
  gr.addColorStop(0, hex(c, 30)); gr.addColorStop(0.6, c); gr.addColorStop(1, hex(c, -26));
  g.fillStyle = gr; g.fill(); if (lw) { g.strokeStyle = line; g.lineWidth = lw; g.stroke(); }
}
// 잎: 가운데 (cx, cy) · 길이 L · 각 a (화면) · 납작함 sq (옆으로 돌아간 만큼) · 잎맥
function leafAt(g, cx, cy, L, a, c, sq = 1) {
  g.save(); g.translate(cx, cy); g.rotate(a); g.scale(1, sq);
  g.beginPath(); g.moveTo(-L / 2, 0); g.quadraticCurveTo(0, -L * 0.42, L / 2, 0); g.quadraticCurveTo(0, L * 0.42, -L / 2, 0); g.closePath();
  g.fillStyle = vgrad(g, -L * 0.25, L * 0.25, [[0, hex(c, 26)], [1, hex(c, -18)]]); g.fill();
  g.strokeStyle = OUTLINE(c); g.lineWidth = 2.5; g.stroke();
  g.strokeStyle = rgba(hex(c, 50), 0.7); g.lineWidth = 2; g.beginPath(); g.moveTo(-L * 0.4, 0); g.lineTo(L * 0.4, 0); g.stroke();
  g.restore();
}
// 점 잇는 굵은 관 (수도꼭지 · 입): 짙은 선 → 몸 색 → 위 반짝
function pipe(g, pts, w, c, line = OUTLINE(c), hi = 0.5) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const path = (dx = 0, dy = 0) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy))); };
  path(); g.strokeStyle = line; g.lineWidth = w + 6; g.stroke();
  path(); g.strokeStyle = c; g.lineWidth = w; g.stroke();
  if (hi) { path(-w * 0.18, -w * 0.18); g.strokeStyle = rgba(hex(c, 70), hi); g.lineWidth = Math.max(2, w * 0.28); g.stroke(); }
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
// 둘레에 놓인 것 (각 t): 뒤 → 앞 순서로
const around = (n, off = 0) => Array.from({ length: n }, (_, i) => (i / n) * TAU + off).sort((a, b) => Math.sin(a) - Math.sin(b));
// 원목 결 (윗면 위 긴 줄 몇 개): 네 귀 (앞 왼 · 앞 오 · 뒤 오 · 뒤 왼) 안에 · 색 c
function grain(g, quad, c, n = 5) {
  const [a, b, cc, d] = quad, L = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  g.save(); poly(g, quad); g.clip(); g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n + (i % 2 ? 0.04 : -0.03), p0 = L(a, d, t), p1 = L(b, cc, t), s0 = 0.06 + (i % 3) * 0.12, s1 = 0.55 + (i % 2) * 0.35;
    g.strokeStyle = rgba(c, 0.32); g.lineWidth = 2.5; g.beginPath(); g.moveTo(...L(p0, p1, s0)); g.lineTo(...L(p0, p1, s1)); g.stroke();
  }
  g.restore();
}

// ---------- 냄비 (정면 돌림): 몸 · 낮은 돔 뚜껑 · 꼭지 · 양옆 손잡이 — 싱크대 칸 안 냄비 · 법랑 냄비 ----------
function pot(g, P, x, y, z, r, h, body, lid, knob, handle) {
  const k = P.k, HL = OUTLINE(handle);
  // 손잡이 (몸 뒤에 반 고리)
  for (const s of [-1, 1]) {
    const [hx, hy] = P(x + s * r * 0.98, y + h * 0.78, z);
    g.lineCap = 'round';
    for (const [c, w] of [[HL, r * 0.1 * k + 6], [handle, r * 0.1 * k]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.ellipse(hx, hy, r * 0.16 * k, r * 0.13 * k, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2, s > 0 ? Math.PI / 2 : Math.PI * 1.5); g.stroke(); }
  }
  solid(g, P, [[r * 0.9, y], [r * 0.98, y + h * 0.06], [r, y + h * 0.2], [r, y + h * 0.92], [r * 1.03, y + h]], body, { x, z, top: false });
  solid(g, P, [[r * 1.04, y + h], [r * 1.02, y + h * 1.06], [r * 0.8, y + h * 1.18], [r * 0.4, y + h * 1.26], [0.001, y + h * 1.28]], lid, { x, z, top: false });
  const [nx, ny] = P(x, y + h * 1.32, z);
  rrect(g, nx - r * 0.12 * k, ny - h * 0.06 * k, r * 0.24 * k, h * 0.12 * k, 3); g.fillStyle = hex(knob, -8); g.fill(); stroke(g, OUTLINE(knob), 2.5);
  blob(g, nx, ny - h * 0.1 * k, r * 0.18 * k, r * 0.13 * k, knob, OUTLINE(knob), 2.5);
  // 뚜껑 반짝
  const [lx, ly] = P(x - r * 0.5, y + h * 1.17, z + r * 0.4);
  shine(g, lx - r * 0.12 * k, ly, lx + r * 0.08 * k, ly - h * 0.08 * k, Math.max(3, r * 0.06 * k), 0.6);
}

// ---------- ① 원목 화이트 싱크대: 원목 조리대 (왼쪽 뒤 흰 개수대 · 뒤 구리빛 수도꼭지) · 흰 몸 (서랍 둘 · 왼쪽 판 문 · 오른쪽 열린 칸 안 갈색 냄비 · 물결 띠) ----------
function sink(g, [TOP, W, SH, BS, FC, POT]) {
  const P = fit([-0.98, 0.98], [0, 1.1], [-0.46, 0.46]), k = P.k, Tw = tone(W, WI), WS = hex(W, -10), TL = OUTLINE(TOP), zf = 0.4;
  outlined(g, COOL, 6, (gg) => {
    cube(gg, P, [-0.92, 0.92], [0, 0.08], [-0.42, 0.38], tone(SH, WI));
    cube(gg, P, [-0.94, 0.94], [0.08, 0.78], [-0.44, zf], Tw);
    // 열린 칸 (x 0~0.88 · y 0.14~0.58): 안 그늘 → 뒤판 · 바닥 · 왼쪽 안벽 → 냄비
    const X0 = 0.0, X1 = 0.88, Y0 = 0.14, Y1 = 0.58, ZB = -0.4;
    const open = () => poly(gg, [P(X0, Y0, zf), P(X1, Y0, zf), P(X1, Y1, zf), P(X0, Y1, zf)]);
    gg.save(); open(); gg.clip();
    open(); gg.fillStyle = hex(SH, -34); gg.fill();
    facePath(gg, [P(X0, Y0, ZB), P(X1, Y0, ZB), P(X1, Y1, ZB), P(X0, Y1, ZB)], [hex(SH, -22), hex(SH, -8)], null);
    facePath(gg, [P(X0, Y0, zf), P(X1, Y0, zf), P(X1, Y0, ZB), P(X0, Y0, ZB)], [hex(SH, 4), hex(SH, -10)], null);
    facePath(gg, [P(X0, Y0, zf), P(X0, Y0, ZB), P(X0, Y1, ZB), P(X0, Y1, zf)], [hex(SH, -28), hex(SH, -14)], null);
    // 칸 위 그늘 (서랍 띠 아래)
    gg.fillStyle = vgrad(gg, P(0, Y1, zf)[1], P(0, Y1 - 0.12, zf)[1], [[0, rgba(hex(SH, -60), 0.35)], [1, rgba(SH, 0)]]); gg.fillRect(0, 0, S, S);
    pot(gg, P, 0.46, 0.155, 0.16, 0.17, 0.17, POT, POT, hex(POT, -26), hex(POT, -20));
    gg.restore();
    open(); stroke(gg, WI, 3);
    // 칸 위 물결 띠 (아래로 둥근 방울 다섯)
    { const yb = 0.555;
      gg.beginPath(); gg.moveTo(...P(0.04, Y1, zf));
      for (let i = 0; i < 5; i++) { const xa = 0.04 + i * 0.16, xb = xa + 0.16, [ax, ay] = P(xa, yb, zf), [bx] = P(xb, yb, zf); gg.lineTo(ax, ay); gg.ellipse((ax + bx) / 2, ay, (bx - ax) / 2, 0.035 * k, 0, Math.PI, 0, true); }
      gg.lineTo(...P(0.84, Y1, zf)); gg.closePath();
      gg.fillStyle = vgrad(gg, P(0, Y1, zf)[1], P(0, yb - 0.035, zf)[1], [[0, hex(W, 4)], [1, hex(W, -12)]]); gg.fill(); stroke(gg, WI, 2.5); }
    // 서랍 둘 (오목 줄 · 원목 손잡이) · 왼쪽 판 문 (오목 테 · 도드라진 판 · 손잡이)
    for (const x of [-0.46, 0.46]) {
      cube(gg, P, [x - 0.43, x + 0.43], [0.59, 0.75], [zf, zf + 0.025], Tw, { r: 0.012 });
      const [ax, ay] = P(x - 0.15, 0.7, zf + 0.025), [bx] = P(x + 0.15, 0.7, zf + 0.025);
      rrect(gg, ax, ay - 0.01 * k, bx - ax, 0.02 * k, 0.01 * k); gg.fillStyle = WS; gg.fill(); stroke(gg, rgba(WI, 0.7), 2);
      const [hx, hy] = P(x, 0.65, zf + 0.04); blob(gg, hx, hy, 0.024 * k, 0.022 * k, TOP, TL, 2.5);
    }
    cube(gg, P, [-0.89, -0.03], [0.12, 0.56], [zf, zf + 0.025], Tw, { r: 0.012 });
    cube(gg, P, [-0.81, -0.11], [0.18, 0.5], [zf + 0.025, zf + 0.035], tone(WS, WI), { top: false, side: false });
    cube(gg, P, [-0.78, -0.14], [0.205, 0.475], [zf + 0.035, zf + 0.045], Tw, { lw: 2 });
    shine(gg, ...P(-0.75, 0.46, zf + 0.045), ...P(-0.75, 0.26, zf + 0.045), 3, 0.7);
    { const [hx, hy] = P(-0.12, 0.42, zf + 0.05); blob(gg, hx, hy, 0.024 * k, 0.022 * k, TOP, TL, 2.5); }
    // 원목 조리대 (0.75~0.8) · 아래 그늘 줄 · 결
    cube(gg, P, [-0.95, 0.95], [0.735, 0.755], [-0.44, 0.45], tone(hex(TOP, -30), TL), { top: false });
    cube(gg, P, [-0.98, 0.98], [0.755, 0.8], [-0.46, 0.46], tone(TOP, TL), { r: 0.012 });
    const tq = [P(-0.98, 0.8, 0.46), P(0.98, 0.8, 0.46), P(0.98, 0.8, -0.46), P(-0.98, 0.8, -0.46)];
    grain(gg, tq, hex(TOP, -40), 6);
    shine(gg, ...P(-0.94, 0.8, 0.45), ...P(0.5, 0.8, 0.45), 4, 0.75);
    // 개수대 (x -0.78~-0.2 · z -0.36~-0.04): 구멍 안 그늘 → 뒤 안벽 · 왼 안벽 · 바닥 · 배수구 → 흰 테
    const bx0 = -0.78, bx1 = -0.2, bz0 = -0.36, bz1 = -0.04, by = 0.8, bb = 0.6;
    const hole = () => poly(gg, [P(bx0, by, bz1), P(bx1, by, bz1), P(bx1, by, bz0), P(bx0, by, bz0)]);
    gg.save(); hole(); gg.clip();
    hole(); gg.fillStyle = hex(BS, -40); gg.fill();
    facePath(gg, [P(bx0, bb, bz1), P(bx1, bb, bz1), P(bx1, bb, bz0), P(bx0, bb, bz0)], [hex(BS, -22), hex(BS, -30)], null);
    facePath(gg, [P(bx0, bb, bz0), P(bx1, bb, bz0), P(bx1, by, bz0), P(bx0, by, bz0)], [hex(BS, -4), hex(BS, -20)], null);
    facePath(gg, [P(bx0, bb, bz1), P(bx0, bb, bz0), P(bx0, by, bz0), P(bx0, by, bz1)], [hex(BS, -12), hex(BS, -28)], null);
    { const [dx, dy] = P(-0.41, bb, -0.2); gg.beginPath(); gg.ellipse(dx, dy, 0.026 * k, 0.026 * k * 0.46, 0, 0, TAU); gg.fillStyle = '#8e8880'; gg.fill(); stroke(gg, '#6e6860', 2); }
    gg.restore();
    hole(); gg.strokeStyle = COOL; gg.lineWidth = 9; gg.lineJoin = 'round'; gg.stroke(); gg.strokeStyle = BS; gg.lineWidth = 5; gg.stroke();
    // 수도꼭지 (구리빛): 받침 · 세운 관 → 앞으로 굽어 끝 꼭지 · 양옆 십자 손잡이
    const fx = -0.51, fz = -0.405, FL = OUTLINE(FC), fw = 0.042 * k;
    for (const s of [-1, 1]) {
      pipe(gg, [P(fx, 0.86, fz), P(fx + s * 0.09, 0.875, fz)], 0.024 * k, FC, FL, 0.3);
      pipe(gg, [P(fx + s * 0.09, 0.86, fz), P(fx + s * 0.09, 0.93, fz)], 0.022 * k, FC, FL, 0.3);
      const [cx, cy] = P(fx + s * 0.09, 0.94, fz); blob(gg, cx, cy, 0.025 * k, 0.022 * k, hex(FC, 10), FL, 2.5);
    }
    { const [cx, cy] = P(fx, 0.815, fz); blob(gg, cx, cy, 0.048 * k, 0.022 * k, FC, FL, 2.5); }
    // 굽은 목: 위로 솟았다 앞 · 아래로 (정면에서 고리처럼 보이게 살짝 오른쪽으로 돌아 나옴)
    const curve = []; for (let i = 0; i <= 24; i++) { const t = i / 24, a = t * Math.PI; curve.push(P(fx + Math.sin(a) * 0.035, 1.02 + Math.sin(a) * 0.09 - (t > 0.6 ? (t - 0.6) * 0.12 : 0), fz + (1 - Math.cos(a)) * 0.1)); }
    pipe(gg, [P(fx, 0.82, fz), ...curve], fw, FC, FL, 0.45);
    { const [ex, ey] = curve[curve.length - 1]; rrect(gg, ex - 0.022 * k, ey - 0.01 * k, 0.044 * k, 0.05 * k, 0.012 * k); gg.fillStyle = hex(FC, -16); gg.fill(); stroke(gg, FL, 2.5); }
  });
}

// ---------- ② 원목 화이트 키친 아일랜드: 원목 상판 (둘레 내밈 · 결) · 흰 세로 판자 몸 (홈 줄 · 앞 · 옆) · 아래 걸레받이 ----------
function island(g, [TOP, TS, W, GR]) {
  const P = fit([-0.98, 0.98], [0, 0.8], [-0.46, 0.46]), k = P.k, TL = OUTLINE(TOP), bw = 0.9, bd = 0.38;
  outlined(g, COOL, 6, (gg) => {
    cube(gg, P, [-0.88, 0.88], [0, 0.06], [-0.36, 0.36], tone(GR, WI));
    cube(gg, P, [-bw, bw], [0.05, 0.73], [-bd, bd], tone(W, WI));
    // 판자 홈: 앞면 세로 줄 (12장) · 옆면 세로 줄 (5장) — 짙은 홈 + 오른쪽 밝은 줄
    const groove = (a, b) => {
      gg.lineCap = 'butt'; gg.strokeStyle = hex(GR, -14); gg.lineWidth = 4; gg.beginPath(); gg.moveTo(...a); gg.lineTo(...b); gg.stroke();
      gg.strokeStyle = 'rgba(255,255,255,0.7)'; gg.lineWidth = 2.5; gg.beginPath(); gg.moveTo(a[0] + 4, a[1]); gg.lineTo(b[0] + 4, b[1]); gg.stroke();
    };
    for (let i = 1; i < 12; i++) { const x = -bw + i * (2 * bw / 12); groove(P(x, 0.1, bd), P(x, 0.7, bd)); }
    for (let i = 1; i < 5; i++) { const z = -bd + i * (2 * bd / 5); groove(P(bw, 0.1, z), P(bw, 0.7, z)); }
    // 판자 면 결 (판자마다 살짝 다른 밝기)
    for (let i = 0; i < 12; i++) { const x = -bw + i * (2 * bw / 12); if (i % 3 === 1) { poly(gg, [P(x + 0.01, 0.1, bd), P(x + 0.14, 0.1, bd), P(x + 0.14, 0.7, bd), P(x + 0.01, 0.7, bd)]); gg.fillStyle = rgba(hex(W, -20), 0.18); gg.fill(); } }
    // 걸레받이 (아래 띠) · 상판 아래 띠
    cube(gg, P, [-bw - 0.02, bw + 0.02], [0.045, 0.1], [-bd - 0.02, bd + 0.02], tone(hex(W, -6), WI), { top: false });
    cube(gg, P, [-bw - 0.01, bw + 0.01], [0.7, 0.74], [-bd - 0.01, bd + 0.01], tone(W, WI), { top: false });
    // 원목 상판 (그늘 테 · 0.755~0.8)
    cube(gg, P, [-0.96, 0.96], [0.735, 0.76], [-0.44, 0.44], tone(TS, TL), { top: false });
    cube(gg, P, [-0.98, 0.98], [0.755, 0.8], [-0.46, 0.46], tone(TOP, TL), { r: 0.012 });
    grain(gg, [P(-0.98, 0.8, 0.46), P(0.98, 0.8, 0.46), P(0.98, 0.8, -0.46), P(-0.98, 0.8, -0.46)], TS, 6);
    shine(gg, ...P(-0.94, 0.8, 0.45), ...P(0.5, 0.8, 0.45), 4, 0.75);
    // 윗면 은은한 반짝 (왼쪽 앞)
    gg.save(); poly(gg, [P(-0.98, 0.8, 0.46), P(0.98, 0.8, 0.46), P(0.98, 0.8, -0.46), P(-0.98, 0.8, -0.46)]); gg.clip();
    for (const [x, w] of [[-0.6, 0.16], [-0.36, 0.06]]) { gg.fillStyle = 'rgba(255,255,255,0.28)'; poly(gg, [P(x, 0.8, 0.46), P(x + w, 0.8, 0.46), P(x + w + 0.25, 0.8, -0.46), P(x + 0.25, 0.8, -0.46)]); gg.fill(); }
    gg.restore();
  });
}

// ---------- ③ 화이트 미니 냉장고: 둥근 모서리 흰 몸 · 위 냉동실 문 (작음) · 아래 냉장실 문 (큼) · 왼쪽 세로 손잡이 · 작은 발 ----------
function fridge(g, [B, SH, HD]) {
  const P = fit([-0.38, 0.38], [0, 1.45], [-0.37, 0.37], { ox: 0.18, oy: 0.34 }), k = P.k, Tb = tone(B, WI);
  outlined(g, COOL, 6, (gg) => {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const [fx, fy] = P(sx * 0.3, 0.02, sz * 0.26 - 0.03); blob(gg, fx, fy, 0.03 * k, 0.022 * k, SH, WI, 2); }
    // 몸 (0.04~1.45): 옆 → 위 (둥근 귀) → 앞
    const z0 = -0.37, z1 = 0.29, x0 = -0.38, x1 = 0.38, y0 = 0.04, y1 = 1.45, r = 0.07;
    facePath(gg, [P(x1, y0 + r * 0.5, z1), P(x1, y0 + r * 0.5, z0 + r * 0.5), P(x1, y1, z0 + r), P(x1, y1, z1)], Tb.side, WI);
    poly(gg, [P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0 + r), P(x1 - r, y1, z0), P(x0 + r, y1, z0), P(x0, y1, z0 + r)]);
    gg.lineJoin = 'round'; gg.fillStyle = vgrad(gg, P(0, y1, z0)[1], P(0, y1, z1)[1], [[0, hex(B, 10)], [1, hex(B, 22)]]); gg.fill(); stroke(gg, WI, 2.5);
    // 앞: 위 귀는 작게 (윗면과 이어짐) · 아래 귀는 크게
    { const [ax, ay] = P(x0, y1, z1), [bx, by] = P(x1, y0, z1), R = r * k, Rs = 0.02 * k;
      gg.beginPath(); gg.moveTo(ax + Rs, ay); gg.lineTo(bx - Rs, ay); gg.quadraticCurveTo(bx, ay, bx, ay + Rs); gg.lineTo(bx, by - R); gg.quadraticCurveTo(bx, by, bx - R, by);
      gg.lineTo(ax + R, by); gg.quadraticCurveTo(ax, by, ax, by - R); gg.lineTo(ax, ay + Rs); gg.quadraticCurveTo(ax, ay, ax + Rs, ay); gg.closePath();
      gg.fillStyle = vgrad(gg, ay, by, [[0, Tb.front[0]], [1, Tb.front[1]]]); gg.fill(); stroke(gg, WI, 2.5); }
    // 문 둘 (몸 앞으로 살짝) · 사이 틈 · 아래 고무 그늘
    const zf = 0.315;
    for (const [ya, yb] of [[1.03, 1.4], [0.1, 0.99]]) {
      cube(gg, P, [-0.36, 0.36], [ya, yb], [zf - 0.025, zf], tone(B, WI), { r: 0.03 });
      shine(gg, ...P(-0.33, yb - 0.04, zf), ...P(-0.33, ya + (yb - ya) * 0.45, zf), 4, 0.6);
    }
    { const [ax, ay] = P(-0.35, 1.01, zf), [bx] = P(0.35, 1.01, zf); gg.fillStyle = hex(SH, -16); gg.fillRect(ax, ay - 3, bx - ax, 6); }
    { const [ax, ay] = P(-0.34, 0.115, zf), [bx] = P(0.34, 0.115, zf); gg.fillStyle = rgba(hex(SH, -10), 0.8); gg.fillRect(ax, ay - 2, bx - ax, 4); }
    // 세로 손잡이 (받침 둘 · 둥근 막대)
    const hx = -0.28, hz = zf + 0.045;
    for (const [ya, yb] of [[1.07, 1.26], [0.68, 0.94]]) {
      for (const y of [ya + 0.02, yb - 0.02]) { const [mx, my] = P(hx, y, zf); blob(gg, mx + 0.008 * k, my - 0.004 * k, 0.018 * k, 0.012 * k, hex(HD, -14), WI, 2); }
      taper(gg, P(hx, yb, hz), P(hx, ya, hz), 0.042 * k, 0.042 * k, HD, WI, 2.5, 0.75);
    }
    // 냉동실 문 오른쪽 위 작은 점
    { const [dx, dy] = P(0.27, 1.36, zf); blob(gg, dx, dy, 0.016 * k, 0.016 * k, '#a8bc98', OUTLINE('#a8bc98'), 2); }
  });
}

// ---------- ④ 깅엄 바 스툴: 둥근 베이지 깅엄 방석 (통통 · 둘레 이음선) · 크림 원목 앉는 판 · 살짝 벌어진 다리 넷 · 발 받침 고리 ----------
function stool(g, [CU, CL, LG, SH]) {
  const P = fit([-0.225, 0.225], [0, 0.4], [-0.225, 0.225], { ox: 0, oy: 0.42, max: 800 }), k = P.k, LL = mix(COOL, OUTLINE(LG), 0.5);
  const r0 = 0.13, r1 = 0.19, legs = around(4, Math.PI / 4);
  const leg = (gg, a) => taper(gg, P(Math.cos(a) * r0, 0.29, Math.sin(a) * r0), P(Math.cos(a) * r1, 0.01, Math.sin(a) * r1), 0.05 * k, 0.056 * k, LG, LL, 2.5, 0.6);
  outlined(g, LL, 5, (gg) => {
    legs.filter((a) => Math.sin(a) < 0).forEach((a) => leg(gg, a));
    // 발 받침 고리 (높이 0.13 · 다리 안쪽에 붙음) → 앞 다리
    const rr = r0 + (r1 - r0) * (0.17 / 0.3), [rx, ry] = P(0, 0.13, 0), RX = rr * k, RY = RX * P.oy, rc = hex(LG, -10);
    for (const [c, w] of [[LL, 0.026 * k + 5], [rc, 0.026 * k]]) { gg.strokeStyle = c; gg.lineWidth = w; gg.beginPath(); gg.ellipse(rx, ry, RX, RY, 0, 0, TAU); gg.stroke(); }
    shine(gg, rx - RX * 0.5, ry + RY * 0.86, rx + RX * 0.1, ry + RY * 1.0, 3, 0.6);
    legs.filter((a) => Math.sin(a) >= 0).forEach((a) => leg(gg, a));
    // 앉는 판 (판 아래 띠 · 판)
    solid(gg, P, [[0.16, 0.255], [0.16, 0.28]], hex(LG, -12), { line: LL, lw: 2.5, top: false });
    solid(gg, P, [[0.2, 0.28], [0.2, 0.32]], LG, { line: LL, lw: 2.5, top: false });
  });
  // 방석: 쌓은 타원 실루엣 → 깅엄 (세로 띠 · 윗면 가로 띠 · 옆 가로 띠 하나) → 음영 → 이음선
  const prof = [[0.19, 0.32], [0.208, 0.328], [0.216, 0.35], [0.21, 0.378], [0.19, 0.394], [0.12, 0.4]];
  const rAt = (y) => { for (let i = 1; i < prof.length; i++) if (y <= prof[i][1]) { const [ra, ya] = prof[i - 1], [rb, yb] = prof[i]; return ra + ((rb - ra) * (y - ya)) / (yb - ya); } return 0.12; };
  outlined(g, OUTLINE(SH), 5, (gg) => {
    for (let y = 0.32; y <= 0.4; y += 1 / k) { const [cx, cy] = P(0, y, 0), rx = rAt(y) * k; gg.beginPath(); gg.ellipse(cx, cy, rx, rx * P.oy, 0, 0, TAU); gg.fillStyle = CL; gg.fill(); }
    // 윗면 둘레 이음선 위 (y 0.35 의 앞 반 타원 위쪽) 을 윗면으로
    const [tx, ty] = P(0, 0.385, 0), TR = 0.205 * k, TRy = TR * P.oy;
    gg.globalCompositeOperation = 'source-atop';
    const u = 0.043, bandC = rgba(CU, 0.8);
    gg.fillStyle = bandC;
    for (let i = -6; i < 6; i += 2) { const [ax] = P(i * u, 0, 0), [bx] = P((i + 1) * u, 0, 0); gg.fillRect(ax, 0, bx - ax, S); }
    gg.save(); gg.beginPath(); gg.ellipse(tx, ty, TR, TRy, 0, 0, TAU); gg.clip();
    for (let j = -6; j < 6; j += 2) { const [, ay] = P(0, 0.385, (j + 1) * u), [, by] = P(0, 0.385, j * u); gg.fillRect(0, ay, S, by - ay); }
    gg.restore();
    // 옆 띠: 윗면 타원 밖 · 아래쪽 반
    gg.save(); gg.beginPath(); gg.rect(0, 0, S, S); gg.ellipse(tx, ty, TR, TRy, 0, 0, TAU); gg.clip('evenodd');
    { const [, ay] = P(0, 0.345, 0.216), [, by] = P(0, 0.325, 0.216); gg.fillRect(0, ay, S, by - ay); }
    gg.restore();
    // 음영: 왼쪽 위 밝음 · 오른쪽 · 아래 그늘
    const rg = gg.createRadialGradient(tx - TR * 0.35, ty - TRy * 0.4, 6, tx, ty, TR * 1.2);
    rg.addColorStop(0, 'rgba(255,255,255,0.4)'); rg.addColorStop(0.6, 'rgba(255,255,255,0.04)'); rg.addColorStop(1, rgba(hex(SH, -20), 0.22));
    gg.fillStyle = rg; gg.fillRect(0, 0, S, S);
    gg.fillStyle = hgrad(gg, tx - 0.216 * k, tx + 0.216 * k, [[0, rgba(hex(SH, -24), 0.25)], [0.2, 'rgba(0,0,0,0)'], [0.75, 'rgba(0,0,0,0)'], [1, rgba(hex(SH, -40), 0.4)]]); gg.fillRect(0, 0, S, S);
    { const [, ay] = P(0, 0.36, 0.216), [, by] = P(0, 0.32, 0.216); gg.fillStyle = vgrad(gg, ay, by + 6, [[0, rgba(SH, 0)], [1, rgba(hex(SH, -36), 0.45)]]); gg.fillRect(0, ay, S, by - ay + 20); }
    gg.globalCompositeOperation = 'source-over';
    band(gg, P, 0, 0.35, 0, 0.214, SH, 0.014 * k);
    band(gg, P, 0, 0.353, 0, 0.21, rgba('#ffffff', 0.35), 2.5);
    gg.beginPath(); gg.ellipse(tx - TR * 0.3, ty - TRy * 0.25, TR * 0.32, TRy * 0.28, -0.1, 0, TAU); gg.fillStyle = 'rgba(255,255,255,0.22)'; gg.fill();
  });
}

// ---------- ⑤ 화이트 토스터: 둥근 흰 상자 · 위 빵 넣는 구멍 둘 · 오른쪽 옆 누름 손잡이 · 앞 다이얼 · 작은 발 ----------
function toaster(g, [B, SL, LV]) {
  const P = fit([-0.2, 0.2], [0, 0.205], [-0.09, 0.105], { ox: 0.22, oy: 0.5, max: 780 }), k = P.k, Tb = tone(B, WI), LL = OUTLINE(LV);
  outlined(g, COOL, 6, (gg) => {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const [fx, fy] = P(sx * 0.11, 0.004, sz * 0.06); blob(gg, fx, fy, 0.016 * k, 0.009 * k, LV, LL, 2); }
    // 몸: 옆 → 윗면 (뒤 귀만 둥글게) → 앞 (아래 귀 크게 · 위 귀 작게 둥근 네모) — 한 덩어리로 보이게 위 · 앞이 만나는 선은 옅게
    const x0 = -0.15, x1 = 0.15, y0 = 0.012, y1 = 0.202, z0 = -0.09, z1 = 0.09, r = 0.04, rs = 0.014;
    facePath(gg, [P(x1, y0 + r * 0.5, z1), P(x1, y0 + r * 0.5, z0 + r * 0.5), P(x1, y1, z0 + r), P(x1, y1, z1)], Tb.side, WI);
    { // 뒤 오른 귀 → 뒤 왼 귀 (반지름 r 돌림)
      const arc = (x, a0) => Array.from({ length: 7 }, (_, i) => { const a = a0 + (i / 6) * (Math.PI / 2); return P(x + Math.cos(a) * r, y1, z0 + r - Math.sin(a) * r); });
      poly(gg, [P(x0, y1, z1), P(x1, y1, z1), ...arc(x1 - r, 0), ...arc(x0 + r, Math.PI / 2)]);
      gg.fillStyle = vgrad(gg, P(0, y1, z0)[1], P(0, y1, z1)[1], [[0, hex(B, 12)], [1, hex(B, 26)]]); gg.fill(); stroke(gg, WI, 2.5); }
    { const [ax, ay] = P(x0, y1, z1), [bx, by] = P(x1, y0, z1), R = r * k, Rs = rs * k;
      gg.beginPath(); gg.moveTo(ax + Rs, ay); gg.lineTo(bx - Rs, ay); gg.quadraticCurveTo(bx, ay, bx, ay + Rs); gg.lineTo(bx, by - R); gg.quadraticCurveTo(bx, by, bx - R, by);
      gg.lineTo(ax + R, by); gg.quadraticCurveTo(ax, by, ax, by - R); gg.lineTo(ax, ay + Rs); gg.quadraticCurveTo(ax, ay, ax + Rs, ay); gg.closePath();
      gg.fillStyle = vgrad(gg, ay, by, [[0, hex(B, 16)], [0.6, hex(B, 0)], [1, hex(B, -16)]]); gg.fill(); stroke(gg, WI, 2.5);
      shine(gg, ax + 0.02 * k, ay + 0.04 * k, ax + 0.02 * k, by - 0.05 * k, 4, 0.7);
      shine(gg, ax + 0.03 * k, ay + 2, bx - 0.08 * k, ay + 2, 3, 0.6); }
    // 빵 구멍 둘: 밝은 회색 테 → 짙은 안
    for (const z of [-0.038, 0.038]) {
      facePath(gg, [P(-0.105, y1, z + 0.021), P(0.105, y1, z + 0.021), P(0.105, y1, z - 0.021), P(-0.105, y1, z - 0.021)], [hex(LV, 14), hex(LV, -6)], LL, 2.5);
      facePath(gg, [P(-0.095, y1, z + 0.012), P(0.095, y1, z + 0.012), P(0.095, y1, z - 0.012), P(-0.095, y1, z - 0.012)], [hex(SL, -50), hex(SL, -30)], null);
    }
    // 앞 아래 띠 · 다이얼 (눈금 줄)
    { const [ax, ay] = P(-0.13, 0.03, z1), [bx] = P(0.13, 0.03, z1); gg.fillStyle = rgba(hex(B, -26), 0.8); rrect(gg, ax, ay - 3, bx - ax, 6, 3); gg.fill(); }
    { const [dx, dy] = P(0.09, 0.07, z1); blob(gg, dx, dy, 0.024 * k, 0.024 * k, LV, LL, 2.5); gg.strokeStyle = SL; gg.lineWidth = 4; gg.lineCap = 'round'; gg.beginPath(); gg.moveTo(dx, dy); gg.lineTo(dx + 0.008 * k, dy - 0.016 * k); gg.stroke(); }
    // 옆 누름 손잡이: 세로 홈 · 손잡이 막대 · 둥근 머리
    facePath(gg, [P(x1, 0.055, 0.031), P(x1, 0.055, 0.009), P(x1, 0.165, 0.009), P(x1, 0.165, 0.031)], [hex(SL, -10), hex(SL, -26)], rgba(LL, 0.8), 2);
    cube(gg, P, [x1, 0.19], [0.138, 0.162], [0.0, 0.04], tone(LV, LL), { r: 0.006 });
    { const [hx, hy] = P(0.195, 0.15, 0.02); blob(gg, hx, hy, 0.018 * k, 0.017 * k, hex(LV, 12), LL, 2.5); }
  });
}

// ---------- ⑥ 플라워 법랑 냄비: 크림 법랑 몸 (둘레 흰 꽃 · 노란 가운데 · 초록 잎) · 세이지 뚜껑 · 꼭지 · 양옆 손잡이 ----------
function enamelPot(g, [PC, FL, FC, LF, LD, SD]) {
  const P = fit([-0.21, 0.21], [0, 0.26], [-0.17, 0.17], { ox: 0, oy: 0.4, max: 800 }), k = P.k, r = 0.16, h = 0.17;
  pot(g, P, 0, 0, 0, r, h, PC, LD, SD, SD);
  band(g, P, 0, h - 0.004, 0, r * 1.02, LD, 0.012 * k, OUTLINE(LD));
  band(g, P, 0, 0.014, 0, r * 0.97, rgba(hex(PC, -24), 0.8), 4);
  // 꽃 (앞쪽만 · 옆으로 갈수록 가로로 눌림) · 꽃 사이 잎 둘
  const FLL = mix(COOL, '#ffffff', 0.25);
  for (const a of around(6, Math.PI / 2)) {
    const b = a + Math.PI / 6, sb = Math.sin(b);
    if (sb > 0.15) for (const s of [-1, 1]) { const [lx, ly] = P(Math.cos(b) * r + -Math.sin(b) * s * 0.014, 0.07 + s * 0.012, sb * r + Math.cos(b) * s * 0.014); leafAt(g, lx, ly, 0.045 * k, s * 0.6, LF, 0.9); }
    const sa = Math.sin(a); if (sa < 0.15) continue;
    const y = 0.085 + (Math.round((a - Math.PI / 2) / (TAU / 6)) % 2 ? 0.012 : -0.008), [cx, cy] = P(Math.cos(a) * r, y, sa * r), d = 0.022 * k, sq = 0.35 + 0.65 * sa;
    for (let j = 0; j < 5; j++) {
      const t = (j / 5) * TAU - Math.PI / 2;
      g.save(); g.translate(cx + Math.cos(t) * d * sq, cy + Math.sin(t) * d); g.rotate(t + Math.PI / 2); g.scale(sq * 0.9 + 0.1, 1);
      g.beginPath(); g.ellipse(0, 0, 0.014 * k, 0.021 * k, 0, 0, TAU); g.fillStyle = vgrad(g, -0.02 * k, 0.02 * k, [[0, '#ffffff'], [1, hex(FL, -14)]]); g.fill(); g.strokeStyle = FLL; g.lineWidth = 2; g.stroke();
      g.restore();
    }
    blob(g, cx, cy, 0.011 * k * sq, 0.011 * k, FC, OUTLINE(FC), 2);
  }
  // 몸 반짝 (왼쪽 세로)
  { const [ax, ay] = P(-r * 0.72, h * 0.85, r * 0.6), [, by] = P(0, h * 0.3, r * 0.6); shine(g, ax, ay, ax, by, 5, 0.55); }
}

// ---------- ⑦ 세이지 저장 용기: 크림 원통 셋 (왼쪽 둘 쌓음 · 오른쪽 하나 옆) · 세이지 뚜껑 · 앞 잎 무늬 표 ----------
function canisters(g, [C, LD, LB]) {
  const P = fit([-0.155, 0.165], [0, 0.275], [-0.1, 0.1], { ox: 0, oy: 0.4, max: 760 }), k = P.k;
  const can = (x, y, z, r, h) => {
    solid(g, P, [[r * 0.94, y], [r, y + r * 0.08], [r, y + h]], C, { x, z, line: mix(COOL, OUTLINE(C), 0.5), top: false });
    solid(g, P, [[r * 1.06, y + h], [r * 1.06, y + h + 0.018]], LD, { x, z, top: false });
    solid(g, P, [[r, y + h + 0.018], [r * 0.8, y + h + 0.03], [r * 0.4, y + h + 0.036], [0.001, y + h + 0.037]], LD, { x, z, top: false });
    const [nx, ny] = P(x, y + h + 0.042, z); blob(g, nx, ny, 0.014 * k, 0.011 * k, hex(LD, -20), OUTLINE(LD), 2.5);
    // 앞 표: 옅은 크림 타원 · 잎 둘 · 줄기
    const [lx, ly] = P(x, y + h * 0.5, z + r);
    g.beginPath(); g.ellipse(lx, ly, r * 0.42 * k, r * 0.36 * k, 0, 0, TAU); g.fillStyle = vgrad(g, ly - r * 0.36 * k, ly + r * 0.36 * k, [[0, '#ffffff'], [1, hex(C, 2)]]); g.fill(); g.strokeStyle = rgba(LB, 0.8); g.lineWidth = 2.5; g.stroke();
    g.strokeStyle = OUTLINE(LB); g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(lx, ly + 0.016 * k); g.lineTo(lx, ly - 0.004 * k); g.stroke();
    for (const s of [-1, 1]) leafAt(g, lx + s * 0.012 * k, ly - 0.004 * k, 0.026 * k, s * -0.6, LB);
    const [sx, sy] = P(x - r * 0.62, y + h * 0.9, z + r * 0.6), [, ey] = P(0, y + h * 0.15, z + r * 0.6); shine(g, sx, sy, sx, ey, 4, 0.55);
  };
  can(-0.075, 0, -0.02, 0.07, 0.11);
  can(-0.075, 0.129, -0.02, 0.06, 0.09);
  can(0.09, 0, 0.03, 0.065, 0.12);
}

// 개구리 돔 윤곽 (반지름은 cr 배 · 높이 m) — 3D 모형과 같음
const DOME = [[0.96, 0], [1, 0.02], [0.99, 0.045], [0.93, 0.075], [0.8, 0.1], [0.58, 0.122], [0.3, 0.134], [0.0001, 0.138]];

// ---------- ⑧ 개구리 케이크: 연잎 접시 (패인 홈 · 잎맥) · 웃는 개구리 얼굴 돔 (볼록 눈 둘 · 분홍 볼 · 웃는 입) · 아래 둘레 크림 방울 ----------
function frogCake(g, [FR, FS, EW, PU, CH, PL]) {
  const P = fit([-0.18, 0.18], [0, 0.195], [-0.18, 0.18], { ox: 0, oy: 0.42, max: 800 }), k = P.k, FRL = OUTLINE(FR), PLL = OUTLINE(PL);
  // 연잎: 도형 각 θ → 바닥 (cos θ, -sin θ) · 홈은 앞 오른쪽
  const R = 0.175, a0 = -Math.PI / 4 + 0.22, a1 = -Math.PI / 4 - 0.22 + TAU, pad = (y) => {
    const pts = [P(0.02 * Math.cos(-Math.PI / 4), y, -0.02 * Math.sin(-Math.PI / 4))];
    for (let i = 0; i <= 72; i++) { const t = a0 + (a1 - a0) * (i / 72); pts.push(P(R * Math.cos(t), y, -R * Math.sin(t))); }
    return pts;
  };
  outlined(g, PLL, 5, (gg) => {
    poly(gg, pad(0)); gg.fillStyle = hex(PL, -34); gg.fill();
    // 옆 두께: 위 · 아래 윤곽 사이를 세로 줄로 채움
    const top = pad(0.02), bot = pad(0);
    gg.fillStyle = hex(PL, -30); for (let i = 1; i < top.length; i++) { poly(gg, [bot[i - 1], bot[i], top[i], top[i - 1]]); gg.fill(); }
    poly(gg, top); gg.fillStyle = vgrad(gg, P(0, 0.02, -R)[1], P(0, 0.02, R)[1], [[0, hex(PL, 10)], [1, hex(PL, 26)]]); gg.fill(); stroke(gg, rgba(PLL, 0.7), 2.5);
    // 잎맥
    gg.strokeStyle = rgba(hex(PL, -36), 0.7); gg.lineWidth = 3; gg.lineCap = 'round';
    for (let i = 0; i < 7; i++) { const t = a0 + 0.35 + i * 0.75; gg.beginPath(); gg.moveTo(...P(0.05 * R * Math.cos(t), 0.02, -0.05 * R * Math.sin(t))); gg.lineTo(...P(0.85 * R * Math.cos(t), 0.02, -0.85 * R * Math.sin(t))); gg.stroke(); }
  });
  // 크림 방울 (뒤 반) → 돔 → 크림 방울 (앞 반)
  const cr = 0.12, y0 = 0.02, dots = around(14);
  const dot = (t) => { const [dx, dy] = P(Math.cos(t) * cr, y0 + 0.012, Math.sin(t) * cr); blob(g, dx, dy, 0.017 * k, 0.015 * k, FS, OUTLINE(FS), 2.5); };
  dots.filter((t) => Math.sin(t) < 0).forEach(dot);
  // 눈 볼록 (돔 뒤에서 솟음 → 돔과 한 덩어리로 보이게 같은 선 안)
  outlined(g, FRL, 5, (gg) => {
    for (const s of [-1, 1]) { const [ex, ey] = P(s * 0.055, y0 + 0.13, 0.01); blob(gg, ex, ey, 0.042 * k, 0.04 * k, FR, null, 0); }
    const prof = DOME.map(([r, y]) => [r * cr, y0 + y]);
    solid(gg, P, prof, FR, { line: FRL, lw: 0.01, top: false });
    // 눈 볼록 앞쪽 (돔 위로 다시 · 윗 둘레만 선)
    for (const s of [-1, 1]) {
      const [ex, ey] = P(s * 0.055, y0 + 0.13, 0.01);
      blob(gg, ex, ey, 0.042 * k, 0.04 * k, FR, null, 0);
      gg.beginPath(); gg.ellipse(ex, ey, 0.042 * k, 0.04 * k, 0, Math.PI * 0.82, Math.PI * 2.18); gg.strokeStyle = rgba(FRL, 0.6); gg.lineWidth = 2.5; gg.stroke();
    }
  });
  dots.filter((t) => Math.sin(t) >= 0).forEach(dot);
  // 눈 (흰자 · 눈동자 · 반짝)
  for (const s of [-1, 1]) {
    const [ex, ey] = P(s * 0.055, y0 + 0.136, 0.032);
    blob(g, ex, ey, 0.03 * k, 0.03 * k, EW, mix(COOL, FRL, 0.5), 2.5);
    g.beginPath(); g.ellipse(ex + s * 0.003 * k, ey + 0.004 * k, 0.015 * k, 0.017 * k, 0, 0, TAU); g.fillStyle = PU; g.fill();
    g.beginPath(); g.arc(ex - 0.005 * k, ey - 0.004 * k, 0.005 * k, 0, TAU); g.fillStyle = '#ffffff'; g.fill();
  }
  // 볼 (분홍 · 반투명 가장자리)
  for (const s of [-1, 1]) {
    const [bx, by] = P(s * 0.084, y0 + 0.075, 0.07), gr = g.createRadialGradient(bx, by, 2, bx, by, 0.026 * k);
    gr.addColorStop(0, CH); gr.addColorStop(0.65, rgba(CH, 0.85)); gr.addColorStop(1, rgba(CH, 0));
    g.fillStyle = gr; g.beginPath(); g.ellipse(bx, by, 0.026 * k, 0.019 * k, 0, 0, TAU); g.fill();
  }
  // 웃는 입
  { const pts = []; for (let i = 0; i <= 16; i++) { const t = -0.55 + (i / 16) * 1.1; pts.push(P(Math.sin(t) * cr * 0.91, y0 + 0.07 - Math.cos(t * 2.8) * 0.012, Math.cos(t) * cr)); }
    g.strokeStyle = hex(PU, 20); g.lineWidth = 0.0065 * k; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
  // 돔 반짝
  { const [sx, sy] = P(-0.06, y0 + 0.11, 0.08); g.beginPath(); g.ellipse(sx, sy, 0.02 * k, 0.01 * k, -0.6, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fill(); }
}

export const SAGE_KITCHEN_PAINTERS = {
  wood_white_sink: (g, S_, item) => sink(g, item?.colors ?? ['#d8a870', '#f6f2ea', '#dcd6ca', '#fbf8f2', '#8a5a3a', '#a8784a']),
  wood_white_kitchen_island: (g, S_, item) => island(g, item?.colors ?? ['#d8a870', '#b8884e', '#f2eee4', '#d8d2c4']),
  white_mini_fridge: (g, S_, item) => fridge(g, item?.colors ?? ['#f6f4ee', '#dcd8ce', '#e6e2d8']),
  gingham_bar_stool: (g, S_, item) => stool(g, item?.colors ?? ['#d8cca8', '#f2ecda', '#ede4d2', '#c8bc98']),
  white_toaster: (g, S_, item) => toaster(g, item?.colors ?? ['#f6f4ee', '#8a8a90', '#c8ccd2']),
  flower_enamel_pot: (g, S_, item) => enamelPot(g, item?.colors ?? ['#eef0e6', '#fbf8f2', '#e8c04a', '#7e9a6a', '#7e9e7a', '#5e7e5a']),
  sage_storage_canisters: (g, S_, item) => canisters(g, item?.colors ?? ['#f2eee2', '#a8bc98', '#7e9a6a']),
  frog_cake: (g, S_, item) => frogCake(g, item?.colors ?? ['#a8c88a', '#86a86a', '#fbf8f2', '#2a2a2e', '#f2b4a8', '#7ea868']),
};
