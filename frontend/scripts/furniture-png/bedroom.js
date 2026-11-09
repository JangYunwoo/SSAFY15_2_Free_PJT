// 논현 가구 그림 4차 [침실 · 큰 원목 가구] 4종: 원목 통나무 침대 · 원목 벽 선반장 · 원목 앤티크 서랍장 · 원목 라이팅 데스크
//  정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 + 오른쪽 옆면) · 3D 모형과 같은 치수(m) · 조각 묶음마다 바깥 윤곽 (outlined)
//  넷 모두 옅은 원목 한 벌: 같은 결 (grain) · 같은 윤곽 색 (woodLine · OUTLINE)
import { S, TAU, BASE_Y, hex, rgba, mix, poly, vgrad, hgrad, OUTLINE, shine, ellipse } from './kit.js';
import { QUILT_PATTERNS, drawQuiltPattern } from '../../src/game/furnitureModels/quiltPatterns.js';

// ---------- 투영 · 면 도구 (livingRoom.js 와 같은 방식) ----------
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
const sideRect = (P, x, y0, y1, z0, z1) => [P(x, y0, z1), P(x, y0, z0), P(x, y1, z0), P(x, y1, z1)];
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
// 가로 원 (투영하면 기운 타원) · 볼록 껍질
const ring = (P, x, y, z, rx, rz, n = 48) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; return P(x + Math.cos(a) * rx, y, z + Math.sin(a) * rz); });
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function line(g, col, w, path) { g.save(); g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); path(); g.stroke(); g.restore(); }
// 둥근 모서리 다각형
function rpoly(g, pts, r) {
  const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  g.beginPath(); const m0 = mid(pts[n - 1], pts[0]); g.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; g.arcTo(p[0], p[1], ...mid(p, q), r); }
  g.closePath();
}

// ---------- 통나무 ----------
// 서 있는 통나무 (x, z · y0 ~ y1 · 반지름 r): 옆으로 밝음 → 그늘 · 세로 결 · 둥글게 깎은 테 · 단면 (나이테)
function postLog(g, P, x, z, y0, y1, r, c, cut, grainC) {
  const B = ring(P, x, y0, z, r, r), T = ring(P, x, y1 - 0.035, z, r, r), H = hull([...B, ...T]);
  const xs = H.map((p) => p[0]), a = Math.min(...xs), b = Math.max(...xs);
  poly(g, H); g.fillStyle = hgrad(g, a, b, [[0, c.front[0]], [0.35, hex(c.front[0], 6)], [1, c.side[1]]]); g.fill();
  g.lineJoin = 'round'; g.strokeStyle = c.line; g.lineWidth = 2.5; g.stroke();
  grain(g, H, rgba(grainC, 0.7), 4, x * 7 + z, true);
  // 깎은 테 (위로 좁아짐) · 단면
  const T2 = ring(P, x, y1, z, r - 0.022, r - 0.022), H2 = hull([...T, ...T2]);
  poly(g, H2); g.fillStyle = hgrad(g, a, b, [[0, c.top[0]], [1, c.side[0]]]); g.fill(); g.strokeStyle = c.line; g.lineWidth = 2.5; g.stroke();
  poly(g, T2); g.fillStyle = cut; g.fill(); g.stroke();
  const [cx, cy] = P(x, y1, z);
  for (const f of [0.42, 0.75]) { poly(g, ring(P, x, y1, z, (r - 0.022) * f, (r - 0.022) * f, 24)); g.strokeStyle = rgba(grainC, 0.95); g.lineWidth = 2.5; g.stroke(); }
  ellipse(g, cx - 4, cy, 2.5, 2, rgba(grainC, 0.9));
}
// 누운 통나무 (화면 점 A → B · 반지름 w px): 위 밝음 → 아래 그늘 (축에 직각) · 길게 흐르는 결
function lyingLog(g, A, B, w, c, grainC) {
  const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
  const s = ny < 0 ? -1 : 1, ux = nx * s, uy = ny * s; // u = 아래쪽 법선
  const pts = [[A[0] - ux * w, A[1] - uy * w], [B[0] - ux * w, B[1] - uy * w], [B[0] + ux * w, B[1] + uy * w], [A[0] + ux * w, A[1] + uy * w]];
  poly(g, pts);
  const gr = g.createLinearGradient(A[0] - ux * w, A[1] - uy * w, A[0] + ux * w, A[1] + uy * w);
  gr.addColorStop(0, c.top[0]); gr.addColorStop(0.35, c.front[0]); gr.addColorStop(1, c.side[1]);
  g.fillStyle = gr; g.fill();
  g.lineJoin = 'round'; g.strokeStyle = c.line; g.lineWidth = 2.5; g.stroke();
  // 결 2 줄 · 위 빛
  for (const [f, a] of [[-0.15, 0.6], [0.4, 0.5]]) line(g, rgba(grainC, a), 2, () => { g.moveTo(A[0] + ux * w * f + dx * 0.08, A[1] + uy * w * f + dy * 0.08); g.bezierCurveTo(A[0] + dx * 0.4 + ux * w * (f + 0.1), A[1] + dy * 0.4 + uy * w * (f + 0.1), A[0] + dx * 0.6 + ux * w * (f - 0.1), A[1] + dy * 0.6 + uy * w * (f - 0.1), A[0] + dx * 0.92 + ux * w * f, A[1] + dy * 0.92 + uy * w * f); });
  line(g, rgba('#ffffff', 0.4), 3, () => { g.moveTo(A[0] - ux * w * 0.6 + dx * 0.05, A[1] - uy * w * 0.6 + dy * 0.05); g.lineTo(A[0] - ux * w * 0.6 + dx * 0.7, A[1] - uy * w * 0.6 + dy * 0.7); });
}

