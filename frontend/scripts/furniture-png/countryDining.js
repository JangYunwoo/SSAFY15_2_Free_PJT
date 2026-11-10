// 논현 가구 그림 6차 [컨트리 다이닝]: 원목 화이트 다이닝 테이블 · 화이트워시 타원 테이블 · 화이트 컨트리 식기장 · 화이트 윈저 체어 · 밀 이삭 꽃다발
//  가구는 정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 띠 + 오른쪽 옆면) · 꽃다발은 똑바른 정면 · 3D 모형과 같은 치수(m)
//  흰 몸 · 화이트워시는 차가운 회색 선 · 원목 · 밀 이삭은 따뜻한 갈색 선 · 깎은 다리는 돌림 윤곽을 그대로 펼쳐 그림
import { S, TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine } from './kit.js';

const COOL = '#76828c'; // 흰 물건 바깥 선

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
// 굵기가 줄어드는 막대 (다리 · 버팀대 · 살): a 굵기 wa → b 굵기 wb · 짙은 선 · 왼쪽 밝은 줄
function taper(g, a, b, wa, wb, c, line = OUTLINE(c), lw = 2.5, hi = 0.35) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const pts = [[a[0] + nx * wa / 2, a[1] + ny * wa / 2], [b[0] + nx * wb / 2, b[1] + ny * wb / 2], [b[0] - nx * wb / 2, b[1] - ny * wb / 2], [a[0] - nx * wa / 2, a[1] - ny * wa / 2]];
  g.beginPath(); g.moveTo(...pts[0]); g.lineTo(...pts[1]); g.arc(b[0], b[1], wb / 2, Math.atan2(ny, nx), Math.atan2(-ny, -nx), true); g.lineTo(...pts[3]); g.arc(a[0], a[1], wa / 2, Math.atan2(-ny, -nx), Math.atan2(ny, nx), true); g.closePath();
  g.fillStyle = hgrad(g, Math.min(a[0], b[0]) - wa / 2, Math.max(a[0], b[0]) + wa / 2, [[0, hex(c, 16)], [1, hex(c, -22)]]); g.fill();
  if (lw) { g.strokeStyle = line; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); }
  if (hi && wa > 10) { const s = nx > 0 ? -1 : 1; shine(g, a[0] + s * nx * wa * 0.22, a[1] + s * ny * wa * 0.22, b[0] + s * nx * wb * 0.22, b[1] + s * ny * wb * 0.22, Math.max(2, wa * 0.16), hi); }
}
// 둥근 덩이 (손잡이 · 매듭 · 꼭지): 위 왼쪽이 밝은 타원 + 테두리
function blob(g, cx, cy, rx, ry, c, line = OUTLINE(c), lw = 2.5, rot = 0) {
  g.beginPath(); g.ellipse(cx, cy, rx, ry, rot, 0, TAU);
  const gr = g.createRadialGradient(cx - rx * 0.35, cy - ry * 0.4, Math.min(rx, ry) * 0.1, cx, cy, Math.max(rx, ry) * 1.05);
  gr.addColorStop(0, hex(c, 30)); gr.addColorStop(0.6, c); gr.addColorStop(1, hex(c, -26));
  g.fillStyle = gr; g.fill(); if (lw) { g.strokeStyle = line; g.lineWidth = lw; g.stroke(); }
}
// 깎은 다리 · 기둥: 돌림 윤곽 [[반지름 m, 높이]] 을 화면 바닥점 A → 위점 B 축 양쪽으로 펼침 (높이는 윤곽 꼭대기로 나눠 맞춤)
function turned(g, A, B, prof, k, c, line, lw = 2.5) {
  const top = prof[prof.length - 1][1], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const pts = prof.filter(([r]) => r > 0);
  const at = ([r, y], s) => { const t = y / top; return [A[0] + dx * t + s * nx * r * k, A[1] + dy * t + s * ny * r * k]; };
  const outl = [...pts.map((p) => at(p, 1)), ...pts.slice().reverse().map((p) => at(p, -1))], xs = outl.map((p) => p[0]);
  poly(g, outl);
  g.fillStyle = hgrad(g, Math.min(...xs), Math.max(...xs), [[0, hex(c, 6)], [0.3, hex(c, 20)], [0.65, hex(c, -4)], [1, hex(c, -30)]]); g.fill(); stroke(g, line, lw);
  // 마디 줄 (윤곽이 꺾이는 곳 · 옅게)
  g.strokeStyle = rgba(line, 0.35); g.lineWidth = 1.5;
  for (let i = 1; i < pts.length - 1; i++) { const [r0] = pts[i - 1], [r1] = pts[i], [r2] = pts[i + 1]; if ((r1 - r0) * (r2 - r1) < 0) { g.beginPath(); g.moveTo(...at(pts[i], 1)); g.lineTo(...at(pts[i], -1)); g.stroke(); } }
  // 왼쪽 밝은 줄
  const s = nx > 0 ? -1 : 1, mid = pts.map(([r, y]) => at([r * 0.45 * s * s, y], s));
  g.save(); g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); mid.slice(1, -1).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.restore();
}
// 볼록 다각형 (점 모음의 바깥 껍질) — 둥근 판의 두께 실루엣
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// 둥근 판 (윤곽 [[x, z]] · 아래 y0 → 위 y1): 두께 옆면 (껍질) → 윗면
function roundSlab(g, P, outline, y0, y1, c, line, lw = 2.5, topFill) {
  const top = outline.map(([x, z]) => P(x, y1, z)), bot = outline.map(([x, z]) => P(x, y0, z)), h = hull([...top, ...bot]), ys = h.map((p) => p[1]);
  poly(g, h); g.fillStyle = vgrad(g, Math.min(...ys), Math.max(...ys), [[0, hex(c, -6)], [1, hex(c, -30)]]); g.fill(); stroke(g, line, lw);
  poly(g, top); const ty = top.map((p) => p[1]);
  g.fillStyle = topFill ?? vgrad(g, Math.min(...ty), Math.max(...ty), [[0, hex(c, 26)], [1, hex(c, 12)]]); g.fill(); stroke(g, line, lw);
  return top;
}
// 초타원 윤곽 · 둥근 모서리 사각 윤곽 ([[x, z]])
const oval = (a, b, n = 2.6, seg = 96) => Array.from({ length: seg }, (_, i) => { const t = (i / seg) * TAU, c = Math.cos(t), s = Math.sin(t); return [a * Math.sign(c) * Math.abs(c) ** (2 / n), b * Math.sign(s) * Math.abs(s) ** (2 / n)]; });
function rrOutline(w, d, r, cz = 0, seg = 8) {
  const out = [], cs = [[w / 2 - r, d / 2 - r, 0], [-w / 2 + r, d / 2 - r, 1], [-w / 2 + r, -d / 2 + r, 2], [w / 2 - r, -d / 2 + r, 3]];
  for (const [x, z, q] of cs) for (let i = 0; i <= seg; i++) { const t = ((q + i / seg) * Math.PI) / 2; out.push([x + Math.cos(t) * r, cz + z + Math.sin(t) * r]); }
  return out;
}
// 밀 이삭 무늬 (새김 · 접시 그림): 가운데 (cx, cy) · 길이 L px · 색
function wheatMotif(g, cx, cy, L, c, line) {
  g.save(); g.lineCap = 'round';
  g.strokeStyle = c; g.lineWidth = Math.max(2, L * 0.05); g.beginPath(); g.moveTo(cx, cy + L * 0.5); g.lineTo(cx, cy - L * 0.3); g.stroke();
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx, cy + L * 0.25); g.quadraticCurveTo(cx + s * L * 0.2, cy + L * 0.2, cx + s * L * 0.26, cy + L * 0.05); g.stroke(); }
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
    const y = cy - L * 0.32 + i * L * 0.13 + (s > 0 ? L * 0.06 : 0);
    g.beginPath(); g.ellipse(cx + s * L * 0.07, y, L * 0.055, L * 0.09, s * 0.5, 0, TAU); g.fillStyle = c; g.fill(); if (line) { g.strokeStyle = line; g.lineWidth = 1.5; g.stroke(); }
  }
  g.beginPath(); g.ellipse(cx, cy - L * 0.42, L * 0.045, L * 0.08, 0, 0, TAU); g.fillStyle = c; g.fill(); if (line) { g.strokeStyle = line; g.lineWidth = 1.5; g.stroke(); }
  g.restore();
}

