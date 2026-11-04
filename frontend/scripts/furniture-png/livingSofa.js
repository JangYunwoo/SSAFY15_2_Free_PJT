// 논현 가구 그림 5차 [크림 거실 · 소파] 6종: 베이지 패브릭 소파 2인 · 1인 · 화이트 커피테이블 · 화이트 서랍 협탁 · 화이트 천 TV 받침 · 화이트 평면 TV
//  정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 + 오른쪽 옆면) · 3D 모형과 같은 치수(m) · 조각 묶음마다 바깥 윤곽 (outlined)
import { S, TAU, BASE_Y, hex, rgba, mix, poly, vgrad, hgrad, OUTLINE, shine, ellipse } from './kit.js';
import { flatTvPng } from './softLounge.js';

// ---------- 투영 · 면 도구 (livingRoom.js 와 같은 방식) ----------
// 투영: 뒤(-z)로 갈수록 위 · 오른쪽 (zf 의 바닥이 BASE_Y) · k = 1m 의 픽셀
function view(k, D, { wx = 0, ox = 0.2, oy = 0.46, zf = D / 2 } = {}) {
  const cx = S / 2 - k * (D * ox / 2 + wx);
  return (x, y, z) => [cx + k * (x + (zf - z) * ox), BASE_Y - k * (y + (zf - z) * oy)];
}
// 면 색: 앞 (위 밝음 → 아래 그늘) · 윗면 (가장 밝음) · 옆 (어두움)
const tone = (c, line, d = 1) => { const h = (v) => hex(c, Math.round(v * d)); return { front: [h(14), h(-12)], top: [h(34), h(18)], side: [h(-20), h(-36)], line }; };
// 흰 가구 공통 면 색 (몸 · 음영 두 색으로) · 차가운 회색 윤곽
const wtone = (body, shade, line) => ({ front: [hex(body, 4), mix(body, shade, 0.55)], top: [hex(body, 8), body], side: [shade, hex(shade, -16)], line });
const coolOL = (shade) => mix(OUTLINE(shade), '#2e3440', 0.3);
const woodLine = (wood) => mix(hex(wood, -110), '#3a2a18', 0.4);
const fillOf = (g, f, y0, y1) => (Array.isArray(f) ? vgrad(g, y0, y1, [[0, f[0]], [1, f[1]]]) : f);
function facePath(g, pts, fill, line, lw = 2.5) {
  poly(g, pts);
  const ys = pts.map((p) => p[1]);
  g.fillStyle = fillOf(g, fill, Math.min(...ys), Math.max(...ys)); g.fill();
  if (line) { g.lineJoin = 'round'; g.strokeStyle = line; g.lineWidth = lw; g.stroke(); }
}
// 상자 하나 (x0..x1 · y0..y1 · z0..z1): 오른쪽 옆면 → 윗면 → 앞면
function cube(g, P, [x0, x1], [y0, y1], [z0, z1], c, { side = true, top = true, front = true, lw } = {}) {
  if (side) facePath(g, [P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)], c.side, c.line, lw);
  if (top) facePath(g, [P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)], c.top, c.line, lw);
  if (front) facePath(g, [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], c.front, c.line, lw);
}
const frontRect = (P, x0, x1, y0, y1, z) => [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)];
const topRect = (P, x0, x1, y, z0, z1) => [P(x0, y, z1), P(x1, y, z1), P(x1, y, z0), P(x0, y, z0)];
// 바깥 테두리: 따로 그린 그림을 둘레로 번지게 찍어 짙은 선 → 위에 원본
function outlined(g, color, w, draw) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const art = mk(), ring = mk(), r = ring.getContext('2d');
  draw(art.getContext('2d'));
  for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; r.drawImage(art, Math.cos(a) * w, Math.sin(a) * w); }
  r.globalCompositeOperation = 'source-in'; r.fillStyle = color; r.fillRect(0, 0, S, S);
  g.drawImage(ring, 0, 0); g.drawImage(art, 0, 0);
}
// 가로 원 (투영하면 기운 타원) · 볼록 껍질 · 원기둥
const ring = (P, x, y, z, rx, rz, n = 40) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; return P(x + Math.cos(a) * rx, y, z + Math.sin(a) * rz); });
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function cyl(g, P, x, z, y0, y1, rb, rt, c, { top = true, lw = 2.5 } = {}) {
  const B = ring(P, x, y0, z, rb, rb), T = ring(P, x, y1, z, rt, rt), H = hull([...B, ...T]);
  const xs = H.map((p) => p[0]), a = Math.min(...xs), b = Math.max(...xs);
  poly(g, H); g.fillStyle = hgrad(g, a, b, [[0, c.front[0]], [0.35, c.front[0]], [1, c.side[1]]]); g.fill();
  if (c.line) { g.lineJoin = 'round'; g.strokeStyle = c.line; g.lineWidth = lw; g.stroke(); }
  if (top) facePath(g, T, c.top, c.line, lw);
}
// 비스듬한 둥근 막대 (화면 점 A → B · 굵기 wa → wb · 끝 둥글게)
function stick(g, A, B, wa, wb, c) {
  const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
  const pts = [[A[0] + nx * wa, A[1] + ny * wa], [B[0] + nx * wb, B[1] + ny * wb], [B[0] - nx * wb, B[1] - ny * wb], [A[0] - nx * wa, A[1] - ny * wa]];
  const xs = pts.map((p) => p[0]);
  g.beginPath(); g.moveTo(...pts[0]); g.lineTo(...pts[1]); g.arc(B[0], B[1], wb, Math.atan2(ny, nx), Math.atan2(-ny, -nx), dx * ny - dy * nx > 0); g.lineTo(...pts[3]); g.closePath();
  g.fillStyle = hgrad(g, Math.min(...xs), Math.max(...xs), [[0, c.front[0]], [0.4, c.front[0]], [1, c.side[1]]]); g.fill();
  g.lineJoin = 'round'; g.strokeStyle = c.line; g.lineWidth = 2.5; g.stroke();
}
// 둥근 모서리 다각형
function rpoly(g, pts, r) {
  const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  g.beginPath(); const m0 = mid(pts[n - 1], pts[0]); g.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; g.arcTo(p[0], p[1], ...mid(p, q), r); }
  g.closePath();
}
function line(g, col, w, path) { g.save(); g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); path(); g.stroke(); g.restore(); }
// 통통한 천 덩어리: 둥근 바깥 윤곽 안에 윗면 · 오른쪽 옆면 · 앞면 · 둥근 모서리 빛 띠
function puffBox(g, P, [x0, x1], [y0, y1], [z0, z1], hide, shade, r = 30) {
  const sil = [P(x0, y0, z1), P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1)];
  const top = topRect(P, x0, x1, y1, z0, z1), side = [P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)], front = frontRect(P, x0, x1, y0, y1, z1);
  g.save(); rpoly(g, sil, r); g.fillStyle = hide; g.fill(); g.clip();
  const ys = (pts) => pts.map((p) => p[1]), xs = (pts) => pts.map((p) => p[0]);
  poly(g, side); g.fillStyle = hgrad(g, Math.min(...xs(side)), Math.max(...xs(side)), [[0, hex(shade, 4)], [1, hex(shade, -14)]]); g.fill();
  poly(g, top); g.fillStyle = vgrad(g, Math.min(...ys(top)), Math.max(...ys(top)), [[0, hex(shade, 8)], [0.4, hide], [1, hex(hide, 6)]]); g.fill();
  poly(g, front); g.fillStyle = vgrad(g, Math.min(...ys(front)), Math.max(...ys(front)), [[0, hex(hide, 5)], [0.5, mix(hide, shade, 0.35)], [1, hex(shade, -12)]]); g.fill();
  const [a, b, c] = [P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0)];
  line(g, rgba('#ffffff', 0.28), 14, () => { g.moveTo(a[0] + 18, a[1] + 2); g.lineTo(b[0] - 12, b[1] + 2); g.lineTo(c[0] - 9, c[1] + 9); });
  line(g, rgba('#ffffff', 0.55), 4, () => { g.moveTo(a[0] + 24, a[1] + 1); g.lineTo(b[0] - 26, b[1] + 1); });
  line(g, rgba(hex(shade, -30), 0.22), 9, () => { const d = P(x1, y0, z1); g.moveTo(b[0] - 3, b[1] + 10); g.lineTo(d[0] - 3, d[1] - 6); });
  g.restore();
}