// ---------- ① 원목 통나무 침대 ----------
// 장미 무늬 한 장 (256 × 256 · 이어 붙으면 이음매 없음) → createPattern
function rosePattern(g, base, shade, rose, roseS, leaf) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), w = 256;
  x.fillStyle = base; x.fillRect(0, 0, w, w);
  x.globalAlpha = 0.22; x.fillStyle = shade;
  for (let i = 0; i < w; i += 8) x.fillRect(0, i, w, 2);
  x.globalAlpha = 1;
  const wrap = (px, py, fn) => { for (const sx of [-w, 0, w]) for (const sy of [-w, 0, w]) fn(px + sx, py + sy); };
  const leafAt = (px, py, a, L, W) => wrap(px, py, (qx, qy) => {
    x.save(); x.translate(qx, qy); x.rotate(a); x.beginPath(); x.moveTo(0, 0);
    x.quadraticCurveTo(L * 0.5, -W, L, 0); x.quadraticCurveTo(L * 0.5, W, 0, 0); x.fillStyle = leaf; x.fill();
    x.strokeStyle = rgba(hex(leaf, 30), 0.7); x.lineWidth = 1.5; x.beginPath(); x.moveTo(3, 0); x.lineTo(L * 0.8, 0); x.stroke(); x.restore();
  });
  const roseAt = (px, py, R) => {
    for (const a of [0.4, 2.5, 4.4]) leafAt(px + Math.cos(a) * R * 0.7, py + Math.sin(a) * R * 0.7, a, R * 1.3, R * 0.45);
    wrap(px, py, (qx, qy) => {
      x.fillStyle = rose; x.beginPath(); x.arc(qx, qy, R, 0, TAU); x.fill();
      x.fillStyle = rgba('#ffffff', 0.25); x.beginPath(); x.arc(qx - R * 0.3, qy - R * 0.35, R * 0.45, 0, TAU); x.fill();
      x.strokeStyle = roseS; x.lineWidth = R * 0.15; x.lineCap = 'round';
      x.beginPath(); x.arc(qx, qy, R * 0.62, 0.3, 4.6); x.stroke();
      x.beginPath(); x.arc(qx + R * 0.08, qy - R * 0.05, R * 0.3, 2.2, 7.2); x.stroke();
      x.fillStyle = roseS; x.beginPath(); x.arc(qx, qy, R * 0.14, 0, TAU); x.fill();
    });
  };
  for (const [px, py, a] of [[200, 60, 0.6], [60, 180, 3.6], [150, 236, 5.2], [236, 160, 2.2]]) for (let k = 0; k < 3; k++) leafAt(px + k * 7 * Math.cos(a), py + k * 7 * Math.sin(a), a + (k % 2 ? 0.6 : -0.6), 18, 7);
  roseAt(64, 70, 26); roseAt(190, 120, 22); roseAt(110, 196, 24); roseAt(236, 236, 16);
  return g.createPattern(c, 'repeat');
}
// 무늬 면 채우기: 면 위 (u, v) 축을 화면 벡터로 (무늬 한 장 = T m) · 그 위에 그늘 덧칠
function patFace(g, pat, pts, o, eu, ev, T, shadeFill) {
  const s = 1 / 256 * T;
  pat.setTransform(new DOMMatrix([eu[0] * s, eu[1] * s, ev[0] * s, ev[1] * s, o[0], o[1]]));
  poly(g, pts); g.fillStyle = pat; g.fill();
  if (shadeFill) { g.fillStyle = shadeFill; g.fill(); }
}
// 무늬 이불 덩어리 (둥근 바깥 윤곽 · 윗면 · 오른쪽 옆면 · 앞면 모두 무늬)
function quiltBox(g, P, k, ox, oy, [x0, x1], [y0, y1], [z0, z1], pat, shade, r, { T = 0.9, front = true } = {}) {
  const sil = [P(x0, y0, z1), P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1)];
  g.save(); rpoly(g, sil, r); g.clip();
  const ex = [k, 0], ez = [-k * ox, k * oy], ey = [0, -k];  // 세상 +x · +z · +y 1m 의 화면 벡터
  const neg = (v) => [-v[0], -v[1]];
  const top = topRect(P, x0, x1, y1, z0, z1), side = sideRect(P, x1, y0, y1, z0, z1), fr = frontRect(P, x0, x1, y0, y1, z1);
  const ys = (pts) => pts.map((p) => p[1]), xs = (pts) => pts.map((p) => p[0]);
  patFace(g, pat, side, P(x1, y1, z1), neg(ez), neg(ey), T, hgrad(g, Math.min(...xs(side)), Math.max(...xs(side)), [[0, rgba(shade, 0.35)], [1, rgba(shade, 0.6)]]));
  patFace(g, pat, top, P(x0, y1, z0), ex, ez, T, vgrad(g, Math.min(...ys(top)), Math.max(...ys(top)), [[0, rgba('#ffffff', 0.05)], [1, rgba('#ffffff', 0.14)]]));
  if (front) patFace(g, pat, fr, P(x0, y1, z1), ex, neg(ey), T, vgrad(g, Math.min(...ys(fr)), Math.max(...ys(fr)), [[0, rgba(shade, 0.05)], [1, rgba(shade, 0.45)]]));
  // 둥근 모서리 빛 띠
  const [a, b, c] = [P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0)];
  line(g, rgba('#ffffff', 0.18), 14, () => { g.moveTo(a[0] + 18, a[1] + 2); g.lineTo(b[0] - 12, b[1] + 2); g.lineTo(c[0] - 8, c[1] + 10); });
  g.restore();
}
// 장미 말고 다른 이불 무늬 한 장 → createPattern
function quiltPattern(g, pattern, base, shade, a, b) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  drawQuiltPattern(c.getContext('2d'), pattern, base, shade, a, b);
  return g.createPattern(c, 'repeat');
}
function logBedSageFloral(g, item, pattern = 'rose') {
  const [log, logS, grainC, cut, quilt, quiltS, rose, roseS, leaf, sheet] = item.colors;
  const ox = 0.18, oy = 0.42, k = 336, P = view(k, 3, { ox, oy, zf: 1.5 });
  const ln = woodLine(log), L = tone(log, ln), LS = tone(logS, ln), OL = OUTLINE(log), QL = mix(hex(quiltS, -34), '#5a4a38', 0.3);
  const PX = 0.88, ZH = -1.38, ZF = 1.38, PR = 0.1;
  const pat = QUILT_PATTERNS.includes(pattern) ? quiltPattern(g, pattern, quilt, quiltS, rose, roseS) : rosePattern(g, quilt, quiltS, rose, roseS, leaf);
  // 머리 쪽: 머리판 통나무 3 단 → 기둥 2
  outlined(g, OL, 6, (gg) => {
    for (const [y, r] of [[0.52, 0.075], [0.67, 0.072], [0.82, 0.07]]) lyingLog(gg, P(-PX, y, ZH), P(PX, y, ZH), r * k, L, grainC);
    for (const s of [-1, 1]) postLog(gg, P, s * PX, ZH, 0, 1.0, PR, L, cut, grainC);
  });
  // 오른쪽 옆 가로대 (뒤 → 앞) · 매트리스 받침 · 흰 시트 매트리스
  outlined(g, OL, 6, (gg) => {
    lyingLog(gg, P(-PX, 0.26, ZH), P(-PX, 0.26, ZF), 0.07 * k, LS, grainC);
    cube(gg, P, [-0.83, 0.83], [0.22, 0.28], [-1.31, 1.31], LS);
    const sl = mix(OUTLINE(sheet), '#7a7468', 0.3);
    gg.save(); rpoly(gg, [P(-0.8, 0.27, 1.3), P(0.8, 0.27, 1.3), P(0.8, 0.27, -1.3), P(0.8, 0.45, -1.3), P(-0.8, 0.45, -1.3), P(-0.8, 0.45, 1.3)], 16);
    gg.fillStyle = sheet; gg.fill(); gg.strokeStyle = sl; gg.lineWidth = 3; gg.stroke(); gg.clip();
    facePath(gg, sideRect(P, 0.8, 0.27, 0.45, -1.3, 1.3), [hex(sheet, -14), hex(sheet, -26)]);
    facePath(gg, topRect(P, -0.8, 0.8, 0.45, -1.3, 1.3), [hex(sheet, 4), sheet]);
    gg.restore();
  });
  // 베개 2 (같은 무늬 · 머리판에 기댐)
  for (const x of [-0.38, 0.38]) outlined(g, QL, 5, (gg) => {
    gg.save(); const [cx, cy] = P(x, 0.6, -1.17); gg.translate(cx, cy); gg.rotate(x < 0 ? -0.04 : 0.04); gg.translate(-cx, -cy);
    quiltBox(gg, P, k, ox, oy, [x - 0.3, x + 0.3], [0.47, 0.74], [-1.27, -1.1], pat, quiltS, 26, { T: 0.7 });
    gg.restore();
  });
  // 이불 (앞 2/3 · 옆으로 늘어짐) · 머리 쪽 접힌 끝
  outlined(g, QL, 6, (gg) => {
    quiltBox(gg, P, k, ox, oy, [-0.86, 0.86], [0.33, 0.48], [-0.42, 1.34], pat, quiltS, 22);
    const A = P(-0.86, 0.475, -0.42), B = P(0.86, 0.475, -0.42), w = 0.05 * k;
    gg.save(); poly(gg, [[A[0], A[1] - w], [B[0], B[1] - w], [B[0], B[1] + w], [A[0], A[1] + w]]); gg.clip();
    patFace(gg, pat, [[A[0], A[1] - w], [B[0], B[1] - w], [B[0], B[1] + w], [A[0], A[1] + w]], A, [k, 0], [0, k], 0.9, vgrad(gg, A[1] - w, A[1] + w, [[0, rgba('#ffffff', 0.15)], [1, rgba(quiltS, 0.5)]]));
    gg.restore();
    line(gg, rgba(hex(quiltS, -30), 0.6), 3, () => { gg.moveTo(A[0] + 10, A[1] + w); gg.lineTo(B[0] - 4, B[1] + w); });
  });
  // 오른쪽 옆 가로대 (이불 아래로 보임)
  outlined(g, OL, 6, (gg) => lyingLog(gg, P(PX, 0.26, ZH + 0.1), P(PX, 0.26, ZF), 0.07 * k, LS, grainC));
  // 발 쪽: 아래 · 위 통나무 → 세로 살 4 → 기둥 2
  outlined(g, OL, 6, (gg) => {
    lyingLog(gg, P(-PX, 0.3, ZF), P(PX, 0.3, ZF), 0.065 * k, LS, grainC);
    for (const x of [-0.48, -0.16, 0.16, 0.48]) lyingLog(gg, P(x, 0.3, ZF), P(x, 0.62, ZF), 0.042 * k, L, grainC);
    lyingLog(gg, P(-PX, 0.62, ZF), P(PX, 0.62, ZF), 0.07 * k, L, grainC);
    for (const s of [-1, 1]) postLog(gg, P, s * PX, ZF, 0, 0.75, PR, L, cut, grainC);
  });
}