// 깎은 다리 윤곽 (3D 모형과 같음)
const TABLE_LEG = [[0, 0], [0.036, 0], [0.042, 0.016], [0.036, 0.04], [0.029, 0.08], [0.031, 0.12], [0.046, 0.16], [0.056, 0.205], [0.052, 0.245], [0.036, 0.285], [0.029, 0.315], [0.042, 0.34], [0.034, 0.36], [0.042, 0.38], [0.046, 0.395], [0.046, 0.56], [0, 0.56]];
const CHAIR_LEG = [[0, 0], [0.021, 0], [0.023, 0.07], [0.019, 0.16], [0.025, 0.32], [0.031, 0.46], [0.025, 0.6], [0.019, 0.68], [0.027, 0.73], [0.021, 0.78], [0.022, 1], [0, 1]];
const CHAIR_POST = [[0, 0], [0.024, 0], [0.026, 0.12], [0.03, 0.2], [0.024, 0.3], [0.02, 0.4], [0.026, 0.46], [0.019, 0.52], [0.018, 0.84], [0.023, 0.9], [0.018, 1], [0, 1]];

// ---------- ㉒ 원목 화이트 다이닝 테이블: 원목 상판 · 판자 이음 · 베이지 깅엄 러너 · 크림 흰 띠 · 깎은 둥근 다리 넷 ----------
function woodTable(g, [TOP, TS, LEG, RUN, RUN2]) {
  const P = fit([-0.98, 0.98], [0, 0.624], [-0.48, 0.48]), k = P.k, WI = mix(COOL, LEG, 0.35), WL = OUTLINE(TOP);
  const leg = (gg, sx, sz) => turned(gg, P(sx * 0.84, 0, sz * 0.36), P(sx * 0.84, 0.56, sz * 0.36), TABLE_LEG, k, LEG, WI, 2.5);
  outlined(g, COOL, 6, (gg) => {
    for (const sx of [-1, 1]) leg(gg, sx, -1);
    cube(gg, P, [-0.86, 0.86], [0.45, 0.55], [-0.39, 0.39], tone(LEG, WI));
    cube(gg, P, [-0.87, 0.87], [0.443, 0.461], [-0.4, 0.4], tone(hex(LEG, -16), WI), { lw: 2 });
    for (const sx of [-1, 1]) leg(gg, sx, 1);
  });
  outlined(g, WL, 6, (gg) => {
    cube(gg, P, [-0.95, 0.95], [0.547, 0.563], [-0.45, 0.45], tone(TS, WL), { top: false });
    cube(gg, P, [-0.98, 0.98], [0.56, 0.62], [-0.48, 0.48], tone(TOP, WL), { r: 0.012 });
    // 판자 이음 · 나뭇결
    gg.strokeStyle = rgba(TS, 0.85); gg.lineWidth = 2.5;
    for (const z of [-0.25, 0.25]) { gg.beginPath(); gg.moveTo(...P(-0.96, 0.62, z)); gg.lineTo(...P(0.96, 0.62, z)); gg.stroke(); }
    gg.strokeStyle = rgba(TS, 0.4); gg.lineWidth = 1.5;
    for (const [z, x0, x1] of [[-0.38, -0.8, -0.1], [-0.33, 0.2, 0.85], [0.33, -0.9, -0.3], [0.4, 0.1, 0.7]]) { gg.beginPath(); for (let x = x0; x <= x1; x += 0.05) { const p = P(x, 0.62, z + 0.012 * Math.sin(x * 9)); x === x0 ? gg.moveTo(...p) : gg.lineTo(...p); } gg.stroke(); }
    shine(gg, ...P(-0.93, 0.62, 0.47), ...P(0.5, 0.62, 0.47), 4, 0.7);
    // 깅엄 러너: 밝은 바탕 · 가로세로 베이지 줄 (겹친 곳 진함) · 양 끝 단
    const rw = 0.75, rd = 0.19, y = 0.624, q = (x0, x1, z0, z1) => [P(x0, y, z1), P(x1, y, z1), P(x1, y, z0), P(x0, y, z0)];
    facePath(gg, q(-rw, rw, -rd, rd), [hex(RUN2, 8), hex(RUN2, -4)], rgba(hex(RUN, -50), 0.7), 2);
    gg.save(); poly(gg, q(-rw, rw, -rd, rd)); gg.clip();
    gg.fillStyle = rgba(RUN, 0.75);
    for (let i = 0; i < 13; i++) { const x = -rw + 0.06 + i * 0.115 - 0.0275; poly(gg, q(x, x + 0.055, -rd, rd)); gg.fill(); }
    for (let i = 0; i < 4; i++) { const z = -rd + 0.05 + i * 0.093 - 0.025; poly(gg, q(-rw, rw, z, z + 0.05)); gg.fill(); }
    gg.fillStyle = rgba(hex(RUN, -24), 0.9);
    for (const s of [-1, 1]) { poly(gg, q(s > 0 ? rw - 0.03 : -rw, s > 0 ? rw : -rw + 0.03, -rd, rd)); gg.fill(); }
    gg.restore();
    // 러너 앞 단 두께
    facePath(gg, [P(-rw, y, rd), P(rw, y, rd), P(rw, y - 0.006, rd), P(-rw, y - 0.006, rd)], hex(RUN, -10), rgba(hex(RUN, -50), 0.7), 1.5);
  });
}

