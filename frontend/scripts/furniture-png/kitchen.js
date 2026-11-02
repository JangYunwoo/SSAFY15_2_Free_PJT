// 논현 가구 그림 [주방]: 벽걸이 주방 레일 · 식기 건조대 · 칼 블록 · 양념 회전대 · 에스프레소 머신 · 양문형 냉장고 · 가스 오븐레인지 · 전자레인지 · 주방 저울
//  정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 띠 + 오른쪽 옆면) · 둥근 것 (양념 회전대 · 저울) 은 똑바른 정면 투영
//  3D 모형과 같은 치수(m) 로 그림 · 조리대 가전의 원목 받침은 그리지 않음 (물건만)
import { S, TAU, BASE_Y, hex, rgba, mix, rrect, poly, vgrad, hgrad, OUTLINE, shine } from './kit.js';

// 흰 · 쇠 가구 테두리: 차가운 회색
const COOL = '#76828c';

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
// 앞면(z) 위 사각형 · 옆면(x) 위 사각형 · 윗면(y) 위 사각형
const frontRect = (P, x0, x1, y0, y1, z) => [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)];
const sideRect = (P, x, y0, y1, z0, z1) => [P(x, y0, z1), P(x, y0, z0), P(x, y1, z0), P(x, y1, z1)];
const topRect = (P, x0, x1, y, z0, z1) => [P(x0, y, z1), P(x1, y, z1), P(x1, y, z0), P(x0, y, z0)];
// 앞면 둥근 사각형 (앞면은 기울지 않아 그대로 둥근 사각형)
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
// 가로 원 (높이 y · 가운데 x, z) 위 한 점 · 원통 옆 끝 (왼 · 오른 가장자리가 되는 각)
const rp = (P, x, y, z, r, t) => P(x + r * Math.cos(t), y, z + r * Math.sin(t));
const edgeT = (P) => Math.atan(-P.ox);
function ellPath(g, P, x, y, z, r) { poly(g, Array.from({ length: 48 }, (_, i) => rp(P, x, y, z, r, (i / 48) * TAU))); }
function cylPath(g, P, x, z, y0, y1, rB, rT = rB) {
  const t0 = edgeT(P), pts = [];
  for (let i = 0; i <= 24; i++) pts.push(rp(P, x, y1, z, rT, t0 - (i / 24) * Math.PI));
  for (let i = 0; i <= 24; i++) pts.push(rp(P, x, y0, z, rB, t0 + Math.PI - (i / 24) * Math.PI));
  poly(g, pts);
}
// 세운 원통 (위아래 반지름 다를 수 있음): 옆 (왼 밝음 → 오른 그늘) + 윗면 타원
function cyl(g, P, x, z, y0, y1, r, c, { rT = r, line = OUTLINE(c), top = hex(c, 26), lw = 3, noTop = false, fill } = {}) {
  cylPath(g, P, x, z, y0, y1, r, rT);
  const R = Math.max(r, rT), t0 = edgeT(P), [lx] = rp(P, x, y0, z, R, t0 + Math.PI), [rx] = rp(P, x, y0, z, R, t0);
  g.fillStyle = fill ?? hgrad(g, lx, rx, [[0, hex(c, -16)], [0.28, hex(c, 22)], [0.6, c], [1, hex(c, -42)]]); g.fill(); stroke(g, line, lw);
  if (!noTop) { ellPath(g, P, x, y1, z, rT); g.fillStyle = fillOf(g, top, ...[rp(P, x, y1, z, rT, -Math.PI / 2)[1], rp(P, x, y1, z, rT, Math.PI / 2)[1]]); g.fill(); stroke(g, line, lw * 0.8); }
}
// 앞을 보는 짧은 원통 (꼭지 · 다이얼 · 팬): 뒤 → 앞 몸통 + 앞 동그라미
function plug(g, P, x, y, z0, z1, r, c, { line = OUTLINE(c), face, lw = 3 } = {}) {
  const [bx, by] = P(x, y, z0), [fx, fy] = P(x, y, z1), R = r * P.k;
  g.lineCap = 'round';
  g.strokeStyle = line; g.lineWidth = 2 * R + lw * 2; g.beginPath(); g.moveTo(bx, by); g.lineTo(fx, fy); g.stroke();
  g.strokeStyle = hex(c, -30); g.lineWidth = 2 * R; g.stroke();
  g.beginPath(); g.arc(fx, fy, R, 0, TAU);
  const gr = g.createRadialGradient(fx - R * 0.35, fy - R * 0.4, R * 0.1, fx, fy, R); gr.addColorStop(0, hex(c, 40)); gr.addColorStop(1, hex(c, -12));
  g.fillStyle = face ?? gr; g.fill(); stroke(g, line, lw);
}
// 앞을 보는 동그라미 (채움 · 테두리)
function disc(g, P, x, y, z, r, fill, line, lw = 2.5) { const [cx, cy] = P(x, y, z); g.beginPath(); g.arc(cx, cy, r * P.k, 0, TAU); g.fillStyle = fill; g.fill(); stroke(g, line, lw); }
// 굵은 막대 (짙은 선 위에 색 선 · 위 밝은 줄)
function rodBar(g, a, b, c, w, line = OUTLINE(c), hi = 0.35) {
  g.lineCap = 'round';
  for (const [col, lw] of [[line, w + 5], [c, w]]) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
  if (hi && w > 7) shine(g, a[0], a[1] - w * 0.2, b[0], b[1] - w * 0.2, Math.max(2, w * 0.25), hi);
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
// 유리 원통: 반투명 (가장자리 짙고 가운데 옅게) · 테두리 · 반짝 줄
function glassCyl(g, P, x, z, y0, y1, r, rT = r, c = '#eef4f2') {
  cylPath(g, P, x, z, y0, y1, r, rT);
  const t0 = edgeT(P), R = Math.max(r, rT), [lx] = rp(P, x, y0, z, R, t0 + Math.PI), [rx] = rp(P, x, y0, z, R, t0);
  g.fillStyle = hgrad(g, lx, rx, [[0, rgba(hex(c, -40), 0.5)], [0.15, rgba(c, 0.28)], [0.5, rgba(c, 0.2)], [0.85, rgba(c, 0.3)], [1, rgba(hex(c, -50), 0.55)]]); g.fill();
  stroke(g, rgba(COOL, 0.9), 3);
  const [ax, ay] = rp(P, x, y1, z, R * 0.6, Math.PI * 0.75), [, by] = rp(P, x, y0, z, R * 0.6, Math.PI * 0.75);
  shine(g, ax, ay + 10, ax, by - 8, Math.max(3, R * P.k * 0.18), 0.6);
}

// ---------- ⑭ 벽걸이 주방 레일: 원목 선반 (뒤 띠 · 까치발) · 양념병 셋 · 은색 봉 S 고리 → 냄비 · 프라이팬 · 뒤집개 ----------
function wallRail(g) {
  const wood = '#8a6a48', red = '#c0503a', amber = '#e8a040', pan = '#2a2a2e', tool = '#b8bcc2', dk = '#6e5236', zb = -0.5;
  const P = fit([-0.45, 0.45], [1.06, 1.75], [-0.5, -0.33]), k = P.k;
  const wl = '#3a2818', W = tone(wood, wl), Dk = tone(dk, wl), ml = '#5e646c', M = tone(tool, ml);
  outlined(g, OUTLINE(wood), 6, (g) => {
    cube(g, P, [-0.43, 0.43], [1.505, 1.6], [-0.5, -0.475], Dk);
    // 까치발: 옆 (기운 세모) · 앞 비스듬한 면
    for (const sx of [-1, 1]) {
      const x = sx * 0.36, h = 0.0175, z0 = zb + 0.025, pr = [[0, 1.6], [0, 1.47], [0.03, 1.47], [0.13, 1.6]];
      facePath(g, pr.map(([z, y]) => P(x + h, y, z0 + z)), Dk.side, wl);
      facePath(g, [P(x - h, 1.47, z0 + 0.03), P(x + h, 1.47, z0 + 0.03), P(x + h, 1.6, z0 + 0.13), P(x - h, 1.6, z0 + 0.13)], Dk.front, wl);
    }
    // 봉 받침 · 봉 · S 고리
    for (const sx of [-1, 1]) cube(g, P, [sx * 0.4 - 0.0125, sx * 0.4 + 0.0125], [1.4875, 1.5125], [-0.5, -0.43], M);
    rodBar(g, P(-0.41, 1.5, -0.44), P(0.41, 1.5, -0.44), tool, 0.024 * k, ml);
    for (const x of [-0.22, 0.08, 0.33]) {
      const [hx, hy] = P(x, 1.483, -0.44);
      g.beginPath(); g.arc(hx, hy, 0.018 * k, 0, TAU); g.strokeStyle = ml; g.lineWidth = 11; g.stroke(); g.strokeStyle = tool; g.lineWidth = 6; g.stroke();
    }
    // 냄비: 손잡이 (구멍) → 몸 (바닥이 앞) · 바닥 동그란 홈 · 테 반짝
    frontBox(g, P, -0.235, -0.205, 1.31, 1.47, -0.43, M.front, ml, 0.012);
    disc(g, P, -0.22, 1.445, -0.43, 0.007, hex(tool, -60));
    plug(g, P, -0.22, 1.24, -0.485, -0.395, 0.1, tool, { line: ml, face: vgrad(g, ...[P(0, 1.34, -0.395)[1], P(0, 1.14, -0.395)[1]], [[0, hex(tool, 28)], [1, hex(tool, -14)]]) });
    disc(g, P, -0.22, 1.24, -0.395, 0.078, vgrad(g, P(0, 1.32, -0.395)[1], P(0, 1.16, -0.395)[1], [[0, hex(tool, -22)], [1, hex(tool, 6)]]), rgba(ml, 0.7), 2.5);
    { const [cx, cy] = P(-0.22, 1.24, -0.395); g.beginPath(); g.arc(cx, cy, 0.088 * k, Math.PI * 1.05, Math.PI * 1.55); g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 5; g.lineCap = 'round'; g.stroke(); }
    // 프라이팬: 긴 손잡이 · 은색 리벳 → 팬 (안쪽이 앞) · 안 바닥 · 반짝
    frontBox(g, P, 0.063, 0.097, 1.28, 1.48, -0.438, [hex(pan, 26), pan], '#0e0e10', 0.014);
    disc(g, P, 0.08, 1.455, -0.438, 0.008, hex(tool, -40));
    plug(g, P, 0.08, 1.18, -0.4675, -0.4325, 0.12, pan, { line: '#0e0e10', face: hex(pan, 10) });
    { const [cx, cy] = P(0.08, 1.18, -0.4325), R = 0.098 * k;
      const gr = g.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R); gr.addColorStop(0, '#4a4a52'); gr.addColorStop(1, '#2e2e34');
      g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fillStyle = gr; g.fill(); g.strokeStyle = '#141416'; g.lineWidth = 3; g.stroke();
      g.beginPath(); g.arc(cx, cy, R * 0.8, Math.PI * 1.1, Math.PI * 1.5); g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 5; g.lineCap = 'round'; g.stroke(); }
    // 뒤집개: 자루 · 구멍 난 머리
    frontBox(g, P, 0.319, 0.341, 1.305, 1.48, -0.433, M.front, ml, 0.01);
    frontBox(g, P, 0.29, 0.37, 1.205, 1.305, -0.433, M.front, ml, 0.014);
    for (const dx of [-0.018, 0.018]) frontBox(g, P, 0.33 + dx - 0.005, 0.33 + dx + 0.005, 1.225, 1.285, -0.433, hex(tool, -50), null, 0.005);
    // 선반 (윗면 · 앞 결 · 앞 모서리 빛)
    cube(g, P, [-0.45, 0.45], [1.5975, 1.6425], [-0.5, -0.33], W);
    grain(g, frontRect(P, -0.45, 0.45, 1.5975, 1.6425, -0.33), rgba(hex(wood, -40), 0.5), 2, 3, false);
    grain(g, topRect(P, -0.45, 0.45, 1.6425, -0.5, -0.33), rgba(hex(wood, -30), 0.45), 4, 5, false);
    shine(g, ...P(-0.42, 1.6425, -0.34), ...P(0.3, 1.6425, -0.34), 3, 0.3);
    // 양념병: 안 내용물 → 유리 → 뚜껑 · 상표
    [[-0.04, red, amber, 2], [-0.17, amber, red, 1], [-0.3, red, amber, 0]].forEach(([x, c, lid, i]) => {
      const y = 1.6425, h = 0.09 - i * 0.008, z = -0.41;
      cyl(g, P, x, z, y + 0.006, y + h * 0.78, 0.034, c, { line: OUTLINE(c), top: hex(c, 20) });
      glassCyl(g, P, x, z, y, y + h, 0.04);
      frontBox(g, P, x - 0.026, x + 0.022, y + h * 0.3, y + h * 0.58, z + 0.04, '#f6f0e2', rgba(wl, 0.6), 0.004, 2);
      cyl(g, P, x, z, y + h, y + h + 0.028, 0.043, lid, { line: OUTLINE(lid), top: hex(lid, 30) });
    });
  });
}

