// 논현 가구 그림 3차 [거실 · 큰 가구] 8종: 크림 라운드 L자 소파 · 원목 롱 콘솔 · 원목 원형 사이드 테이블 · 원목 루버 파티션
//  큰 잎 화분 · 화이트 도자기 랜턴 · 담요 라탄 바구니 · 해바라기 방석
//  정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 + 오른쪽 옆면) · 3D 모형과 같은 치수(m) · 조각 묶음마다 바깥 윤곽 (outlined)
import { S, TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse, glow } from './kit.js';
import { drawRattanBasket } from './plants.js';

const CX = 512;

// ---------- 투영 · 면 도구 (woodLounge.js 와 같은 방식) ----------
// 투영: 뒤(-z)로 갈수록 위 · 오른쪽 (앞 아래 모서리가 BASE_Y) · k = 1m 의 픽셀 · wx = 가로 가운데 맞춤 (m)
function view(k, D, { wx = 0, y0 = 0, ox = 0.2, oy = 0.46, zf = D / 2 } = {}) {
  const cx = S / 2 - k * (D * ox / 2 + wx);
  return (x, y, z) => [cx + k * (x + (zf - z) * ox), BASE_Y - k * (y - y0 + (zf - z) * oy)];
}
// 면 색: 앞 (위 밝음 → 아래 그늘) · 윗면 (가장 밝음) · 옆 (어두움)
const tone = (c, line, d = 1) => { const h = (v) => hex(c, Math.round(v * d)); return { front: [h(14), h(-12)], top: [h(34), h(18)], side: [h(-20), h(-36)], line }; };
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
// 나뭇결: 면 안에 옅은 세로 · 가로 결
function grain(g, pts, color, n, seed, vertical = true) {
  g.save(); poly(g, pts); g.clip();
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  g.strokeStyle = color; g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n + Math.sin(seed + i * 2.3) * 0.02;
    g.lineWidth = 1.5 + ((seed * 7 + i * 3) % 3);
    g.beginPath();
    if (vertical) { const x = x0 + (x1 - x0) * t; g.moveTo(x, y0); g.bezierCurveTo(x + 6, y0 + (y1 - y0) * 0.3, x - 6, y0 + (y1 - y0) * 0.7, x + 2, y1); }
    else { const y = y0 + (y1 - y0) * t; g.moveTo(x0, y); g.bezierCurveTo(x0 + (x1 - x0) * 0.3, y + 4, x0 + (x1 - x0) * 0.7, y - 4, x1, y + 1); }
    g.stroke();
  }
  g.restore();
}
// 가로 원 (투영하면 기운 타원) · 볼록 껍질 · 원기둥
const ring = (P, x, y, z, rx, rz, n = 48) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; return P(x + Math.cos(a) * rx, y, z + Math.sin(a) * rz); });
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function cyl(g, P, x, z, y0, y1, rb, rt, c, { top = true, lw = 2.5, body } = {}) {
  const B = ring(P, x, y0, z, rb, rb), T = ring(P, x, y1, z, rt, rt), H = hull([...B, ...T]);
  const xs = H.map((p) => p[0]), a = Math.min(...xs), b = Math.max(...xs);
  poly(g, H); g.fillStyle = body || hgrad(g, a, b, [[0, c.front[0]], [0.35, c.front[0]], [1, c.side[1]]]); g.fill();
  if (c.line) { g.lineJoin = 'round'; g.strokeStyle = c.line; g.lineWidth = lw; g.stroke(); }
  if (top) facePath(g, T, c.top, c.line, lw);
  return T;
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

// ---------- ① 크림 라운드 L자 소파 ----------
// 통통한 덩어리: 둥근 바깥 윤곽 안에 윗면 · 오른쪽 옆면 · 앞면 · 둥근 모서리 빛 띠
function puffBox(g, P, [x0, x1], [y0, y1], [z0, z1], hide, shade, r = 34) {
  const sil = [P(x0, y0, z1), P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1)];
  const top = topRect(P, x0, x1, y1, z0, z1), side = [P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)], front = frontRect(P, x0, x1, y0, y1, z1);
  g.save(); rpoly(g, sil, r); g.fillStyle = hide; g.fill(); g.clip();
  const ys = (pts) => pts.map((p) => p[1]), xs = (pts) => pts.map((p) => p[0]);
  poly(g, side); g.fillStyle = hgrad(g, Math.min(...xs(side)), Math.max(...xs(side)), [[0, hex(shade, 2)], [1, hex(shade, -16)]]); g.fill();
  poly(g, top); g.fillStyle = vgrad(g, Math.min(...ys(top)), Math.max(...ys(top)), [[0, hex(shade, 6)], [0.35, hide], [1, hex(hide, 6)]]); g.fill();
  poly(g, front); g.fillStyle = vgrad(g, Math.min(...ys(front)), Math.max(...ys(front)), [[0, hex(hide, 4)], [0.45, mix(hide, shade, 0.4)], [1, hex(shade, -14)]]); g.fill();
  // 둥근 모서리: 앞 위 · 오른쪽 위 모서리에 빛 띠 · 옆 모서리 그늘
  const [a, b, c] = [P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0)];
  line(g, rgba('#ffffff', 0.3), 16, () => { g.moveTo(a[0] + 20, a[1] + 2); g.lineTo(b[0] - 14, b[1] + 2); g.lineTo(c[0] - 10, c[1] + 10); });
  line(g, rgba('#ffffff', 0.6), 5, () => { g.moveTo(a[0] + 26, a[1] + 1); g.lineTo(b[0] - 30, b[1] + 1); });
  line(g, rgba(hex(shade, -30), 0.25), 10, () => { const d = P(x1, y0, z1); g.moveTo(b[0] - 3, b[1] + 12); g.lineTo(d[0] - 3, d[1] - 6); });
  g.restore();
}
// 쿠션 (화면 가운데 x, y · 반지름 R · 가로 배율 sx (옆을 보는 쿠션은 좁게) · 기울기 rot)
function pillowPng(g, kind, c, x, y, R, sx = 1, rot = 0) {
  const o = mix(OUTLINE(c), '#6a3a3a', 0.15), dark = hex(c, -26);
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(sx, 1);
  const path = () => {
    g.beginPath();
    if (kind === 'round') g.ellipse(0, 0, R, R * 0.96, 0, 0, TAU);
    else if (kind === 'square') {
      // 네 변이 볼록한 통통한 네모
      const s = R * 0.92, b = R * 0.14;
      g.moveTo(-s, -s + 18); g.quadraticCurveTo(-s, -s, -s + 18, -s);
      g.quadraticCurveTo(0, -s - b, s - 18, -s); g.quadraticCurveTo(s, -s, s, -s + 18);
      g.quadraticCurveTo(s + b, 0, s, s - 18); g.quadraticCurveTo(s, s, s - 18, s);
      g.quadraticCurveTo(0, s + b, -s + 18, s); g.quadraticCurveTo(-s, s, -s, s - 18);
      g.quadraticCurveTo(-s - b, 0, -s, -s + 18); g.closePath();
    } else {
      for (let i = 0; i <= 80; i++) { const a = (i / 80) * TAU - Math.PI / 2, rr = R * (0.7 + 0.3 * Math.abs(Math.cos((a + Math.PI / 2) * 2.5))); const px = Math.cos(a) * rr, py = Math.sin(a) * rr; i ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.closePath();
    }
  };
  // 아래 두께 (그늘) → 앞면
  g.save(); g.translate(R * 0.04, R * 0.07); path(); g.fillStyle = dark; g.fill(); g.restore();
  path();
  const gr = g.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.1, 0, 0, R * 1.1);
  gr.addColorStop(0, hex(c, 26)); gr.addColorStop(0.55, c); gr.addColorStop(1, hex(c, -22)); g.fillStyle = gr; g.fill();
  g.lineJoin = 'round'; g.strokeStyle = o; g.lineWidth = 5 / Math.max(sx, 0.6); g.stroke();
  // 가운데 단추 (꽃 · 동그라미 · 네모 모두) · 단추로 모인 주름
  g.strokeStyle = rgba(dark, 0.5); g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 0; i < (kind === 'flower' ? 5 : 4); i++) {
    const a = (i / (kind === 'flower' ? 5 : 4)) * TAU + (kind === 'square' ? Math.PI / 4 : -Math.PI / 2);
    g.beginPath(); g.moveTo(Math.cos(a) * R * 0.12, Math.sin(a) * R * 0.12); g.quadraticCurveTo(Math.cos(a + 0.25) * R * 0.3, Math.sin(a + 0.25) * R * 0.3, Math.cos(a) * R * 0.45, Math.sin(a) * R * 0.45); g.stroke();
  }
  ellipse(g, 0, 0, R * 0.12, R * 0.11, dark); ellipse(g, -R * 0.03, -R * 0.03, R * 0.05, R * 0.04, rgba('#ffffff', 0.5));
  ellipse(g, -R * 0.4, -R * 0.45, R * 0.22, R * 0.1, rgba('#ffffff', 0.45), -0.5);
  g.restore();
}
function creamRoundLSofa(g, item) {
  const [hide, shade, quilt, pink, yellow, beige] = item.colors;
  const k = 258, P = view(k, 2, { ox: 0.18, oy: 0.42, zf: 1 });
  const SEAT = 0.4, TOP = 0.85, ZI = -0.74, XI = -1.24, Y0 = 0.07;
  const OL = mix(OUTLINE(shade), '#5a4a48', 0.25);
  // 받침 (짙은 그늘 띠)
  outlined(g, OL, 6, (gg) => {
    cube(gg, P, [-1.44, 1.44], [0, Y0 + 0.02], [-0.95, 0.02], tone(hex(shade, -24), null, 0.5), { top: false });
    cube(gg, P, [-1.44, -0.56], [0, Y0 + 0.02], [0, 0.93], tone(hex(shade, -24), null, 0.5), { top: false });
  });
  // 등받이 (뒤) · 왼쪽 등받이 (ㄴ 다리 옆)
  outlined(g, OL, 6, (gg) => {
    puffBox(gg, P, [-1.5, 1.5], [0.03, TOP], [-1, ZI], hide, shade, 40);
    for (const x of [-0.5, 0.38]) line(gg, rgba(hex(quilt, -20), 0.55), 3, () => { gg.moveTo(...P(x, TOP - 0.12, ZI)); gg.lineTo(...P(x, SEAT + 0.05, ZI)); });
  });
  outlined(g, OL, 6, (gg) => {
    puffBox(gg, P, [-1.5, XI], [0.03, TOP], [ZI - 0.02, 0.98], hide, shade, 40);
    line(gg, rgba(hex(quilt, -20), 0.55), 3, () => { gg.moveTo(...P(XI, TOP - 0.12, 0.06)); gg.lineTo(...P(XI, SEAT + 0.05, 0.06)); });
  });
  // 앉는 쿠션 4 판: 단추 누빔 (윗면 3×3 칸 · 꼭짓점 단추)
  const seat = (x0, x1, z0, z1) => outlined(g, OL, 5, (gg) => {
    puffBox(gg, P, [x0, x1], [Y0, SEAT], [z0, z1], hide, shade, 30);
    const xs = [1, 2].map((i) => x0 + (x1 - x0) * i / 3), zs = [1, 2].map((i) => z0 + (z1 - z0) * i / 3);
    for (const x of xs) line(gg, rgba(hex(quilt, -18), 0.6), 3, () => { gg.moveTo(...P(x, SEAT, z1 - 0.07)); gg.lineTo(...P(x, SEAT, z0 + 0.07)); });
    for (const z of zs) line(gg, rgba(hex(quilt, -18), 0.6), 3, () => { gg.moveTo(...P(x0 + 0.07, SEAT, z)); gg.lineTo(...P(x1 - 0.07, SEAT, z)); });
    for (const x of xs) for (const z of zs) {
      const [bx, by] = P(x, SEAT, z);
      ellipse(gg, bx, by + 1, 10, 6, rgba(hex(quilt, -30), 0.5)); ellipse(gg, bx, by, 6.5, 4.2, hex(quilt, -22)); ellipse(gg, bx - 1.5, by - 1.5, 2.5, 1.5, rgba('#ffffff', 0.6));
    }
    line(gg, rgba(hex(quilt, -16), 0.55), 3, () => { gg.moveTo(...P(x0 + 0.09, SEAT - 0.07, z1)); gg.lineTo(...P(x1 - 0.09, SEAT - 0.07, z1)); });
  });
  seat(XI, -0.5, ZI, 0.06); seat(-0.5, 0.38, ZI, 0.06); seat(0.38, 1.26, ZI, 0.06);
  seat(XI, -0.5, 0.06, 0.97);
  // 쿠션: 뒤 줄 (등받이에 기댐) · 왼쪽 등받이 앞 (옆을 봐서 좁게)
  const at = (x, y, z) => P(x, y, z), R = 0.17 * k, zb = ZI + 0.08, xl = XI + 0.08;
  pillowPng(g, 'square', beige, ...at(-0.64, SEAT + 0.18, zb), R * 1.0, 1, -0.12);
  pillowPng(g, 'flower', pink, ...at(-0.38, SEAT + 0.18, zb + 0.06), R * 1.15, 1, 0.08);
  pillowPng(g, 'round', yellow, ...at(0.4, SEAT + 0.19, zb), R * 1.2, 1, 0);
  pillowPng(g, 'round', pink, ...at(0.6, SEAT + 0.16, zb + 0.07), R * 1.05, 1, 0);
  pillowPng(g, 'round', pink, ...at(xl, SEAT + 0.18, 0.13), R * 1.1, 0.72, 0.05);
  pillowPng(g, 'square', pink, ...at(xl, SEAT + 0.15, 0.84), R * 0.95, 0.7, 0.12);
  pillowPng(g, 'square', beige, ...at(1.12, SEAT + 0.15, zb + 0.02), R * 0.92, 0.8, 0.35);
  // 오른쪽 낮은 둥근 팔걸이 (쿠션보다 앞)
  outlined(g, OL, 6, (gg) => puffBox(gg, P, [1.26, 1.5], [0.03, 0.62], [ZI, 0.07], hide, shade, 36));
}