// ---------- ② 원목 벽 선반장 ----------
//  아래 수납장 (여닫이 2) · 넓은 단 (윗면 0.75) · 뒤판 (세로 널) · 왼쪽 옆판 안쪽 · 선반 2 (1.3 · 1.8) · 오른쪽 옆판 (아래 둥글게 나옴) · 갓판
function woodWallHutch(g, item) {
  const [wood, shade, hi] = item.colors;
  const k = 312, P = view(k, 0.95, { zf: 0.45 }), ln = woodLine(wood), W = tone(wood, ln), Sh = tone(shade, ln), Hi = tone(hi, ln, 0.7);
  const XI = 0.93, ZB = -0.5, gr = rgba(shade, 0.4);
  // 옆판 모양 (z, y): 단 위에서 z 0.42 까지 나왔다 둥글게 0.25 로 들어감
  const sideShape = (x) => { const pts = [P(x, 0.75, ZB), P(x, 0.75, 0.42)]; for (let i = 1; i <= 10; i++) { const t = i / 10, u = 1 - t; pts.push(P(x, u * u * 0.75 + 2 * u * t * 0.98 + t * t * 1.05, u * u * 0.42 + 2 * u * t * 0.42 + t * t * 0.26)); } pts.push(P(x, 2.26, 0.26), P(x, 2.26, ZB)); return pts; };
  outlined(g, OUTLINE(wood), 6, (gg) => {
    // 아래 수납장: 받침 · 몸통 · 문 2 · 손잡이
    cube(gg, P, [-0.95, 0.95], [0, 0.08], [-0.49, 0.37], Sh, { top: false });
    cube(gg, P, [-0.98, 0.98], [0.08, 0.7], [-0.5, 0.4], W, { top: false });
    for (const s of [-1, 1]) {
      const cx = s * 0.47;
      facePath(gg, frontRect(P, cx - 0.44, cx + 0.44, 0.14, 0.64, 0.41), Hi.front, ln, 3);
      facePath(gg, frontRect(P, cx - 0.35, cx + 0.35, 0.22, 0.56, 0.41), [hex(wood, 10), hex(wood, -8)], rgba(ln, 0.7), 2.5);
      grain(gg, frontRect(P, cx - 0.35, cx + 0.35, 0.22, 0.56, 0.41), gr, 5, s + 3, true);
      const [a, b] = P(s * 0.1, 0.48, 0.42);
      ellipse(gg, a + 2, b + 3, 12, 12, rgba('#3a2a18', 0.22)); gg.beginPath(); gg.arc(a, b, 10, 0, TAU);
      gg.fillStyle = hgrad(gg, a - 10, a + 10, [[0, hex(shade, 4)], [1, hex(shade, -36)]]); gg.fill(); gg.strokeStyle = ln; gg.lineWidth = 2.5; gg.stroke(); ellipse(gg, a - 3, b - 3, 3, 2.5, rgba('#ffffff', 0.55));
    }
    // 넓은 단 (윗면 0.75 · z -0.5 ~ 0.45)
    cube(gg, P, [-1, 1], [0.7, 0.75], [ZB, 0.45], W);
    grain(gg, topRect(P, -1, 1, 0.75, ZB, 0.45), rgba(shade, 0.45), 5, 2, false);
    shine(gg, ...P(-0.95, 0.75, 0.43), ...P(0.7, 0.75, 0.43), 3, 0.45);
  });
  outlined(g, OUTLINE(wood), 6, (gg) => {
    // 뒤판 · 세로 널 홈
    const back = frontRect(P, -XI, XI, 0.75, 2.26, ZB + 0.03);
    facePath(gg, back, [hex(shade, 10), hex(shade, -2)], ln);
    for (const x of [-0.62, -0.31, 0, 0.31, 0.62]) {
      line(gg, rgba(hex(shade, -36), 0.6), 3, () => { gg.moveTo(...P(x, 2.25, ZB + 0.03)); gg.lineTo(...P(x, 0.76, ZB + 0.03)); });
      line(gg, rgba('#ffffff', 0.25), 2, () => { gg.moveTo(...P(x + 0.012, 2.25, ZB + 0.03)); gg.lineTo(...P(x + 0.012, 0.76, ZB + 0.03)); });
    }
    grain(gg, back, rgba(hex(shade, -20), 0.3), 14, 5, true);
    // 왼쪽 옆판 안쪽 면 (오른쪽을 봄 · 그늘) · 앞 모서리
    facePath(gg, sideShape(-XI), [hex(shade, -4), hex(shade, -16)], ln);
    // 선반 2 (윗면 1.3 · 1.8)
    for (const y of [1.3, 1.8]) {
      cube(gg, P, [-XI, XI], [y - 0.04, y], [ZB + 0.03, 0.25], W, { side: false });
      grain(gg, topRect(P, -XI, XI, y, ZB + 0.03, 0.25), rgba(shade, 0.45), 4, y * 3, false);
      shine(gg, ...P(-XI + 0.04, y, 0.24), ...P(0.6, y, 0.24), 3, 0.4);
    }
    // 오른쪽 옆판 (바깥 면 · 앞 모서리 두께)
    const outer = sideShape(XI + 0.05);
    facePath(gg, outer, W.side, ln);
    grain(gg, outer, rgba(hex(shade, -24), 0.35), 6, 7, false);
    const edgeL = sideShape(XI).slice(1, -1), edgeR = sideShape(XI + 0.05).slice(1, -1);
    facePath(gg, [...edgeL, ...edgeR.reverse()], W.front, ln);
    // 꼭대기 갓판 · 앞 몰딩
    cube(gg, P, [-0.98, 0.98], [2.21, 2.26], [ZB, 0.33], Sh, { top: false });
    cube(gg, P, [-1, 1], [2.26, 2.31], [ZB, 0.34], W);
    grain(gg, topRect(P, -1, 1, 2.31, ZB, 0.34), rgba(shade, 0.4), 4, 9, false);
    shine(gg, ...P(-0.95, 2.31, 0.33), ...P(0.6, 2.31, 0.33), 3, 0.45);
  });
}