// ---------- ⑮ 식기 건조대: 은색 물받이 · 철망 바구니 · 세워 꽂은 흰 접시 다섯 · 엎어 둔 컵 둘 ----------
function dishRack(g) {
  const wire = '#c8ccd2', plate = '#f6f6f4', cup = '#dce4ea';
  const P = fit([-0.26, 0.26], [0, 0.27], [-0.18, 0.18]), k = P.k, ml = '#6a7078';
  const W = 0.24, D = 0.155, yb = 0.04, yt = 0.17;
  const w = (a, b, c = wire, lw = 0.012 * k) => rodBar(g2, P(...a), P(...b), c, lw, ml, 0);
  let g2 = g;
  outlined(g, COOL, 6, (gg) => {
    g2 = gg;
    // 물받이 (얕은 쟁반 · 안쪽 그늘)
    cube(gg, P, [-0.26, 0.26], [0, 0.022], [-0.18, 0.18], tone(wire, ml), { r: 0.008 });
    facePath(gg, topRect(P, -0.24, 0.24, 0.022, -0.165, 0.165), [hex(wire, -14), hex(wire, 4)], rgba(ml, 0.6), 2);
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) cyl(gg, P, sx * (W - 0.02), sz * (D - 0.02), 0.02, 0.04, 0.012, wire, { line: ml });
    // 뒤 · 왼쪽 철망 (어둡게)
    const back = hex(wire, -28);
    for (const y of [yb, yt]) { w([-W, y, -D], [W, y, -D], back); w([-W, y, -D], [-W, y, D], back); }
    for (let i = 0; i <= 8; i++) { const x = -W + (i * 2 * W) / 8; w([x, yb, -D], [x, yt, -D], back); }
    for (let i = 1; i < 4; i++) { const z = -D + (i * 2 * D) / 4; w([-W, yb, z], [-W, yt, z], back); }
    for (let i = 1; i < 5; i++) { const z = -D + (i * 2 * D) / 5; w([-W, yb, z], [W, yb, z], back); }
    for (let i = 0; i < 6; i++) w([-0.195 + i * 0.05, yb, -0.1], [-0.195 + i * 0.05, yb + 0.07, -0.1], back);
    // 접시 다섯: 왼 → 오른 (조금 기울어 얼굴이 보임) · 테 · 안 오목
    for (let i = 0; i < 5; i++) {
      const [cx, cy] = P(-0.17 + i * 0.05, 0.145, -0.01), ry = 0.11 * k, rx = ry * 0.5;
      gg.save(); gg.translate(cx, cy); gg.rotate(-0.12);
      gg.beginPath(); gg.ellipse(0, 0, rx, ry, 0, 0, TAU);
      gg.fillStyle = hgrad(gg, -rx, rx, [[0, '#ffffff'], [0.6, plate], [1, hex(plate, -30)]]); gg.fill(); gg.strokeStyle = COOL; gg.lineWidth = 4; gg.stroke();
      gg.beginPath(); gg.ellipse(-rx * 0.08, 0, rx * 0.62, ry * 0.64, 0, 0, TAU); gg.fillStyle = hex(plate, -10); gg.fill(); gg.strokeStyle = rgba(COOL, 0.5); gg.lineWidth = 2.5; gg.stroke();
      gg.beginPath(); gg.ellipse(0, 0, rx * 0.86, ry * 0.88, 0, Math.PI * 0.75, Math.PI * 1.25); gg.strokeStyle = 'rgba(255,255,255,0.95)'; gg.lineWidth = 4; gg.lineCap = 'round'; gg.stroke();
      gg.restore();
    }
    // 컵 둘 (엎어 둠): 손잡이 → 몸 → 바닥 굽
    for (const z of [-0.06, 0.07]) {
      const x = 0.15, [hx, hy] = P(x + 0.047, 0.09, z);
      gg.beginPath(); gg.arc(hx, hy, 0.024 * k, -Math.PI / 2, Math.PI / 2); gg.strokeStyle = COOL; gg.lineWidth = 0.016 * k + 5; gg.stroke(); gg.strokeStyle = cup; gg.lineWidth = 0.016 * k; gg.stroke();
      cyl(gg, P, x, z, 0.045, 0.135, 0.047, cup, { rT: 0.04, line: COOL, top: [hex(cup, 20), hex(cup, 4)] });
      ellPath(gg, P, x, 0.135, z, 0.028); gg.fillStyle = hex(cup, -16); gg.fill();
      const [sx, sy] = P(x - 0.03, 0.12, z + 0.03), [, sy2] = P(0, 0.06, z + 0.03); shine(gg, sx, sy, sx - 2, sy2, 5, 0.75);
    }
    // 앞 · 오른쪽 철망 · 위 테
    for (let i = 1; i < 4; i++) { const z = -D + (i * 2 * D) / 4; w([W, yb, z], [W, yt, z]); }
    for (let i = 0; i <= 8; i++) { const x = -W + (i * 2 * W) / 8; w([x, yb, D], [x, yt, D]); }
    for (const y of [yb, yt]) { w([W, y, -D], [W, y, D], wire, 0.016 * k); w([-W, y, D], [W, y, D], wire, 0.016 * k); }
    shine(gg, ...P(-W + 0.02, yt, D), ...P(W - 0.06, yt, D), 3, 0.8);
  });
}