// ---------- ② 원목 롱 콘솔 ----------
function woodLongConsole(g, item) {
  const [wood, shade, hi] = item.colors;
  const k = 278, P = view(k, 0.6), ln = woodLine(wood), W = tone(wood, ln), Sh = tone(shade, ln), Hi = tone(hi, ln, 0.7), ZF = 0.27;
  outlined(g, OUTLINE(wood), 6, (gg) => {
    cube(gg, P, [-1.39, 1.39], [0, 0.07], [-0.24, 0.22], Sh, { top: false });
    cube(gg, P, [-1.43, 1.43], [0.07, 0.67], [-ZF, ZF], W, { top: false });
    grain(gg, frontRect(P, -1.43, 1.43, 0.07, 0.67, ZF), rgba(shade, 0.35), 18, 4, true);
    // 문 · 서랍 앞판 (밝은 판 · 홈 · 손잡이)
    const knob = (x, y) => { const [a, b] = P(x, y, ZF + 0.02); ellipse(gg, a + 2, b + 3, 15, 15, rgba('#3a2a18', 0.25)); gg.beginPath(); gg.arc(a, b, 13, 0, TAU); gg.fillStyle = hgrad(gg, a - 13, a + 13, [[0, hex(shade, 10)], [1, hex(shade, -30)]]); gg.fill(); gg.strokeStyle = ln; gg.lineWidth = 2.5; gg.stroke(); ellipse(gg, a - 4, b - 4, 4, 3, rgba('#ffffff', 0.55)); };
    for (const [i, cx] of [-0.95, 0, 0.95].entries()) {
      const x0 = cx - 0.44, x1 = cx + 0.44;
      if (i !== 1) {
        const d = frontRect(P, x0, x1, 0.11, 0.63, ZF + 0.008); facePath(gg, d, Hi.front, ln, 3);
        for (let j = 1; j < 6; j++) { const x = x0 + (0.88 * j) / 6; line(gg, rgba(hex(shade, -30), 0.6), 3.5, () => { gg.moveTo(...P(x, 0.6, ZF + 0.008)); gg.lineTo(...P(x, 0.14, ZF + 0.008)); }); line(gg, rgba('#ffffff', 0.35), 2, () => { gg.moveTo(...P(x + 0.012, 0.6, ZF + 0.008)); gg.lineTo(...P(x + 0.012, 0.14, ZF + 0.008)); }); }
        knob(cx + (i ? -1 : 1) * 0.36, 0.5);
      } else {
        for (const y of [0.5, 0.24]) { facePath(gg, frontRect(P, x0, x1, y - 0.12, y + 0.12, ZF + 0.008), Hi.front, ln, 3); shine(gg, ...P(x0 + 0.05, y + 0.1, ZF + 0.01), ...P(x1 - 0.2, y + 0.1, ZF + 0.01), 3, 0.35); knob(cx, y); }
      }
    }
    for (const x of [-0.475, 0.475]) line(gg, rgba(ln, 0.5), 4, () => { gg.moveTo(...P(x, 0.65, ZF + 0.01)); gg.lineTo(...P(x, 0.09, ZF + 0.01)); });
    // 상판 (윗면 0.72): 앞 · 옆 · 윗면 결 · 앞 모서리 빛
    cube(gg, P, [-1.47, 1.47], [0.67, 0.72], [-0.3, 0.3], W);
    grain(gg, topRect(P, -1.47, 1.47, 0.72, -0.3, 0.3), rgba(shade, 0.5), 6, 2, false);
    shine(gg, ...P(-1.42, 0.72, 0.28), ...P(1.0, 0.72, 0.28), 4, 0.4);
    shine(gg, ...P(-1.42, 0.705, 0.3), ...P(1.3, 0.705, 0.3), 3, 0.3);
  });
}

