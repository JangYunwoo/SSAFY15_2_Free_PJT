// 논현 가구 [수납] 그림: 다크우드 옷장 · 다크우드 뷰로 책상 · 원목 철제 서랍장 · 원목 철제 왜건
//  정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 띠 + 오른쪽 옆면) · 3D 모형과 같은 치수(m)로 그림
import { S, TAU, BASE_Y, hex, rgba, mix, poly, vgrad, OUTLINE, shine } from './kit.js';

const DW = { wood: '#2e2824', shade: '#1c1714', hi: '#4a403a', brass: '#b8934a' };
const WI = { wood: '#e3c27a', shade: '#c9a35c', iron: '#1e1e22', wheel: '#2a2a2e', navy: '#2f4a6e', green: '#4e7a5a', gray: '#8a8e96' };

// 투영: 뒤(-z)로 갈수록 위 · 오른쪽 (앞 아래 모서리가 BASE_Y) · k = 1m 의 픽셀 · wx = 그림 가로 가운데 맞춤 (m)
function view(k, D, wx = 0) {
  const ox = 0.2, oy = 0.46, zf = D / 2, cx = S / 2 - k * (D * ox / 2 + wx);
  return (x, y, z) => [cx + k * (x + (zf - z) * ox), BASE_Y - k * (y + (zf - z) * oy)];
}
// 면 색: 앞 (위 밝음 → 아래 그늘) · 윗면 (가장 밝음) · 옆 (어두움)
const tone = (c, line, d = 1) => ({ front: [hex(c, 14 * d), hex(c, -12 * d)], top: [hex(c, 34 * d), hex(c, 18 * d)], side: [hex(c, -20 * d), hex(c, -36 * d)], line });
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
// 앞면(z) 위 사각형 · 옆면(x) 위 사각형
const frontRect = (P, x0, x1, y0, y1, z) => [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)];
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
// 아치 판 경로 (앞면 z · 밑 가운데 cx, y0 · 어깨 hs 위로 둥근 어깨 → 가운데 작게 솟은 꼭지) — 3D archShape 와 같은 모양
function archPath(g, P, cx, y0, w, h, hs, z) {
  const x = w / 2, q = (dx, dy) => P(cx + dx, y0 + dy, z), u = h - hs;
  g.beginPath(); g.moveTo(...q(-x, 0)); g.lineTo(...q(x, 0)); g.lineTo(...q(x, hs));
  g.bezierCurveTo(...q(x, hs + u * 0.8), ...q(x * 0.6, h - u * 0.12), ...q(x * 0.3, h - u * 0.12));
  g.quadraticCurveTo(...q(x * 0.12, h - u * 0.04), ...q(0, h));
  g.quadraticCurveTo(...q(-x * 0.12, h - u * 0.04), ...q(-x * 0.3, h - u * 0.12));
  g.bezierCurveTo(...q(-x * 0.6, h - u * 0.12), ...q(-x, hs + u * 0.8), ...q(-x, hs));
  g.closePath();
}
// 황동 고리 손잡이: 받침 둘 + 아래로 처진 반원 고리 (반짝)
function bail(g, P, x, y, z, r, brass) {
  const [cx, cy] = P(x, y, z), [ex] = P(x + r, y, z), R = ex - cx;
  g.lineCap = 'round';
  g.strokeStyle = hex(brass, -70); g.lineWidth = R * 0.34; g.beginPath(); g.arc(cx, cy + 2, R, 0.05, Math.PI - 0.05); g.stroke();
  g.strokeStyle = brass; g.lineWidth = R * 0.22; g.beginPath(); g.arc(cx, cy, R, 0.05, Math.PI - 0.05); g.stroke();
  g.strokeStyle = rgba('#fff4d0', 0.7); g.lineWidth = R * 0.08; g.beginPath(); g.arc(cx, cy - 1, R, 0.5, 1.6); g.stroke();
  for (const s of [-1, 1]) knob(g, cx + s * R, cy, R * 0.3, brass);
}
// 동그란 황동 꼭지 (반짝 점)
function knob(g, x, y, r, c, sy = 1) {
  g.beginPath(); g.ellipse(x, y, r, r * sy, 0, 0, TAU);
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4 * sy, r * 0.1, x, y, r);
  gr.addColorStop(0, hex(c, 60)); gr.addColorStop(0.6, c); gr.addColorStop(1, hex(c, -50));
  g.fillStyle = gr; g.fill(); g.strokeStyle = hex(c, -90); g.lineWidth = 2.5; g.stroke();
}