// ---------- ①② 베이지 패브릭 소파 (2인 · 1인 같은 디자인 · 3D 와 같은 치수) ----------
const SEAT = 0.4, LEG = 0.09, BASE = 0.27, ARM = 0.15, ARM_H = 0.6, BACK_H = 0.72, Z0 = -0.48, Z1 = 0.46;
function fabricSofa(g, item, n) {
  const [fabric, shade, button, leg] = item.colors;
  const HW = n === 2 ? 0.98 : 0.48, xi = -HW + ARM, cw = (2 * HW - 2 * ARM) / n;
  const k = n === 2 ? 410 : 640, P = view(k, Z1 - Z0, { ox: 0.18, oy: 0.36, zf: Z1 }), br = 0.024 * k; // br: 단추 반지름
  const OL = mix(OUTLINE(shade), '#5a4a48', 0.25), seam = rgba(hex(shade, -34), 0.6);
  // 다리 (뒤 → 앞): 아래로 가늘어지는 원목
  const L = tone(leg, woodLine(leg));
  outlined(g, OUTLINE(leg), 5, (gg) => {
    for (const z of [Z0 + 0.08, Z1 - 0.09]) for (const x of [-HW + 0.09, HW - 0.09]) cyl(gg, P, x, z, 0, LEG + 0.01, 0.024, 0.034, L, { top: false });
  });
  // 등받이 틀 · 왼쪽 팔걸이 (뒤에 깔림)
  outlined(g, OL, 6, (gg) => puffBox(gg, P, [-HW, HW], [LEG, BACK_H], [Z0, Z0 + 0.17], fabric, shade, 30));
  outlined(g, OL, 6, (gg) => {
    puffBox(gg, P, [-HW, -HW + ARM], [LEG, ARM_H], [Z0, Z1], fabric, shade, 26);
  });
  // 등받이 쿠션 n: 단추 누빔 한 줄 (단추로 모인 주름)
  for (let i = 0; i < n; i++) {
    const x0 = xi + cw * i, x1 = x0 + cw, zc = Z0 + 0.27;
    outlined(g, OL, 5, (gg) => {
      puffBox(gg, P, [x0 + 0.006, x1 - 0.006], [SEAT - 0.04, SEAT + 0.41], [Z0 + 0.13, zc], fabric, shade, 34);
      const nb = n === 2 ? 3 : 2, step = (cw - 0.12) / nb;
      for (let j = 0; j < nb; j++) {
        const [bx, by] = P(x0 + 0.06 + step * (j + 0.5), SEAT + 0.24, zc);
        // 단추 둘레 주름 4 가닥 · 단추
        gg.strokeStyle = rgba(hex(shade, -30), 0.55); gg.lineWidth = 3.5; gg.lineCap = 'round';
        for (const a of [0.6, 2.5, 3.8, 5.6]) { gg.beginPath(); gg.moveTo(bx + Math.cos(a) * br, by + Math.sin(a) * br * 0.75); gg.quadraticCurveTo(bx + Math.cos(a + 0.3) * br * 2.2, by + Math.sin(a + 0.3) * br * 1.6, bx + Math.cos(a) * br * 3.4, by + Math.sin(a) * br * 2.3); gg.stroke(); }
        ellipse(gg, bx, by + br * 0.2, br * 1.35, br * 1.05, rgba(hex(shade, -36), 0.45)); ellipse(gg, bx, by, br, br * 0.8, button); ellipse(gg, bx - br * 0.25, by - br * 0.25, br * 0.4, br * 0.28, rgba('#ffffff', 0.6));
      }
    });
  }
  // 받침 (쿠션 아래 앞 띠)
  outlined(g, OL, 6, (gg) => {
    puffBox(gg, P, [-HW + 0.02, HW - 0.02], [LEG, BASE + 0.02], [Z0, Z1 - 0.01], fabric, shade, 16);
    line(gg, seam, 3, () => { gg.moveTo(...P(xi + 0.02, BASE - 0.02, Z1 - 0.01)); gg.lineTo(...P(HW - ARM - 0.02, BASE - 0.02, Z1 - 0.01)); });
  });
  // 앉는 쿠션 n (윗면 0.40) · 앞면 솔기
  for (let i = 0; i < n; i++) {
    const x0 = xi + cw * i, x1 = x0 + cw;
    outlined(g, OL, 5, (gg) => {
      puffBox(gg, P, [x0 + 0.004, x1 - 0.004], [BASE, SEAT], [Z0 + 0.2, Z1], fabric, shade, 26);
      line(gg, seam, 3, () => { gg.moveTo(...P(x0 + 0.07, SEAT - 0.065, Z1)); gg.lineTo(...P(x1 - 0.07, SEAT - 0.065, Z1)); });
    });
  }
  // 오른쪽 팔걸이 (앞에 덮임) · 앞면 솔기
  outlined(g, OL, 6, (gg) => {
    puffBox(gg, P, [HW - ARM, HW], [LEG, ARM_H], [Z0, Z1], fabric, shade, 26);
  });
  for (const s of [-1, 1]) {
    const ax = s * (HW - ARM / 2);
    line(g, seam, 3, () => { g.moveTo(...P(ax - ARM / 2 + 0.035, ARM_H - 0.06, Z1)); g.lineTo(...P(ax + ARM / 2 - 0.035, ARM_H - 0.06, Z1)); });
  }
}