// ---------- ⑯ 칼 블록: 뒤로 기운 원목 블록 (오른 옆면에 기운 모양) · 윗면 음영 덮개 · 검은 손잡이 칼 셋 ----------
function knifeBlock(g) {
  const wood = '#c9a26a', shade = '#a8834e', handle = '#2a2a2e', metal = '#b8bcc2';
  const a = 0.32, L = [-Math.sin(a), Math.cos(a)], N = [Math.cos(a), Math.sin(a)];
  const A = [0.12, 0.018], B = [-0.1, 0.018], C = [-0.1 + 0.27 * L[0], 0.27 * L[1]], D = [C[0] + 0.19 * N[0], C[1] + 0.19 * N[1]];
  const P = fit([-0.13, 0.13], [0, 0.5], [-0.26, 0.135]), hw = 0.105;
  const wl = mix(hex(wood, -120), '#3a2410', 0.4), T = tone(wood, wl), Sh = tone(shade, wl);
  const at = (x, [z, y]) => P(x, y, z);
  outlined(g, OUTLINE(wood), 6, (gg) => {
    cube(gg, P, [-0.125, 0.125], [0, 0.018], [-0.11, 0.13], Sh); // 바닥 받침 판
    // 오른 옆면 (기운 사다리꼴) · 윗면 (음영 덮개) · 앞면
    const side = [A, B, C, D].map((p) => at(hw, p));
    facePath(gg, side, T.side, wl, 3); grain(gg, side, rgba(hex(shade, -30), 0.4), 5, 2);
    const top = [at(-hw, D), at(hw, D), at(hw, C), at(-hw, C)];
    facePath(gg, top, Sh.top, wl, 3);
    const fr = [at(-hw, A), at(hw, A), at(hw, D), at(-hw, D)];
    facePath(gg, fr, T.front, wl, 3); grain(gg, fr, rgba(hex(shade, -20), 0.45), 6, 4);
    shine(gg, ...at(-hw + 0.015, [D[0] + 0.01, D[1] - 0.012]), ...at(hw - 0.05, [D[0] + 0.01, D[1] - 0.012]), 4, 0.4);
    // 칼 셋 (뒤 → 앞): 홈 · 은색 덧쇠 · 손잡이 (자루 끝 둥글게) · 리벳 둘
    [[-0.06, 0.06, 0.13, 0.1], [0.06, 0.085, 0.12, -0.1], [0, 0.125, 0.15, 0]].forEach(([x, t, len, fan]) => {
      const bz = C[0] + t * N[0], by = C[1] + t * N[1];
      const p3 = (s) => P(x - Math.sin(fan) * s, by + s * L[1] * Math.cos(fan), bz + s * L[0] * Math.cos(fan));
      const sl = [P(x - 0.026, by, bz + 0.008), P(x + 0.026, by, bz + 0.008), P(x + 0.026, by, bz - 0.008), P(x - 0.026, by, bz - 0.008)];
      facePath(gg, sl, '#4a3624');
      rodBar(gg, p3(0.0), p3(0.02), metal, 0.044 * P.k, '#5e646c', 0.5);
      const b0 = p3(0.032), b1 = p3(len);
      gg.lineCap = 'round';
      for (const [c, lw] of [['#0a0a0c', 0.05 * P.k + 6], [handle, 0.05 * P.k]]) { gg.strokeStyle = c; gg.lineWidth = lw; gg.beginPath(); gg.moveTo(...b0); gg.lineTo(...b1); gg.stroke(); }
      shine(gg, b0[0] - 0.012 * P.k, b0[1] - 4, b1[0] - 0.012 * P.k, b1[1] + 6, 5, 0.3);
      for (const f of [0.35, 0.72]) { const [rx, ry] = p3(len * f); gg.beginPath(); gg.arc(rx, ry, 0.008 * P.k, 0, TAU); gg.fillStyle = metal; gg.fill(); gg.strokeStyle = '#4a4e56'; gg.lineWidth = 2; gg.stroke(); }
    });
  });
}