// ---------- ① 다크우드 옷장: 받침 다리 · 가로 서랍 · 아치 조각 여닫이문 2 · 황동 손잡이 · 꼭대기 몰딩 ----------
function wardrobe(g) {
  const { wood, shade, hi, brass } = DW, P = view(362, 0.86), zf = 0.36, hw = 0.82;
  const line = '#100c0a', T = tone(wood, line), H = { ...tone(hi, line), front: [hex(hi, 12), hex(hi, -10)] };
  const S2 = { ...tone(shade, line) };
  outlined(g, OUTLINE(wood), 6, (g) => {
    // 받침 다리 (뒤 → 앞)
    const fx = hw - 0.07;
    for (const [sx, sz] of [[1, -1], [-1, 1], [1, 1]]) cube(g, P, [sx * fx - 0.08, sx * fx + 0.08], [0, 0.1], [sz * 0.3 - 0.08, sz * 0.3 + 0.08], S2);
    cube(g, P, [-hw - 0.05, hw + 0.05], [0.09, 0.19], [-0.39, 0.39], T); // 받침
    cube(g, P, [-hw, hw], [0.19, 0.55], [-0.36, 0.36], T); // 서랍 칸
    // 서랍: 홈 + 앞판 (가로 결) + 황동 고리 둘
    facePath(g, frontRect(P, -hw + 0.1, hw - 0.1, 0.235, 0.505, zf), shade);
    const dr = frontRect(P, -hw + 0.12, hw - 0.12, 0.25, 0.49, zf);
    facePath(g, dr, T.front, line); grain(g, dr, rgba(hi, 0.35), 4, 1, false);
    shine(g, ...P(-hw + 0.16, 0.475, zf), ...P(hw - 0.3, 0.475, zf), 3, 0.12);
    for (const sx of [-1, 1]) bail(g, P, sx * 0.38, 0.41, zf, 0.075, brass);
    cube(g, P, [-hw - 0.05, hw + 0.05], [0.55, 0.61], [-0.4, 0.4], H); // 가운데 몰딩 턱
    cube(g, P, [-hw, hw], [0.61, 1.82], [-0.36, 0.36], T); // 위 몸통
    // 옆면 홈 판
    facePath(g, sideRect(P, hw, 0.69, 1.74, -0.28, 0.28), hex(shade, -4));
    facePath(g, sideRect(P, hw, 0.73, 1.7, -0.24, 0.24), [hex(wood, -8), hex(wood, -26)], line, 2);
    // 여닫이문 둘
    facePath(g, frontRect(P, -0.03, 0.03, 0.655, 1.775, zf), shade);
    for (const sx of [-1, 1]) {
      const dx = sx * 0.395, door = frontRect(P, dx - 0.385, dx + 0.385, 0.655, 1.775, zf);
      facePath(g, door, T.front, line); grain(g, door, rgba(hi, 0.3), 7, sx + 3);
      // 조각 아치: 그늘 홈 → 밝은 턱 → 판 (위 밝음) → 안쪽 결 · 가장자리 빛
      archPath(g, P, dx, 0.74, 0.58, 0.96, 0.64, zf); g.fillStyle = shade; g.fill();
      archPath(g, P, dx, 0.775, 0.51, 0.89, 0.6, zf); g.fillStyle = vgrad(g, P(0, 1.66, zf)[1], P(0, 0.78, zf)[1], [[0, hex(hi, 18)], [1, hi]]); g.fill();
      archPath(g, P, dx, 0.815, 0.43, 0.81, 0.545, zf);
      g.fillStyle = vgrad(g, P(0, 1.62, zf)[1], P(0, 0.82, zf)[1], [[0, hex(wood, 16)], [1, hex(wood, -6)]]); g.fill();
      g.strokeStyle = line; g.lineWidth = 2; g.stroke();
      g.save(); archPath(g, P, dx, 0.815, 0.43, 0.81, 0.545, zf); g.clip(); grain(g, frontRect(P, dx - 0.22, dx + 0.22, 0.8, 1.63, zf), rgba(hi, 0.4), 4, sx * 5); g.restore();
      g.save(); g.strokeStyle = rgba('#ffffff', 0.12); g.lineWidth = 4; archPath(g, P, dx - 0.012, 0.83, 0.39, 0.77, 0.52, zf); g.stroke(); g.restore();
      // 황동 손잡이: 작은 판 + 아래로 늘어진 물방울 꼭지
      const [bx, by] = P(sx * 0.07, 1.26, zf), [, b2] = P(0, 1.31, zf);
      g.fillStyle = brass; g.strokeStyle = hex(brass, -90); g.lineWidth = 2.5;
      g.beginPath(); g.roundRect(bx - 8, b2, 16, by - b2 + 6, 6); g.fill(); g.stroke();
      knob(g, bx, P(0, 1.185, zf)[1], 11, brass, 1.9);
    }
    // 꼭대기 몰딩: 그늘 띠 → 밝은 턱 → 넓은 뚜껑 (윗면 결 · 앞 모서리 빛)
    cube(g, P, [-hw - 0.02, hw + 0.02], [1.82, 1.87], [-0.375, 0.375], S2);
    cube(g, P, [-hw - 0.06, hw + 0.06], [1.865, 1.915], [-0.4, 0.4], H);
    const cw = hw + 0.1;
    cube(g, P, [-cw, cw], [1.91, 2.0], [-0.43, 0.43], { ...T, top: [hex(wood, 30), hex(wood, 18)] });
    const top = [P(-cw, 2.0, 0.43), P(cw, 2.0, 0.43), P(cw, 2.0, -0.43), P(-cw, 2.0, -0.43)];
    grain(g, top, rgba(hi, 0.45), 6, 9, false);
    shine(g, ...P(-cw + 0.08, 2.0, 0.38), ...P(cw - 0.4, 2.0, 0.38), 4, 0.14);
  });
}