// ---------- ⑨ 원목 원형 사이드 테이블 ----------
function woodRoundSideTable(g, item) {
  const [wood, shade] = item.colors;
  const k = 1000, P = view(k, 0.58), ln = woodLine(wood), W = tone(wood, ln), Sh = tone(shade, ln);
  const A = (i) => i / 3 * TAU + Math.PI / 2, at = (i, r, y) => P(Math.cos(A(i)) * r, y, Math.sin(A(i)) * r);
  outlined(g, OUTLINE(wood), 6, (gg) => {
    const leg = (i) => stick(gg, at(i, 0.16, 0.52), at(i, 0.29, 0.005), 0.03 * k, 0.025 * k, W);
    const rail = (i, j) => stick(gg, at(i, 0.225, 0.26), at(j, 0.225, 0.26), 0.016 * k, 0.016 * k, Sh);
    leg(1); leg(2); rail(1, 2); rail(0, 1); rail(2, 0); leg(0);
    cyl(gg, P, 0, 0, 0.49, 0.52, 0.2, 0.2, Sh, { top: false });
    const T = cyl(gg, P, 0, 0, 0.51, 0.55, 0.32, 0.33, W);
    grain(gg, T, rgba(shade, 0.45), 6, 3, false);
    for (const r of [0.12, 0.22]) { poly(gg, ring(P, 0, 0.55, 0, r, r)); gg.strokeStyle = rgba(shade, 0.6); gg.lineWidth = 3; gg.stroke(); }
    gg.save(); poly(gg, ring(P, 0, 0.55, 0, 0.3, 0.3)); gg.strokeStyle = rgba('#ffffff', 0.4); gg.lineWidth = 6; gg.setLineDash([260, 3000]); gg.lineDashOffset = -100; gg.stroke(); gg.restore();
  });
}