// ---------- ⑰ 양념 회전대: 은색 회전 쟁반 · 가운데 기둥 + 고리 · 흰 양념통 여섯 · 검은 병 · 갈색 병 ----------
function spiceCarousel(g) {
  const tray = '#c8ccd2', shaker = '#f6f6f4', black = '#2a2a2e', brown = '#8a5a3a';
  const P = fit([-0.22, 0.22], [0, 0.37], [-0.22, 0.22], { ox: 0, oy: 0.36 }), ml = '#6a7078', fy = 0.038;
  outlined(g, COOL, 6, (gg) => {
    cyl(gg, P, 0, 0, 0, 0.022, 0.1, '#a9aeb6', { rT: 0.08, line: ml, noTop: true });
    cyl(gg, P, 0, 0, 0.022, 0.062, 0.2, tray, { rT: 0.218, line: ml, top: [hex(tray, 30), hex(tray, 14)] });
    ellPath(gg, P, 0, 0.06, 0, 0.198); gg.fillStyle = vgrad(gg, ...[P(0, 0.06, -0.2)[1], P(0, 0.06, 0.2)[1]], [[0, hex(tray, -22)], [1, hex(tray, 4)]]); gg.fill(); gg.strokeStyle = rgba(ml, 0.7); gg.lineWidth = 2.5; gg.stroke();
    // 병 · 양념통 (뒤 → 앞)
    const items = [];
    for (let i = 0; i < 8; i++) { const t = (i / 8) * TAU + Math.PI / 8; items.push({ x: Math.cos(t) * 0.145, z: Math.sin(t) * 0.145, i }); }
    items.push({ x: 0, z: 0, i: -1 });
    items.sort((p, q) => p.z - q.z);
    for (const { x, z, i } of items) {
      if (i < 0) {
        // 가운데 기둥 · 공 · 고리 손잡이
        cyl(gg, P, 0, 0, fy, fy + 0.25, 0.012, tray, { line: ml });
        const [hx, hy] = P(0, fy + 0.287, 0);
        gg.beginPath(); gg.arc(hx, hy, 0.035 * P.k, 0, TAU); gg.strokeStyle = ml; gg.lineWidth = 0.016 * P.k + 5; gg.stroke(); gg.strokeStyle = tray; gg.lineWidth = 0.016 * P.k; gg.stroke();
        const [bx, by] = P(0, fy + 0.25, 0), R = 0.022 * P.k, bg = gg.createRadialGradient(bx - R * 0.4, by - R * 0.4, 2, bx, by, R);
        bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, hex(tray, -20)); gg.beginPath(); gg.arc(bx, by, R, 0, TAU); gg.fillStyle = bg; gg.fill(); gg.strokeStyle = ml; gg.lineWidth = 3; gg.stroke();
      } else if (i === 5 || i === 6) {
        // 병: 몸 · 상표 · 어깨 · 목 · 마개
        const [c, h, r, cap] = i === 5 ? [black, 0.15, 0.038, tray] : [brown, 0.12, 0.034, black];
        const ln = OUTLINE(c);
        cyl(gg, P, x, z, fy, fy + h, r, c, { line: ln, noTop: true });
        cyl(gg, P, x, z, fy + h * 0.25, fy + h * 0.65, r + 0.002, '#f1e8d4', { line: rgba(ln, 0.7), noTop: true });
        cyl(gg, P, x, z, fy + h, fy + h + 0.022, r, c, { rT: r * 0.45, line: ln, noTop: true });
        cyl(gg, P, x, z, fy + h + 0.02, fy + h + 0.06, r * 0.42, c, { line: ln });
        cyl(gg, P, x, z, fy + h + 0.055, fy + h + 0.08, r * 0.47, cap, { line: OUTLINE(cap) });
        const [sx, sy] = P(x - r * 0.5, fy + h - 0.01, z + r), [, sy2] = P(0, fy + 0.02, z + r); shine(gg, sx, sy, sx, sy2, 5, 0.4);
      } else {
        // 양념통: 흰 몸 · 은색 뚜껑 (구멍)
        const h = 0.08 + (i % 3) * 0.012;
        cyl(gg, P, x, z, fy, fy + h, 0.032, shaker, { line: COOL, noTop: true });
        cyl(gg, P, x, z, fy + h, fy + h + 0.024, 0.034, tray, { line: ml, top: [hex(tray, 34), hex(tray, 14)] });
        for (const [dx, dz] of [[0, 0], [-0.013, 0.004], [0.013, 0.004], [0, -0.012]]) { const [px, py] = P(x + dx, fy + h + 0.024, z + dz); gg.beginPath(); gg.arc(px, py, 3.5, 0, TAU); gg.fillStyle = '#5a5e66'; gg.fill(); }
        const [sx, sy] = P(x - 0.016, fy + h - 0.012, z + 0.03), [, sy2] = P(0, fy + 0.014, z + 0.03); shine(gg, sx, sy, sx, sy2, 5, 0.8);
      }
    }
    // 쟁반 앞 테 반짝
    const arc = Array.from({ length: 20 }, (_, i) => rp(P, 0, 0.062, 0, 0.21, Math.PI * 0.62 + (i / 19) * Math.PI * 0.3));
    gg.strokeStyle = 'rgba(255,255,255,0.8)'; gg.lineWidth = 4; gg.lineCap = 'round'; gg.beginPath(); arc.forEach(([px, py], i) => (i ? gg.lineTo(px, py) : gg.moveTo(px, py))); gg.stroke();
  });
}