// ---------- ② 다크우드 뷰로 책상: 받침 다리 · 여닫이문 2 · 서랍 · 비스듬히 닫힌 앞뚜껑 ----------
function bureau(g) {
  const { wood, shade, hi, brass } = DW, P = view(560, 0.62), zf = 0.29;
  const line = '#100c0a', T = tone(wood, line), H = tone(hi, line), S2 = tone(shade, line);
  outlined(g, OUTLINE(wood), 6, (g) => {
    for (const [sx, sz] of [[1, -1], [-1, 1], [1, 1]]) cube(g, P, [sx * 0.39 - 0.05, sx * 0.39 + 0.05], [0, 0.07], [sz * 0.24 - 0.05, sz * 0.24 + 0.05], S2);
    cube(g, P, [-0.47, 0.47], [0.06, 0.14], [-0.31, 0.31], T); // 받침
    cube(g, P, [-0.44, 0.44], [0.14, 0.52], [-0.29, 0.29], T); // 아래 몸통
    // 여닫이문 둘 + 홈 판 + 황동 꼭지
    facePath(g, frontRect(P, -0.02, 0.02, 0.16, 0.5, zf), shade);
    for (const sx of [-1, 1]) {
      const dx = sx * 0.21, door = frontRect(P, dx - 0.195, dx + 0.195, 0.16, 0.5, zf);
      facePath(g, door, T.front, line); grain(g, door, rgba(hi, 0.3), 4, sx + 2);
      facePath(g, frontRect(P, dx - 0.15, dx + 0.15, 0.21, 0.45, zf), shade);
      const pn = frontRect(P, dx - 0.13, dx + 0.13, 0.23, 0.43, zf);
      facePath(g, pn, [hex(hi, 14), hex(hi, -6)], line, 2);
      shine(g, ...P(dx - 0.11, 0.415, zf), ...P(dx + 0.08, 0.415, zf), 3, 0.15);
      knob(g, ...P(sx * 0.045, 0.34, zf), 13, brass);
    }
    cube(g, P, [-0.46, 0.46], [0.52, 0.56], [-0.31, 0.31], H); // 몰딩 턱
    cube(g, P, [-0.44, 0.44], [0.56, 0.72], [-0.29, 0.29], T); // 서랍 칸
    facePath(g, frontRect(P, -0.315, 0.315, 0.575, 0.705, zf), shade);
    const dr = frontRect(P, -0.3, 0.3, 0.59, 0.69, zf);
    facePath(g, dr, T.front, line); grain(g, dr, rgba(hi, 0.35), 2, 4, false);
    bail(g, P, 0, 0.66, zf, 0.055, brass);
    // 앞뚜껑 받침대 (서랍 양옆 작은 판 + 황동 꼭지)
    for (const sx of [-1, 1]) {
      facePath(g, frontRect(P, sx * 0.375 - 0.042, sx * 0.375 + 0.042, 0.6, 0.68, zf), H.front, line, 2);
      knob(g, ...P(sx * 0.375, 0.64, zf), 9, brass);
    }
    cube(g, P, [-0.45, 0.45], [0.72, 0.75], [-0.3, 0.3], H); // 몰딩 턱
    // 위 비스듬한 몸통: 오른쪽 옆 모양 · 아래 곧은 띠 · 경사면 · 꼭대기 판
    const prof = [[0.28, 0.75], [0.28, 0.8], [-0.04, 1.2], [-0.28, 1.2], [-0.28, 0.75]];
    facePath(g, prof.map(([z, y]) => P(0.43, y, z)), T.side, line);
    facePath(g, frontRect(P, -0.43, 0.43, 0.75, 0.8, 0.28), T.front, line);
    const slope = [P(-0.43, 0.8, 0.28), P(0.43, 0.8, 0.28), P(0.43, 1.2, -0.04), P(-0.43, 1.2, -0.04)];
    facePath(g, slope, [hex(wood, 22), hex(wood, 6)], line);
    cube(g, P, [-0.46, 0.46], [1.2, 1.245], [-0.29, 0.01], H); // 꼭대기 판
    // 앞뚜껑 판: 경사면 위 (u = 가로 · v = 경사 0 아래 → 1 위) · 홈 판 · 열쇠 구멍
    const L = (x, v, n = 0.02) => P(x, 0.8 + 0.4 * v + n * 0.625, 0.28 - 0.32 * v + n * 0.781);
    const lidR = (x0, x1, v0, v1, n) => [L(x0, v0, n), L(x1, v0, n), L(x1, v1, n), L(x0, v1, n)];
    facePath(g, lidR(-0.4, 0.4, 0.02, 0.98, 0.0), hex(shade, 0));
    const lid = lidR(-0.4, 0.4, 0.02, 0.98, 0.035);
    facePath(g, lid, [hex(wood, 26), hex(wood, 10)], line); grain(g, lid, rgba(hi, 0.4), 5, 7, false);
    facePath(g, lidR(-0.31, 0.31, 0.16, 0.82, 0.035), shade);
    const pn = lidR(-0.29, 0.29, 0.2, 0.78, 0.04);
    facePath(g, pn, [hex(hi, 26), hex(hi, 6)], line, 2);
    shine(g, ...L(-0.26, 0.74, 0.04), ...L(0.15, 0.74, 0.04), 3, 0.15);
    const [kx, ky] = L(0, 0.9, 0.04);
    g.fillStyle = brass; g.strokeStyle = hex(brass, -90); g.lineWidth = 2.5;
    g.beginPath(); g.roundRect(kx - 12, ky - 9, 24, 18, 5); g.fill(); g.stroke();
    g.fillStyle = shade; g.beginPath(); g.arc(kx, ky - 2, 3.5, 0, TAU); g.fill(); g.fillRect(kx - 1.5, ky - 1, 3, 6);
  });
}

