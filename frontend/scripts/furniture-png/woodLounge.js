// 논현 가구 [거실 · 원목 · 선반] 그림 8종: 원목 철제 사이드 스툴 · 좌식 테이블 · TV 장식장 · 원목 타원 좌탁 · 동그라미 스툴 · 통나무 받침 선반 · 화이트 철망 벽선반 · 블랙 철제 미니 진열대
//  정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 띠 + 오른쪽 옆면) · 3D 모형과 같은 치수(m)로 그림
//  원목 철제 시리즈 (㉓㉔㉕) 는 storage.js 서랍장 · 왜건과 같은 색 · 면 색 (tone) · 쇠 색 (I) · 선 색 · 바깥 테두리 (OUTLINE(iron) 6px) · 결 · 막대 손잡이
import { S, TAU, BASE_Y, hex, rgba, mix, poly, vgrad, hgrad, OUTLINE, shine } from './kit.js';

const WI = { wood: '#e3c27a', shade: '#c9a35c', iron: '#1e1e22' };
const PAPER = '#f1ead8';

// ---------- 투영 · 면 도구 (storage.js 와 같은 방식) ----------
// 투영: 뒤(-z)로 갈수록 위 · 오른쪽 (앞 아래 모서리가 BASE_Y) · k = 1m 의 픽셀 · wx = 그림 가로 가운데 맞춤 (m) · y0 = 바닥으로 볼 높이
function view(k, D, wx = 0, y0 = 0) {
  const ox = 0.2, oy = 0.46, zf = D / 2, cx = S / 2 - k * (D * ox / 2 + wx);
  return (x, y, z) => [cx + k * (x + (zf - z) * ox), BASE_Y - k * (y - y0 + (zf - z) * oy)];
}
// 면 색: 앞 (위 밝음 → 아래 그늘) · 윗면 (가장 밝음) · 옆 (어두움)
const tone = (c, line, d = 1) => ({ front: [hex(c, 14 * d), hex(c, -12 * d)], top: [hex(c, 34 * d), hex(c, 18 * d)], side: [hex(c, -20 * d), hex(c, -36 * d)], line });
// 검정 쇠 면 색 (서랍장 · 왜건과 같음)
const IRON = (iron) => ({ front: [hex(iron, 26), iron], top: [hex(iron, 40), hex(iron, 30)], side: [hex(iron, 6), hex(iron, -6)], line: '#08080a' });
// 원목 선 색 (서랍장 · 왜건과 같음)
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
const sideRect = (P, x, y0, y1, z0, z1) => [P(x, y0, z1), P(x, y0, z0), P(x, y1, z0), P(x, y1, z1)];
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
// 원목 상판: 상자 + 윗면 결 + 앞 모서리 빛 (서랍장 상판과 같은 그림)
function woodTop(g, P, [x0, x1], [y0, y1], [z0, z1], W, shade, seed, n = 7) {
  cube(g, P, [x0, x1], [y0, y1], [z0, z1], W);
  grain(g, topRect(P, x0, x1, y1, z0, z1), rgba(shade, 0.55), n, seed, false);
  shine(g, ...P(x0 + 0.03, y1, z1 - 0.02), ...P(x1 - (x1 - x0) * 0.15, y1, z1 - 0.02), 4, 0.35);
}
// 검정 막대 손잡이 (서랍장과 같은 ㄷ자 막대 · 그림자) : 가운데 x, y · 반 길이 half · s = 굵기 배율
function pullBar(g, P, x, y, z, half, iron, s = 1) {
  const [ax, ay] = P(x - half, y, z), [bx] = P(x + half, y, z);
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = rgba('#000000', 0.25); g.lineWidth = 16 * s; g.beginPath(); g.moveTo(ax, ay - 2 * s); g.lineTo(ax + 6 * s, ay + 14 * s); g.lineTo(bx - 6 * s, ay + 14 * s); g.lineTo(bx, ay - 2 * s); g.stroke();
  g.strokeStyle = iron; g.lineWidth = 13 * s; g.beginPath(); g.moveTo(ax, ay - 6 * s); g.lineTo(ax + 6 * s, ay + 8 * s); g.lineTo(bx - 6 * s, ay + 8 * s); g.lineTo(bx, ay - 6 * s); g.stroke();
  g.strokeStyle = rgba('#ffffff', 0.25); g.lineWidth = 3; g.beginPath(); g.moveTo(ax + 12 * s, ay + 4 * s); g.lineTo(bx - 12 * s, ay + 4 * s); g.stroke();
}
// 세로 막대 손잡이 (여닫이문)
function pullBarV(g, P, x, y, z, half, iron, s = 1) {
  const [ax, ay] = P(x, y + half, z), [, by] = P(x, y - half, z);
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = rgba('#000000', 0.25); g.lineWidth = 16 * s; g.beginPath(); g.moveTo(ax + 2 * s, ay); g.lineTo(ax + 14 * s, ay + 6 * s); g.lineTo(ax + 14 * s, by - 6 * s); g.lineTo(ax + 2 * s, by); g.stroke();
  g.strokeStyle = iron; g.lineWidth = 13 * s; g.beginPath(); g.moveTo(ax - 4 * s, ay); g.lineTo(ax + 8 * s, ay + 6 * s); g.lineTo(ax + 8 * s, by - 6 * s); g.lineTo(ax - 4 * s, by); g.stroke();
  g.strokeStyle = rgba('#ffffff', 0.25); g.lineWidth = 3; g.beginPath(); g.moveTo(ax + 5 * s, ay + 12 * s); g.lineTo(ax + 5 * s, by - 12 * s); g.stroke();
}
// 원목 서랍 앞판 (그라데이션 · 가로 결 · 위 빛 · 막대 손잡이)
function drawerFront(g, P, x0, x1, y0, y1, z, W, shade, iron, s, seed) {
  const dr = frontRect(P, x0, x1, y0, y1, z);
  facePath(g, dr, W.front, W.line, 3); grain(g, dr, rgba(shade, 0.55), Math.max(2, Math.round((y1 - y0) * 15)), seed, false);
  shine(g, ...P(x0 + 0.04, y1 - 0.02, z), ...P(x1 - 0.09, y1 - 0.02, z), 3, 0.25);
  pullBar(g, P, (x0 + x1) / 2, (y0 + y1) / 2, z, Math.min(0.12, (x1 - x0) * 0.22), iron, s);
}

