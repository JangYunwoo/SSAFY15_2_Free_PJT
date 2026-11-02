// 논현 가구 그림 [다이닝 · 분홍 주방]: 핑크 패널 다이닝 테이블 · 핑크 키친 아일랜드 · 화이트 핑크 주방 수납장 · 핑크 가스레인지 · 화이트 레인지 후드 · 핑크 키친 왜건 · 화이트 식기 선반 · 핑크 셸 체어 · 원목 책 벽선반
//  정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 띠 + 오른쪽 옆면) · 3D 모형과 같은 치수(m) 로 그림 (주방 그림과 같은 투영)
//  분홍 주방 시리즈 (⑮⑲⑳㉑㉖) 는 같은 분홍 세로 홈 판 (groovePanel) · 흰 상판 · 금빛 손잡이 · 바깥 선은 따뜻한 분홍 갈색 (후드만 흰 물건 회색 선)
import { S, TAU, BASE_Y, hex, rgba, mix, poly, rrect, vgrad, hgrad, OUTLINE, shine, ellipse, glow } from './kit.js';
import { paintBook } from './curios.js';

// 시리즈 공통 색 · 선
const PK = { white: '#fbf6f2', panel: '#f2b8bc', groove: '#d9989c', gold: '#d9b25a' };
const PO = OUTLINE(PK.panel); // 바깥 선 (분홍 · 흰 섞인 가구)
const PL = mix(PO, PK.panel, 0.3); // 분홍 면 안쪽 선
const WL = '#b39f9a'; // 흰 면 안쪽 선 (따뜻한 회색)
const COOL = '#76828c'; // 흰 물건 · 유리 테두리
const GL = OUTLINE(PK.gold);

// 투영 맞춤: 범위 (m) 가 그림 안 (가장 긴 쪽 max px) · 가로 가운데 · 바닥 앞 모서리가 BASE_Y · ox 옆으로 · oy 위로 (뒤로 갈수록)
function fit([x0, x1], [y0, y1], [z0, z1], { ox = 0.2, oy = 0.46, max = 860 } = {}) {
  const w = x1 - x0 + (z1 - z0) * ox, h = y1 - y0 + (z1 - z0) * oy, k = max / Math.max(w, h);
  const cx = S / 2 - (k * (x0 + x1 + (z1 - z0) * ox)) / 2;
  const P = (x, y, z) => [cx + k * (x + (z1 - z) * ox), BASE_Y - k * (y - y0 + (z1 - z) * oy)];
  P.k = k; P.ox = ox; return P;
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
const frontRect = (P, x0, x1, y0, y1, z) => [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)];
const sideRect = (P, x, y0, y1, z0, z1) => [P(x, y0, z1), P(x, y0, z0), P(x, y1, z0), P(x, y1, z1)];
const topRect = (P, x0, x1, y, z0, z1) => [P(x0, y, z1), P(x1, y, z1), P(x1, y, z0), P(x0, y, z0)];
function frontBox(g, P, x0, x1, y0, y1, z, fill, line, r = 0, lw = 2.5) {
  const [ax, ay] = P(x0, y1, z), [bx, by] = P(x1, y0, z);
  rrect(g, ax, ay, bx - ax, by - ay, r * P.k); g.fillStyle = fillOf(g, fill, ay, by); g.fill(); stroke(g, line, lw);
}
// 상자: 오른쪽 옆면 → 윗면 → 앞면 (r 이면 앞면 모서리 둥글게)
function cube(g, P, [x0, x1], [y0, y1], [z0, z1], c, { side = true, top = true, front = true, lw, r = 0 } = {}) {
  if (side && P.ox > 0) facePath(g, sideRect(P, x1, y0, y1, z0, z1), c.side, c.line, lw);
  if (top) facePath(g, topRect(P, x0, x1, y1, z0, z1), c.top, c.line, lw);
  if (front) { if (r) frontBox(g, P, x0, x1, y0, y1, z1, c.front, c.line, r, lw); else facePath(g, frontRect(P, x0, x1, y0, y1, z1), c.front, c.line, lw); }
}
// 가로 원 위 한 점 · 원통 옆 끝 각 · 타원 경로 · 원통 옆 경로
const rp = (P, x, y, z, r, t) => P(x + r * Math.cos(t), y, z + r * Math.sin(t));
const edgeT = (P) => Math.atan(-P.ox);
function ellPath(g, P, x, y, z, r) { poly(g, Array.from({ length: 48 }, (_, i) => rp(P, x, y, z, r, (i / 48) * TAU))); }
function cylPath(g, P, x, z, y0, y1, rB, rT = rB) {
  const t0 = edgeT(P), pts = [];
  for (let i = 0; i <= 24; i++) pts.push(rp(P, x, y1, z, rT, t0 - (i / 24) * Math.PI));
  for (let i = 0; i <= 24; i++) pts.push(rp(P, x, y0, z, rB, t0 + Math.PI - (i / 24) * Math.PI));
  poly(g, pts);
}
// 세운 원통: 옆 (왼 밝음 → 오른 그늘) + 윗면 타원
function cyl(g, P, x, z, y0, y1, r, c, { rT = r, line = OUTLINE(c), top = hex(c, 26), lw = 3, noTop = false, fill } = {}) {
  cylPath(g, P, x, z, y0, y1, r, rT);
  const R = Math.max(r, rT), t0 = edgeT(P), [lx] = rp(P, x, y0, z, R, t0 + Math.PI), [rx] = rp(P, x, y0, z, R, t0);
  g.fillStyle = fill ?? hgrad(g, lx, rx, [[0, hex(c, -16)], [0.28, hex(c, 22)], [0.6, c], [1, hex(c, -42)]]); g.fill(); stroke(g, line, lw);
  if (!noTop) { ellPath(g, P, x, y1, z, rT); g.fillStyle = fillOf(g, top, rp(P, x, y1, z, rT, -Math.PI / 2)[1], rp(P, x, y1, z, rT, Math.PI / 2)[1]); g.fill(); stroke(g, line, lw * 0.8); }
}
// 앞을 보는 짧은 원통 (꼭지): 뒤 → 앞 몸통 + 앞 동그라미
function plug(g, P, x, y, z0, z1, r, c, { line = OUTLINE(c), lw = 3 } = {}) {
  const [bx, by] = P(x, y, z0), [fx, fy] = P(x, y, z1), R = r * P.k;
  g.lineCap = 'round';
  g.strokeStyle = line; g.lineWidth = 2 * R + lw * 2; g.beginPath(); g.moveTo(bx, by); g.lineTo(fx, fy); g.stroke();
  g.strokeStyle = hex(c, -30); g.lineWidth = 2 * R; g.stroke();
  g.beginPath(); g.arc(fx, fy, R, 0, TAU);
  const gr = g.createRadialGradient(fx - R * 0.35, fy - R * 0.4, R * 0.1, fx, fy, R); gr.addColorStop(0, hex(c, 40)); gr.addColorStop(1, hex(c, -12));
  g.fillStyle = gr; g.fill(); stroke(g, line, lw);
}
// 굵은 막대 · 굽은 관 (점 목록): 짙은 선 위에 색 선 · 위 밝은 줄
function tube(g, pts, c, w, line = OUTLINE(c), hi = 0.4) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const path = (dy = 0) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y + dy) : g.moveTo(x, y + dy))); };
  for (const [col, lw] of [[line, w + 5], [c, w]]) { g.strokeStyle = col; g.lineWidth = lw; path(); g.stroke(); }
  if (hi && w > 7) { g.strokeStyle = rgba('#ffffff', hi); g.lineWidth = Math.max(2, w * 0.25); path(-w * 0.2); g.stroke(); }
}
const rodBar = (g, a, b, c, w, line, hi) => tube(g, [a, b], c, w, line, hi);
// 바깥 테두리: 따로 그린 그림을 둘레로 번지게 찍어 짙은 선 → 위에 원본
function outlined(g, color, w, draw) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const art = mk(), ring = mk(), r = ring.getContext('2d');
  draw(art.getContext('2d'));
  for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; r.drawImage(art, Math.cos(a) * w, Math.sin(a) * w); }
  r.globalCompositeOperation = 'source-in'; r.fillStyle = color; r.fillRect(0, 0, S, S);
  g.drawImage(ring, 0, 0); g.drawImage(art, 0, 0);
}
// 유리 원통: 반투명 (가장자리 짙고 가운데 옅게) · 테두리 · 반짝 줄
function glassCyl(g, P, x, z, y0, y1, r, c = '#eef4f2') {
  cylPath(g, P, x, z, y0, y1, r, r);
  const t0 = edgeT(P), [lx] = rp(P, x, y0, z, r, t0 + Math.PI), [rx] = rp(P, x, y0, z, r, t0);
  g.fillStyle = hgrad(g, lx, rx, [[0, rgba(hex(c, -40), 0.45)], [0.15, rgba(c, 0.28)], [0.5, rgba(c, 0.22)], [0.85, rgba(c, 0.3)], [1, rgba(hex(c, -50), 0.45)]]); g.fill();
  stroke(g, rgba(COOL, 0.9), 3);
  const [ax, ay] = rp(P, x, y1, z, r * 0.6, Math.PI * 0.75), [, by] = rp(P, x, y0, z, r * 0.6, Math.PI * 0.75);
  shine(g, ax, ay + 8, ax, by - 6, Math.max(3, r * P.k * 0.16), 0.65);
}