// ---------- ⑭ 원목 루버 파티션 ----------
function woodLouverPartition(g, item) {
  const [wood, shade] = item.colors;
  const k = 468, P = view(k, 0.36), ln = woodLine(wood), W = tone(wood, ln), Sh = tone(shade, ln), X = 0.44, Y1 = 1.66;
  outlined(g, OUTLINE(wood), 6, (gg) => {
    cube(gg, P, [-X - 0.035, -X + 0.035], [0, 0.05], [-0.18, 0.18], Sh);
    cube(gg, P, [-X - 0.025, -X + 0.025], [0.03, Y1 - 0.03], [-0.03, 0.03], W, { side: false });
    // 뒤 판 (살 사이 그늘) · 세로 살 (왼쪽부터: 오른쪽 옆면이 다음 살 뒤에 보임)
    facePath(gg, frontRect(P, -X + 0.02, X - 0.02, 0.14, Y1 - 0.05, -0.012), [hex(shade, -18), hex(shade, -34)], ln, 2);
    const N = 11, pitch = (2 * X - 0.1) / (N - 1);
    for (let i = 0; i < N; i++) {
      const x = -X + 0.05 + i * pitch;
      cube(gg, P, [x - 0.0225, x + 0.0225], [0.14, Y1 - 0.05], [-0.0175, 0.0175], W, { top: false, lw: 2 });
      grain(gg, frontRect(P, x - 0.0225, x + 0.0225, 0.14, Y1 - 0.05, 0.0175), rgba(shade, 0.4), 1, i, true);
      shine(gg, ...P(x - 0.01, Y1 - 0.1, 0.0175), ...P(x - 0.01, 0.6 + rnd(i) * 0.4, 0.0175), 3, 0.3);
    }
    cube(gg, P, [-X, X], [0.08, 0.14], [-0.03, 0.03], W);
    cube(gg, P, [X - 0.025, X + 0.025], [0.03, Y1 - 0.05], [-0.03, 0.03], W);
    cube(gg, P, [-X - 0.025, X + 0.025], [Y1 - 0.05, Y1], [-0.0325, 0.0325], W);
    shine(gg, ...P(-X + 0.02, Y1, 0.03), ...P(X - 0.1, Y1, 0.03), 3, 0.4);
    cube(gg, P, [X - 0.035, X + 0.035], [0, 0.05], [-0.18, 0.18], Sh);
  });
}

// 점 목록을 부드러운 곡선 경로로 · 테두리 있는 굵은 줄 (줄기)
function curvePath(g, pts) {
  g.beginPath(); g.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  g.lineTo(...pts[pts.length - 1]);
}
function rope(g, pts, w, c, o = OUTLINE(c), ow = 6) {
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  curvePath(g, pts); g.strokeStyle = o; g.lineWidth = w + ow * 2; g.stroke();
  curvePath(g, pts); g.strokeStyle = c; g.lineWidth = w; g.stroke();
  g.restore();
}