// ---------- ㉓ 화이트워시 타원 테이블: 낮은 둥근 사각 타원 상판 (은은한 나뭇결 · 옹이) · 아래 그늘 띠 · 굵은 둥근 다리 넷 ----------
function ovalTable(g, [WD, GR, SHD]) {
  const P = fit([-0.96, 0.96], [0, 0.42], [-0.46, 0.46]), k = P.k, WI = mix(COOL, '#8a7e70', 0.4);
  const leg = (gg, sx, sz) => {
    taper(gg, P(sx * 0.6, 0.33, sz * 0.19), P(sx * 0.64, 0.03, sz * 0.23), 0.11 * k, 0.1 * k, WD, WI, 2.5, 0.5);
    const [fx, fy] = P(sx * 0.643, 0.015, sz * 0.233); rrect(gg, fx - 0.046 * k, fy - 0.016 * k, 0.092 * k, 0.03 * k, 0.012 * k);
    gg.fillStyle = vgrad(gg, fy - 0.016 * k, fy + 0.016 * k, [[0, hex(SHD, 6)], [1, hex(SHD, -18)]]); gg.fill(); stroke(gg, WI, 2);
  };
  outlined(g, WI, 6, (gg) => {
    for (const sx of [-1, 1]) leg(gg, sx, -1);
    roundSlab(gg, P, oval(0.81, 0.34), 0.31, 0.36, hex(SHD, 8), WI);
    for (const sx of [-1, 1]) leg(gg, sx, 1);
    const top = roundSlab(gg, P, oval(0.96, 0.46), 0.356, 0.42, WD, WI, 2.5);
    // 나뭇결 (윗면 안 · 물결 줄) · 옹이
    gg.save(); poly(gg, top); gg.clip();
    gg.strokeStyle = rgba(GR, 0.95); gg.lineWidth = 3; gg.lineCap = 'round';
    [-0.33, -0.2, -0.07, 0.06, 0.19, 0.31].forEach((z0, i) => {
      const lim = 0.9 * Math.pow(1 - Math.pow(Math.abs(z0) / 0.45, 2.6), 1 / 2.6) - 0.06, x0 = -lim + rnd(i) * 0.25, x1 = lim - rnd(i, 1) * 0.25;
      gg.beginPath(); for (let x = x0; x <= x1; x += 0.03) { const p = P(x, 0.42, z0 + 0.012 * Math.sin(x * 5 + i * 1.7)); x === x0 ? gg.moveTo(...p) : gg.lineTo(...p); } gg.stroke();
    });
    for (const [cx, cz, r] of [[-0.42, 0.13, 0.05], [0.5, -0.12, 0.04]]) {
      gg.beginPath(); for (let i = 0; i <= 32; i++) { const t = (i / 32) * TAU, p = P(cx + Math.cos(t) * r * 1.8, 0.42, cz + Math.sin(t) * r * 0.6); i ? gg.lineTo(...p) : gg.moveTo(...p); } gg.stroke();
    }
    // 윗면 은은한 반짝 (왼쪽 앞)
    gg.fillStyle = 'rgba(255,255,255,0.4)';
    for (const [x, w] of [[-0.6, 0.18], [-0.34, 0.06]]) { poly(gg, [P(x, 0.42, 0.46), P(x + w, 0.42, 0.46), P(x + w + 0.3, 0.42, -0.46), P(x + 0.3, 0.42, -0.46)]); gg.fill(); }
    gg.restore();
    // 앞 둘레 반짝 줄
    gg.save(); gg.strokeStyle = 'rgba(255,255,255,0.75)'; gg.lineWidth = 4; gg.lineCap = 'round'; gg.beginPath();
    oval(0.93, 0.43).filter(([x, z]) => z > 0.2 && x < 0.4).sort((a, b) => a[0] - b[0]).forEach(([x, z], i) => { const p = P(x, 0.405, z); i ? gg.lineTo(...p) : gg.moveTo(...p); }); gg.stroke(); gg.restore();
  });
}