// ---------- ③ 원목 앤티크 서랍장 ----------
//  물결 앞면 (가운데 볼록 · 양옆 오목 · 끝 볼록) · 서랍 2 × 2 · 갈색 고리 손잡이 · 열쇠 구멍 · 물결 앞치마 · 휜 다리 · 나무 상판 0.80 · 유리판 0.82
const front = (x) => 0.33 + 0.045 * Math.cos((Math.PI * x) / 0.6);
const frontD = (x) => -0.045 * (Math.PI / 0.6) * Math.sin((Math.PI * x) / 0.6);
function antiqueChest(g, item) {
  const [wood, shade, knob, glassC] = item.colors;
  const k = 390, P = view(k, 0.85, { zf: 0.4 }), ln = woodLine(wood), W = tone(wood, ln), Sh = tone(shade, ln);
  const HX = 0.88, ZB = -0.4, Y0 = 0.2, Y1 = 0.74, N = 48;
  const xsAt = (x0, x1) => Array.from({ length: N + 1 }, (_, i) => x0 + ((x1 - x0) * i) / N);
  const curve = (x0, x1, y, off = 0) => xsAt(x0, x1).map((x) => P(x, y, front(x) + off));
  // 앞면 칠: 볼록한 곳 밝게 · 오목한 곳 그늘 (가로 그라데이션)
  const frontFill = (gg, x0, x1, base, d = 1) => { const a = P(x0, 0, 0)[0], b = P(x1, 0, 0)[0], gr2 = gg.createLinearGradient(a, 0, b, 0); for (let i = 0; i <= 12; i++) { const x = x0 + ((x1 - x0) * i) / 12, t = -frontD(x) * 2.2; gr2.addColorStop(i / 12, hex(base, Math.round((8 + t * 16) * d))); } return gr2; };
  outlined(g, OUTLINE(wood), 6, (gg) => {
    // 휜 다리 4 (뒤 → 앞): 무릎 바깥 · 발목 안 · 둥근 발
    const leg = (sx, back) => {
      const x = sx * (HX - 0.06), z = back ? ZB + 0.06 : front(x) - 0.07, oz = back ? -1 : 1;
      const at = (kk, y) => P(x + sx * kk * 0.7, y, z + oz * kk * 0.7);
      const path = [[0, Y0 + 0.02, 0.04], [0.03, 0.15, 0.036], [-0.005, 0.07, 0.022], [0.02, 0.03, 0.03]].map(([kk, y, r]) => [...at(kk, y), r * k]);
      const L = [], R = [];
      for (let i = 0; i < path.length; i++) { const [px, py, r] = path[i]; L.push([px - r, py]); R.push([px + r, py]); }
      gg.beginPath(); gg.moveTo(...L[0]);
      gg.bezierCurveTo(L[1][0], L[1][1], L[2][0], L[2][1], L[3][0], L[3][1]); gg.lineTo(...R[3]);
      gg.bezierCurveTo(R[2][0], R[2][1], R[1][0], R[1][1], R[0][0], R[0][1]); gg.closePath();
      gg.fillStyle = hgrad(gg, L[1][0], R[1][0], [[0, W.front[0]], [1, W.side[1]]]); gg.fill(); gg.strokeStyle = ln; gg.lineWidth = 2.5; gg.stroke();
      const [fx, fy] = at(0.022, 0.024); ellipse(gg, fx, fy, 0.045 * k, 0.026 * k, W.front[1]); gg.stroke();
    };
    leg(-1, 1); leg(1, 1);
    // 오른쪽 옆면 · 옆 앞치마
    facePath(gg, sideRect(P, HX, Y0, Y1, ZB, front(HX)), W.side, ln);
    facePath(gg, [P(HX, Y0, front(HX) - 0.02), P(HX, Y0, ZB + 0.02), P(HX, 0.14, ZB + 0.04), P(HX, 0.12, -0.04), P(HX, 0.14, front(HX) - 0.06)], Sh.side, ln);
    // 앞치마 (물결 · 가운데 낮게)
    const ap = [P(-HX + 0.04, Y0, 0.3), P(HX - 0.04, Y0, 0.3)];
    for (let i = 0; i <= 24; i++) { const x = HX - 0.04 - ((2 * HX - 0.08) * i) / 24, ax = Math.abs(x); ap.push(P(x, ax > 0.2 ? 0.13 + 0.03 * Math.sin(((ax - 0.2) / (HX - 0.24)) * Math.PI) : 0.08 + 0.07 * (ax / 0.2) ** 2, 0.3)); }
    facePath(gg, ap, [hex(wood, 4), hex(shade, -6)], ln);
    leg(-1, 0); leg(1, 0);
    // 몸 앞면 (물결)
    const fr = [...curve(-HX, HX, Y0), ...curve(-HX, HX, Y1).reverse()];
    poly(gg, fr); gg.fillStyle = frontFill(gg, -HX, HX, wood); gg.fill(); gg.strokeStyle = ln; gg.lineWidth = 3; gg.stroke();
    grain(gg, fr, rgba(shade, 0.35), 16, 3, true);
    // 서랍 나눔: 가로 홈 (물결) · 가운데 세로 홈 · 위 · 아래 테
    for (const [y, w, c] of [[0.47, 4, rgba(hex(shade, -40), 0.75)], [Y0 + 0.035, 3, rgba(ln, 0.45)], [Y1 - 0.03, 3, rgba(ln, 0.45)]]) line(gg, c, w, () => { const p = curve(-HX + 0.03, HX - 0.03, y, 0.003); gg.moveTo(...p[0]); p.forEach((q) => gg.lineTo(...q)); });
    line(gg, rgba('#ffffff', 0.35), 2, () => { const p = curve(-HX + 0.05, HX - 0.05, 0.462, 0.003); gg.moveTo(...p[0]); p.forEach((q) => gg.lineTo(...q)); });
    line(gg, rgba(hex(shade, -40), 0.75), 4, () => { gg.moveTo(...P(0, Y1 - 0.035, front(0))); gg.lineTo(...P(0, Y0 + 0.04, front(0))); });
    // 손잡이 (갈색 반고리 · 받침 2) · 열쇠 구멍
    for (const x of [-0.45, 0.45]) for (const y of [0.33, 0.6]) {
      const [hx, hy] = P(x, y + 0.012, front(x) + 0.01), r = 0.055 * k, sq = Math.cos(Math.atan(frontD(x)));
      line(gg, rgba('#3a2a18', 0.25), 7, () => gg.ellipse(hx + 2, hy + 4, r * sq, r * 0.8, 0, 0.1, Math.PI - 0.1));
      line(gg, hex(knob, -40), 9, () => gg.ellipse(hx, hy, r * sq, r * 0.8, 0, 0.05, Math.PI - 0.05));
      line(gg, knob, 5, () => gg.ellipse(hx, hy, r * sq, r * 0.8, 0, 0.05, Math.PI - 0.05));
      line(gg, rgba('#ffffff', 0.4), 2, () => gg.ellipse(hx, hy, r * sq, r * 0.8, 0, 0.4, 1.2));
      for (const d of [-1, 1]) { ellipse(gg, hx + d * r * sq, hy, 7, 7, hex(knob, -30)); ellipse(gg, hx + d * r * sq, hy, 5, 5, knob); ellipse(gg, hx + d * r * sq - 1.5, hy - 1.5, 2, 1.6, rgba('#ffffff', 0.5)); }
      const [kx, ky] = P(x, y + 0.075, front(x) + 0.01);
      ellipse(gg, kx, ky, 8, 9, hex(knob, 10)); ellipse(gg, kx, ky - 1, 3, 3, hex(knob, -60)); gg.beginPath(); gg.moveTo(kx - 2, ky); gg.lineTo(kx + 2, ky); gg.lineTo(kx + 1, ky + 5); gg.lineTo(kx - 1, ky + 5); gg.closePath(); gg.fill();
    }
    // 나무 상판 (윗면 0.80 · 조금 나옴): 앞 두께 (물결) · 오른쪽 두께 · 윗면
    const top = (y, off, hx, zb) => [...xsAt(-hx, hx).map((x) => P(x, y, front(x) + off)), P(hx, y, zb), P(-hx, y, zb)];
    const edge = [...curve(-HX - 0.06, HX + 0.06, Y1, 0.05), ...curve(-HX - 0.06, HX + 0.06, 0.8, 0.05).reverse()];
    facePath(gg, [P(HX + 0.06, Y1, front(HX + 0.06) + 0.05), P(HX + 0.06, Y1, ZB - 0.04), P(HX + 0.06, 0.8, ZB - 0.04), P(HX + 0.06, 0.8, front(HX + 0.06) + 0.05)], W.side, ln);
    poly(gg, edge); gg.fillStyle = frontFill(gg, -HX - 0.06, HX + 0.06, wood, 0.7); gg.fill(); gg.strokeStyle = ln; gg.lineWidth = 2.5; gg.stroke();
    const T = top(0.8, 0.05, HX + 0.06, ZB - 0.04);
    facePath(gg, T, W.top, ln);
    grain(gg, T, rgba(shade, 0.5), 6, 2, false);
    // 유리판 (윗면 0.82 · 반투명 · 흰 빛): 앞 두께 띠 → 윗면
    const G = top(0.82, 0.045, HX + 0.055, ZB - 0.035);
    const gEdge = [...curve(-HX - 0.055, HX + 0.055, 0.8, 0.045), ...curve(-HX - 0.055, HX + 0.055, 0.82, 0.045).reverse()];
    poly(gg, gEdge); gg.fillStyle = rgba(mix(glassC, '#7a9a90', 0.35), 0.55); gg.fill();
    poly(gg, G); gg.fillStyle = rgba(glassC, 0.38); gg.fill(); gg.strokeStyle = rgba(mix(glassC, '#5a7a70', 0.5), 0.7); gg.lineWidth = 2.5; gg.stroke();
    const gl = (x0, z0, x1, z1, w, a) => shine(gg, ...P(x0, 0.82, z0), ...P(x1, 0.82, z1), w, a);
    gl(-0.7, 0.3, -0.35, -0.3, 10, 0.4); gl(-0.5, 0.3, -0.25, -0.12, 5, 0.35); gl(0.4, 0.33, 0.62, -0.05, 7, 0.3);
    line(gg, rgba('#ffffff', 0.6), 3, () => { const p = curve(-HX, HX - 0.2, 0.82, 0.04); gg.moveTo(...p[0]); p.forEach((q) => gg.lineTo(...q)); });
  });
}