// ── 분홍 세로 홈 판 (시리즈 공통): 두께 면 (앞판은 오른 옆 · 윗면 / 옆판은 앞 · 윗면) → 홈 면 (판 그라데이션 + 짙은 홈 줄 + 오른쪽 밝은 줄)
//    side: 오른쪽(+x)을 보는 옆판 (홈 면은 x1) · 아니면 앞(+z)을 보는 앞판 (홈 면은 z1)
function groovePanel(g, P, [x0, x1], [y0, y1], [z0, z1], { panel = PK.panel, groove = PK.groove, line = PL, side = false, pitch = 0.075, inset = 0.035, lw = 2.5 } = {}) {
  const T = tone(panel, line);
  cube(g, P, [x0, x1], [y0, y1], [z0, z1], T, { front: side, side: !side, lw });
  const at = side ? (u, y) => P(x1, y, u) : (u, y) => P(u, y, z1);
  const [a, b] = side ? [z1, z0] : [x0, x1];
  facePath(g, [at(a, y0), at(b, y0), at(b, y1), at(a, y1)], side ? T.side : T.front, line, lw);
  const n = Math.max(1, Math.round(Math.abs(b - a) / pitch) - 1), k = P.k, du = Math.sign(b - a) * 0.009;
  g.lineCap = 'round';
  for (let i = 1; i <= n; i++) {
    const u = a + ((b - a) * i) / (n + 1);
    for (const [uu, col, w] of [[u, side ? hex(groove, -18) : groove, Math.max(3, 0.014 * k)], [u + du, rgba('#ffffff', side ? 0.25 : 0.45), Math.max(1.5, 0.006 * k)]]) {
      const [ax, ay] = at(uu, y0 + inset), [bx, by] = at(uu, y1 - inset);
      g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    }
  }
}
// 금빛 손잡이 (세로 · 가로): 받침 둘 + 막대
function goldHandle(g, P, x, y, z, len, vertical = true, GOLD = PK.gold) {
  const k = P.k, a = vertical ? P(x, y - len / 2, z + 0.035) : P(x - len / 2, y, z + 0.035), b = vertical ? P(x, y + len / 2, z + 0.035) : P(x + len / 2, y, z + 0.035);
  for (const [px, py] of [a, b]) { g.beginPath(); g.arc(px, py, 0.014 * k, 0, TAU); g.fillStyle = hex(GOLD, -30); g.fill(); stroke(g, GL, 2); }
  rodBar(g, a, b, GOLD, Math.max(7, 0.02 * k), GL, 0.5);
}
// 조리대 몸 (수납장 · 가스레인지): 흰 받침 · 흰 몸 (앞 0.34) — 상판은 앞면을 다 그린 뒤 topSlab
function counterBody(g, P, W) {
  cube(g, P, [-0.93, 0.93], [0, 0.08], [-0.42, 0.3], tone(hex(W, -22), WL));
  cube(g, P, [-0.98, 0.98], [0.08, 0.68], [-0.46, 0.34], tone(W, WL));
}
function topSlab(g, P, W, [x0, x1], [y0, y1], [z0, z1]) {
  cube(g, P, [x0, x1], [y0, y1], [z0, z1], tone(W, WL), { r: 0.012 });
  shine(g, ...P(x0 + 0.04, y1, z1 - 0.01), ...P(x1 - 0.3, y1, z1 - 0.01), 3, 0.9);
}
// 찻잔 (받침 · 잔 · 차 · 손잡이)
function cup(g, P, x, z, y, c, tea = '#c99a6a') {
  cyl(g, P, x, z, y, y + 0.01, 0.046, c, { rT: 0.05, line: COOL, lw: 2.5 });
  const [hx, hy] = P(x + 0.036, y + 0.034, z), k = P.k;
  g.beginPath(); g.ellipse(hx, hy, 0.016 * k, 0.017 * k, 0, 0, TAU); g.strokeStyle = COOL; g.lineWidth = 0.013 * k + 4; g.stroke(); g.strokeStyle = c; g.lineWidth = 0.011 * k; g.stroke();
  cyl(g, P, x, z, y + 0.01, y + 0.055, 0.026, c, { rT: 0.034, line: COOL, lw: 2.5, top: hex(tea, 10) });
  ellPath(g, P, x, y + 0.055, z, 0.034); stroke(g, COOL, 2.5);
}
// 유리 병: 안 내용물 → 유리 → 뚜껑
function jar(g, P, x, z, y, r, h, fill, lid) {
  cyl(g, P, x, z, y + 0.006, y + h * 0.74, r * 0.86, fill, { line: rgba(hex(fill, -60), 0.6), lw: 2 });
  glassCyl(g, P, x, z, y, y + h, r);
  cyl(g, P, x, z, y + h, y + h * 1.14, r * 1.06, lid, { lw: 2.5 });
}
// 접시 쌓음 (얇은 원통 여럿 · 분홍 테 줄)
function plates(g, P, x, z, y, n, r, c, rim) {
  for (let i = 0; i < n; i++) {
    const yy = y + i * 0.022;
    cyl(g, P, x, z, yy, yy + 0.02, r * 0.72, c, { rT: r, line: COOL, lw: 2.5, top: ['#ffffff', hex(c, -8)] });
    if (rim) { ellPath(g, P, x, yy + 0.02, z, r * 0.88); stroke(g, rim, 3); }
  }
}
// 그릇 (넓은 윗테 · 안쪽 그늘)
function bowl(g, P, x, z, y, r, c) {
  cyl(g, P, x, z, y, y + r * 0.72, r * 0.5, c, { rT: r, line: COOL, lw: 2.5, top: [hex(c, -30), hex(c, -6)] });
}