// ---------- ③ 화이트 커피테이블 ----------
function whiteCoffeeTable(g, item) {
  const [top, shade, legC] = item.colors, OL = coolOL(shade);
  const k = 440, P = view(k, 0.84, { oy: 0.42 });
  const T = wtone(top, shade, null), Lg = { front: [hex(legC, 14), legC], side: [hex(legC, -20), hex(legC, -38)], line: OL };
  const legs = (zs) => outlined(g, OL, 4, (gg) => {
    for (const s of [-1, 1]) for (const z of zs) {
      stick(gg, P(s * 0.7, 0.35, z * 0.12), P(s * 0.84, 0.012, z * 0.36), 0.017 * k, 0.013 * k, Lg);
      if (z > 0) stick(gg, P(s * 0.783, 0.15, -0.26), P(s * 0.783, 0.15, 0.26), 0.011 * k, 0.011 * k, Lg);
    }
  });
  // 뒤 다리 → 앞 다리 · 가로대 → 상판 (밑 그늘 판 · 앞 · 옆 · 윗면)
  legs([-1]); legs([1]);
  outlined(g, OL, 6, (gg) => {
    cube(gg, P, [-0.86, 0.86], [0.343, 0.36], [-0.38, 0.38], wtone(shade, hex(shade, -20), null), { top: false });
    cube(gg, P, [-0.9, 0.9], [0.36, 0.4], [-0.42, 0.42], T);
    line(gg, rgba(hex(shade, -30), 0.5), 2.5, () => { gg.moveTo(...P(-0.9, 0.4, 0.42)); gg.lineTo(...P(0.9, 0.4, 0.42)); gg.lineTo(...P(0.9, 0.4, -0.42)); });
    shine(gg, ...P(-0.84, 0.4, 0.36), ...P(0.3, 0.4, 0.36), 5, 0.6);
    shine(gg, ...P(-0.6, 0.4, 0.2), ...P(-0.2, 0.4, -0.3), 10, 0.35);
  });
}