// ---------- ⑱ 에스프레소 머신: 크림색 몸 · 은색 그룹헤드 + 검은 손잡이 · 물받이 위 작은 컵 · 압력계 둘 · 스팀봉 · 위 원두 통 ----------
function espresso(g) {
  const body = '#edebe6', metal = '#b8bcc2', black = '#2a2a2e', cupC = '#f6f6f4';
  const P = fit([-0.2, 0.22], [0, 0.4], [-0.15, 0.21]), k = P.k;
  const B = tone(body, COOL), M = tone(metal, '#5e646c'), K = tone(black, '#0a0a0c'), ml = '#5e646c';
  outlined(g, COOL, 6, (gg) => {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) cyl(gg, P, sx * 0.15, sz * 0.11, 0, 0.014, 0.02, black, { line: '#0a0a0c' });
    cube(gg, P, [-0.19, 0.19], [0.012, 0.06], [-0.15, 0.15], B, { r: 0.012 });
    cube(gg, P, [-0.19, 0.19], [0.06, 0.183], [-0.15, 0], B);
    // 물받이 · 검은 거름망 (가는 틈)
    cube(gg, P, [-0.135, 0.135], [0.06, 0.082], [0.0075, 0.1425], M, { r: 0.006 });
    const gr = topRect(P, -0.125, 0.125, 0.083, 0.018, 0.132);
    facePath(gg, gr, [hex(black, 20), black], '#0a0a0c', 2);
    for (let i = 1; i < 8; i++) { const x = -0.125 + (i * 0.25) / 8; gg.strokeStyle = rgba('#8a8e96', 0.55); gg.lineWidth = 2.5; gg.beginPath(); gg.moveTo(...P(x, 0.083, 0.124)); gg.lineTo(...P(x, 0.083, 0.026)); gg.stroke(); }
    // 컵: 손잡이 → 몸 → 커피
    { const [hx, hy] = P(-0.034, 0.112, 0.085); gg.beginPath(); gg.arc(hx, hy, 0.016 * k, Math.PI / 2, Math.PI * 1.5); gg.strokeStyle = COOL; gg.lineWidth = 0.011 * k + 5; gg.stroke(); gg.strokeStyle = cupC; gg.lineWidth = 0.011 * k; gg.stroke(); }
    cyl(gg, P, 0, 0.085, 0.084, 0.134, 0.028, cupC, { rT: 0.034, line: COOL, top: '#ffffff' });
    ellPath(gg, P, 0, 0.134, 0.085, 0.029); gg.fillStyle = vgrad(gg, ...[P(0, 0.134, 0.06)[1], P(0, 0.134, 0.11)[1]], [[0, '#3e2616'], [1, '#7a5034']]); gg.fill();
    // 그룹헤드 · 포터필터 · 검은 손잡이
    cyl(gg, P, 0, 0.085, 0.15, 0.18, 0.05, metal, { line: ml, noTop: true });
    cyl(gg, P, 0, 0.085, 0.124, 0.15, 0.046, metal, { rT: 0.052, line: ml, noTop: true });
    rodBar(gg, P(0.035, 0.137, 0.1), P(0.14, 0.137, 0.18), black, 0.028 * k, '#0a0a0c', 0.25);
    // 위 머리 · 아래 띠
    cube(gg, P, [-0.19, 0.19], [0.18, 0.29], [-0.15, 0.15], B, { r: 0.012 });
    frontBox(gg, P, -0.194, 0.194, 0.174, 0.186, 0.154, [hex(body, -18), hex(body, -30)], COOL, 0.006, 2.5);
    // 앞 은색 판 · 압력계 둘 · 단추 둘
    frontBox(gg, P, -0.165, 0.165, 0.203, 0.273, 0.152, M.front, ml, 0.012);
    for (const sx of [-1, 1]) {
      const gx = sx * 0.11;
      disc(gg, P, gx, 0.238, 0.158, 0.027, black, '#0a0a0c', 2.5);
      disc(gg, P, gx, 0.238, 0.158, 0.02, cupC, null);
      const [cx, cy] = P(gx, 0.238, 0.158), r = 0.02 * k;
      for (let i = 0; i <= 6; i++) { const t = Math.PI * 0.8 + (i / 6) * Math.PI * 1.4; gg.strokeStyle = '#6a6e76'; gg.lineWidth = 2; gg.beginPath(); gg.moveTo(cx + Math.cos(t) * r * 0.72, cy + Math.sin(t) * r * 0.72); gg.lineTo(cx + Math.cos(t) * r * 0.92, cy + Math.sin(t) * r * 0.92); gg.stroke(); }
      gg.strokeStyle = '#c0503a'; gg.lineWidth = 3; gg.lineCap = 'round'; gg.beginPath(); gg.moveTo(cx, cy); gg.lineTo(cx + r * 0.62, cy - r * 0.45); gg.stroke();
      gg.beginPath(); gg.arc(cx, cy, 3, 0, TAU); gg.fillStyle = black; gg.fill();
      gg.beginPath(); gg.arc(cx - r * 0.3, cy - r * 0.35, r * 0.25, 0, TAU); gg.fillStyle = 'rgba(255,255,255,0.7)'; gg.fill();
    }
    for (const dx of [-0.025, 0.025]) frontBox(gg, P, dx - 0.015, dx + 0.015, 0.23, 0.246, 0.158, [hex(black, 30), black], '#0a0a0c', 0.006, 2);
    // 스팀봉 (오른쪽 옆) · 윗면 판 · 꼭지
    rodBar(gg, P(0.192, 0.205, 0.11), P(0.213, 0.075, 0.11), metal, 0.016 * k, ml, 0.5);
    cyl(gg, P, 0.192, 0.11, 0.175, 0.205, 0.012, metal, { line: ml });
    cube(gg, P, [-0.17, 0.17], [0.29, 0.3], [-0.13, 0.13], M);
    for (let i = 1; i < 6; i++) { const x = -0.17 + (i * 0.34) / 6; gg.strokeStyle = rgba(ml, 0.4); gg.lineWidth = 2; gg.beginPath(); gg.moveTo(...P(x, 0.3, 0.12)); gg.lineTo(...P(x, 0.3, -0.12)); gg.stroke(); }
    cyl(gg, P, 0.165, 0.1, 0.29, 0.315, 0.022, black, { rT: 0.02, line: '#0a0a0c' });
    // 원두 통: 은색 목 → 원두 → 유리 → 검은 뚜껑 · 꼭지
    cyl(gg, P, 0.04, -0.06, 0.3, 0.314, 0.055, metal, { rT: 0.05, line: ml });
    cyl(gg, P, 0.04, -0.06, 0.314, 0.355, 0.044, '#5a3a26', { rT: 0.062, line: null, top: '#6a4630' });
    for (let i = 0; i < 9; i++) { const t = (i / 9) * TAU, [bx, by] = rp(P, 0.04, 0.355, -0.06, 0.03 + (i % 2) * 0.015, t); gg.beginPath(); gg.ellipse(bx, by, 7, 5, t, 0, TAU); gg.fillStyle = i % 2 ? '#4a2c1a' : '#7a5034'; gg.fill(); }
    glassCyl(gg, P, 0.04, -0.06, 0.314, 0.369, 0.046, 0.072);
    cyl(gg, P, 0.04, -0.06, 0.369, 0.387, 0.078, black, { rT: 0.075, line: '#0a0a0c', top: [hex(black, 40), hex(black, 16)] });
    cyl(gg, P, 0.04, -0.06, 0.387, 0.397, 0.014, black, { line: '#0a0a0c', top: hex(black, 50) });
    shine(gg, ...P(-0.17, 0.29, 0.15), ...P(0.12, 0.29, 0.15), 3, 0.6);
  });
}