// ---------- ㉔ 화이트 컨트리 식기장: 아래 크림 장 (밀 이삭 새김 문 둘) · 원목 조리대 · 얕은 위장 (머그 둘 · 물결 띠 선반 · 밀 이삭 접시 둘 · 곡선 머리판) ----------
function countryCupboard(g, [W, SH, CT, PL, MG]) {
  const P = fit([-0.49, 0.49], [0, 1.71], [-0.48, 0.465]), k = P.k, WI = mix(COOL, W, 0.35), Tw = tone(W, WI), WS = hex(W, -12), WL = OUTLINE(CT), IN = hex(SH, 10);
  const zb = -0.465, zt = -0.235;
  outlined(g, COOL, 6, (gg) => {
    // 아래 장: 받침 · 몸 · 몸 윗 띠
    cube(gg, P, [-0.44, 0.44], [0, 0.07], [-0.43, 0.37], tone(SH, WI));
    cube(gg, P, [-0.46, 0.46], [0.07, 0.81], [-0.45, 0.39], Tw);
    cube(gg, P, [-0.45, 0.45], [0.755, 0.795], [0.385, 0.405], tone(WS, WI), { top: false, lw: 2 });
    const zf = 0.39;
    for (const s of [-1, 1]) {
      const x = s * 0.225;
      // 문 · 오목 테 · 위가 둥근 도드라진 판 · 밀 이삭 새김 · 손잡이
      cube(gg, P, [x - 0.21, x + 0.21], [0.14, 0.74], [zf, zf + 0.025], Tw, { r: 0.012 });
      cube(gg, P, [x - 0.16, x + 0.16], [0.18, 0.7], [zf + 0.025, zf + 0.032], tone(WS, WI), { top: false, side: false, lw: 2 });
      const A = (u, v) => P(x + u, 0.43 + v, zf + 0.045);
      gg.beginPath(); gg.moveTo(...A(-0.13, -0.24)); gg.lineTo(...A(0.13, -0.24)); gg.lineTo(...A(0.13, 0.14));
      gg.quadraticCurveTo(...A(0.13, 0.24), ...A(0, 0.25)); gg.quadraticCurveTo(...A(-0.13, 0.24), ...A(-0.13, 0.14)); gg.closePath();
      gg.fillStyle = vgrad(gg, A(0, 0.25)[1], A(0, -0.24)[1], [[0, hex(W, 18)], [1, hex(W, -8)]]); gg.fill(); stroke(gg, WI, 2.5);
      // 판 오른쪽 그늘 두께
      gg.strokeStyle = rgba(hex(SH, -20), 0.6); gg.lineWidth = 3; gg.beginPath(); gg.moveTo(...A(0.135, -0.235)); gg.lineTo(...A(0.135, 0.14)); gg.stroke();
      shine(gg, ...A(-0.105, 0.12), ...A(-0.105, -0.18), 3, 0.7);
      { const [cx, cy] = A(0, 0.0); wheatMotif(gg, cx, cy, 0.2 * k, hex(SH, -18), null); }
      { const [hx, hy] = P(s * 0.06, 0.44, zf + 0.06); blob(gg, hx, hy, 0.024 * k, 0.024 * k, CT, WL, 2.5); }
    }
    // 원목 조리대 (윗면 0.85) · 아래 그늘 줄
    cube(gg, P, [-0.475, 0.475], [0.799, 0.813], [0.44, 0.462], tone(hex(CT, -32), WL), { top: false, lw: 2 });
    cube(gg, P, [-0.49, 0.49], [0.81, 0.85], [-0.465, 0.465], tone(CT, WL), { r: 0.01 });
    gg.strokeStyle = rgba(hex(CT, -32), 0.45); gg.lineWidth = 1.5;
    for (const [z, x0, x1] of [[-0.1, -0.4, 0.2], [0.15, -0.1, 0.42], [0.32, -0.44, 0.0]]) { gg.beginPath(); gg.moveTo(...P(x0, 0.85, z)); gg.lineTo(...P(x1, 0.85, z + 0.02)); gg.stroke(); }
    shine(gg, ...P(-0.45, 0.85, 0.455), ...P(0.25, 0.85, 0.455), 4, 0.75);
    // 위장 안쪽 판
    facePath(gg, [P(-0.42, 0.85, zb + 0.03), P(0.42, 0.85, zb + 0.03), P(0.42, 1.5, zb + 0.03), P(-0.42, 1.5, zb + 0.03)], [hex(IN, 6), hex(IN, -10)], WI, 2.5);
    // 머리판 (곡선 꼭대기 · 덮개 뒤에서 솟음)
    { const M = (u, v) => P(u, 1.5 + v, zb + 0.1), cw = 0.45, bz = (c1, c2, e) => gg.bezierCurveTo(...M(...c1), ...M(...c2), ...M(...e));
      gg.beginPath(); gg.moveTo(...M(-cw, 0)); gg.lineTo(...M(cw, 0)); gg.lineTo(...M(cw, 0.06));
      bz([cw, 0.12], [0.3, 0.1], [0.22, 0.14]); bz([0.14, 0.19], [0.08, 0.205], [0, 0.205]); bz([-0.08, 0.205], [-0.14, 0.19], [-0.22, 0.14]); bz([-0.3, 0.1], [-cw, 0.12], [-cw, 0.06]); gg.closePath();
      gg.fillStyle = vgrad(gg, M(0, 0.21)[1], M(0, 0)[1], [[0, hex(W, 22)], [1, hex(W, -6)]]); gg.fill(); stroke(gg, WI, 2.5);
      const [cx, cy] = M(0, 0.13); blob(gg, cx, cy, 0.02 * k, 0.02 * k, CT, WL, 2); }
    // 접시 둘 (세워 뒤 기댐): 원목 접시 · 짙은 테 · 밀 이삭 그림
    for (const x of [-0.2, 0.2]) {
      const r = 0.1, [cx, cy] = P(x, 1.145 + r + 0.004, zb + 0.075);
      gg.beginPath(); gg.ellipse(cx, cy, r * k, r * k * 0.97, 0, 0, TAU);
      gg.fillStyle = vgrad(gg, cy - r * k, cy + r * k, [[0, hex(PL, 18)], [1, hex(PL, -16)]]); gg.fill(); stroke(gg, OUTLINE(PL), 2.5);
      gg.beginPath(); gg.ellipse(cx, cy, r * k * 0.8, r * k * 0.78, 0, 0, TAU); stroke(gg, hex(PL, -26), 4);
      wheatMotif(gg, cx, cy - 0.005 * k, 0.11 * k, hex(PL, 50), rgba(hex(PL, -30), 0.5));
      shine(gg, cx - r * k * 0.6, cy - r * k * 0.25, cx - r * k * 0.35, cy - r * k * 0.62, 4, 0.55);
    }
    // 접시 선반 (윗면 1.145) · 아래 물결 띠
    cube(gg, P, [-0.43, 0.43], [1.115, 1.145], [zb, zt], Tw, { r: 0.006 });
    { const M = (u, v) => P(u, 1.045 + v, zt - 0.004), sw = 0.41;
      gg.beginPath(); gg.moveTo(...M(-sw, 0.07)); gg.lineTo(...M(sw, 0.07)); gg.lineTo(...M(sw, 0));
      for (let i = 0; i < 6; i++) { const a = sw - (i * 2 * sw) / 6, b = sw - ((i + 1) * 2 * sw) / 6; gg.quadraticCurveTo(...M((a + b) / 2, 0.05), ...M(b, 0)); }
      gg.closePath(); gg.fillStyle = vgrad(gg, M(0, 0.07)[1], M(0, 0)[1], [[0, hex(W, 16)], [1, hex(W, -10)]]); gg.fill(); stroke(gg, WI, 2.5); }
    // 머그 둘 (조리대 뒤 · 손잡이 오른쪽 · 앞 밀 이삭 점)
    for (const x of [-0.2, -0.05]) {
      const z = (zb + zt) / 2 + 0.02, [bx, by] = P(x, 0.85, z), [, ty] = P(x, 0.935, z), r = 0.042 * k, ML = OUTLINE(MG);
      // 손잡이
      gg.beginPath(); gg.ellipse(bx + r + 0.008 * k, (by + ty) / 2, 0.024 * k, 0.026 * k, 0, 0, TAU); gg.lineWidth = 0.014 * k + 4; gg.strokeStyle = ML; gg.stroke(); gg.lineWidth = 0.014 * k; gg.strokeStyle = MG; gg.stroke();
      gg.beginPath(); gg.moveTo(bx - r, ty); gg.lineTo(bx - r * 0.92, by); gg.ellipse(bx, by, r * 0.92, r * 0.92 * 0.3, 0, Math.PI, 0, true); gg.lineTo(bx + r, ty); gg.closePath();
      gg.fillStyle = hgrad(gg, bx - r, bx + r, [[0, hex(MG, 4)], [0.3, hex(MG, 24)], [1, hex(MG, -28)]]); gg.fill(); stroke(gg, ML, 2.5);
      gg.beginPath(); gg.ellipse(bx, ty, r, r * 0.3, 0, 0, TAU); gg.fillStyle = hex(MG, -40); gg.fill(); stroke(gg, ML, 2.5);
      blob(gg, bx, (by + ty) / 2 + 0.004 * k, 0.008 * k, 0.016 * k, hex(MG, 40), null, 0);
    }
    // 앞 막대 (접시 받침)
    taper(gg, P(-0.41, 1.2, zt - 0.04), P(0.41, 1.2, zt - 0.04), 0.018 * k, 0.018 * k, CT, WL, 2, 0.4);
    // 옆판 둘 · 위 덮개
    for (const s of [-1, 1]) cube(gg, P, [s * 0.43 - 0.0225, s * 0.43 + 0.0225], [0.85, 1.48], [zb, zt], Tw);
    cube(gg, P, [-0.47, 0.47], [1.44, 1.47], [zt - 0.02, zt + 0.03], tone(WS, WI), { top: false, lw: 2 });
    cube(gg, P, [-0.47, 0.47], [1.462, 1.5], [zb, zt + 0.03], Tw, { r: 0.008 });
    shine(gg, ...P(-0.44, 1.49, zt + 0.03), ...P(0.2, 1.49, zt + 0.03), 3, 0.85);
  });
}