// ---------- ④ 화이트 서랍 협탁 ----------
function whiteDrawerNightstand(g, item) {
  const [body, shade, knob] = item.colors, OL = coolOL(shade), ZF = 0.29;
  const k = 980, P = view(k, 0.64, { ox: 0.16, oy: 0.3, zf: 0.29 });
  const B = wtone(body, shade, null), Sh = wtone(shade, hex(shade, -24), null), ln = rgba(hex(shade, -40), 0.6);
  outlined(g, OL, 6, (gg) => {
    // 짧은 앞 다리 (뒤 다리는 몸에 가려 생략) · 몸 · 상판 (윗면 0.60)
    for (const x of [-0.27, 0.27]) cube(gg, P, [x - 0.03, x + 0.03], [0, 0.07], [0.21, 0.27], Sh);
    cube(gg, P, [-0.32, 0.32], [0.06, 0.57], [-0.29, ZF], B, { top: false });
    cube(gg, P, [-0.35, 0.35], [0.555, 0.6], [-0.32, 0.32], B);
    line(gg, rgba(hex(shade, -30), 0.5), 2.5, () => { gg.moveTo(...P(-0.35, 0.6, 0.32)); gg.lineTo(...P(0.35, 0.6, 0.32)); gg.lineTo(...P(0.35, 0.6, -0.32)); });
    shine(gg, ...P(-0.3, 0.6, 0.27), ...P(0.15, 0.6, 0.27), 5, 0.6);
    // 서랍 · 아래 문판: 홈 그늘 → 도톰한 앞판 (아래 그늘 띠)
    for (const [y0, y1] of [[0.37, 0.52], [0.105, 0.325]]) {
      facePath(gg, frontRect(P, -0.28, 0.28, y0 - 0.01, y1 + 0.01, ZF), Sh.front, null);
      facePath(gg, frontRect(P, -0.27, 0.27, y0, y1, ZF + 0.012), B.front, ln, 2.5);
      shine(gg, ...P(-0.25, y1 - 0.012, ZF + 0.012), ...P(0.1, y1 - 0.012, ZF + 0.012), 3, 0.7);
    }
    // 놋쇠 손잡이
    const [kx, ky] = P(0, 0.445, ZF + 0.05);
    ellipse(gg, kx + 3, ky + 6, 24, 21, rgba(hex(shade, -60), 0.35));
    gg.beginPath(); gg.arc(kx, ky, 21, 0, TAU);
    const kg = gg.createRadialGradient(kx - 7, ky - 8, 2, kx, ky, 22); kg.addColorStop(0, hex(knob, 50)); kg.addColorStop(0.5, knob); kg.addColorStop(1, hex(knob, -40));
    gg.fillStyle = kg; gg.fill(); gg.strokeStyle = mix(OUTLINE(knob), '#3a2a18', 0.2); gg.lineWidth = 3; gg.stroke();
    ellipse(gg, kx - 7, ky - 7, 6, 4, rgba('#ffffff', 0.7));
  });
}