// ---------- ⑥ 큰 잎 화분 ----------
// 큰 잎: 밑 (x, y) 에서 ang 쪽으로 len · 너비 wid · 끝이 화면 아래로 처짐 (bend) · 가운데 잎맥 · 옆 잎맥 · 테두리
function bigLeaf(g, x, y, ang, len, wid, c, c2, bend = 0) {
  const b = bend * len * (Math.cos(ang) >= 0 ? 1 : -1), mid = (t) => b * t * t;
  g.save(); g.translate(x, y); g.rotate(ang);
  const path = () => {
    g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(len * 0.2, -wid * 1.05 + mid(0.2), len * 0.7, -wid * 0.95 + mid(0.7), len, b);
    g.bezierCurveTo(len * 0.72, wid * 0.8 + mid(0.72), len * 0.22, wid * 0.95 + mid(0.22), 0, 0); g.closePath();
  };
  path(); g.fillStyle = vgrad(g, -wid, wid + b, [[0, hex(c, 24)], [0.46, c], [0.54, hex(c, -10)], [1, c2]]); g.fill();
  g.save(); path(); g.clip();
  // 옆 잎맥 (잎맥에서 가장자리로 비스듬히) · 빛
  g.strokeStyle = rgba(hex(c2, -25), 0.38); g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 1; i <= 7; i++) {
    const t = i / 8.5, px = len * t, py = mid(t);
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + len * 0.07, py + s * wid * 0.4, px + len * 0.14, py + s * wid); g.stroke(); }
  }
  ellipse(g, len * 0.4, -wid * 0.45 + mid(0.4), len * 0.25, wid * 0.13, rgba('#ffffff', 0.22));
  g.restore();
  path(); g.lineJoin = 'round'; g.strokeStyle = mix(OUTLINE(c2), c2, 0.3); g.lineWidth = 5.5; g.stroke();
  // 가운데 잎맥 (밝은 줄)
  g.strokeStyle = rgba(hex(c, 50), 0.8); g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(4, 0); g.quadraticCurveTo(len * 0.5, mid(0.5) * 0.5, len * 0.92, mid(0.92)); g.stroke();
  g.restore();
}
function bigLeafPlant(g, item) {
  const [leafC, leafS, pot] = item.colors;
  const PO = mix(OUTLINE(hex(pot, -30)), '#4a5060', 0.3), PT = 722, RX = 136, RRY = 40, LIP = 34;
  // 줄기 (흙에서 잎 밑까지): 짙은 잎 3 (뒤) · 밝은 잎 4 (앞)
  const back = [[468, 440, -2.02, 340, 98, 0.12], [566, 425, -1.1, 330, 98, 0.12], [512, 405, -1.6, 310, 92, 0.04]];
  const front = [[410, 545, -2.68, 300, 94, 0.24], [620, 540, -0.48, 300, 94, 0.24], [448, 485, -2.22, 315, 96, 0.14], [582, 480, -0.92, 315, 96, 0.14]];
  // 화분 몸 (위로 살짝 넓음 · 왼쪽 밝음 → 오른쪽 그늘) · 아래 그늘 띠
  const body = () => { g.beginPath(); g.moveTo(CX - 124, PT + LIP); g.lineTo(CX - 98, 912); g.ellipse(CX, 912, 98, 28, 0, Math.PI, 0, true); g.lineTo(CX + 124, PT + LIP); g.closePath(); };
  body(); g.fillStyle = hgrad(g, CX - 124, CX + 124, [[0, hex(pot, -8)], [0.3, hex(pot, 8)], [0.7, hex(pot, -10)], [1, hex(pot, -40)]]); g.fill();
  g.lineJoin = 'round'; g.strokeStyle = PO; g.lineWidth = 6; g.stroke();
  g.strokeStyle = rgba(hex(pot, -50), 0.45); g.lineWidth = 4; g.beginPath(); g.ellipse(CX, 890, 102, 28, 0, 0.15, Math.PI - 0.15); g.stroke();
  // 두툼한 테 (뒤 반 · 옆) · 흙
  const lip = () => { g.beginPath(); g.ellipse(CX, PT, RX, RRY, 0, Math.PI, 0); g.lineTo(CX + RX, PT + LIP); g.ellipse(CX, PT + LIP, RX, RRY, 0, 0, Math.PI); g.closePath(); };
  lip(); g.fillStyle = hgrad(g, CX - RX, CX + RX, [[0, hex(pot, -4)], [0.3, hex(pot, 10)], [0.75, hex(pot, -8)], [1, hex(pot, -36)]]); g.fill(); g.strokeStyle = PO; g.lineWidth = 6; g.stroke();
  g.beginPath(); g.ellipse(CX, PT, RX - 14, RRY - 9, 0, 0, TAU); g.fillStyle = vgrad(g, PT - RRY, PT + RRY, [[0, '#4e3524'], [1, '#6a4a32']]); g.fill();
  g.strokeStyle = PO; g.lineWidth = 4; g.stroke();
  // 줄기
  for (const [x, y] of [...back, ...front]) rope(g, [[CX + (x - CX) * 0.08, PT + 6], [CX + (x - CX) * 0.5, (PT + y) / 2 + 20], [x, y]], 11, leafS, mix(OUTLINE(leafS), leafS, 0.3), 4);
  // 테 앞 반 (줄기 밑을 가림) · 테 빛
  g.beginPath(); g.ellipse(CX, PT, RX, RRY, 0, 0.05, Math.PI - 0.05); g.lineTo(CX - RX, PT + LIP); g.ellipse(CX, PT + LIP, RX, RRY, 0, Math.PI, 0, true); g.closePath();
  g.fillStyle = hgrad(g, CX - RX, CX + RX, [[0, hex(pot, -4)], [0.3, hex(pot, 10)], [0.75, hex(pot, -8)], [1, hex(pot, -36)]]); g.fill(); g.strokeStyle = PO; g.lineWidth = 6; g.stroke();
  g.strokeStyle = rgba('#ffffff', 0.7); g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.ellipse(CX, PT + 6, RX - 8, RRY - 4, 0, 2.0, 2.6); g.stroke();
  // 잎 (뒤 짙은 잎 → 앞 밝은 잎)
  for (const [x, y, a, l, w, b] of back) bigLeaf(g, x, y, a, l, w, leafS, hex(leafS, -22), b);
  for (const [x, y, a, l, w, b] of front) bigLeaf(g, x, y, a, l, w, leafC, leafS, b);
}