// ---------- ㉕ 화이트 윈저 체어: 둥근 앉는 판 · 깎은 둥근 다리 넷 + H 버팀대 · 깎은 기둥 둘 · 곡선 윗 가로대 · 세로 살 다섯 ----------
function windsorChair(g, [W, SH]) {
  const P = fit([-0.25, 0.25], [0, 0.93], [-0.24, 0.28]), k = P.k, sz = 0.05, zf = sz + 0.16, zb = sz - 0.16, a = -0.12, WI = mix(COOL, W, 0.4);
  // 등받이 좌표 (판 뒤 · 뒤로 기움)
  const B = (lx, ly, lz) => P(lx, 0.38 + ly * Math.cos(a) - lz * Math.sin(a), zb - 0.02 + ly * Math.sin(a) + lz * Math.cos(a));
  B.k = k; B.ox = P.ox;
  const bow = (x) => 0.55 * x * x;
  const top = [], bot = [];
  for (const sx of [-1, 1]) for (const [zt, zo] of [[zf, 0.035], [zb, -0.035]]) { top.push([sx * 0.17, 0.355, zt]); bot.push([sx * 0.2, 0, zt + zo]); }
  const at = (i, y) => top[i].map((v, j) => bot[i][j] + (v - bot[i][j]) * (y / 0.355));
  const legOf = (gg, i) => turned(gg, P(...bot[i]), P(...top[i]), CHAIR_LEG, k, W, WI, 2.5);
  outlined(g, COOL, 6, (gg) => {
    // 뒷다리 (1 왼 · 3 오른)
    legOf(gg, 1); legOf(gg, 3);
    // 등받이: 기둥 → 살 → 윗 가로대
    for (const s of [-1, 1]) turned(gg, B(s * 0.19, 0, bow(0.19)), B(s * 0.2, 0.49, bow(0.2)), CHAIR_POST, k, W, WI, 2.5);
    for (const x of [-0.12, -0.06, 0, 0.06, 0.12]) taper(gg, B(x * 0.9, 0, bow(x * 0.9)), B(x, 0.44, bow(x)), 0.022 * k, 0.026 * k, W, WI, 2, 0.4);
    { const rw = 0.23, N = 24, fz = (x) => bow(x) + 0.017;
      const topE = (z) => Array.from({ length: N + 1 }, (_, i) => { const x = -rw + (i / N) * 2 * rw, u = x / rw; return B(x, 0.49 + 0.04 * (1 - u * u), z(x)); });
      const botE = Array.from({ length: N + 1 }, (_, i) => { const x = -rw + (i / N) * 2 * rw, u = x / rw; return B(x, 0.43 - 0.012 * (1 - u * u), fz(x)); });
      // 윗면 (앞 모서리 → 뒤 모서리)
      facePath(gg, [...topE(fz), ...topE((x) => bow(x) - 0.017).reverse()], [hex(W, 30), hex(W, 16)], WI, 2.5);
      // 오른쪽 끝면
      facePath(gg, [B(rw, 0.43, fz(rw)), B(rw, 0.43, bow(rw) - 0.017), B(rw, 0.49, bow(rw) - 0.017), B(rw, 0.49, fz(rw))], tone(W, WI).side, WI, 2);
      // 앞면
      const fr = [...topE(fz), ...botE.slice().reverse()], ys = fr.map((p) => p[1]);
      poly(gg, fr); gg.fillStyle = vgrad(gg, Math.min(...ys), Math.max(...ys), [[0, hex(W, 14)], [1, hex(W, -12)]]); gg.fill(); stroke(gg, WI, 2.5);
      gg.save(); gg.strokeStyle = 'rgba(255,255,255,0.85)'; gg.lineWidth = 3; gg.lineCap = 'round'; gg.beginPath();
      topE(fz).slice(3, -6).forEach(([x, y], i) => (i ? gg.lineTo(x, y + 6) : gg.moveTo(x, y + 6))); gg.stroke(); gg.restore(); }
    for (const s of [-1, 1]) { const [cx, cy] = B(s * 0.2, 0.525, bow(0.2)); blob(gg, cx, cy, 0.026 * k, 0.021 * k, W, WI, 2); }
    // H 버팀대 (옆 둘 · 가운데)
    const yS = 0.13;
    taper(gg, P(...at(0, yS)), P(...at(1, yS)), 0.028 * k, 0.028 * k, SH, WI, 2, 0.3);
    { const m0 = at(0, yS).map((v, j) => (v + at(1, yS)[j]) / 2), m1 = at(2, yS).map((v, j) => (v + at(3, yS)[j]) / 2); taper(gg, P(...m0), P(...m1), 0.026 * k, 0.026 * k, SH, WI, 2, 0.3); }
    taper(gg, P(...at(2, yS)), P(...at(3, yS)), 0.028 * k, 0.028 * k, SH, WI, 2, 0.3);
    // 판 아래 띠 · 앞다리 · 앉는 판 (둥근 모서리 · 두께)
    cube(gg, P, [-0.2, 0.2], [0.315, 0.355], [sz - 0.18, sz + 0.18], tone(SH, WI));
    legOf(gg, 0); legOf(gg, 2);
    roundSlab(gg, P, rrOutline(0.46, 0.43, 0.1, sz), 0.35, 0.4, W, WI, 2.5);
    shine(gg, ...P(-0.17, 0.4, sz + 0.205), ...P(0.1, 0.4, sz + 0.205), 4, 0.85);
  });
}