// ---------- ⑧ 화이트 천 TV 받침 ----------
// 늘어진 천 한 면: at(t) = 위 가장자리 (x, z, 바깥 nx, nz) · 아래로 갈수록 물결 (마루가 바깥 · 아래로) · 주름 그늘 띠
function skirt(g, P, at, folds, ph0, yTop, yHem, cloth, shade) {
  const M = folds * 12, T = [], Bm = [], W = [];
  for (let i = 0; i <= M; i++) {
    const t = i / M, { x, z, nx, nz } = at(t), ph = ph0 + t * folds * TAU, w = 0.5 + 0.5 * Math.cos(ph), off = 0.012 + 0.034 * w;
    T.push(P(x, yTop, z)); Bm.push(P(x + nx * off, yHem - 0.022 * w, z + nz * off)); W.push([w, Math.sin(ph)]);
  }
  const shape = () => { g.beginPath(); T.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); for (let i = M; i >= 0; i--) g.lineTo(...Bm[i]); g.closePath(); };
  const ys = [...T, ...Bm].map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
  shape(); g.fillStyle = vgrad(g, y0, y1, [[0, hex(cloth, 2)], [0.6, cloth], [1, mix(cloth, shade, 0.5)]]); g.fill();
  g.save(); shape(); g.clip();
  // 주름: 골(마루 사이)은 그늘 · 빛 받는 비탈은 밝게 · 위로 갈수록 옅어짐
  for (let i = 0; i < M; i++) {
    const [w, sl] = W[i], dark = (1 - w) * 0.5, lit = Math.max(0, -sl) * 0.35;
    const q = [T[i], T[i + 1], Bm[i + 1], Bm[i]];
    g.beginPath(); q.forEach((p, j) => (j ? g.lineTo(...p) : g.moveTo(...p))); g.closePath();
    const col = dark > lit ? hex(shade, -22) : '#ffffff', a = Math.max(dark, lit);
    g.fillStyle = vgrad(g, T[i][1], Bm[i][1], [[0, rgba(col, 0)], [0.35, rgba(col, a * 0.35)], [1, rgba(col, a)]]); g.fill();
  }
  g.restore();
  // 아래 끝 말린 단 (그늘 선)
  line(g, rgba(hex(shade, -30), 0.55), 3, () => { Bm.forEach((p, i) => (i ? g.lineTo(p[0], p[1] - 5) : g.moveTo(p[0], p[1] - 5))); });
}
function whiteClothTvStand(g, item) {
  const [cloth, shade, legC] = item.colors, OL = coolOL(shade);
  const k = 430, P = view(k, 0.66, { oy: 0.46, zf: 0.33 });
  const A = 0.91, Bz = 0.43, Lt = tone(legC, OUTLINE(legC));
  // 짙은 짧은 다리 (뒤 → 앞)
  outlined(g, OUTLINE(legC), 5, (gg) => {
    for (const z of [-0.33, 0.33]) for (const x of [-0.82, 0.82]) cyl(gg, P, x, z, 0, 0.17, 0.026, 0.032, Lt, { top: false });
  });
  // 천: 오른쪽 옆 (앞→뒤) → 앞 (왼→오) → 윗면
  outlined(g, OL, 6, (gg) => {
    skirt(gg, P, (t) => ({ x: A, z: Bz - 2 * Bz * t, nx: 1, nz: 0 }), 5, 0, 0.44, 0.17, cloth, shade);
    skirt(gg, P, (t) => ({ x: -A + 2 * A * t, z: Bz, nx: 0, nz: 1 }), 11, Math.PI, 0.44, 0.17, cloth, shade);
    const tp = topRect(P, -0.92, 0.92, 0.45, -0.44, 0.44);
    rpoly(gg, tp, 14); gg.fillStyle = vgrad(gg, tp[2][1], tp[0][1], [[0, mix(cloth, shade, 0.25)], [1, hex(cloth, 4)]]); gg.fill();
    // 윗면 앞 가장자리 말이 (천 접힘) · 빛
    line(gg, rgba(hex(shade, -24), 0.55), 3.5, () => { gg.moveTo(...P(-0.9, 0.445, 0.44)); gg.lineTo(...P(0.9, 0.445, 0.44)); gg.lineTo(...P(0.92, 0.445, -0.42)); });
    shine(gg, ...P(-0.84, 0.45, 0.36), ...P(0.2, 0.45, 0.36), 6, 0.55);
    shine(gg, ...P(-0.55, 0.45, 0.2), ...P(-0.15, 0.45, -0.3), 12, 0.3);
  });
}