// ---------- ⑦ 화이트 도자기 랜턴 ----------
function whiteCeramicLantern(g, item) {
  const [cer, shade, light] = item.colors;
  const k = 1380, Y = (y) => BASE_Y - 28 - y * k * 0.94, RY = 0.22, warm = mix(light, '#ffb44a', 0.35);
  const OL = mix(OUTLINE(shade), '#4a5060', 0.3);
  const prof = [[0.15, 0], [0.158, 0.012], [0.158, 0.045], [0.146, 0.06], [0.152, 0.08], [0.168, 0.17], [0.166, 0.26], [0.152, 0.31], [0.135, 0.33]];
  const roof = [[0.13, 0.365], [0.095, 0.42], [0.055, 0.475], [0.022, 0.515], [0, 0.525]];
  const rAt = (y) => { for (let i = 1; i < prof.length; i++) if (prof[i][1] >= y) { const [r0, y0] = prof[i - 1], [r1, y1] = prof[i]; return r0 + (r1 - r0) * (y - y0) / (y1 - y0); } return 0.135; };
  // 뒤에 은은한 빛 번짐
  glow(g, CX, Y(0.2), 0.3 * k, light, 0.5);
  glow(g, CX, Y(0.42), 0.18 * k, light, 0.3);
  outlined(g, OL, 6, (g) => {
    // 둥근 몸: 옆선 (프로필) + 아래 · 위 앞쪽 타원 호
    const shape = (pts, cap) => {
      g.beginPath();
      pts.forEach(([r, y], i) => (i ? g.lineTo(CX - r * k, Y(y)) : g.moveTo(CX - r * k, Y(y))));
      for (const [r, y] of [...pts].reverse()) g.lineTo(CX + r * k, Y(y));
      const [rb, yb] = pts[0]; g.ellipse(CX, Y(yb), rb * k, rb * k * RY, 0, 0, Math.PI);
      if (cap) { const [rt, yt] = pts[pts.length - 1]; g.moveTo(CX - rt * k, Y(yt)); g.ellipse(CX, Y(yt), rt * k, rt * k * RY, 0, Math.PI, TAU); }
      g.closePath();
    };
    const fill = (x0, x1) => hgrad(g, x0, x1, [[0, hex(cer, -6)], [0.28, hex(cer, 8)], [0.62, cer], [1, hex(shade, -22)]]);
    shape(prof, true); g.fillStyle = fill(CX - 0.17 * k, CX + 0.17 * k); g.fill();
    // 발 띠 · 몸 아래 그늘
    g.strokeStyle = rgba(hex(shade, -24), 0.6); g.lineWidth = 4; g.beginPath(); g.ellipse(CX, Y(0.055), 0.148 * k, 0.148 * k * RY, 0, 0.1, Math.PI - 0.1); g.stroke();
    // 구멍 빛 (몸 5 줄 엇갈림 · 앞쪽만 보임 · 옆으로 갈수록 좁게)
    g.save(); shape(prof, true); g.clip();
    for (let row = 0; row < 5; row++) {
      const y = 0.105 + row * 0.042, n = 14, r = rAt(y), s = row === 2 ? 1.3 : 1;
      for (let i = 0; i < n; i++) {
        const a = ((i + (row % 2) * 0.5) / n) * TAU, cz = Math.cos(a); if (cz < 0.15) continue;
        const hx = CX + Math.sin(a) * r * k, hy = Y(y) + cz * r * k * RY;
        glow(g, hx, hy, 24 * s, warm, 0.3 * cz);
        g.beginPath(); g.ellipse(hx, hy, 9 * s * Math.pow(cz, 0.7), 9 * s, 0, 0, TAU);
        const gr = g.createRadialGradient(hx, hy, 0, hx, hy, 9 * s); gr.addColorStop(0, '#fff6d0'); gr.addColorStop(0.5, light); gr.addColorStop(1, warm); g.fillStyle = gr; g.fill();
        g.strokeStyle = rgba(hex(shade, -50), 0.45); g.lineWidth = 2; g.stroke();
      }
    }
    g.restore();
    // 처마 (얇은 원판 띠)
    const er = 0.152 * k, ey = Y(0.35), eh = 0.015 * k;
    g.beginPath(); g.ellipse(CX, ey, er, er * RY, 0, Math.PI, TAU); g.lineTo(CX + er, ey + eh); g.ellipse(CX, ey + eh, er, er * RY, 0, 0, Math.PI); g.closePath();
    g.fillStyle = fill(CX - er, CX + er); g.fill(); g.strokeStyle = rgba(hex(shade, -40), 0.6); g.lineWidth = 3; g.stroke();
    // 뾰족 지붕 · 지붕 구멍 · 꼭지
    shape(roof, false); g.fillStyle = fill(CX - 0.13 * k, CX + 0.13 * k); g.fill(); g.strokeStyle = rgba(hex(shade, -40), 0.6); g.lineWidth = 3; g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2, cz = Math.cos(a); if (cz < 0.2) continue;
      const hx = CX + Math.sin(a) * 0.1 * k, hy = Y(0.41) + cz * 0.1 * k * RY;
      glow(g, hx, hy, 18, warm, 0.25 * cz); g.beginPath(); g.ellipse(hx, hy, 7 * Math.pow(cz, 0.7), 8, 0, 0, TAU); g.fillStyle = warm; g.fill(); g.strokeStyle = rgba(hex(shade, -50), 0.45); g.lineWidth = 2; g.stroke();
    }
    g.beginPath(); g.arc(CX, Y(0.548), 0.027 * k, 0, TAU); g.fillStyle = fill(CX - 40, CX + 40); g.fill();
    // 빛 반사
    shine(g, CX - 0.11 * k, Y(0.25), CX - 0.12 * k, Y(0.13), 9, 0.6);
    shine(g, CX - 0.05 * k, Y(0.46), CX - 0.08 * k, Y(0.4), 6, 0.55);
  });
}