// ---------- 둥근 것 도구: 가로 원 (투영하면 기운 타원) · 원기둥 (위아래 원의 껍질) · 비스듬한 막대 ----------
const ring = (P, x, y, z, rx, rz, n = 48) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; return P(x + Math.cos(a) * rx, y, z + Math.sin(a) * rz); });
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// 원기둥 (밑 반지름 rb · 위 rt · 가로 sx 세로 sz 배율): 몸통 (왼쪽 밝음 → 오른쪽 그늘) → 윗면 타원
function cyl(g, P, x, z, y0, y1, rb, rt, c, { sx = 1, sz = 1, top = true, lw = 2.5, body } = {}) {
  const B = ring(P, x, y0, z, rb * sx, rb * sz), T = ring(P, x, y1, z, rt * sx, rt * sz), H = hull([...B, ...T]);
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
// 다육 로제트 (둥근 잎 두 겹 · 납작하게) — plants.js 와 같은 그림
function rosette(g, x, y, r, c, c2) {
  for (const [rr, k, col] of [[1, 8, c2], [0.66, 6, c], [0.36, 5, hex(c, 20)]]) {
    for (let i = 0; i < k; i++) {
      const a = i / k * TAU + rr * 1.3, px = x + Math.cos(a) * r * rr * 0.6, py = y + Math.sin(a) * r * rr * 0.36 - (1 - rr) * r * 0.25;
      g.save(); g.translate(px, py); g.rotate(a);
      g.beginPath(); g.ellipse(0, 0, r * rr * 0.5, r * rr * 0.3, 0, 0, TAU);
      g.fillStyle = vgrad(g, -r * 0.3, r * 0.3, [[0, hex(col, 30)], [1, col]]); g.fill();
      g.strokeStyle = OUTLINE(c2); g.lineWidth = 3.5; g.stroke(); g.restore();
    }
  }
}
// 갈색 화분 + 흙 + 다육 (밑 y0)
function succulentPot(g, P, k, x, y0, z, pot, plant) {
  const T = tone(pot, OUTLINE(pot));
  cyl(g, P, x, z, y0, y0 + 0.105, 0.065, 0.085, T, { top: false });
  cyl(g, P, x, z, y0 + 0.105, y0 + 0.13, 0.092, 0.092, T);
  facePath(g, ring(P, x, y0 + 0.13, z, 0.075, 0.075), ['#5a4634', '#3e3024']);
  const [cx, cy] = P(x, y0 + 0.15, z);
  rosette(g, cx, cy, 0.17 * k, plant, hex(plant, -30));
}
// 회색 뚜껑 통 (밑 y0 · 높이 h)
function canister(g, P, x, y0, z, r, h, gray) {
  const line = '#3c3e44', T = tone(gray, line), L = tone(hex(gray, 22), line);
  cyl(g, P, x, z, y0, y0 + h - 0.03, r, r, T, { top: false });
  const [a] = P(x - r, y0 + h * 0.5, z), [b] = P(x + r, y0 + h * 0.5, z);
  shine(g, a + (b - a) * 0.22, P(x, y0 + h - 0.06, z + r)[1], a + (b - a) * 0.22, P(x, y0 + 0.03, z + r)[1], 5, 0.28);
  cyl(g, P, x, z, y0 + h - 0.035, y0 + h, r + 0.008, r + 0.008, L);
  const lt = ring(P, x, y0 + h + 0.002, z, r * 0.7, r * 0.7);
  facePath(g, lt, [hex(gray, 40), hex(gray, 30)]);
}

// ---------- ㉓ 원목 철제 사이드 스툴: 네모 원목 상판 · 양옆 검정 쇠 썰매 다리 ----------
function sideStool(g, item) {
  const [wood, shade, iron] = item.colors || [WI.wood, WI.shade, WI.iron];
  const lx = 0.21, lz = 0.17, h = 0.34, t = 0.02, P = view(1260, 2 * (lz + t));
  const W = tone(wood, woodLine(wood)), I = IRON(iron);
  outlined(g, OUTLINE(iron), 6, (gg) => {
    const leg = (sx, sz) => cube(gg, P, [sx * lx - t, sx * lx + t], [0, h], [sz * lz - t, sz * lz + t], I);
    const sled = (sx) => {
      cube(gg, P, [sx * lx - t, sx * lx + t], [0, 0.035], [-lz - t, lz + t], I);
      cube(gg, P, [sx * lx - t, sx * lx + t], [h - 0.035, h], [-lz, lz], I, { top: false });
    };
    leg(-1, -1); leg(1, -1);
    cube(gg, P, [-lx, lx], [h - 0.035, h], [-lz - t, -lz + t], I, { top: false, side: false });
    sled(-1); sled(1);
    leg(-1, 1); leg(1, 1);
    cube(gg, P, [-lx, lx], [h - 0.035, h], [lz - t, lz + t], I, { top: false, side: false });
    woodTop(gg, P, [-0.26, 0.26], [0.34, 0.4], [-0.22, 0.22], W, shade, 4, 6);
  });
}

// ---------- ㉔ 원목 철제 좌식 테이블: 넓은 원목 상판 · 양옆 썰매 다리 + 가새 ----------
function lowTable(g, item) {
  const [wood, shade, iron] = item.colors || [WI.wood, WI.shade, WI.iron];
  const lx = 0.68, lz = 0.31, h = 0.32, t = 0.02, P = view(520, 2 * (lz + t));
  const W = tone(wood, woodLine(wood)), I = IRON(iron);
  outlined(g, OUTLINE(iron), 6, (gg) => {
    const leg = (sx, sz) => cube(gg, P, [sx * lx - t, sx * lx + t], [0, h], [sz * lz - t, sz * lz + t], I);
    const sled = (sx) => {
      const x = sx * lx;
      cube(gg, P, [x - t, x + t], [0, 0.035], [-lz - t, lz + t], I);
      cube(gg, P, [x - t, x + t], [h - 0.035, h], [-lz, lz], I, { top: false });
      // 가새: 앞 아래 → 뒤 위 (바깥 옆면에 비스듬한 띠)
      const b = 0.018, za = lz - 0.03, zb = -lz + 0.03, ya = 0.035, yb = h - 0.035;
      facePath(gg, [P(x + t, ya - b, za), P(x + t, ya + b, za - 0.02), P(x + t, yb + b, zb), P(x + t, yb - b, zb + 0.02)], I.front, I.line);
    };
    leg(-1, -1); leg(1, -1);
    cube(gg, P, [-lx, lx], [h - 0.035, h], [-lz - t, -lz + t], I, { top: false, side: false });
    sled(-1); sled(1);
    leg(-1, 1); leg(1, 1);
    cube(gg, P, [-lx, lx], [h - 0.035, h], [lz - t, lz + t], I, { top: false, side: false });
    woodTop(gg, P, [-0.75, 0.75], [h, h + 0.06], [-0.4, 0.4], W, shade, 6, 8);
  });
}

// ---------- ㉕ 원목 철제 TV 장식장: 아래 서랍장 (서랍 4 · 문) · 쇠 틀 · 사다리 기둥 · 선반 (접시 · 단지 · 유리병) ----------
function tvStand(g, item) {
  const [wood, shade, iron] = item.colors || [WI.wood, WI.shade, WI.iron];
  const X = 0.77, Z = 0.22, t = 0.025, H = 0.6, k = 470, P = view(k, 2 * (Z + t)), s = k / 780;
  const line = woodLine(wood), W = tone(wood, line), Sh = tone(shade, line), I = IRON(iron);
  outlined(g, OUTLINE(iron), 6, (gg) => {
    // 아래 장 (서랍장과 같은 짜임)
    const leg = (sx, sz) => cube(gg, P, [sx * X - t, sx * X + t], [0, H], [sz * Z - t, sz * Z + t], I);
    leg(1, -1);
    cube(gg, P, [-0.75, 0.75], [0.12, H - 0.02], [-0.21, 0.21], Sh); // 몸통
    const sp = sideRect(P, X - 0.01, 0.12, H - 0.04, -Z + 0.02, Z - 0.02);
    facePath(gg, sp, [hex(wood, -6), hex(wood, -24)], line, 2); grain(gg, sp, rgba(shade, 0.5), 5, 2);
    for (const y of [0.1, H - 0.02]) cube(gg, P, [X - 0.02, X + 0.02], [y - 0.02, y + 0.02], [-Z, Z], I, { top: y < 0.5 });
    leg(-1, 1); leg(1, 1);
    for (const y of [0.1, H - 0.02]) cube(gg, P, [-X, X], [y - 0.02, y + 0.02], [Z - 0.02, Z + 0.02], I, { side: false });
    const zf = Z + 0.02;
    for (const x of [-0.25, 0.25]) cube(gg, P, [x - 0.02, x + 0.02], [0.12, H - 0.04], [Z - 0.02, Z + 0.02], I, { side: false, top: false });
    // 서랍 넷 (위 얕은 · 아래 깊은) · 오른쪽 여닫이문
    for (const x of [-0.5, 0]) {
      drawerFront(gg, P, x - 0.22, x + 0.22, 0.41, 0.55, zf, W, shade, iron, s, x * 7 + 1);
      drawerFront(gg, P, x - 0.22, x + 0.22, 0.12, 0.39, zf, W, shade, iron, s, x * 7 + 3);
    }
    const door = frontRect(P, 0.27, 0.73, 0.13, 0.555, zf);
    facePath(gg, door, W.front, line, 3); grain(gg, door, rgba(shade, 0.5), 4, 9);
    shine(gg, ...P(0.31, 0.535, zf), ...P(0.62, 0.535, zf), 3, 0.25);
    pullBarV(gg, P, 0.31, 0.38, zf, 0.08, iron, s);
    woodTop(gg, P, [-0.83, 0.83], [H, H + 0.06], [-0.28, 0.28], W, shade, 5, 7);
    // 위 사다리 틀: 뒤 기둥 → 뒤 가로대 → 옆 살 → 선반 · 물건 → 앞 가로대 → 앞 기둥
    const zb = -0.21, zm = 0, TOP = 1.55, y0 = H + 0.06, b = 0.02, zc = (zb + zm) / 2;
    const post = (sx, z) => cube(gg, P, [sx * X - b, sx * X + b], [y0, TOP], [z - b, z + b], I);
    post(-1, zb); post(1, zb);
    for (const y of [1.13, TOP - 0.02]) cube(gg, P, [-X, X], [y - 0.0175, y + 0.0175], [zb - b, zb + b], I, { side: false, top: y > 1.5 });
    for (const sx of [-1, 1]) for (const y of [0.92, 1.42, TOP - 0.02]) cube(gg, P, [sx * X - b, sx * X + b], [y - 0.0175, y + 0.0175], [zb, zm], I);
    // 선반 판 (윗면 1.2)
    woodTop(gg, P, [-X + 0.02, X - 0.02], [1.15, 1.2], [zb - 0.04, zm + 0.04], W, shade, 8, 4);
    const Y = 1.2;
    // 갈색 접시 · 사발 겹
    const br = tone('#7a5236', '#3a2414'), br2 = tone('#5e3e28', '#2e1c10');
    cyl(gg, P, -0.5, zc, Y, Y + 0.025, 0.11, 0.13, br);
    cyl(gg, P, -0.5, zc, Y + 0.025, Y + 0.075, 0.08, 0.115, br2);
    cyl(gg, P, -0.5, zc, Y + 0.07, Y + 0.12, 0.07, 0.1, br);
    facePath(gg, ring(P, -0.5, Y + 0.12, zc, 0.075, 0.075), [hex('#5e3e28', -10), '#5e3e28']);
    // 흰 단지 둘 (갈색 뚜껑)
    for (const x of [-0.12, 0.05]) {
      cube(gg, P, [x - 0.065, x + 0.065], [Y, Y + 0.105], [zc - 0.065, zc + 0.065], tone('#f0ebe0', '#7a7266'));
      cube(gg, P, [x - 0.068, x + 0.068], [Y + 0.1, Y + 0.14], [zc - 0.068, zc + 0.068], tone('#8a5e3c', '#3a2414'));
    }
    // 붉은 열매 유리병: 속 열매 → 반투명 유리 → 빛 → 뚜껑
    for (let i = 0; i < 9; i++) {
      const [ex, ey] = P(0.45 + Math.cos(i * 2.4) * 0.045, Y + 0.035 + (i % 3) * 0.035, zc + Math.sin(i * 2.4) * 0.045), r = 0.035 * k;
      gg.beginPath(); gg.arc(ex, ey, r, 0, TAU); gg.fillStyle = i % 2 ? '#b83a3a' : '#9c2c2c'; gg.fill(); gg.strokeStyle = '#5a1414'; gg.lineWidth = 2; gg.stroke();
      gg.beginPath(); gg.arc(ex - r * 0.3, ey - r * 0.35, r * 0.25, 0, TAU); gg.fillStyle = 'rgba(255,255,255,0.5)'; gg.fill();
    }
    const GL = { front: [rgba('#e6f0f0', 0.35), rgba('#e6f0f0', 0.35)], top: [rgba('#f4f8f8', 0.4), rgba('#f4f8f8', 0.4)], side: ['#000', rgba('#c8d6d6', 0.4)], line: '#7e8c8c' };
    const [gx0] = P(0.45 - 0.085, Y, zc), [gx1] = P(0.45 + 0.085, Y, zc);
    cyl(gg, P, 0.45, zc, Y, Y + 0.16, 0.085, 0.085, GL, { top: false, body: hgrad(gg, gx0, gx1, [[0, rgba('#e6f0f0', 0.42)], [1, rgba('#b8c8c8', 0.3)]]) });
    shine(gg, gx0 + (gx1 - gx0) * 0.22, P(0, Y + 0.14, zc + 0.085)[1], gx0 + (gx1 - gx0) * 0.22, P(0, Y + 0.03, zc + 0.085)[1], 6, 0.7);
    shine(gg, gx0 + (gx1 - gx0) * 0.36, P(0, Y + 0.13, zc + 0.085)[1], gx0 + (gx1 - gx0) * 0.36, P(0, Y + 0.09, zc + 0.085)[1], 3, 0.6);
    cyl(gg, P, 0.45, zc, Y + 0.16, Y + 0.19, 0.088, 0.088, tone('#d8dade', '#5c6066'));
    // 앞 가로대 · 앞 기둥
    cube(gg, P, [-X, X], [1.1175, 1.1525], [zm, zm + 0.035], I, { side: false, top: false });
    post(-1, zm); post(1, zm);
    for (const y of [0.92, 1.42, TOP - 0.02]) cube(gg, P, [-X - b, -X + b], [y - 0.0175, y + 0.0175], [zb, zm], I, { side: false, front: false });
    cube(gg, P, [-X, X], [TOP - 0.0375, TOP - 0.0025], [zm - b, zm + b], I, { side: false });
  });
}

// ---------- ㉖ 원목 타원 좌탁: 밝은 원목 타원 상판 · 벌어진 둥근 다리 4 ----------
function ovalTable(g, item) {
  const [wood, shade] = item.colors || ['#e8c88a', '#c9a35c'];
  const k = 500, P = view(k, 0.44, 0, -0.04), line = woodLine(wood), W = tone(wood, line), Sh = tone(shade, line);
  outlined(g, OUTLINE(wood), 6, (gg) => {
    const leg = (sx, sz) => stick(gg, P(sx * 0.46, 0.3, sz * 0.15), P(sx * 0.56, 0.01, sz * 0.22), 0.045 * k, 0.034 * k, W);
    leg(-1, -1); leg(1, -1);
    for (const sx of [-1, 1]) cube(gg, P, [sx * 0.46 - 0.04, sx * 0.46 + 0.04], [0.26, 0.3], [-0.2, 0.2], Sh);
    leg(-1, 1); leg(1, 1);
    // 상판: 밑 그늘 띠 → 두꺼운 둥근 판 → 윗면 (결 · 빛)
    cyl(gg, P, 0, 0, 0.29, 0.31, 0.78, 0.78, Sh, { sx: 1, sz: 0.5, top: false });
    const T = cyl(gg, P, 0, 0, 0.3, 0.35, 0.8, 0.8, W, { sz: 0.5 });
    grain(gg, T, rgba(shade, 0.5), 6, 5, false);
    gg.save(); poly(gg, ring(P, 0, 0.35, 0, 0.74, 0.35)); gg.strokeStyle = rgba('#ffffff', 0.3); gg.lineWidth = 5; gg.setLineDash([260, 2000]); gg.lineDashOffset = -40; gg.stroke(); gg.restore();
  });
}

// ---------- ㉗ 원목 동그라미 스툴: 둥근 상판 · 벌어진 다리 3 · 가로대 ----------
function roundStool(g, item) {
  const [wood, shade] = item.colors || ['#e8c88a', '#c9a35c'];
  const k = 1280, P = view(k, 0.42, 0.005, -0.031), line = woodLine(wood), W = tone(wood, line), Sh = tone(shade, line);
  const A = (i) => i / 3 * TAU + Math.PI / 2, at = (i, r, y) => P(Math.cos(A(i)) * r, y, Math.sin(A(i)) * r);
  outlined(g, OUTLINE(wood), 6, (gg) => {
    const leg = (i) => stick(gg, at(i, 0.13, 0.37), at(i, 0.21, 0.005), 0.035 * k, 0.03 * k, W);
    const rail = (i, j) => stick(gg, at(i, 0.176, 0.17), at(j, 0.176, 0.17), 0.018 * k, 0.018 * k, Sh);
    leg(1); leg(2); rail(1, 2); rail(0, 1); rail(2, 0); leg(0);
    cyl(gg, P, 0, 0, 0.33, 0.36, 0.15, 0.15, Sh, { top: false });
    const T = cyl(gg, P, 0, 0, 0.35, 0.4, 0.21, 0.22, W);
    grain(gg, T, rgba(shade, 0.5), 5, 3, false);
    gg.save(); poly(gg, ring(P, 0, 0.4, 0, 0.19, 0.19)); gg.strokeStyle = rgba('#ffffff', 0.35); gg.lineWidth = 5; gg.setLineDash([200, 2000]); gg.lineDashOffset = -70; gg.stroke(); gg.restore();
  });
}

// ---------- ㉘ 통나무 받침 선반: 껍질 테 원목 판 둘 · 통나무 받침 · 부엉이 · 액자 · 시계 · 책 ----------
function logShelf(g, item) {
  const [wood, log, navy, green, red] = item.colors || ['#e3c27a', '#5a4636', '#2f4a6e', '#4e7a5a', '#b83a3a'];
  const k = 460, P = view(k, 0.46, 0, 0.05), line = woodLine(wood), W = tone(wood, line), L = tone(log, '#22180f');
  outlined(g, OUTLINE(log), 6, (gg) => {
    // 통나무 받침 (껍질 원기둥 · 결 줄)
    const post = (x, y0, y1, r) => {
      cyl(gg, P, x, 0, y0, y1, r * 1.05, r, L, { top: false });
      const [a] = P(x - r, y0, 0), [b] = P(x + r, y0, 0);
      gg.save(); gg.strokeStyle = rgba('#2a1e14', 0.45); gg.lineWidth = 3; gg.lineCap = 'round';
      for (const f of [0.3, 0.55, 0.78]) { const xx = a + (b - a) * f; gg.beginPath(); gg.moveTo(xx, P(0, y1 - 0.02, r)[1]); gg.lineTo(xx + 3, P(0, y0 + 0.02, r)[1]); gg.stroke(); }
      gg.restore();
    };
    // 판: 윗면 (결) · 앞면 위 원목 + 아래 물결 껍질 띠 · 오른쪽 단면
    const board = (y, w, d, seed) => {
      const x0 = -w / 2, x1 = w / 2, zf = d / 2, zb = -d / 2;
      facePath(gg, sideRect(P, x1, y - 0.07, y, zb, zf), [hex(wood, 6), hex(wood, -14)], line);
      const tp = topRect(P, x0, x1, y, zb, zf);
      facePath(gg, tp, W.top, line); grain(gg, tp, rgba('#c9a35c', 0.6), 6, seed, false);
      const fr = frontRect(P, x0, x1, y - 0.07, y, zf);
      facePath(gg, fr, W.front, line);
      // 껍질 물결 띠 (앞면 아래 절반)
      const pts = [];
      for (let i = 0; i <= 24; i++) { const x = x0 + (w * i) / 24; pts.push(P(x, y - 0.035 + Math.sin(i * 1.7 + seed) * 0.008, zf)); }
      for (let i = 24; i >= 0; i--) { const x = x0 + (w * i) / 24; pts.push(P(x, y - 0.07, zf)); }
      facePath(gg, pts, [hex(log, 10), hex(log, -14)], L.line, 2);
      shine(gg, ...P(x0 + 0.05, y, zf - 0.02), ...P(x1 - 0.3, y, zf - 0.02), 4, 0.35);
    };
    for (const x of [-0.6, 0.6]) post(x, 0, 0.065, 0.07);
    board(0.13, 1.7, 0.44, 2);
    for (const x of [-0.58, 0.58]) post(x, 0.13, 0.55, 0.085);
    // 아래: 붉은 탁상시계 (받침 다리 · 흰 판 · 바늘)
    const Yb = 0.13, cz = 0.045;
    for (const s of [-1, 1]) stick(gg, P(-0.28 + s * 0.06, Yb + 0.08, cz - 0.02), P(-0.28 + s * 0.09, Yb + 0.005, cz), 0.012 * k, 0.012 * k, tone(red, '#4a1010'));
    const [ccx, ccy] = P(-0.28, Yb + 0.15, cz), cr = 0.12 * k;
    gg.beginPath(); gg.arc(ccx + 6, ccy - 4, cr, 0, TAU); gg.fillStyle = hex(red, -40); gg.fill(); gg.strokeStyle = '#4a1010'; gg.lineWidth = 2.5; gg.stroke();
    gg.beginPath(); gg.arc(ccx, ccy, cr, 0, TAU); gg.fillStyle = vgrad(gg, ccy - cr, ccy + cr, [[0, hex(red, 24)], [1, hex(red, -16)]]); gg.fill(); gg.stroke();
    gg.beginPath(); gg.arc(ccx, ccy, cr * 0.78, 0, TAU); gg.fillStyle = vgrad(gg, ccy - cr, ccy + cr, [[0, '#fbf4e6'], [1, '#e8dcc6']]); gg.fill(); gg.strokeStyle = '#7a5a4a'; gg.lineWidth = 2; gg.stroke();
    gg.strokeStyle = '#2a1e18'; gg.lineCap = 'round'; gg.lineWidth = 4;
    gg.beginPath(); gg.moveTo(ccx, ccy); gg.lineTo(ccx, ccy - cr * 0.55); gg.moveTo(ccx, ccy); gg.lineTo(ccx + cr * 0.4, ccy); gg.stroke();
    // 책 다섯 (책등 띠 · 윗면 종이)
    [[green, 0.12, 0.3], [green, 0.19, 0.28], [red, 0.26, 0.29], [navy, 0.33, 0.31], [navy, 0.4, 0.27]].forEach(([c, x, h], i) => {
      const bl = mix(hex(c, -80), '#141418', 0.4);
      cube(gg, P, [x - 0.032, x + 0.032], [Yb, Yb + h], [-0.14, 0.1], tone(c, bl));
      facePath(gg, topRect(P, x - 0.024, x + 0.024, Yb + h, -0.13, 0.095), PAPER);
      for (const v of [h - 0.06, h - 0.1]) facePath(gg, frontRect(P, x - 0.026, x + 0.026, Yb + v, Yb + v + 0.012, 0.1), hex(c, 50));
      facePath(gg, frontRect(P, x - 0.014, x + 0.014, Yb + 0.06 + (i % 2) * 0.02, Yb + 0.1 + (i % 2) * 0.02, 0.1), rgba('#f6e7b0', 0.75));
    });
    board(0.62, 1.76, 0.46, 5);
    // 위: 갈색 부엉이 · 초록 사진 액자
    const Y = 0.62, ow = '#8a5a34', oL = '#3a2210';
    const [ox, oy] = P(-0.62, Y + 0.085, 0.02), [, hy] = P(-0.62, Y + 0.17, 0.02), R = 0.085 * k;
    gg.lineWidth = 3; gg.strokeStyle = oL;
    for (const s of [-1, 1]) { gg.beginPath(); gg.moveTo(ox + s * R * 0.45, hy - R * 0.55); gg.lineTo(ox + s * R * 0.75, hy - R * 1.3); gg.lineTo(ox + s * R * 0.95, hy - R * 0.4); gg.closePath(); gg.fillStyle = hex(ow, -10); gg.fill(); gg.stroke(); }
    gg.beginPath(); gg.ellipse(ox, oy, R, R * 1.05, 0, 0, TAU); gg.fillStyle = vgrad(gg, oy - R, oy + R, [[0, hex(ow, 20)], [1, hex(ow, -20)]]); gg.fill(); gg.stroke();
    gg.beginPath(); gg.ellipse(ox, hy, R * 1.05, R * 0.85, 0, 0, TAU); gg.fillStyle = vgrad(gg, hy - R, hy + R, [[0, hex(ow, 28)], [1, ow]]); gg.fill(); gg.stroke();
    gg.beginPath(); gg.ellipse(ox, oy + R * 0.2, R * 0.5, R * 0.6, 0, 0, TAU); gg.fillStyle = '#b88458'; gg.fill();
    for (const s of [-1, 1]) {
      gg.beginPath(); gg.arc(ox + s * R * 0.42, hy, R * 0.34, 0, TAU); gg.fillStyle = '#d8b07c'; gg.fill(); gg.strokeStyle = oL; gg.lineWidth = 2; gg.stroke();
      gg.beginPath(); gg.arc(ox + s * R * 0.42, hy, R * 0.15, 0, TAU); gg.fillStyle = '#2a1e18'; gg.fill();
    }
    gg.beginPath(); gg.moveTo(ox - 5, hy + R * 0.25); gg.lineTo(ox + 5, hy + R * 0.25); gg.lineTo(ox, hy + R * 0.45); gg.closePath(); gg.fillStyle = '#e0a040'; gg.fill();
    // 액자: 뒤 받침 · 초록 테 · 하늘 · 들판
    const fx = -0.36, fz = 0.03;
    cube(gg, P, [fx - 0.015, fx + 0.015], [Y, Y + 0.14], [fz - 0.09, fz - 0.03], tone(hex(green, -20), '#172419'));
    const fr = frontRect(P, fx - 0.085, fx + 0.085, Y, Y + 0.2, fz);
    facePath(gg, fr, [hex(green, 24), hex(green, -10)], '#172419', 3);
    facePath(gg, frontRect(P, fx - 0.06, fx + 0.06, Y + 0.03, Y + 0.175, fz), vgrad(gg, ...[P(0, Y + 0.175, fz)[1], P(0, Y + 0.03, fz)[1]], [[0, '#bfe2f0'], [1, '#8cc4dc']]));
    facePath(gg, frontRect(P, fx - 0.06, fx + 0.06, Y + 0.03, Y + 0.08, fz), '#6a9a50');
    shine(gg, ...P(fx - 0.04, Y + 0.16, fz), ...P(fx + 0.01, Y + 0.11, fz), 4, 0.5);
  });
}

// ---------- ㉙ 화이트 철망 벽선반: 흰 철망 판 · 앞 장식 띠 · 삼각 받침 둘 · 다육 화분 · 회색 통 ----------
function wireWallShelf(g, item) {
  const [wh, pot, gray, plant] = item.colors || ['#f2f2f0', '#8a6a48', '#8a8e96', '#6fa84a'];
  // 벽 쪽 z -0.5 · 앞 -0.2 → 그림에서는 가운데 0 (z + 0.35) · 맨 아래 = 벽 쪽 받침 아래끝 1.08
  const k = 930, V = view(k, 0.3, 0, 1.08 + 0.3 * 0.46), P = (x, y, z) => V(x, y, z + 0.35);
  const line = '#9a9ea6', Wt = { front: [hex(wh, 6), hex(wh, -16)], top: ['#ffffff', hex(wh, 0)], side: [hex(wh, -22), hex(wh, -36)], line };
  const ZB = -0.5, D = 0.3, Wd = 0.84, Y = 1.4, zc = ZB + D / 2, zf = ZB + D;
  outlined(g, '#6c7078', 6, (gg) => {
    // 받침 (벽 세로대 + 비스듬한 팔)
    const bracket = (x) => {
      cube(gg, P, [x - 0.015, x + 0.015], [Y - 0.32, Y - 0.03], [ZB, ZB + 0.02], Wt);
      const b = 0.011, A = [Y - 0.29, ZB + 0.02], B = [Y - 0.045, zf - 0.03];
      facePath(gg, [P(x + b, A[0] - b, A[1]), P(x + b, A[0] + b, A[1]), P(x + b, B[0] + b, B[1]), P(x + b, B[0] - b, B[1])], Wt.side, line);
      facePath(gg, [P(x - b, A[0] - b, A[1]), P(x + b, A[0] - b, A[1]), P(x + b, B[0] - b, B[1]), P(x - b, B[0] - b, B[1])], Wt.front, line);
      cube(gg, P, [x - 0.03, x + 0.03], [Y - 0.2, Y - 0.16], [ZB, ZB + 0.012], { ...Wt, front: ['#e2e2e0', '#cfcfcd'] });
    };
    bracket(-0.34); bracket(0.34);
    // 판: 테두리 → 윗면 철망 (구멍 격자) → 앞 장식 띠
    cube(gg, P, [-Wd / 2, Wd / 2], [Y - 0.035, Y], [ZB, zf], Wt, { front: false });
    const top = topRect(P, -Wd / 2 + 0.03, Wd / 2 - 0.03, Y, ZB + 0.03, zf - 0.03);
    gg.save(); poly(gg, top); gg.clip();
    for (let i = 0; i < 16; i++) for (let j = 0; j < 5; j++) {
      const x = -Wd / 2 + 0.03 + (i + 0.5) * ((Wd - 0.06) / 16), z = ZB + 0.03 + (j + 0.5) * ((D - 0.06) / 5);
      const [hx, hy] = P(x + (j % 2) * 0.012, Y, z);
      gg.beginPath(); gg.ellipse(hx, hy, 0.016 * k, 0.012 * k, -0.35, 0, TAU); gg.fillStyle = '#c4c8cc'; gg.fill();
      gg.beginPath(); gg.ellipse(hx + 2, hy + 1, 0.009 * k, 0.006 * k, -0.35, 0, TAU); gg.fillStyle = '#a6aab0'; gg.fill();
    }
    gg.restore();
    poly(gg, top); gg.strokeStyle = line; gg.lineWidth = 2.5; gg.stroke();
    const band = frontRect(P, -Wd / 2, Wd / 2, Y - 0.07, Y, zf);
    facePath(gg, band, Wt.front, line);
    gg.save(); poly(gg, band); gg.clip();
    for (let i = 0; i < 14; i++) {
      const [bx, by] = P(-Wd / 2 + 0.03 + i * 0.06, Y - 0.035, zf);
      gg.beginPath(); gg.arc(bx, by, 0.017 * k, 0.2, TAU - 0.6); gg.strokeStyle = '#b0b4ba'; gg.lineWidth = 3; gg.stroke();
    }
    gg.restore();
    shine(gg, ...P(-Wd / 2 + 0.04, Y - 0.012, zf), ...P(Wd / 2 - 0.2, Y - 0.012, zf), 3, 0.7);
    // 위: 다육 화분 · 회색 통
    canister(gg, P, 0.17, Y, zc, 0.09, 0.2, gray);
    succulentPot(gg, P, k, -0.18, Y, zc + 0.01, pot, plant);
  });
}

// ---------- ㉚ 블랙 철제 미니 진열대: 검정 철망 판 · 양끝 다리 · 다육 화분 · 회색 통 ----------
function miniStand(g, item) {
  const [iron, pot, gray, plant] = item.colors || ['#1e1e22', '#8a6a48', '#8a8e96', '#6fa84a'];
  const Wd = 0.84, D = 0.38, Y = 0.3, k = 940, P = view(k, D - 0.02), I = IRON(iron);
  outlined(g, OUTLINE(iron), 6, (gg) => {
    const leg = (sx, sz) => cube(gg, P, [sx * (Wd / 2 - 0.03) - 0.02, sx * (Wd / 2 - 0.03) + 0.02], [0, Y - 0.04], [sz * (D / 2 - 0.03) - 0.02, sz * (D / 2 - 0.03) + 0.02], I);
    leg(-1, -1); leg(1, -1);
    for (const sx of [-1, 1]) cube(gg, P, [sx * (Wd / 2 - 0.03) - 0.02, sx * (Wd / 2 - 0.03) + 0.02], [0, 0.035], [-D / 2 + 0.01, D / 2 - 0.01], I);
    leg(-1, 1); leg(1, 1);
    // 판: 테두리 → 윗면 철망 (어두운 바탕 + 밝은 마름모 무늬) → 앞 테
    cube(gg, P, [-Wd / 2, Wd / 2], [Y - 0.045, Y], [-D / 2, D / 2], I, { front: false });
    const top = topRect(P, -Wd / 2 + 0.035, Wd / 2 - 0.035, Y, -D / 2 + 0.035, D / 2 - 0.035);
    facePath(gg, top, ['#121216', '#18181c']);
    gg.save(); poly(gg, top); gg.clip();
    for (let i = 0; i < 13; i++) for (let j = 0; j < 5; j++) {
      const x = -Wd / 2 + 0.035 + (i + 0.5) * ((Wd - 0.07) / 13) + (j % 2 ? 0.024 : 0), z = -D / 2 + 0.035 + (j + 0.5) * ((D - 0.07) / 5);
      const [hx, hy] = P(x, Y, z), r = 0.019 * k;
      gg.beginPath(); gg.ellipse(hx, hy, r, r * 0.55, -0.25, 0, TAU); gg.fillStyle = j % 2 ? '#c8c8c4' : '#dcdcd6'; gg.fill();
    }
    gg.restore();
    facePath(gg, frontRect(P, -Wd / 2, Wd / 2, Y - 0.045, Y, D / 2), I.front, I.line);
    shine(gg, ...P(-Wd / 2 + 0.03, Y - 0.01, D / 2), ...P(Wd / 2 - 0.25, Y - 0.01, D / 2), 3, 0.25);
    canister(gg, P, 0.18, Y, 0, 0.09, 0.2, gray);
    succulentPot(gg, P, k, -0.2, Y, 0.02, pot, plant);
  });
}

export const WOOD_LOUNGE_PAINTERS = {
  wood_iron_side_stool: (g, S, item) => sideStool(g, item),
  wood_iron_low_table: (g, S, item) => lowTable(g, item),
  wood_iron_tv_stand: (g, S, item) => tvStand(g, item),
  wood_oval_low_table: (g, S, item) => ovalTable(g, item),
  wood_round_stool: (g, S, item) => roundStool(g, item),
  log_wall_shelf: (g, S, item) => logShelf(g, item),
  white_wire_wall_shelf: (g, S, item) => wireWallShelf(g, item),
  black_iron_mini_stand: (g, S, item) => miniStand(g, item),
};