// ---------- ⑪ 원목 철제 서랍장: 검정 쇠 틀 · 원목 서랍 2 · 검정 막대 손잡이 · 원목 상판 ----------
function ironDrawers(g) {
  const { wood, shade, iron } = WI, P = view(780, 0.68), zf = 0.285;
  const line = mix(hex(wood, -110), '#3a2a18', 0.4), W = tone(wood, line), Sh = tone(shade, line);
  const I = { front: [hex(iron, 26), iron], top: [hex(iron, 40), hex(iron, 30)], side: [hex(iron, 6), hex(iron, -6)], line: '#08080a' };
  outlined(g, OUTLINE(iron), 6, (gg) => {
    const leg = (sx, sz) => cube(gg, P, [sx * 0.375 - 0.025, sx * 0.375 + 0.025], [0, 0.74], [sz * zf - 0.025, sz * zf + 0.025], I);
    leg(1, -1);
    cube(gg, P, [-0.35, 0.35], [0.12, 0.72], [-0.27, 0.27], Sh); // 몸통
    // 옆 원목 판 둘 (오른쪽 옆면)
    for (const [y0, y1] of [[0.12, 0.42], [0.42, 0.72]]) {
      const sp = sideRect(P, 0.36, y0, y1, -0.26, 0.26);
      facePath(gg, sp, [hex(wood, -6), hex(wood, -24)], line, 2); grain(gg, sp, rgba(shade, 0.5), 5, y0 * 10);
    }
    // 옆 쇠 가로대 (아래 · 가운데 · 위)
    for (const y of [0.1, 0.42, 0.72]) cube(gg, P, [0.355, 0.395], [y - 0.02, y + 0.02], [-0.26, 0.26], I, { top: y < 0.7 });
    leg(-1, 1); leg(1, 1);
    for (const y of [0.1, 0.72]) cube(gg, P, [-0.35, 0.35], [y - 0.02, y + 0.02], [zf - 0.02, zf + 0.02], I, { side: false });
    // 서랍 둘: 앞판 (그라데이션 · 결) · 막대 손잡이
    for (const y of [0.275, 0.565]) {
      const dr = frontRect(P, -0.34, 0.34, y - 0.13, y + 0.13, zf + 0.02);
      facePath(gg, dr, W.front, line, 3); grain(gg, dr, rgba(shade, 0.55), 4, y * 9, false);
      shine(gg, ...P(-0.3, y + 0.11, zf + 0.02), ...P(0.25, y + 0.11, zf + 0.02), 3, 0.25);
      const [ax, ay] = P(-0.12, y, zf + 0.02), [bx] = P(0.12, y, zf + 0.02);
      gg.lineCap = 'round'; gg.lineJoin = 'round';
      gg.strokeStyle = rgba('#000000', 0.25); gg.lineWidth = 16; gg.beginPath(); gg.moveTo(ax, ay - 2); gg.lineTo(ax + 6, ay + 14); gg.lineTo(bx - 6, ay + 14); gg.lineTo(bx, ay - 2); gg.stroke();
      gg.strokeStyle = iron; gg.lineWidth = 13; gg.beginPath(); gg.moveTo(ax, ay - 6); gg.lineTo(ax + 6, ay + 8); gg.lineTo(bx - 6, ay + 8); gg.lineTo(bx, ay - 6); gg.stroke();
      gg.strokeStyle = rgba('#ffffff', 0.25); gg.lineWidth = 3; gg.beginPath(); gg.moveTo(ax + 12, ay + 4); gg.lineTo(bx - 12, ay + 4); gg.stroke();
    }
    // 상판: 두꺼운 원목 (윗면 결 · 앞 모서리 빛)
    cube(gg, P, [-0.43, 0.43], [0.74, 0.8], [-0.34, 0.34], W);
    const top = [P(-0.43, 0.8, 0.34), P(0.43, 0.8, 0.34), P(0.43, 0.8, -0.34), P(-0.43, 0.8, -0.34)];
    grain(gg, top, rgba(shade, 0.55), 7, 3, false);
    shine(gg, ...P(-0.4, 0.8, 0.32), ...P(0.3, 0.8, 0.32), 4, 0.35);
  });
}