// ---------- ⑬ 담요 라탄 바구니 ----------
// 체크 무늬 천 조각: 지금 경로 안에 바탕 → 세로 띠 · 가로 띠 (rows: [y, 두께]) → 흰 실선 · 따뜻한 테두리
function plaid(g, path, x0, y0, w, h, B1, B2, rows) {
  g.save(); path(); g.fillStyle = vgrad(g, y0, y0 + h, [[0, hex(B1, 10)], [1, hex(B1, -16)]]); g.fill(); g.clip();
  g.fillStyle = rgba(B2, 0.5);
  for (let x = x0 - 30; x < x0 + w; x += 92) g.fillRect(x, y0 - 20, 32, h + 40);
  for (const [y, t] of rows) g.fillRect(x0 - 20, y, w + 40, t);
  g.fillStyle = rgba('#ffffff', 0.55);
  for (let x = x0 + 18; x < x0 + w; x += 92) g.fillRect(x, y0 - 20, 3, h + 40);
  g.restore();
  path(); g.lineJoin = 'round'; g.strokeStyle = mix(OUTLINE(B2), '#7a5a40', 0.3); g.lineWidth = 6; g.stroke();
}
function blanketRattanBasket(g, item) {
  const [RT, B1, B2] = item.colors;
  const dark = hex(B2, -40);
  drawRattanBasket(g, RT, hex(RT, -48), () => {
    // 접은 담요 한 겹: 윗면 (체크가 납작) + 앞쪽 둥글게 말린 접힌 끝 (그늘)
    const fold = (x, y, w, h, rot) => {
      g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(rot); g.translate(-w / 2, -h / 2);
      const ht = h * 0.56;
      const path = () => {
        g.beginPath(); g.moveTo(12, 0); g.lineTo(w - 12, 0); g.quadraticCurveTo(w, 0, w + 2, 10);
        g.lineTo(w + 6, ht - 6); g.quadraticCurveTo(w + 16, h * 0.82, w - 22, h); g.lineTo(22, h); g.quadraticCurveTo(-16, h * 0.82, -6, ht - 6); g.lineTo(-2, 10); g.quadraticCurveTo(0, 0, 12, 0); g.closePath();
      };
      const rows = [[5, 8], [24, 8], [43, 8], [ht + 12, 16], [ht + 42, 14]];
      plaid(g, path, 0, 0, w, h, B1, B2, rows);
      g.save(); path(); g.clip();
      g.fillStyle = vgrad(g, ht, h, [[0, rgba(dark, 0)], [0.5, rgba(dark, 0.12)], [1, rgba(dark, 0.32)]]); g.fillRect(-20, ht, w + 40, h);
      g.restore();
      // 접힌 자리 주름 · 말린 끝 빛 · 윗면 빛
      g.strokeStyle = rgba(dark, 0.5); g.lineWidth = 3.5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(4, ht); g.quadraticCurveTo(w / 2, ht + 8, w - 4, ht); g.stroke();
      // 옆 끝에 보이는 겹친 접힘 줄 (여러 겹)
      g.lineWidth = 2.5;
      for (const sx of [0, 1]) for (const f of [0.3, 0.55, 0.78]) { const xx = sx ? w + 6 - f * 14 : -6 + f * 14, yy = ht + (h - ht) * f; g.beginPath(); g.moveTo(xx, yy); g.quadraticCurveTo(sx ? xx - 26 : xx + 26, yy + 4, sx ? xx - 46 : xx + 46, yy + 2); g.stroke(); }
      g.strokeStyle = rgba('#ffffff', 0.5); g.lineWidth = 6; g.beginPath(); g.moveTo(40, ht + 12); g.quadraticCurveTo(w * 0.35, ht + 18, w * 0.6, ht + 14); g.stroke();
      ellipse(g, w * 0.3, 10, w * 0.2, 5, rgba('#ffffff', 0.45));
      g.restore();
    };
    fold(CX - 222, 548, 428, 120, 0.03);
    fold(CX - 190, 468, 372, 112, -0.05);
  }, () => {
    // 앞 테 너머로 늘어진 자락 (왼쪽 앞 · 물결 끝 · 세로 주름)
    const path = () => {
      g.beginPath(); g.moveTo(CX - 236, 664); g.quadraticCurveTo(CX - 150, 692, CX - 66, 682);
      g.quadraticCurveTo(CX - 56, 730, CX - 64, 772); g.quadraticCurveTo(CX - 92, 800, CX - 124, 786); g.quadraticCurveTo(CX - 166, 814, CX - 204, 792); g.quadraticCurveTo(CX - 230, 764, CX - 244, 736); g.closePath();
    };
    plaid(g, path, CX - 250, 660, 200, 160, B1, B2, [[700, 18], [744, 18]]);
    // 테를 넘어 오는 둥근 접힘 (테 위)
    g.beginPath(); g.moveTo(CX - 240, 668); g.quadraticCurveTo(CX - 150, 640, CX - 64, 664); g.quadraticCurveTo(CX - 52, 684, CX - 66, 694); g.quadraticCurveTo(CX - 150, 676, CX - 236, 700); g.quadraticCurveTo(CX - 252, 684, CX - 240, 668); g.closePath();
    g.fillStyle = vgrad(g, 640, 700, [[0, hex(B1, 14)], [1, hex(B1, -12)]]); g.fill(); g.strokeStyle = mix(OUTLINE(B2), '#7a5a40', 0.3); g.lineWidth = 6; g.stroke();
    g.fillStyle = rgba(B2, 0.5); for (const x of [CX - 222, CX - 130]) g.fillRect(x, 652, 32, 40);
    g.save(); path(); g.clip(); g.fillStyle = vgrad(g, 664, 700, [[0, rgba(dark, 0.3)], [1, rgba(dark, 0)]]); g.fillRect(CX - 260, 660, 220, 40); g.restore();
    g.strokeStyle = rgba(dark, 0.45); g.lineWidth = 3; g.lineCap = 'round';
    g.beginPath(); g.moveTo(CX - 182, 704); g.quadraticCurveTo(CX - 170, 744, CX - 178, 786); g.stroke();
    g.beginPath(); g.moveTo(CX - 118, 702); g.quadraticCurveTo(CX - 110, 738, CX - 120, 776); g.stroke();
  });
}