export const LIVING_SOFA_PAINTERS = {
  // ① 베이지 패브릭 2인 소파 · ② 1인 소파 (같은 디자인)
  beige_fabric_sofa_2: (g, S_, item) => fabricSofa(g, item, 2),
  beige_fabric_sofa_1: (g, S_, item) => fabricSofa(g, item, 1),
  // ③ 화이트 커피테이블: 얇은 흰 상판 · 앞뒤로 벌어진 가는 다리
  white_coffee_table: (g, S_, item) => whiteCoffeeTable(g, item),
  // ④ 화이트 서랍 협탁: 흰 네모 몸 · 서랍 + 놋쇠 손잡이 · 짧은 다리
  white_drawer_nightstand: (g, S_, item) => whiteDrawerNightstand(g, item),
  // ⑧ 화이트 천 TV 받침: 흰 천이 덮은 낮은 받침 · 물결치며 늘어진 천 · 짙은 다리
  white_cloth_tv_stand: (g, S_, item) => whiteClothTvStand(g, item),
  // ⑦ 화이트 평면 TV: ㉛ 평면 TV 와 같은 그림 · 흰 테 · 차가운 회색 윤곽
  white_flat_tv: (g, S_, item) => flatTvPng(g, item, { OL: coolOL('#dcd6ca'), white: true }),
};