// ---------- ⑲ 양문형 냉장고: 흰 몸 · 걸레받이 · 양쪽 문 (가운데 틈) · 은색 세로 손잡이 둘 · 왼 문 디스펜서 · 로고 ----------
function fridge(g) {
  const body = '#eef0f2', shade = '#d2d6da', handle = '#b8bcc2', disp = '#3a3e48';
  const P = fit([-0.75, 0.75], [0, 1.846], [-0.44, 0.38]), k = P.k;
  const B = tone(body, COOL), Sd = tone(shade, COOL), Hd = tone(handle, '#5e646c'), ml = '#5e646c';
  outlined(g, COOL, 6, (gg) => {
    cube(gg, P, [-0.71, 0.71], [0, 0.06], [-0.4, 0.24], Sd);
    cube(gg, P, [-0.75, 0.75], [0.06, 1.84], [-0.44, 0.24], B, { front: false });
    facePath(gg, sideRect(P, 0.75, 0.1, 1.8, -0.4, 0.2), rgba('#ffffff', 0.12)); // 옆면 은은한 빛
    facePath(gg, frontRect(P, -0.75, 0.75, 0.06, 1.84, 0.24), shade, COOL);
    // 문 둘: 옆 두께 → 윗면 → 앞판 (위 밝음) · 세로 반사
    for (const sx of [-1, 1]) {
      const x0 = sx < 0 ? -0.75 : 0.015, x1 = sx < 0 ? -0.015 : 0.75;
      cube(gg, P, [x0, x1], [0.08, 1.82], [0.24, 0.29], { ...B, front: [hex(body, 14), hex(body, -16)] }, { r: 0.015, lw: 3 });
      const [ax, ay] = P(x0 + 0.08, 1.74, 0.29), [, by] = P(0, 0.2, 0.29);
      shine(gg, ax, ay, ax, by, 10, 0.55);
    }
    // 손잡이: 받침 둘 + 세로 막대 (위 밝은 줄)
    for (const sx of [-1, 1]) {
      for (const y of [0.62, 1.5]) cube(gg, P, [sx * 0.08 - 0.0175, sx * 0.08 + 0.0175], [y - 0.02, y + 0.02], [0.29, 0.335], Hd, { lw: 2 });
      cube(gg, P, [sx * 0.08 - 0.0225, sx * 0.08 + 0.0225], [0.57, 1.55], [0.3325, 0.3775], Hd, { r: 0.02, lw: 3 });
      const [hx, hy] = P(sx * 0.08 - 0.008, 1.52, 0.3775), [, hy2] = P(0, 0.6, 0.3775);
      shine(gg, hx, hy, hx, hy2, 4, 0.8);
    }
    // 디스펜서: 테 · 오목한 칸 (안쪽 그늘) · 화면 (불빛) · 레버 · 물 나오는 곳 · 받침 거름망
    const dx = -0.42, z = 0.29;
    frontBox(gg, P, dx - 0.16, dx + 0.16, 0.9, 1.36, z + 0.006, [hex(disp, 18), hex(disp, -6)], '#1e2026', 0.03, 3);
    frontBox(gg, P, dx - 0.13, dx + 0.13, 0.93, 1.19, z + 0.012, vgrad(gg, P(0, 1.19, z)[1], P(0, 0.93, z)[1], [[0, '#16181c'], [1, '#2e3138']]), '#101216', 0.02, 2);
    frontBox(gg, P, dx - 0.13, dx + 0.13, 1.255, 1.325, z + 0.016, [hex('#5a606c', 20), '#5a606c'], '#1e2026', 0.012, 2);
    for (let i = 0; i < 4; i++) { const bx = dx - 0.08 + i * 0.053; frontBox(gg, P, bx - 0.015, bx + 0.015, 1.283, 1.297, z + 0.02, i === 1 ? '#8fd0e8' : '#b4b9c2', null, 0.006); }
    cyl(gg, P, dx, z + 0.01, 1.155, 1.19, 0.014, handle, { rT: 0.016, line: ml, noTop: true });
    frontBox(gg, P, dx - 0.04, dx + 0.04, 1.035, 1.165, z + 0.02, [hex('#4a4e58', 24), '#4a4e58'], '#16181c', 0.015, 2);
    cube(gg, P, [dx - 0.12, dx + 0.12], [0.928, 0.953], [z - 0.02, z + 0.035], Hd, { lw: 2 });
    for (let i = 1; i < 8; i++) { const x = dx - 0.12 + i * 0.03; gg.strokeStyle = rgba(ml, 0.6); gg.lineWidth = 2; gg.beginPath(); gg.moveTo(...P(x, 0.953, z + 0.03)); gg.lineTo(...P(x, 0.953, z - 0.015)); gg.stroke(); }
    shine(gg, ...P(dx - 0.12, 1.34, z + 0.01), ...P(dx + 0.05, 1.34, z + 0.01), 3, 0.35);
    frontBox(gg, P, 0.34, 0.46, 1.712, 1.728, 0.292, [hex(handle, 20), handle], ml, 0.008, 2); // 로고
    shine(gg, ...P(-0.72, 1.84, 0.22), ...P(0.6, 1.84, 0.22), 3, 0.8);
  });
}