export const PINK_KITCHEN_PAINTERS = {
  // ⑮ 핑크 패널 다이닝 테이블: 두툼한 흰 상판 · 양 끝 판 다리 (흰 몸 + 앞 · 옆 분홍 세로 홈 판 · 흰 받침)
  pink_panel_dining_table: (g, S_, item) => {
    const [TOP, PNL, GRV] = item?.colors ?? [PK.white, PK.panel, PK.groove];
    const P = fit([-1, 1], [0, 0.62], [-0.48, 0.48]), Tw = tone(TOP, WL), Ts = tone(hex(TOP, -20), WL), o = { panel: PNL, groove: GRV, line: mix(OUTLINE(PNL), PNL, 0.3) };
    outlined(g, OUTLINE(PNL), 6, (gg) => {
      for (const sx of [-1, 1]) {
        const x = sx * 0.7;
        cube(gg, P, [x - 0.17, x + 0.17], [0, 0.05], [-0.42, 0.42], Ts);
        cube(gg, P, [x - 0.15, x + 0.15], [0.05, 0.55], [-0.4, 0.4], Tw);
        groovePanel(gg, P, [x + 0.15, x + 0.17], [0.09, 0.51], [-0.36, 0.36], { ...o, side: true });
        groovePanel(gg, P, [x - 0.12, x + 0.12], [0.09, 0.51], [0.4, 0.42], { ...o, pitch: 0.06 });
      }
      cube(gg, P, [-0.9, 0.9], [0.528, 0.562], [-0.41, 0.41], Ts);
      topSlab(gg, P, TOP, [-0.99, 0.99], [0.56, 0.62], [-0.48, 0.48]);
    });
  },

  // ⑲ 핑크 키친 아일랜드: 사방 분홍 세로 홈 판 · 흰 상판 (왼쪽 움푹한 개수대 · 금빛 수도꼭지) · 왼쪽 칸에 딸기 접시 · 분홍 테 접시 더미
  pink_kitchen_island: (g, S_, item) => {
    const [TOP, PNL, SINK, TAP, BERRY] = item?.colors ?? [PK.white, PK.panel, '#d8dcde', PK.gold, '#e04a50'];
    const P = fit([-1, 1], [0, 0.94], [-0.49, 0.49]), k = P.k, o = { panel: PNL, groove: hex(PNL, -32) };
    outlined(g, PO, 6, (gg) => {
      cube(gg, P, [-0.9, 0.9], [0, 0.08], [-0.39, 0.39], tone(hex(TOP, -22), WL));
      groovePanel(gg, P, [-0.93, 0.93], [0.08, 0.66], [0.42, 0.45], o);
      groovePanel(gg, P, [0.93, 0.96], [0.08, 0.66], [-0.45, 0.45], { ...o, side: true });
      topSlab(gg, P, TOP, [-0.99, 0.99], [0.66, 0.72], [-0.49, 0.49]);
      // 개수대: 구멍 안 → 뒷벽 · 왼벽 · 바닥 · 배수구
      const H = [-0.8, -0.36, -0.2, 0.16], yT = 0.72, yB = 0.58, hole = topRect(P, H[0], H[1], yT, H[2], H[3]);
      gg.save(); poly(gg, hole); gg.clip();
      poly(gg, hole); gg.fillStyle = hex(SINK, -34); gg.fill();
      facePath(gg, [P(H[0], yT, H[3]), P(H[0], yT, H[2]), P(H[0], yB, H[2]), P(H[0], yB, H[3])], [hex(SINK, -10), hex(SINK, -26)], null);
      facePath(gg, topRect(P, H[0], H[1], yB, H[2], H[3]), [hex(SINK, -4), hex(SINK, 10)], rgba(COOL, 0.5), 2);
      const [dx, dy] = P((H[0] + H[1]) / 2, yB, (H[2] + H[3]) / 2); ellipse(gg, dx, dy, 0.03 * k, 0.014 * k, '#9aa0a6');
      gg.restore();
      poly(gg, hole); stroke(gg, mix(WL, COOL, 0.4), 4);
      // 수도꼭지: 받침 · 양 옆 핸들 · 세운 관 → 구부린 목 → 내린 꼭지
      const tx = (H[0] + H[1]) / 2, tz = -0.29;
      for (const s of [-1, 1]) {
        cyl(gg, P, tx + s * 0.1, tz, 0.72, 0.765, 0.021, TAP, { line: GL, lw: 2.5 });
        rodBar(gg, P(tx + s * 0.1, 0.78, tz), P(tx + s * 0.15, 0.78, tz), TAP, 0.014 * k, GL, 0);
      }
      cyl(gg, P, tx, tz, 0.72, 0.745, 0.034, TAP, { line: GL, lw: 2.5 });
      const neck = [P(tx, 0.745, tz)];
      for (let i = 0; i <= 16; i++) { const t = (Math.PI * i) / 16; neck.push(P(tx, 0.92 + 0.07 * Math.sin(t), tz + 0.07 - 0.07 * Math.cos(t))); }
      neck.push(P(tx, 0.87, tz + 0.14));
      tube(gg, neck, TAP, 0.032 * k, GL, 0.55);
      // 딸기 접시 (뒤) · 딸기 (뒤 → 앞)
      const [bx, bz] = [-0.18, -0.22];
      cyl(gg, P, bx, bz, 0.72, 0.735, 0.09, '#ffffff', { rT: 0.13, line: COOL, lw: 2.5, top: ['#ffffff', '#f2eeea'] });
      ellPath(gg, P, bx, 0.735, bz, 0.115); stroke(gg, rgba(PNL, 0.9), 3);
      [[-0.22, -0.27], [-0.15, -0.27], [-0.25, -0.21], [-0.11, -0.21], [-0.18, -0.2], [-0.21, -0.16], [-0.14, -0.15]].forEach(([x, z], i) => {
        const [px, py] = P(x, 0.765, z), rx = 0.034 * k, ry = 0.04 * k;
        gg.beginPath(); gg.moveTo(px - rx, py - ry * 0.35); gg.quadraticCurveTo(px - rx, py + ry * 0.7, px, py + ry); gg.quadraticCurveTo(px + rx, py + ry * 0.7, px + rx, py - ry * 0.35); gg.quadraticCurveTo(px, py - ry * 0.9, px - rx, py - ry * 0.35); gg.closePath();
        gg.fillStyle = vgrad(gg, py - ry, py + ry, [[0, hex(BERRY, 24)], [1, hex(BERRY, -30)]]); gg.fill(); stroke(gg, OUTLINE(BERRY), 2.5);
        for (let j = 0; j < 4; j++) ellipse(gg, px - rx * 0.4 + (j % 2) * rx * 0.7, py + (j < 2 ? 0 : ry * 0.45), 1.8, 2.4, '#f6d870');
        ellipse(gg, px, py - ry * 0.45, rx * 0.75, ry * 0.28, '#5aa04a'); stroke(gg, '#2e5a24', 2);
        shine(gg, px - rx * 0.45, py - ry * 0.05, px - rx * 0.35, py + ry * 0.3, 3, 0.55 + (i % 2) * 0.1);
      });
      // 분홍 테 접시 넷 (앞)
      plates(gg, P, -0.17, 0.24, 0.72, 4, 0.11, '#ffffff', PNL);
    });
  },

  // ㉑ 화이트 핑크 주방 수납장: 흰 몸 · 흰 상판 · 분홍 세로 홈 문 넷 (두 쌍) · 금빛 세로 손잡이
  white_pink_kitchen_cabinet: (g, S_, item) => {
    const [W, DOOR, GOLD] = item?.colors ?? [PK.white, PK.panel, PK.gold];
    const P = fit([-1, 1], [0, 0.72], [-0.49, 0.43]), o = { panel: DOOR, groove: hex(DOOR, -32) };
    outlined(g, PO, 6, (gg) => {
      counterBody(gg, P, W);
      [-0.715, -0.24, 0.24, 0.715].forEach((x) => groovePanel(gg, P, [x - 0.225, x + 0.225], [0.14, 0.64], [0.34, 0.37], o));
      for (const x of [-0.53, -0.425, 0.425, 0.53]) goldHandle(gg, P, x, 0.5, 0.37, 0.12, true, GOLD);
      topSlab(gg, P, W, [-0.99, 0.99], [0.68, 0.72], [-0.49, 0.43]);
    });
  },

  // ㉖a 핑크 가스레인지: 흰 몸 · 양쪽 분홍 홈 문 · 가운데 분홍 오븐 문 (어두운 창 · 금빛 손잡이) · 금빛 꼭지 넷 · 검은 쿡탑 화구 넷 · 분홍 냄비
  pink_gas_range: (g, S_, item) => {
    const [PNL, POT] = item?.colors ?? [PK.panel, '#e89aa8'];
    const W = PK.white, GOLD = PK.gold, P = fit([-1, 1], [0, 0.93], [-0.49, 0.43]), k = P.k, o = { panel: PNL, groove: hex(PNL, -32) };
    const ck = '#463e42', ckL = '#1e181a';
    outlined(g, PO, 6, (gg) => {
      counterBody(gg, P, W);
      for (const s of [-1, 1]) groovePanel(gg, P, [s * 0.715 - 0.225, s * 0.715 + 0.225], [0.14, 0.64], [0.34, 0.37], o);
      for (const s of [-1, 1]) goldHandle(gg, P, s * 0.53, 0.5, 0.37, 0.12, true, GOLD);
      // 오븐 문 · 창 · 반사 · 가로 손잡이
      cube(gg, P, [-0.44, 0.44], [0.14, 0.54], [0.34, 0.37], tone(PNL, PL), { r: 0.012 });
      frontBox(gg, P, -0.31, 0.31, 0.21, 0.41, 0.372, vgrad(gg, P(0, 0.41, 0.37)[1], P(0, 0.21, 0.37)[1], [[0, '#6e5a64'], [1, '#4a3a42']]), '#2e2228', 0.02, 3);
      shine(gg, ...P(-0.22, 0.39, 0.372), ...P(-0.14, 0.23, 0.372), 0.03 * k, 0.22);
      shine(gg, ...P(-0.12, 0.39, 0.372), ...P(-0.09, 0.32, 0.372), 0.014 * k, 0.2);
      goldHandle(gg, P, 0, 0.49, 0.37, 0.6, false, GOLD);
      for (let i = 0; i < 4; i++) {
        const x = -0.27 + i * 0.18;
        plug(gg, P, x, 0.615, 0.34, 0.37, 0.032, GOLD, { line: GL });
        const [cx, cy] = P(x, 0.615, 0.37); rrect(gg, cx - 2.5, cy - 0.026 * k, 5, 0.02 * k, 2.5); gg.fillStyle = hex(GOLD, -70); gg.fill();
      }
      topSlab(gg, P, W, [-0.99, 0.99], [0.68, 0.72], [-0.49, 0.43]);
      // 쿡탑 · 화구 (뒤 → 앞): 받침 고리 · 버너 · 십자 삼발이
      cube(gg, P, [-0.45, 0.45], [0.72, 0.734], [-0.33, 0.25], { ...tone(ck, ckL), top: [hex(ck, 14), hex(ck, 4)] }, { lw: 3 });
      shine(gg, ...P(-0.4, 0.734, -0.28), ...P(-0.3, 0.734, -0.28), 4, 0.25);
      for (const z of [-0.18, 0.1]) for (const x of [-0.2, 0.2]) {
        ellPath(gg, P, x, 0.736, z, 0.085); gg.strokeStyle = '#7a7276'; gg.lineWidth = 0.022 * k; gg.stroke();
        cyl(gg, P, x, z, 0.734, 0.752, 0.045, '#6a6468', { rT: 0.04, line: ckL, lw: 2 });
        for (const t of [Math.PI / 4, -Math.PI / 4]) {
          const c = Math.cos(t) * 0.095, s = Math.sin(t) * 0.095;
          rodBar(gg, P(x - c, 0.756, z - s), P(x + c, 0.756, z + s), '#2a2428', 0.012 * k, '#0e0a0c', 0);
        }
      }
      // 분홍 냄비 (앞 왼쪽): 양 손잡이 · 몸 · 윗테 · 볼록 뚜껑 · 흰 꼭지
      const px = -0.2, pz = 0.1, py = 0.758, PL2 = OUTLINE(POT);
      for (const s of [-1, 1]) cube(gg, P, [px + s * 0.14 - 0.03, px + s * 0.14 + 0.03], [py + 0.088, py + 0.11], [pz - 0.025, pz + 0.025], tone(hex(POT, -20), PL2), { lw: 2 });
      cyl(gg, P, px, pz, py, py + 0.12, 0.115, POT, { rT: 0.125, line: PL2, top: hex(POT, 20) });
      shine(gg, ...P(px - 0.08, py + 0.1, pz + 0.09), ...P(px - 0.08, py + 0.03, pz + 0.09), 0.014 * k, 0.45);
      const [lx, ly] = P(px, py + 0.12, pz);
      gg.beginPath(); gg.ellipse(lx, ly, 0.13 * k, 0.13 * k * 0.46, 0, Math.PI, 0); gg.ellipse(lx, ly, 0.13 * k, 0.04 * k, 0, 0, Math.PI, true);
      gg.closePath(); gg.fillStyle = vgrad(gg, ly - 0.08 * k, ly + 0.03 * k, [[0, hex(POT, 36)], [1, hex(POT, 4)]]); gg.fill(); stroke(gg, PL2, 3);
      shine(gg, lx - 0.08 * k, ly - 0.02 * k, lx - 0.03 * k, ly - 0.045 * k, 4, 0.6);
      ellipse(gg, lx, ly - 0.06 * k, 0.024 * k, 0.018 * k); gg.fillStyle = vgrad(gg, ly - 0.08 * k, ly - 0.04 * k, [[0, '#ffffff'], [1, '#e6dcd8']]); gg.fill(); stroke(gg, COOL, 2.5);
    });
  },

  // ㉖b 화이트 레인지 후드 (벽): 둥근 흰 상자 몸 · 아래로 조금 넓은 덮개 (윗테 줄 · 오른쪽 조작 단추 셋) · 밑으로 번지는 은은한 등빛
  white_range_hood: (g, S_, item) => {
    const [W] = item?.colors ?? [PK.white];
    const P = fit([-0.66, 0.66], [1.6, 2.1], [-0.5, 0.04], { max: 820, oy: 0.22 }), k = P.k, Tw = tone(W, COOL); // 눈높이보다 위라 윗면은 얇게
    const [gx, gy] = P(0, 1.6, -0.06);
    glow(g, gx, gy + 0.02 * k, 0.17 * k, '#ffd9a0', 0.4);
    outlined(g, COOL, 6, (gg) => {
      cube(gg, P, [-0.66, 0.66], [1.6, 1.73], [-0.5, 0.04], Tw, { r: 0.04 });
      cube(gg, P, [-0.6, 0.6], [1.72, 2.1], [-0.5, -0.04], Tw, { r: 0.035 });
      const [ax, ay] = P(-0.62, 1.715, 0.04), [bx] = P(0.62, 1.715, 0.04);
      gg.strokeStyle = rgba(hex(W, -40), 0.8); gg.lineWidth = 3; gg.beginPath(); gg.moveTo(ax, ay); gg.lineTo(bx, ay); gg.stroke();
      for (let i = 0; i < 3; i++) frontBox(gg, P, 0.355 + i * 0.075, 0.405 + i * 0.075, 1.654, 1.676, 0.042, i === 0 ? ['#d2d6da', '#b8bcc0'] : ['#eceef0', '#d6d9dc'], COOL, 0.008, 2);
      shine(gg, ...P(-0.5, 2.06, -0.04), ...P(0.3, 2.06, -0.04), 4, 0.8);
      shine(gg, ...P(-0.6, 1.71, 0.04), ...P(0.2, 1.71, 0.04), 3, 0.7);
    });
  },

  // ⑳ 핑크 키친 왜건: 분홍 기둥 넷 · 3단 쟁반 (그늘 바닥 + 둘레 테) · 오른쪽 밀대 · 금빛 바퀴 · 흰 주전자 + 찻잔 / 유리병 둘 + 그릇 / 포갠 그릇 + 큰 병
  pink_kitchen_wagon: (g0, S_, item) => {
    let g = g0; // 아래 도구들은 g (테두리용 따로 그린 판) 에 그림
    const [PNL, SH, WH, JAR] = item?.colors ?? [PK.panel, PK.groove, '#e8c894', '#f6eedc'];
    const WT = '#fbf8f4', P = fit([-0.33, 0.42], [0, 0.86], [-0.23, 0.23]), k = P.k, X = 0.29, Z = 0.19, L = OUTLINE(PNL), Tp = tone(PNL, mix(L, PNL, 0.3));
    const wheel = (x, z) => {
      cube(g, P, [x - 0.015, x + 0.015], [0.07, 0.1], [z - 0.02, z + 0.02], tone(hex(WH, -30), OUTLINE(WH)), { lw: 2 });
      const [cx, cy] = P(x, 0.045, z);
      rrect(g, cx - 0.018 * k, cy - 0.042 * k, 0.036 * k, 0.084 * k, 0.016 * k); g.fillStyle = hgrad(g, cx - 0.018 * k, cx + 0.018 * k, [[0, hex(WH, 20)], [1, hex(WH, -30)]]); g.fill(); stroke(g, OUTLINE(WH), 3);
    };
    const post = (x, z) => rodBar(g, P(x, 0.095, z), P(x, 0.765, z), PNL, 0.044 * k, L, 0.4);
    const items = [
      // 아래 단: 포갠 그릇 · 큰 병
      (y) => { for (let i = 0; i < 3; i++) bowl(g, P, -0.13, 0, y + i * 0.03, 0.085 - i * 0.008, i % 2 ? JAR : WT); jar(g, P, 0.13, 0, y, 0.07, 0.15, JAR, PNL); },
      // 가운데 단: 유리병 둘 · 그릇
      (y) => { jar(g, P, -0.17, -0.02, y, 0.055, 0.13, JAR, PNL); jar(g, P, -0.03, 0.02, y, 0.045, 0.1, JAR, hex(WH, -20)); bowl(g, P, 0.16, 0, y, 0.08, WT); },
      // 위 단: 흰 주전자 (손잡이 · 주둥이 · 몸 · 뚜껑 · 꼭지) · 찻잔
      (y) => {
        const tx = -0.08, [bx, by] = P(tx, y + 0.075, 0), rx = 0.085 * k, ry = 0.072 * k;
        g.beginPath(); g.ellipse(bx - rx * 1.02, by - ry * 0.05, ry * 0.55, ry * 0.6, 0, -Math.PI * 0.55, Math.PI * 0.55, true);
        g.strokeStyle = COOL; g.lineWidth = 0.022 * k + 5; g.stroke(); g.strokeStyle = WT; g.lineWidth = 0.022 * k; g.stroke();
        g.beginPath(); g.moveTo(bx + rx * 0.7, by - ry * 0.05); g.quadraticCurveTo(bx + rx * 1.3, by - ry * 0.1, bx + rx * 1.55, by - ry * 0.95);
        g.lineTo(bx + rx * 1.42, by - ry * 1.0); g.quadraticCurveTo(bx + rx * 1.15, by + ry * 0.2, bx + rx * 0.7, by + ry * 0.5); g.closePath();
        g.fillStyle = vgrad(g, by - ry, by + ry * 0.5, [[0, '#ffffff'], [1, hex(WT, -24)]]); g.fill(); stroke(g, COOL, 3);
        g.beginPath(); g.ellipse(bx, by, rx, ry, 0, 0, TAU);
        const gr = g.createRadialGradient(bx - rx * 0.35, by - ry * 0.4, rx * 0.1, bx, by, rx); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, hex(WT, -30));
        g.fillStyle = gr; g.fill(); stroke(g, COOL, 3);
        g.beginPath(); g.ellipse(bx, by - ry * 0.85, rx * 0.56, ry * 0.36, 0, Math.PI, 0); g.ellipse(bx, by - ry * 0.85, rx * 0.56, ry * 0.12, 0, 0, Math.PI, true); g.closePath();
        g.fillStyle = vgrad(g, by - ry * 1.25, by - ry * 0.8, [[0, '#ffffff'], [1, hex(WT, -18)]]); g.fill(); stroke(g, COOL, 2.5);
        ellipse(g, bx, by - ry * 1.22, 0.017 * k, 0.015 * k); g.fillStyle = PNL; g.fill(); stroke(g, L, 2.5);
        ellipse(g, bx - rx * 0.4, by - ry * 0.35, rx * 0.18, ry * 0.12, 'rgba(255,255,255,0.9)', -0.5);
        g.beginPath(); g.ellipse(bx, by + ry * 0.15, rx * 0.98, ry * 0.25, 0, 0.15, Math.PI - 0.15); g.strokeStyle = rgba(PNL, 0.85); g.lineWidth = 4; g.stroke();
        cup(g, P, 0.16, 0.05, y, WT);
      },
    ];
    outlined(g0, L, 6, (gg) => {
      g = gg;
      for (const sx of [-1, 1]) wheel(sx * X, -Z);
      for (const sx of [-1, 1]) post(sx * X, -Z);
      [0.13, 0.4, 0.66].forEach((y, i) => {
        const y0 = y - 0.012, y1 = y + 0.05;
        cube(g, P, [-0.3, 0.3], [y0, y + 0.012], [-0.2, 0.2], { ...tone(SH, mix(L, SH, 0.3)), top: [hex(SH, 6), hex(SH, 20)] }, { side: false, front: false });
        cube(g, P, [-0.32, 0.32], [y0, y1], [-0.22, -0.19], Tp, { side: false, lw: 2 });
        cube(g, P, [-0.32, -0.29], [y0, y1], [-0.22, 0.22], Tp, { lw: 2 });
        items[i](y + 0.012);
        cube(g, P, [0.29, 0.32], [y0, y1], [-0.22, 0.22], Tp, { lw: 2 });
        cube(g, P, [-0.32, 0.32], [y0, y1], [0.19, 0.22], Tp, { side: false, lw: 2 });
        shine(g, ...P(-0.3, y1, 0.22), ...P(0.2, y1, 0.22), 3, 0.7);
      });
      for (const sx of [-1, 1]) wheel(sx * X, Z);
      for (const sx of [-1, 1]) post(sx * X, Z);
      // 밀대: 팔 둘 (뒤 → 앞) + 가로 막대
      rodBar(g, P(X, 0.7, -0.15), P(X + 0.1, 0.8, -0.15), PNL, 0.03 * k, L, 0);
      rodBar(g, P(X + 0.1, 0.8, -0.17), P(X + 0.1, 0.8, 0.17), PNL, 0.04 * k, L, 0.45);
      rodBar(g, P(X, 0.7, 0.15), P(X + 0.1, 0.8, 0.15), PNL, 0.03 * k, L, 0);
    });
  },

  // ㉕ 화이트 식기 선반: 흰 열린 선반 (옆판 · 칸막이 · 3단 · 맨 윗판) · 연분홍 뒤판 · 칸마다 유리병 · 찻잔 · 접시 · 그릇
  white_dish_shelf: (g, S_, item) => {
    const [W, JAR, PLC] = item?.colors ?? [PK.white, '#f6eedc', '#ffffff'];
    const zc = -0.15, D = 0.62, zb = zc - D / 2, zf = zc + D / 2, P = fit([-0.47, 0.47], [0, 1.1], [zb - 0.01, zf + 0.01], { oy: 0.3 }), k = P.k; // 키 큰 선반: 덜 내려다봐 칸 안이 보이게
    const Tw = tone(W, WL), L = -0.21, R = 0.21, zi = zc + 0.02;
    outlined(g, mix(COOL, PO, 0.4), 6, (gg) => {
      facePath(gg, frontRect(P, -0.43, 0.43, 0.06, 1.06, zb + 0.02), ['#f6e0dc', '#ecccc6'], WL);
      cube(gg, P, [-0.41, 0.41], [0, 0.05], [zb + 0.01, zf - 0.07], tone(hex(W, -20), WL));
      cube(gg, P, [-0.46, -0.42], [0, 1.06], [zb, zf], Tw);
      const rows = [
        [0.08, () => { jar(gg, P, L - 0.06, zi, 0.08, 0.08, 0.17, JAR, '#d9b88a'); jar(gg, P, L + 0.11, zi + 0.05, 0.08, 0.045, 0.11, JAR, PK.panel); },
          () => { for (let i = 0; i < 3; i++) bowl(gg, P, R, zi, 0.08 + i * 0.04, 0.12 - i * 0.012, PLC); }],
        [0.42, () => plates(gg, P, L, zi, 0.42, 5, 0.14, PLC, null),
          () => {
            for (let i = 0; i < 3; i++) {
              const r = 0.1 - i * 0.01, [px, py] = P(R, 0.425 + r, zc - 0.06 + i * 0.05);
              gg.beginPath(); gg.ellipse(px, py, r * k, r * k * 0.93, 0, 0, TAU);
              gg.fillStyle = vgrad(gg, py - r * k, py + r * k, [[0, '#ffffff'], [1, hex(PLC, -26)]]); gg.fill(); stroke(gg, COOL, 3);
              gg.beginPath(); gg.ellipse(px, py + 2, r * k * 0.62, r * k * 0.58, 0, 0, TAU); gg.fillStyle = vgrad(gg, py - r * k * 0.6, py + r * k * 0.6, [[0, hex(PLC, -20)], [1, '#ffffff']]); gg.fill(); stroke(gg, rgba(COOL, 0.6), 2);
              shine(gg, px - r * k * 0.7, py - r * k * 0.2, px - r * k * 0.45, py - r * k * 0.6, 4, 0.8);
            }
          }],
        [0.76, () => { jar(gg, P, L - 0.08, zi, 0.76, 0.06, 0.13, JAR, '#d9b88a'); jar(gg, P, L + 0.09, zi, 0.76, 0.05, 0.1, JAR, PK.panel); },
          () => { cup(gg, P, R - 0.08, zi, 0.76, PLC); cup(gg, P, R + 0.09, zi + 0.04, 0.76, PLC); }],
      ];
      for (const [y, left, right] of rows) {
        cube(gg, P, [-0.42, 0.42], [y - 0.03, y], [zb + 0.01, zf - 0.01], Tw);
        left();
        cube(gg, P, [-0.015, 0.015], [y, y + 0.31 + (y > 0.7 ? 0 : 0.03)], [zb + 0.02, zf - 0.02], Tw);
        right();
      }
      cube(gg, P, [0.42, 0.46], [0, 1.06], [zb, zf], Tw);
      topSlab(gg, P, W, [-0.47, 0.47], [1.06, 1.1], [zb - 0.01, zf + 0.01]);
    });
  },

  // ⑯ 핑크 셸 체어: 둥글게 감싼 분홍 셸 (안쪽 오목 음영 · 둥근 윗테) · 앞턱이 둥근 앉는 판 · 연한 원목 다리 넷 (벌어짐) + 옆 버팀대
  pink_shell_chair: (g, S_, item) => {
    const [C, SH, LEG] = item?.colors ?? ['#f2a8ac', '#d98a90', '#e8c894'];
    const P = fit([-0.25, 0.25], [0, 0.78], [-0.2, 0.3]), k = P.k, CL = OUTLINE(C), LL = OUTLINE(LEG), sz = 0.05;
    // 등 띠 묶음 → 바닥 좌표 (뒤로 기움)
    const B = (lx, ly, lz) => { const a = -0.1; return P(lx, 0.4 + ly * Math.cos(a) - lz * Math.sin(a), sz + 0.13 + ly * Math.sin(a) + lz * Math.cos(a)); };
    const Lr = 1.75, t0 = Math.PI - Lr / 2, rB = 0.26, rT = 0.31, h = 0.38;
    const arc = (r, y, n = 24, rev = false) => Array.from({ length: n + 1 }, (_, i) => { const t = t0 + (Lr * (rev ? n - i : i)) / n; return B(Math.sin(t) * r, y, Math.cos(t) * r); });
    outlined(g, CL, 6, (gg) => {
      // 다리 (뒤 → 버팀대 → 앞)
      const leg = (sx, fz) => rodBar(gg, P(sx * 0.1, 0.34, sz + fz * 0.09), P(sx * 0.21, 0.0, sz + fz * 0.2), LEG, 0.036 * k, LL, 0.35);
      for (const sx of [-1, 1]) leg(sx, -1);
      for (const sx of [-1, 1]) rodBar(gg, P(sx * 0.165, 0.12, sz - 0.155), P(sx * 0.165, 0.12, sz + 0.155), hex(LEG, -16), 0.018 * k, LL, 0);
      for (const sx of [-1, 1]) leg(sx, 1);
      // 앉는 판: 윗면 · 둥근 앞턱
      cube(gg, P, [-0.24, 0.24], [0.35, 0.4], [-0.14 + sz, 0.25 + sz], { ...tone(C, mix(CL, C, 0.3)), top: [hex(C, 10), hex(C, 30)] }, { front: false, lw: 3 });
      frontBox(gg, P, -0.24, 0.24, 0.35, 0.4, 0.25 + sz, [hex(C, 26), hex(SH, -6)], mix(CL, C, 0.3), 0.025, 3);
      shine(gg, ...P(-0.2, 0.395, 0.25 + sz), ...P(0.12, 0.395, 0.25 + sz), 4, 0.6);
      // 등 셸: 안쪽 면 (오목 음영) · 양 끝 테 · 둥근 윗테
      const inner = [...arc(rB + 0.004, 0), ...arc(rT + 0.004, h, 24, true)];
      const [lx] = B(Math.sin(t0) * rT, h, Math.cos(t0) * rT), [rx] = B(Math.sin(t0 + Lr) * rT, h, Math.cos(t0 + Lr) * rT);
      poly(gg, inner);
      gg.fillStyle = hgrad(gg, lx, rx, [[0, hex(C, 18)], [0.18, hex(C, 6)], [0.5, hex(SH, 10)], [0.8, hex(C, -4)], [1, hex(SH, -10)]]); gg.fill(); stroke(gg, mix(CL, C, 0.3), 3);
      gg.save(); poly(gg, inner); gg.clip();
      const [, by] = B(0, 0, -rB), [, ty] = B(0, h, -rT);
      gg.fillStyle = vgrad(gg, ty, by, [[0, 'rgba(255,255,255,0.18)'], [0.7, 'rgba(255,255,255,0)'], [1, rgba(SH, 0.35)]]); gg.fillRect(0, 0, S, S);
      gg.restore();
      for (const t of [t0, t0 + Lr]) tube(gg, [B(Math.sin(t) * (rB + 0.01), 0.01, Math.cos(t) * (rB + 0.01)), B(Math.sin(t) * (rT + 0.01), h, Math.cos(t) * (rT + 0.01))], C, 0.026 * k, CL, 0);
      tube(gg, arc(rT + 0.01, h), hex(C, 8), 0.03 * k, CL, 0.5);
    });
  },

  // ⑱ 원목 책 벽선반 (벽): 원목 판 둘 · 양 옆판 · 아래 판에 세워 꽂은 책 (책 더미와 같은 책 그림 · 끝 한 권 기댐) · 위 판 작은 흰 단지
  wood_book_wall_shelf: (g, S_, item) => {
    const [WD, B1, B2, B3, B4, JR] = item?.colors ?? ['#e8c0a0', '#b83a3a', '#2f4a6e', '#4e7a5a', '#f2e6c8', '#f6f2ec'];
    const zb = -0.5, Dp = 0.27, zc = zb + Dp / 2, P = fit([-0.46, 0.46], [1.0, 1.64], [zb, zb + Dp]), k = P.k;
    const WL2 = OUTLINE(WD), Tw = tone(WD, mix(WL2, WD, 0.25)), PG = '#f6f2e6', cols = [B1, B2, B3, B4];
    const list = [[0.055, 0.28, 0], [0.045, 0.3, 1], [0.06, 0.26, 3], [0.05, 0.31, 2], [0.04, 0.27, 0], [0.065, 0.29, 1], [0.05, 0.25, 2], [0.045, 0.3, 3], [0.055, 0.27, 0]];
    const zF = zc + 0.12, dep = 0.2, s = 0.5;
    // 세운 책 한 권: 책 더미 그림을 돌려 그림 (눕힌 가로 → 키 · 두께 → 가로 · 윗면 표지 → 오른 옆 표지 · 옆 책장 → 윗면 책장)
    const upright = (gg, ci, t, hh, ex, ey, rot = 0) => {
      gg.save(); gg.translate(ex, ey); gg.rotate(rot); gg.transform(0, -s, -s, 0, 0, 0);
      paintBook(gg, { x0: 0, w: (hh * k) / s, yb: 0, h: (t * k) / s, D: (P.ox * dep * k) / s, sk: (0.46 * dep * k) / s, col: cols[ci], PG, band: ci === 3 ? '#b8865a' : '#ecd59a', spine: 1, lw: 0.8 / s });
      gg.restore();
    };
    outlined(g, WL2, 6, (gg) => {
      cube(gg, P, [-0.455, -0.42], [1.005, 1.465], [zb, zb + Dp], Tw);
      cube(gg, P, [-0.42, 0.42], [1.065, 1.1], [zb, zb + Dp], Tw);
      shine(gg, ...P(-0.4, 1.1, zb + Dp), ...P(0.3, 1.1, zb + Dp), 3, 0.5);
      let x = -0.4;
      list.forEach(([t, hh, ci], i) => {
        if (i === list.length - 1) {
          const a = 0.42, [ex, ey] = P(x + Math.sin(a) * hh + Math.cos(a) * t, 1.1, zF);
          gg.save(); gg.translate(ex, ey); gg.rotate(-a); upright(gg, ci, t, hh, -t * k, 0); gg.restore(); // 오른 아래 모서리를 축으로 왼쪽으로 기댐
        } else {
          const [ex, ey] = P(x, 1.1, zF);
          upright(gg, ci, t, hh, ex, ey);
        }
        x += t + 0.004;
      });
      cube(gg, P, [0.42, 0.455], [1.005, 1.465], [zb, zb + Dp], Tw);
      cube(gg, P, [-0.46, 0.46], [1.465, 1.5], [zb, zb + Dp], Tw, { r: 0.008 });
      shine(gg, ...P(-0.44, 1.5, zb + Dp), ...P(0.2, 1.5, zb + Dp), 3, 0.6);
      // 작은 흰 단지 (몸 · 어깨 · 뚜껑 · 꼭지)
      const jx = 0.22;
      cyl(gg, P, jx, zc, 1.5, 1.58, 0.055, JR, { rT: 0.068, line: COOL, noTop: true });
      cyl(gg, P, jx, zc, 1.58, 1.612, 0.068, JR, { rT: 0.045, line: COOL, top: hex(JR, 6) });
      const [lx, ly] = P(jx, 1.612, zc);
      gg.beginPath(); gg.ellipse(lx, ly, 0.046 * k, 0.03 * k, 0, Math.PI, 0); gg.closePath(); gg.fillStyle = vgrad(gg, ly - 0.03 * k, ly, [[0, '#ffffff'], [1, hex(JR, -14)]]); gg.fill(); stroke(gg, COOL, 2.5);
      ellipse(gg, lx, ly - 0.034 * k, 0.014 * k, 0.012 * k); gg.fillStyle = hex(JR, -20); gg.fill(); stroke(gg, COOL, 2);
      shine(gg, ...P(jx - 0.04, 1.585, zc + 0.05), ...P(jx - 0.04, 1.52, zc + 0.05), 5, 0.7);
    });
  },
};