// ---------- ⑦ 원목 철제 왜건: 원목 상판 · 검정 쇠 틀 · 바퀴 4 · 오른쪽 밀대 · 아래 쟁반 (책 · 상자) ----------
function wagon(g) {
  const { wood, shade, iron, wheel, navy, green, gray } = WI, P = view(760, 0.6, 0.04), lx = 0.33, lz = 0.24;
  const line = mix(hex(wood, -110), '#3a2a18', 0.4), W = tone(wood, line), Sh = tone(shade, line);
  const I = { front: [hex(iron, 26), iron], top: [hex(iron, 40), hex(iron, 30)], side: [hex(iron, 6), hex(iron, -6)], line: '#08080a' };
  outlined(g, OUTLINE(iron), 6, (gg) => {
    const caster = (x, z) => {
      cube(gg, P, [x - 0.025, x + 0.025], [0.07, 0.13], [z - 0.015, z + 0.015], I);
      const [cx, cy] = P(x, 0.05, z), r = 0.05 * 760;
      gg.beginPath(); gg.ellipse(cx, cy, r * 0.62, r, 0, 0, TAU);
      gg.fillStyle = vgrad(gg, cy - r, cy + r, [[0, hex(wheel, 30)], [1, hex(wheel, -8)]]); gg.fill();
      gg.strokeStyle = '#08080a'; gg.lineWidth = 2.5; gg.stroke();
      gg.beginPath(); gg.ellipse(cx, cy, r * 0.22, r * 0.36, 0, 0, TAU); gg.fillStyle = hex(wheel, 40); gg.fill();
    };
    const leg = (sx, sz) => cube(gg, P, [sx * lx - 0.02, sx * lx + 0.02], [0.11, 0.75], [sz * lz - 0.02, sz * lz + 0.02], I);
    caster(-lx, -lz); caster(lx, -lz); leg(-1, -1); leg(1, -1);
    for (const y of [0.2, 0.725]) cube(gg, P, [-lx, lx], [y - 0.018, y + 0.018], [-lz - 0.015, -lz + 0.015], I, { top: false, side: false });
    // 아래 쟁반: 뒤 테두리 → 바닥 → 책 · 상자 → 앞 · 옆 테두리
    cube(gg, P, [-0.32, 0.32], [0.225, 0.315], [-0.237, -0.213], W);
    cube(gg, P, [-0.32, 0.32], [0.215, 0.245], [-0.23, 0.23], Sh);
    const y0 = 0.245;
    cube(gg, P, [-0.28, -0.22], [y0, y0 + 0.3], [-0.12, 0.1], { ...tone(navy, '#141c28') });
    cube(gg, P, [-0.215, -0.145], [y0, y0 + 0.28], [-0.115, 0.095], { ...tone(green, '#172419') });
    // 기댄 책: 비스듬한 상자 (오른쪽으로 기울어 회색 상자에 닿음)
    {
      const a = 0.34, c = Math.cos(a), s = Math.sin(a), bx = -0.15, w = 0.055, h = 0.27, zf2 = 0.1, zb = -0.11;
      const R = (u, v, z) => P(bx + u * c + v * s, y0 + v * c - u * s, z);
      const N = tone(hex(navy, 18), '#141c28');
      facePath(gg, [R(w, 0, zf2), R(w, 0, zb), R(w, h, zb), R(w, h, zf2)], N.side, N.line);
      facePath(gg, [R(0, h, zf2), R(w, h, zf2), R(w, h, zb), R(0, h, zb)], '#f1ead8', N.line);
      facePath(gg, [R(0, 0, zf2), R(w, 0, zf2), R(w, h, zf2), R(0, h, zf2)], N.front, N.line);
    }
    // 책 윗면 종이 · 책등 띠
    for (const [x0, x1, h] of [[-0.272, -0.228, 0.3], [-0.207, -0.153, 0.28]]) facePath(gg, [P(x0, y0 + h, 0.095), P(x1, y0 + h, 0.095), P(x1, y0 + h, -0.11), P(x0, y0 + h, -0.11)], '#f1ead8');
    for (const [x0, x1, c] of [[-0.28, -0.22, navy], [-0.215, -0.145, green]]) for (const v of [0.22, 0.26]) facePath(gg, frontRect(P, x0 + 0.006, x1 - 0.006, y0 + v, y0 + v + 0.012, 0.1), hex(c, 50));
    // 회색 상자 + 뚜껑
    cube(gg, P, [-0.01, 0.25], [y0, y0 + 0.15], [-0.16, 0.16], tone(gray, '#3c3e44'));
    cube(gg, P, [-0.018, 0.258], [y0 + 0.14, y0 + 0.18], [-0.168, 0.168], tone(hex(gray, 20), '#3c3e44'));
    const lbl = frontRect(P, 0.06, 0.18, y0 + 0.04, y0 + 0.1, 0.16);
    facePath(gg, lbl, '#eef0f2', '#3c3e44', 2);
    cube(gg, P, [0.3, 0.32], [0.225, 0.315], [-0.23, 0.23], W, { front: false });
    cube(gg, P, [-0.32, 0.32], [0.225, 0.315], [0.213, 0.237], W);
    grain(gg, frontRect(P, -0.32, 0.32, 0.225, 0.315, 0.237), rgba(shade, 0.6), 2, 5, false);
    // 옆 · 앞 쇠 가로대 · 밀대
    for (const y of [0.2, 0.725]) cube(gg, P, [lx - 0.015, lx + 0.015], [y - 0.018, y + 0.018], [-lz, lz], I, { top: false });
    for (const sz of [-1, 1]) cube(gg, P, [lx, lx + 0.12], [0.585, 0.615], [sz * 0.15 - 0.015, sz * 0.15 + 0.015], I);
    {
      const [hx0, hy0] = P(lx + 0.11, 0.6, -0.17), [hx1, hy1] = P(lx + 0.11, 0.6, 0.17);
      gg.lineCap = 'round'; gg.strokeStyle = '#08080a'; gg.lineWidth = 32; gg.beginPath(); gg.moveTo(hx0, hy0); gg.lineTo(hx1, hy1); gg.stroke();
      gg.strokeStyle = hex(iron, 22); gg.lineWidth = 26; gg.stroke();
      shine(gg, hx0 - 3, hy0 - 6, hx1 - 3, hy1 - 6, 4, 0.25);
    }
    caster(-lx, lz); caster(lx, lz); leg(-1, 1); leg(1, 1);
    for (const y of [0.2, 0.725]) cube(gg, P, [-lx, lx], [y - 0.018, y + 0.018], [lz - 0.015, lz + 0.015], I, { side: false, top: false });
    // 상판 (윗면 결 · 앞 모서리 빛)
    cube(gg, P, [-0.39, 0.39], [0.75, 0.8], [-0.3, 0.3], W);
    const top = [P(-0.39, 0.8, 0.3), P(0.39, 0.8, 0.3), P(0.39, 0.8, -0.3), P(-0.39, 0.8, -0.3)];
    grain(gg, top, rgba(shade, 0.55), 7, 8, false);
    shine(gg, ...P(-0.36, 0.8, 0.28), ...P(0.25, 0.8, 0.28), 4, 0.35);
  });
}

export const STORAGE_PAINTERS = {
  darkwood_wardrobe: (g) => wardrobe(g),
  darkwood_bureau: (g) => bureau(g),
  wood_iron_drawers: (g) => ironDrawers(g),
  wood_iron_wagon: (g) => wagon(g),
};