// ---------- ④ 원목 라이팅 데스크 ----------
//  상판 (윗면 0.62 · 다리 밖으로 조금 나옴) · 오른쪽 아래 서랍 1 · 왼쪽 열린 칸 (바닥판) · 네모 다리 4 · 옆 가로대
function woodWritingDesk(g, item) {
  const [wood, shade] = item.colors;
  const k = 400, P = view(k, 0.96), ln = woodLine(wood), W = tone(wood, ln), Sh = tone(shade, ln);
  const LX = 0.88, LZ = 0.38, Y1 = 0.62, YT = 0.585, l = 0.0375;
  outlined(g, OUTLINE(wood), 6, (gg) => {
    // 뒤 다리 2 · 옆 가로대 (오른쪽만 보임) · 뒤 앞치마
    for (const sx of [-1, 1]) cube(gg, P, [sx * LX - l, sx * LX + l], [0, YT], [-LZ - l, -LZ + l], W, { top: false });
    cube(gg, P, [-LX, LX], [YT - 0.09, YT], [-LZ - 0.015, -LZ + 0.015], Sh, { top: false, side: false });
    cube(gg, P, [LX - 0.02, LX + 0.02], [0.115, 0.165], [-LZ, LZ], Sh, { front: false });
    cube(gg, P, [-LX - 0.02, -LX + 0.02], [0.115, 0.165], [-LZ, LZ], Sh, { front: false, side: false });
    // 왼쪽 열린 칸: 바닥판 (윗면 0.445) · 안쪽 그늘
    facePath(gg, frontRect(P, -0.9, 0.2, 0.445, YT, -LZ + 0.015), [hex(shade, -10), hex(shade, -20)], ln);
    cube(gg, P, [-0.9, 0.18], [0.415, 0.445], [-0.37, 0.37], Sh, { side: false });
    grain(gg, topRect(P, -0.9, 0.18, 0.445, -0.37, 0.37), rgba(shade, 0.45), 3, 4, false);
    // 오른쪽 서랍 통 · 앞판 · 손잡이
    cube(gg, P, [0.2, 0.86], [0.425, YT], [-0.37, 0.37], W, { top: false });
    facePath(gg, frontRect(P, 0.24, 0.82, 0.445, 0.56, 0.375), [hex(wood, 22), hex(wood, 2)], ln, 3);
    grain(gg, frontRect(P, 0.24, 0.82, 0.445, 0.56, 0.375), rgba(shade, 0.35), 3, 6, false);
    const [a, b] = P(0.53, 0.5, 0.39);
    ellipse(gg, a + 2, b + 3, 14, 10, rgba('#3a2a18', 0.22)); gg.beginPath(); gg.ellipse(a, b, 13, 9, 0, 0, TAU);
    gg.fillStyle = hgrad(gg, a - 13, a + 13, [[0, hex(shade, 4)], [1, hex(shade, -36)]]); gg.fill(); gg.strokeStyle = ln; gg.lineWidth = 2.5; gg.stroke(); ellipse(gg, a - 4, b - 3, 4, 2.5, rgba('#ffffff', 0.55));
    // 앞 다리 2 · 옆 앞치마 (오른쪽)
    cube(gg, P, [LX - 0.015, LX + 0.015], [YT - 0.09, YT], [-LZ, LZ], W, { top: false, front: false });
    for (const sx of [-1, 1]) {
      cube(gg, P, [sx * LX - l, sx * LX + l], [0, YT], [LZ - l, LZ + l], W, { top: false });
      grain(gg, frontRect(P, sx * LX - l, sx * LX + l, 0, YT, LZ + l), rgba(shade, 0.45), 2, sx + 5, true);
    }
    // 상판 (윗면 0.62) · 결 · 앞 모서리 빛
    cube(gg, P, [-0.99, 0.99], [YT, Y1], [-0.48, 0.48], W);
    grain(gg, topRect(P, -0.99, 0.99, Y1, -0.48, 0.48), rgba(shade, 0.5), 7, 2, false);
    shine(gg, ...P(-0.95, Y1, 0.46), ...P(0.7, Y1, 0.46), 4, 0.45);
    shine(gg, ...P(-0.95, Y1 - 0.012, 0.48), ...P(0.9, Y1 - 0.012, 0.48), 2.5, 0.3);
  });
}

export const BEDROOM_PAINTERS = {
  log_bed_sage_floral: (g, S_, item) => logBedSageFloral(g, item),
  ...Object.fromEntries(QUILT_PATTERNS.map((p) => [`log_bed_${p}`, (g, S_, item) => logBedSageFloral(g, item, p)])),
  wood_wall_hutch: (g, S_, item) => woodWallHutch(g, item),
  antique_chest: (g, S_, item) => antiqueChest(g, item),
  wood_writing_desk: (g, S_, item) => woodWritingDesk(g, item),
};