// ---------- ⑳ 가스 오븐레인지: 크림색 몸 · 검은 화구 넷 (삼발이) · 뒤 가림판 · 둥근 꼭지 다섯 · 유리 오븐 문 + 은색 손잡이 · 아래 서랍 ----------
function gasRange(g) {
  const body = '#f4f2ec', burner = '#2a2a2e', door = '#3a3e48', handle = '#b8bcc2', shade = '#dcd8cc', panel = '#e6e3da';
  const P = fit([-0.39, 0.39], [0, 0.83], [-0.35, 0.38]), k = P.k;
  const B = tone(body, COOL), Sd = tone(shade, COOL), Pn = tone(panel, COOL), Hd = tone(handle, '#5e646c'), ml = '#5e646c', bl = '#0a0a0c';
  outlined(g, COOL, 6, (gg) => {
    cube(gg, P, [-0.35, 0.35], [0, 0.06], [-0.32, 0.24], Sd);
    cube(gg, P, [-0.38, 0.38], [0.06, 0.66], [-0.34, 0.28], B);
    cube(gg, P, [-0.39, 0.39], [0.66, 0.7], [-0.35, 0.29], B, { r: 0.008 });
    // 뒤 가림판 · 위 은색 띠
    cube(gg, P, [-0.39, 0.39], [0.7, 0.816], [-0.35, -0.31], B);
    cube(gg, P, [-0.39, 0.39], [0.816, 0.83], [-0.355, -0.305], Hd, { lw: 2 });
    // 화구 넷 (뒤 줄 → 앞 줄): 받침 판 · 버너 · 뚜껑 · 십자 삼발이
    for (const z of [-0.15, 0.12]) for (const x of [0.18, -0.18]) {
      cyl(gg, P, x, z, 0.7, 0.712, 0.11, burner, { line: bl, top: [hex(burner, 22), hex(burner, 6)] });
      cyl(gg, P, x, z, 0.712, 0.732, 0.056, '#4a4a50', { rT: 0.05, line: bl, top: '#5a5a62' });
      cyl(gg, P, x, z, 0.732, 0.743, 0.036, burner, { line: bl, top: hex(burner, 30) });
      for (const t of [Math.PI / 4, -Math.PI / 4]) {
        const c = Math.cos(t) * 0.105, s = Math.sin(t) * 0.105;
        rodBar(gg, P(x - c, 0.745, z - s), P(x + c, 0.745, z + s), hex(burner, 14), 0.011 * k, bl, 0);
      }
    }
    // 조작부 띠 · 꼭지 다섯 (흰 표시 줄)
    cube(gg, P, [-0.37, 0.37], [0.55, 0.65], [0.28, 0.3], Pn, { r: 0.01 });
    for (let i = 0; i < 5; i++) {
      const x = -0.28 + i * 0.14;
      plug(gg, P, x, 0.6, 0.3, 0.325, 0.032, burner, { line: bl });
      const [cx, cy] = P(x, 0.6, 0.325); rrect(gg, cx - 3, cy - 0.028 * k, 6, 0.022 * k, 3); gg.fillStyle = handle; gg.fill();
    }
    // 오븐 문: 판 · 유리창 (안쪽 그늘 · 반사 줄) · 손잡이 (받침 둘 + 가로 막대)
    cube(gg, P, [-0.36, 0.36], [0.12, 0.52], [0.28, 0.31], B, { r: 0.012 });
    frontBox(gg, P, -0.27, 0.27, 0.19, 0.41, 0.312, vgrad(gg, P(0, 0.41, 0.31)[1], P(0, 0.19, 0.31)[1], [[0, hex(door, 24)], [1, hex(door, -12)]]), '#1c1e24', 0.02, 3);
    frontBox(gg, P, -0.25, 0.25, 0.375, 0.398, 0.314, rgba('#8a92a2', 0.7), null, 0.008);
    shine(gg, ...P(-0.18, 0.37, 0.314), ...P(-0.1, 0.22, 0.314), 9, 0.25);
    shine(gg, ...P(-0.1, 0.37, 0.314), ...P(-0.06, 0.29, 0.314), 5, 0.2);
    for (const sx of [-1, 1]) cube(gg, P, [sx * 0.27 - 0.015, sx * 0.27 + 0.015], [0.455, 0.485], [0.31, 0.36], Hd, { lw: 2 });
    rodBar(gg, P(-0.31, 0.47, 0.36), P(0.31, 0.47, 0.36), handle, 0.036 * k, ml, 0.8);
    // 아래 서랍
    cube(gg, P, [-0.36, 0.36], [0.065, 0.115], [0.28, 0.3], Pn, { r: 0.008 });
    shine(gg, ...P(-0.36, 0.7, 0.28), ...P(0.3, 0.7, 0.28), 3, 0.8);
  });
}

// ---------- ㉑ 전자레인지: 흰 몸 · 왼쪽 검은 유리문 (안 창 · 반사) · 오른쪽 회색 조작부 (화면 · 단추 · 다이얼) ----------
//  색을 받아 핑크 전자레인지도 같은 모양으로 그림 (line: 몸 테두리 · 시계 글씨는 clock 일 때만)
export function microwave(g, { body = '#f6f6f4', doorC = '#2a2a2e', ctrl = '#8a8e96', line = COOL, ctrlLine = '#3e424a', bl = '#0a0a0c', win = ['#4a4a52', '#34343a'], winLine = '#141416', button = ['#f6f7f8', '#d6d9dc'], dial = '#e6e8ea', screen = ['#2e4038', '#1e2a24'], clock = true } = {}) {
  const P = fit([-0.25, 0.25], [0, 0.292], [-0.18, 0.205]), k = P.k;
  const B = tone(body, line), Ct = tone(ctrl, ctrlLine);
  outlined(g, line, 6, (gg) => {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) cube(gg, P, [sx * 0.2 - 0.02, sx * 0.2 + 0.02], [0, 0.014], [sz * 0.13 - 0.02, sz * 0.13 + 0.02], Ct, { lw: 2 });
    cube(gg, P, [-0.25, 0.25], [0.012, 0.292], [-0.18, 0.18], B, { r: 0.02, lw: 3 });
    shine(gg, ...P(-0.22, 0.292, 0.16), ...P(0.15, 0.292, 0.16), 3, 0.9);
    // 문: 검은 유리판 → 안 창 → 반사 줄
    const cy = 0.152;
    cube(gg, P, [-0.245, 0.115], [cy - 0.12, cy + 0.12], [0.18, 0.195], { ...tone(doorC, bl), front: [hex(doorC, 30), hex(doorC, -4)] }, { r: 0.014, lw: 3 });
    frontBox(gg, P, -0.215, 0.065, cy - 0.085, cy + 0.085, 0.197, vgrad(gg, P(0, cy + 0.085, 0.2)[1], P(0, cy - 0.085, 0.2)[1], [[0, win[0]], [1, win[1]]]), winLine, 0.012, 2.5);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) { const [px, py] = P(-0.195 + i * 0.03, cy - 0.06 + j * 0.03, 0.198); gg.beginPath(); gg.arc(px, py, 2.5, 0, TAU); gg.fillStyle = 'rgba(0,0,0,0.25)'; gg.fill(); }
    shine(gg, ...P(-0.17, cy + 0.075, 0.198), ...P(-0.115, cy - 0.075, 0.198), 0.022 * k, 0.2);
    shine(gg, ...P(-0.1, cy + 0.075, 0.198), ...P(-0.08, cy + 0.02, 0.198), 0.01 * k, 0.18);
    // 조작부: 회색 판 · 화면 · 단추 넷 · 다이얼
    cube(gg, P, [0.13, 0.24], [cy - 0.12, cy + 0.12], [0.18, 0.195], Ct, { r: 0.012, lw: 3 });
    frontBox(gg, P, 0.145, 0.225, cy + 0.062, cy + 0.098, 0.197, screen, '#101614', 0.006, 2);
    if (clock) { const [tx, ty] = P(0.185, cy + 0.08, 0.197); gg.fillStyle = '#9ce0b0'; gg.font = `bold ${Math.round(0.024 * k)}px sans-serif`; gg.textAlign = 'center'; gg.textBaseline = 'middle'; gg.fillText('12:00', tx, ty + 1); }
    for (const dy of [0.025, -0.01]) for (const dxx of [-0.022, 0.022]) frontBox(gg, P, 0.185 + dxx - 0.017, 0.185 + dxx + 0.017, cy + dy - 0.011, cy + dy + 0.011, 0.198, button, ctrlLine, 0.006, 2);
    plug(gg, P, 0.185, cy - 0.072, 0.195, 0.212, 0.03, dial, { line: ctrlLine });
    { const [dx, dy] = P(0.185, cy - 0.072, 0.212); gg.strokeStyle = doorC; gg.lineWidth = 4; gg.lineCap = 'round'; gg.beginPath(); gg.moveTo(dx, dy); gg.lineTo(dx, dy - 0.022 * k); gg.stroke(); }
  });
}