// ---------- ㉖ 밀 이삭 꽃다발: 둥글게 퍼진 밀 이삭 (낟알 두 줄 · 수염) · 회녹색 리본 나비매듭 · 매듭 아래 줄기 묶음 ----------
function wheatBouquet(g, [EAR, ES, RB]) {
  const P = fit([-0.23, 0.23], [0, 0.42], [-0.23, 0.23], { ox: 0, oy: 0.36, max: 800 }), k = P.k, EL = OUTLINE(ES), RL = OUTLINE(RB);
  const tie = [0, 0.16, 0], T = P(...tie);
  // 이삭 방향 (3D 모형과 같은 해바라기 씨 배열)
  const ears = [];
  for (let i = 0; i < 34; i++) {
    const u = (i + 0.5) / 34, pol = Math.acos(1 - u * 0.6), az = i * 2.39996, L = 0.075 + rnd(i, 2) * 0.03;
    const d = [Math.sin(pol) * Math.cos(az), Math.cos(pol), Math.sin(pol) * Math.sin(az)];
    const pt = (s) => [tie[0] + d[0] * s, tie[1] + d[1] * s, tie[2] + d[2] * s];
    ears.push({ i, d, base: pt(L), tip: pt(L + 0.105), end: pt(L + 0.145) });
  }
  ears.sort((a, b) => a.d[2] - b.d[2]);
  // 수염 (가는 줄 · 테두리 없이 이삭 뒤에)
  g.save(); g.lineCap = 'round';
  for (const { base, tip, end } of ears) {
    const A = P(...base), Bt = P(...tip), E = P(...end), dx = Bt[0] - A[0], dy = Bt[1] - A[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    for (const [c, w] of [[rgba(EL, 0.55), 4], [hex(EAR, -4), 2.2]]) { g.strokeStyle = c; g.lineWidth = w; for (const s of [-1, 0, 1]) { g.beginPath(); g.moveTo(...Bt); g.lineTo(E[0] + s * nx * 0.016 * k, E[1] + s * ny * 0.016 * k); g.stroke(); } }
  }
  g.restore();
  outlined(g, EL, 4, (gg) => {
    // 매듭 아래 줄기 (바닥으로 살짝 퍼짐)
    gg.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const t = (i / 16) * TAU + rnd(i) * 0.3, rr = 0.03 + rnd(i, 1) * 0.035, a = P(Math.cos(t) * 0.012, 0.17, Math.sin(t) * 0.012), b = P(Math.cos(t) * rr, 0.003, Math.sin(t) * rr);
      for (const [c, w] of [[EL, 0.012 * k + 4], [Math.sin(t) > 0 ? hex(ES, 10) : hex(ES, -14), 0.012 * k]]) { gg.strokeStyle = c; gg.lineWidth = w; gg.beginPath(); gg.moveTo(...a); gg.lineTo(...b); gg.stroke(); }
    }
    // 이삭 (뒤 → 앞): 줄기 · 수염 · 낟알 두 줄 (엇갈림 · 끝으로 작아짐)
    for (const { i, base, tip } of ears) {
      const A = P(...base), Bt = P(...tip), dx = Bt[0] - A[0], dy = Bt[1] - A[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
      const fore = 0.75 + 0.25 * ((base[2] - tie[2]) / 0.1);
      gg.strokeStyle = rgba(EL, 0.7); gg.lineWidth = 0.008 * k + 3; gg.beginPath(); gg.moveTo(...T); gg.lineTo(...A); gg.stroke();
      gg.strokeStyle = hex(ES, -6); gg.lineWidth = 0.008 * k; gg.beginPath(); gg.moveTo(...T); gg.lineTo(...A); gg.stroke();
      const rot = Math.atan2(uy, ux) - Math.PI / 2, dark = i % 3 === 0;
      for (let j = 6; j >= 0; j--) for (const s of [-1, 1]) {
        const f = 1 - j * 0.06, t = (0.012 + j * 0.014 + (s > 0 ? 0.007 : 0)) / 0.105, w = 0.0105 * f * k;
        const cx = A[0] + dx * t + s * nx * w * 0.85, cy = A[1] + dy * t + s * ny * w * 0.85, c = dark ? ES : EAR;
        gg.beginPath(); gg.ellipse(cx, cy, w * 1.15, 0.019 * f * k, rot + s * 0.35, 0, TAU);
        gg.fillStyle = vgrad(gg, cy - w * 1.6, cy + w * 1.6, [[0, hex(c, Math.round(26 * fore))], [1, hex(c, -18)]]); gg.fill();
        gg.strokeStyle = rgba(EL, 0.45); gg.lineWidth = 1.4; gg.stroke();
      }
    }
  });
  // 리본: 감은 띠 · 나비 고리 둘 · 늘어진 끈 둘 · 매듭
  outlined(g, RL, 5, (gg) => {
    for (const s of [-1, 1]) {
      const [ax, ay] = P(s * 0.016, 0.155, 0.04), [bx, by] = P(s * 0.05, 0.06, 0.042), w = 0.024 * k;
      gg.beginPath(); gg.moveTo(ax - w / 2, ay); gg.lineTo(ax + w / 2, ay); gg.lineTo(bx + w / 2 + s * 2, by); gg.lineTo(bx + s * w * 0.1, by - w * 0.45); gg.lineTo(bx - w / 2 + s * 2, by); gg.closePath();
      gg.fillStyle = vgrad(gg, ay, by, [[0, hex(RB, -10)], [1, hex(RB, -30)]]); gg.fill(); stroke(gg, RL, 2.5);
    }
    for (const [y, r] of [[0.15, 0.034], [0.172, 0.031]]) {
      const [cx, cy] = P(0, y, 0), rx = r * k, ry = 0.012 * k;
      rrect(gg, cx - rx, cy - ry, rx * 2, ry * 2, ry * 0.7); gg.fillStyle = vgrad(gg, cy - ry, cy + ry, [[0, hex(RB, 18)], [1, hex(RB, -16)]]); gg.fill(); stroke(gg, RL, 2.5);
    }
    for (const s of [-1, 1]) {
      const [cx, cy] = P(s * 0.044, 0.172, 0.04), rx = 0.04 * k, ry = 0.026 * k;
      gg.save(); gg.translate(cx, cy); gg.rotate(-s * 0.25);
      gg.beginPath(); gg.ellipse(0, 0, rx, ry, 0, 0, TAU); gg.fillStyle = vgrad(gg, -ry, ry, [[0, hex(RB, 22)], [1, hex(RB, -14)]]); gg.fill(); stroke(gg, RL, 2.5);
      gg.beginPath(); gg.ellipse(-s * rx * 0.15, 0, rx * 0.55, ry * 0.42, 0, 0, TAU); gg.fillStyle = hex(RB, -36); gg.fill();
      shine(gg, -rx * 0.5, -ry * 0.55, rx * 0.3, -ry * 0.75, 3, 0.55);
      gg.restore();
    }
    const [kx, ky] = P(0, 0.165, 0.045); blob(gg, kx, ky, 0.02 * k, 0.019 * k, hex(RB, -10), RL, 2.5);
  });
}

export const COUNTRY_DINING_PAINTERS = {
  wood_white_dining_table: (g, S_, item) => woodTable(g, item?.colors ?? ['#d8a870', '#b8884e', '#f2eee4', '#d8cca8', '#f2ecda']),
  whitewash_oval_table: (g, S_, item) => ovalTable(g, item?.colors ?? ['#ede4d6', '#d8ccb8', '#c8bca8']),
  white_country_cupboard: (g, S_, item) => countryCupboard(g, item?.colors ?? ['#f2eee4', '#d8d2c4', '#d8a870', '#c9965e', '#b8885e']),
  white_windsor_chair: (g, S_, item) => windsorChair(g, item?.colors ?? ['#f6f2ea', '#dcd6ca']),
  wheat_bouquet: (g, S_, item) => wheatBouquet(g, item?.colors ?? ['#e2cc96', '#c4aa74', '#6e8a5e']),
};