// ---------- ⑩ 해바라기 방석 ----------
// 윗면 무늬: 원 좌표 (가운데 0, 반지름 R) 에 그림 — 부르는 쪽에서 세로로 납작하게 눌러 줌
function sunflowerTop(g, R, base, petal, mid, leafC) {
  const LO = OUTLINE(leafC), PO = mix(OUTLINE(petal), '#6a4a20', 0.2);
  const leafAt = (x, y, a, L, W) => {
    g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(L * 0.3, -W, L * 0.75, -W * 0.8, L, 0); g.bezierCurveTo(L * 0.75, W * 0.8, L * 0.3, W, 0, 0);
    g.fillStyle = vgrad(g, -W, W, [[0, hex(leafC, 22)], [1, hex(leafC, -18)]]); g.fill(); g.strokeStyle = LO; g.lineWidth = 6; g.stroke();
    g.strokeStyle = rgba(hex(leafC, 60), 0.7); g.lineWidth = 4; g.beginPath(); g.moveTo(L * 0.08, 0); g.lineTo(L * 0.85, 0); g.stroke(); g.restore();
  };
  // 가장자리 잎 덩굴 · 작은 노란 꽃
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU + 0.3; leafAt(Math.cos(a) * R * 0.8, Math.sin(a) * R * 0.8, a + Math.PI / 2 + 0.3, R * 0.17, R * 0.06); }
  for (const a of [1.3, 3.1, 4.8]) {
    const px = Math.cos(a) * R * 0.72, py = Math.sin(a) * R * 0.72, r = R * 0.05;
    for (let k2 = 0; k2 < 6; k2++) { const b = (k2 / 6) * TAU; g.beginPath(); g.ellipse(px + Math.cos(b) * r, py + Math.sin(b) * r, r * 0.8, r * 0.55, b, 0, TAU); g.fillStyle = petal; g.fill(); g.strokeStyle = PO; g.lineWidth = 3; g.stroke(); }
    g.beginPath(); g.arc(px, py, r * 0.55, 0, TAU); g.fillStyle = mid; g.fill();
  }
  // 큰 해바라기 둘레 잎 4
  for (const a of [0.5, 2.2, 3.9, 5.3]) leafAt(Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3, a, R * 0.44, R * 0.16);
  // 꽃잎 두 겹 (뒤 진한 · 앞 밝은) · 가운데 씨
  for (const [n, r0, L, col, off] of [[14, 0.2, 0.31, hex(petal, -22), 0.22], [14, 0.18, 0.29, petal, 0]]) {
    for (let k2 = 0; k2 < n; k2++) {
      const b = (k2 / n) * TAU + off;
      g.save(); g.translate(Math.cos(b) * R * (r0 + L / 2), Math.sin(b) * R * (r0 + L / 2)); g.rotate(b);
      g.beginPath(); g.ellipse(0, 0, R * L / 2, R * 0.058, 0, 0, TAU);
      g.fillStyle = hgrad(g, -R * L / 2, R * L / 2, [[0, hex(col, -10)], [0.6, hex(col, 14)], [1, col]]); g.fill(); g.strokeStyle = PO; g.lineWidth = 4; g.stroke();
      g.restore();
    }
  }
  g.beginPath(); g.arc(0, 0, R * 0.22, 0, TAU);
  const gr = g.createRadialGradient(-R * 0.06, -R * 0.06, 0, 0, 0, R * 0.22); gr.addColorStop(0, hex(mid, 20)); gr.addColorStop(1, hex(mid, -30)); g.fillStyle = gr; g.fill();
  g.strokeStyle = OUTLINE(mid); g.lineWidth = 5; g.stroke();
  g.fillStyle = rgba(hex(mid, -70), 0.55);
  for (let k2 = 0; k2 < 46; k2++) { const r = R * 0.19 * Math.sqrt((k2 + 0.5) / 46), b = k2 * 2.4; g.beginPath(); g.arc(Math.cos(b) * r, Math.sin(b) * r, R * 0.011, 0, TAU); g.fill(); }
}
function sunflowerFloorCushion(g, item) {
  const [base, petal, mid, leafC] = item.colors;
  const k = 1140, SQ = 0.42, yb0 = BASE_Y - 0.33 * k * SQ, Y = (y) => yb0 - y * k * 0.94, P = (x, y, z) => [CX + x * k, Y(y) + z * k * SQ];
  const prof = [[0.33, 0], [0.358, 0.012], [0.374, 0.045], [0.376, 0.08], [0.366, 0.115], [0.345, 0.138], [0.31, 0.15]];
  const OL = mix(OUTLINE(hex(base, -30)), '#5a4a40', 0.25);
  outlined(g, OL, 6, (gg) => {
    // 몸 윤곽 (층마다 원의 볼록 껍질) · 위 밝음 → 아래 그늘 · 오른쪽 그늘
    const H = hull(prof.flatMap(([r, y]) => ring(P, 0, y, 0, r, r, 64)));
    poly(gg, H); gg.fillStyle = vgrad(gg, Y(0.15) - 0.3 * k * SQ, BASE_Y, [[0, hex(base, 6)], [0.55, base], [1, hex(base, -38)]]); gg.fill();
    gg.fillStyle = hgrad(gg, CX - 0.38 * k, CX + 0.38 * k, [[0, rgba('#ffffff', 0.15)], [0.4, rgba('#ffffff', 0)], [1, rgba(hex(base, -60), 0.3)]]); gg.fill();
    // 옆 가운데 솔기 (바늘땀)
    gg.save(); gg.setLineDash([14, 10]); gg.strokeStyle = rgba(hex(base, -60), 0.6); gg.lineWidth = 3.5;
    gg.beginPath(); gg.ellipse(CX, Y(0.08), 0.374 * k, 0.374 * k * SQ, 0, 0.08, Math.PI - 0.08); gg.stroke(); gg.restore();
    // 둥근 윗가장자리 그늘 띠 → 윗면 (무늬)
    gg.beginPath(); gg.ellipse(CX, Y(0.142), 0.345 * k, 0.345 * k * SQ, 0, 0, TAU); gg.fillStyle = vgrad(gg, Y(0.142) - 0.345 * k * SQ, Y(0.142) + 0.345 * k * SQ, [[0, hex(base, 4)], [1, hex(base, -16)]]); gg.fill();
    gg.save(); gg.translate(CX, Y(0.146)); gg.scale(1, SQ);
    const R = 0.305 * k;
    gg.beginPath(); gg.arc(0, 0, R, 0, TAU); gg.fillStyle = hex(base, 4); gg.fill(); gg.clip();
    sunflowerTop(gg, R, base, petal, mid, leafC);
    gg.restore();
    // 윗가장자리 솔기 · 빛
    gg.save(); gg.setLineDash([14, 10]); gg.strokeStyle = rgba(hex(base, -60), 0.55); gg.lineWidth = 3.5;
    gg.beginPath(); gg.ellipse(CX, Y(0.144), 0.322 * k, 0.322 * k * SQ, 0, 0, TAU); gg.stroke(); gg.restore();
    gg.strokeStyle = rgba('#ffffff', 0.7); gg.lineWidth = 7; gg.lineCap = 'round';
    gg.beginPath(); gg.ellipse(CX, Y(0.14), 0.35 * k, 0.35 * k * SQ, 0, 2.3, 2.9); gg.stroke();
  });
}

export const LIVING_ROOM_PAINTERS = {
  cream_round_l_sofa: (g, S_, item) => creamRoundLSofa(g, item),
  wood_long_console: (g, S_, item) => woodLongConsole(g, item),
  wood_round_side_table: (g, S_, item) => woodRoundSideTable(g, item),
  wood_louver_partition: (g, S_, item) => woodLouverPartition(g, item),
  big_leaf_plant: (g, S_, item) => bigLeafPlant(g, item),
  white_ceramic_lantern: (g, S_, item) => whiteCeramicLantern(g, item),
  blanket_rattan_basket: (g, S_, item) => blanketRattanBasket(g, item),
  sunflower_floor_cushion: (g, S_, item) => sunflowerFloorCushion(g, item),
};