// ---------- ㉒ 주방 저울: 연노랑 몸 · 앞 둥근 흰 눈금판 (빨간 바늘) · 위 검은 접시 ----------
function kitchenScale(g) {
  const base = '#e8e0a8', dial = '#ffffff', needle = '#c0503a', dish = '#2a2a2e';
  const P = fit([-0.155, 0.155], [0, 0.345], [-0.155, 0.155], { ox: 0, oy: 0.4 }), k = P.k;
  const line = mix(hex(base, -120), '#4a4020', 0.35), Bt = tone(base, line), Ft = tone('#d6cd90', line);
  outlined(g, OUTLINE(base), 6, (gg) => {
    cube(gg, P, [-0.14, 0.14], [0, 0.035], [-0.11, 0.11], Ft, { r: 0.012, lw: 3 });
    cube(gg, P, [-0.12, 0.12], [0.035, 0.215], [-0.09, 0.09], Bt, { r: 0.03, lw: 3 });
    cube(gg, P, [-0.1, 0.1], [0.212, 0.2375], [-0.075, 0.075], Bt, { r: 0.01, lw: 3 });
    { const [sx, sy] = P(-0.1, 0.2, 0.09), [, sy2] = P(0, 0.06, 0.09); shine(gg, sx, sy, sx, sy2, 6, 0.5); }
    // 눈금판: 노랑 테 → 흰 판 → 눈금 · 숫자 점 → 바늘 → 유리 반짝
    const [cx, cy] = P(0, 0.125, 0.1), R = 0.075 * k;
    gg.beginPath(); gg.arc(cx, cy, R + 0.013 * k, 0, TAU); gg.fillStyle = vgrad(gg, cy - R, cy + R, [[0, hex(base, 30)], [1, hex(base, -24)]]); gg.fill(); gg.strokeStyle = line; gg.lineWidth = 3; gg.stroke();
    gg.beginPath(); gg.arc(cx, cy, R, 0, TAU); gg.fillStyle = vgrad(gg, cy - R, cy + R, [[0, dial], [1, '#eef0f0']]); gg.fill(); gg.strokeStyle = rgba(line, 0.8); gg.lineWidth = 2.5; gg.stroke();
    for (let i = 0; i <= 16; i++) {
      const t = -2.2 + (i / 16) * 4.4, l = i % 4 ? 0.1 : 0.2;
      gg.strokeStyle = '#4a4a50'; gg.lineWidth = i % 4 ? 2 : 3.5; gg.lineCap = 'round';
      gg.beginPath(); gg.moveTo(cx + Math.sin(t) * R * 0.86, cy - Math.cos(t) * R * 0.86); gg.lineTo(cx + Math.sin(t) * R * (0.86 - l), cy - Math.cos(t) * R * (0.86 - l)); gg.stroke();
    }
    gg.strokeStyle = hex(needle, -60); gg.lineWidth = 7; gg.beginPath(); gg.moveTo(cx - Math.sin(0.5) * R * 0.15, cy + Math.cos(0.5) * R * 0.15); gg.lineTo(cx + Math.sin(0.5) * R * 0.78, cy - Math.cos(0.5) * R * 0.78); gg.stroke();
    gg.strokeStyle = needle; gg.lineWidth = 4; gg.stroke();
    gg.beginPath(); gg.arc(cx, cy, 0.011 * k, 0, TAU); gg.fillStyle = needle; gg.fill(); gg.strokeStyle = hex(needle, -60); gg.lineWidth = 2; gg.stroke();
    gg.beginPath(); gg.arc(cx, cy, R * 0.82, Math.PI * 1.08, Math.PI * 1.45); gg.strokeStyle = 'rgba(255,255,255,0.9)'; gg.lineWidth = 6; gg.stroke();
    gg.beginPath(); gg.arc(cx, cy, R * 0.82, Math.PI * 0.2, Math.PI * 0.32); gg.strokeStyle = 'rgba(200,215,225,0.6)'; gg.lineWidth = 4; gg.stroke();
    // 목 · 접시 받침 · 검은 접시 (안쪽 오목 · 테 반짝)
    cyl(gg, P, 0, 0, 0.237, 0.267, 0.04, base, { rT: 0.03, line });
    cyl(gg, P, 0, 0, 0.266, 0.276, 0.05, dish, { line: '#0a0a0c' });
    cyl(gg, P, 0, 0, 0.276, 0.34, 0.06, dish, { rT: 0.155, line: '#0a0a0c', noTop: true });
    ellPath(gg, P, 0, 0.34, 0, 0.155); gg.fillStyle = hex(dish, 16); gg.fill(); gg.strokeStyle = '#0a0a0c'; gg.lineWidth = 3; gg.stroke();
    ellPath(gg, P, 0, 0.336, 0, 0.14);
    gg.fillStyle = vgrad(gg, P(0, 0.34, -0.14)[1], P(0, 0.34, 0.14)[1], [[0, '#18181a'], [1, '#46464e']]); gg.fill();
    const arc = Array.from({ length: 16 }, (_, i) => rp(P, 0, 0.34, 0, 0.148, Math.PI * 0.6 + (i / 15) * Math.PI * 0.35));
    gg.strokeStyle = 'rgba(255,255,255,0.5)'; gg.lineWidth = 4; gg.lineCap = 'round'; gg.beginPath(); arc.forEach(([px, py], i) => (i ? gg.lineTo(px, py) : gg.moveTo(px, py))); gg.stroke();
  });
}

export const KITCHEN_PAINTERS = {
  kitchen_wall_rail: (g) => wallRail(g),
  dish_rack: (g) => dishRack(g),
  knife_block: (g) => knifeBlock(g),
  spice_carousel: (g) => spiceCarousel(g),
  espresso_machine: (g) => espresso(g),
  side_by_side_fridge: (g) => fridge(g),
  gas_oven_range: (g) => gasRange(g),
  microwave: (g) => microwave(g),
  kitchen_scale: (g) => kitchenScale(g),
};
