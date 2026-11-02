// 논현 가구 [식물] 4종 그림: 분재 진열대 · 소나무 분재 · 벚꽃 분재 · 밀싹 화분
//  솔잎 · 꽃 덩어리는 동그라미를 겹쳐 그림 (테두리 먼저 한 번에 → 칠) · 소나무는 진열대와 같은 도구(pineTree)
import { TAU, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse } from './kit.js';

const CX = 512;

// Catmull-Rom 으로 촘촘한 점 (가지 굵기를 점점 줄일 때)
function sample(pts, n = 12) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
// 끝으로 갈수록 가늘어지는 줄기 (테두리 → 색 → 왼쪽 밝은 결)
function branch(g, pts, w0, w1, c, o = OUTLINE(c), ow = 10) {
  const s = sample(pts);
  g.save(); g.lineCap = 'round';
  for (const [col, add] of [[o, ow], [c, 0], [hex(c, 30), -1]]) {
    for (let i = 0; i < s.length - 1; i++) {
      const t = i / (s.length - 1), w = w0 + (w1 - w0) * t;
      g.strokeStyle = col; g.lineWidth = add < 0 ? w * 0.28 : w + add;
      g.beginPath();
      if (add < 0) { g.moveTo(s[i][0] - w * 0.22, s[i][1]); g.lineTo(s[i + 1][0] - w * 0.22, s[i + 1][1]); } else { g.moveTo(...s[i]); g.lineTo(...s[i + 1]); }
      g.stroke();
    }
  }
  g.restore();
  return s;
}
// 둥근 면 칠: 지금 경로 · 위→아래 그라데이션 · 테두리
function fillPath(g, y0, y1, light, shade, o, w = 6) {
  g.fillStyle = vgrad(g, y0, y1, [[0, light], [1, shade]]); g.fill();
  if (o) { g.lineJoin = 'round'; g.strokeStyle = o; g.lineWidth = w; g.stroke(); }
}
// 동그라미 덩어리: 둘레 테두리 한 번 → 동그라미마다 위 밝음 · 아래 그늘
function blob(g, circles, light, shade, o, ow = 6) {
  g.fillStyle = o;
  for (const [x, y, r] of circles) { g.beginPath(); g.arc(x, y, r + ow, 0, TAU); g.fill(); }
  for (const [x, y, r, l = light, s = shade] of circles) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = vgrad(g, y - r, y + r, [[0, l], [1, s]]); g.fill(); }
}

// ---------- 소나무 솔잎 덩어리: 납작한 둔덕 (아래 짙음 · 위 밝은 혹 · 솔잎 결) ----------
function pinePad(g, x, y, rx, ry, L, L2, seed = 0) {
  const lw = Math.max(3, ry * 0.09), low = [], top = [];
  for (let i = 0; i < 5; i++) { const t = i / 4 - 0.5; low.push([x + t * rx * 1.5, y + ry * 0.2 + Math.abs(t) * ry * 0.35 + (rnd(seed, i) - 0.5) * ry * 0.15, ry * (0.72 - Math.abs(t) * 0.35)]); }
  for (let i = 0; i < 4; i++) { const t = i / 3 - 0.5; top.push([x + t * rx * 1.0 + (rnd(seed, i + 9) - 0.5) * rx * 0.1, y - ry * 0.22 + Math.abs(t) * ry * 0.3, ry * (0.62 - Math.abs(t) * 0.25)]); }
  g.fillStyle = OUTLINE(L);
  for (const [cx, cy, r] of [...low, ...top]) { g.beginPath(); g.arc(cx, cy, r + lw, 0, TAU); g.fill(); }
  for (const [cx, cy, r] of low) { g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fillStyle = vgrad(g, cy - r, cy + r, [[0, L], [1, hex(L, -32)]]); g.fill(); }
  for (const [cx, cy, r] of top) { g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fillStyle = vgrad(g, cy - r, cy + r, [[0, hex(L2, 22)], [0.6, L2], [1, L]]); g.fill(); }
  // 솔잎 결 (짧은 빗금)
  g.save(); g.lineCap = 'round'; g.lineWidth = Math.max(2, ry * 0.05);
  for (let i = 0; i < 14; i++) {
    const px = x + (rnd(seed, i + 20) - 0.5) * rx * 1.4, py = y - ry * 0.3 + rnd(seed, i + 40) * ry * 0.7, l = ry * 0.22;
    g.strokeStyle = i % 2 ? rgba(hex(L2, 45), 0.7) : rgba(hex(L, -40), 0.45);
    g.beginPath(); g.moveTo(px - l * 0.5, py + l * 0.3); g.lineTo(px, py - l * 0.3); g.lineTo(px + l * 0.5, py + l * 0.3); g.stroke();
  }
  g.restore();
}
// 소나무: (x, y) = 흙 위 밑동 · s = 크기 (1 = 소나무 분재 큰 그림)
function pineTree(g, x, y, s, BR, L, L2) {
  const P = ([px, py]) => [x + px * s, y + py * s];
  const path = [[0, 10], [55, -90], [30, -190], [-45, -280], [-20, -370], [25, -440]].map(P);
  const sp = sample(path);
  const at = (t) => sp[Math.round(t * (sp.length - 1))];
  // 덩어리 [x, y, 가로, 세로, 줄기 t] (뒤 → 앞)
  const pads = [[175, -405, 120, 56, 0.82], [15, -470, 165, 76, 1], [235, -285, 150, 62, 0.42], [-250, -320, 150, 62, 0.68], [-160, -185, 110, 52, 0.45]];
  // 가지 (줄기 → 덩어리 가운데)
  for (const [px, py, , , t] of pads) if (t < 1) { const a = at(t), b = P([px * 0.75, py + 12]); branch(g, [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 18 * s], b], 22 * s, 12 * s, BR, OUTLINE(BR), 8 * s + 2); }
  // 줄기: 밑동 뿌리 퍼짐 → 비튼 줄기
  g.beginPath(); g.ellipse(...P([5, 6]), 70 * s, 18 * s, 0, 0, TAU); fillPath(g, y - 12 * s, y + 24 * s, hex(BR, 12), hex(BR, -20), OUTLINE(BR), 6 * s + 1);
  branch(g, path, 92 * s, 26 * s, BR, OUTLINE(BR), 12 * s + 2);
  // 줄기 껍질 결
  g.save(); g.lineCap = 'round'; g.strokeStyle = rgba(hex(BR, -40), 0.6); g.lineWidth = 4 * s + 1;
  for (const d of [-14, 12]) { g.beginPath(); sp.slice(2, sp.length * 0.6).forEach(([px, py], i) => (i ? g.lineTo(px + d * s * (1 - i / sp.length), py) : g.moveTo(px + d * s, py))); g.stroke(); }
  g.restore();
  pads.forEach(([px, py, rx, ry], i) => pinePad(g, ...P([px, py]), rx * s, ry * s, L, L2, i + 1));
}
// 이끼 낀 흙: 흙을 덮는 낮은 둔덕 (물결 윗선) · 밝은 점
function mossBed(g, x, y, rx, ry, MS) {
  g.beginPath(); g.moveTo(x - rx, y + ry * 0.5);
  const n = Math.max(5, Math.round(rx / 30));
  for (let i = 0; i < n; i++) { const x0 = x - rx + (i / n) * rx * 2, x1 = x - rx + ((i + 1) / n) * rx * 2; g.quadraticCurveTo((x0 + x1) / 2, y - ry * (0.9 + rnd(i, 3) * 0.6), x1, y - ry * 0.2 + rnd(i, 4) * ry * 0.3); }
  g.lineTo(x + rx, y + ry * 0.5); g.quadraticCurveTo(x, y + ry * 1.3, x - rx, y + ry * 0.5); g.closePath();
  fillPath(g, y - ry * 1.4, y + ry, hex(MS, 22), hex(MS, -30), OUTLINE(MS), Math.max(3, ry * 0.25));
  for (let i = 0; i < n * 2; i++) ellipse(g, x - rx * 0.85 + rnd(i, 5) * rx * 1.7, y - ry * 0.3 + rnd(i, 6) * ry * 0.7, ry * 0.18, ry * 0.1, rgba(hex(MS, 50), 0.55));
}

// ---------- 벚꽃 한 송이 (꽃잎 다섯) ----------
function blossom(g, x, y, r, c, c2, rot) {
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * TAU - Math.PI / 2 + rot, px = x + Math.cos(a) * r * 0.55, py = y + Math.sin(a) * r * 0.5;
    g.beginPath(); g.ellipse(px, py, r * 0.55, r * 0.48, a, 0, TAU);
    const gr = g.createRadialGradient(x, y, 0, x, y, r * 1.1); gr.addColorStop(0, c2); gr.addColorStop(0.5, c); gr.addColorStop(1, hex(c, 14));
    g.fillStyle = gr; g.fill();
  }
  ellipse(g, x, y, r * 0.18, r * 0.18, mix(c2, '#a0405a', 0.45));
}

// ---------- 다육 로제트 (둥근 잎 두 겹 · 납작하게) ----------
function rosette(g, x, y, r, c, c2) {
  for (const [rr, k, col] of [[1, 8, c2], [0.66, 6, c], [0.36, 5, hex(c, 22)]]) {
    for (let i = 0; i < k; i++) {
      const a = i / k * TAU + rr * 1.3, px = x + Math.cos(a) * r * rr * 0.6, py = y + Math.sin(a) * r * rr * 0.36 - (1 - rr) * r * 0.25;
      g.save(); g.translate(px, py); g.rotate(a);
      g.beginPath(); g.ellipse(0, 0, r * rr * 0.5, r * rr * 0.3, 0, 0, TAU);
      g.fillStyle = vgrad(g, -r * 0.3, r * 0.3, [[0, hex(col, 30)], [1, col]]); g.fill();
      g.strokeStyle = OUTLINE(c2); g.lineWidth = 3; g.stroke(); g.restore();
    }
  }
}

// 살짝 위에서 본 투영 (탁자): 1m = K px · 앞(+z)은 아래로
const proj = (cx, by, K) => ([x, y, z]) => [cx + x * K, by - y * K * 0.94 + z * K * 0.34];
// 상자 (앞 · 윗면 · 오른 옆은 빼고 정면 위주): 앞면 + 윗면
function block(g, P, [x0, x1], [y0, y1], [z0, z1], c, o, lw = 5) {
  const top = [P([x0, y1, z1]), P([x1, y1, z1]), P([x1, y1, z0]), P([x0, y1, z0])];
  const front = [P([x0, y0, z1]), P([x1, y0, z1]), P([x1, y1, z1]), P([x0, y1, z1])];
  poly(g, top); fillPath(g, top[2][1], top[0][1], hex(c, 30), hex(c, 14), o, lw);
  poly(g, front); fillPath(g, front[2][1], front[0][1], hex(c, 6), hex(c, -24), o, lw);
}

export const GREENERY_PAINTERS = {
  // ⑥ 분재 진열대: 낮은 나무 탁자 (짙은 다리 · 가로대) 위 소나무 (갈색 사발) · 둥근잎 나무 (남색 화분) · 다육 (흰 네모 화분)
  bonsai_display_table: (g, S, item) => {
    const [TOP, SH, NAVY, WH, BRN, L, L2] = item?.colors ?? ['#8a6a48', '#6a4e34', '#2e3e6a', '#f2f0ec', '#8a6a48', '#4e7a3a', '#6e9a4a'];
    const BR = '#6a5040', SOIL = '#5a4a36', K = 440, P = proj(CX, 903, K);
    const W = 1.8, D = 0.66, H = 0.45, T = 0.06, LX = W / 2 - 0.12, LZ = D / 2 - 0.08, LW = 0.07, WO = OUTLINE(TOP), SO = OUTLINE(SH);
    // 뒤 다리 · 뒤 가로대 · 옆 가로대 → 앞 다리
    for (const sx of [-1, 1]) block(g, P, [sx * LX - LW / 2, sx * LX + LW / 2], [0, H - T], [-LZ - LW / 2, -LZ + LW / 2], hex(SH, -14), SO);
    block(g, P, [-LX, LX], [0.1, 0.15], [-LZ - 0.02, -LZ + 0.02], hex(SH, -10), SO);
    for (const sx of [-1, 1]) {
      const x = sx * LX, q = [P([x, 0.15, LZ]), P([x, 0.15, -LZ]), P([x, 0.1, -LZ]), P([x, 0.1, LZ])];
      poly(g, q); fillPath(g, q[1][1], q[3][1], hex(SH, 8), hex(SH, -20), SO, 5);
    }
    for (const sx of [-1, 1]) block(g, P, [sx * LX - LW / 2, sx * LX + LW / 2], [0, H - T], [LZ - LW / 2, LZ + LW / 2], SH, SO);
    // 상판 아래 테 (앞) · 상판
    block(g, P, [-W / 2 + 0.1, W / 2 - 0.1], [H - T - 0.06, H - T], [LZ - 0.02, LZ + 0.02], SH, SO);
    block(g, P, [-W / 2, W / 2], [H - T, H], [-D / 2, D / 2], TOP, WO, 6);
    // 상판 나뭇결 · 앞 모서리 빛
    g.save(); poly(g, [P([-W / 2, H, D / 2]), P([W / 2, H, D / 2]), P([W / 2, H, -D / 2]), P([-W / 2, H, -D / 2])]); g.clip();
    for (let i = 0; i < 5; i++) { const z = -D / 2 + (i + 0.6) / 5 * D, a = P([-W / 2, H, z]), b = P([W / 2, H, z]); g.strokeStyle = rgba(hex(TOP, -35), 0.35); g.lineWidth = 3; g.beginPath(); g.moveTo(a[0], a[1]); g.bezierCurveTo(a[0] + 250, a[1] - 6, b[0] - 300, b[1] + 6, b[0], b[1]); g.stroke(); }
    g.restore();
    { const a = P([-W / 2 + 0.04, H, D / 2 - 0.02]), b = P([W / 2 - 0.04, H, D / 2 - 0.02]); shine(g, a[0] + 20, a[1] - 3, b[0] - 20, b[1] - 3, 4, 0.35); }

    // 왼쪽: 소나무 · 갈색 둥근 사발
    let [x, y] = P([-0.55, H, 0]);
    const by = y + 6;
    g.beginPath(); g.moveTo(x - 82, by - 40); g.bezierCurveTo(x - 82, by - 5, x - 60, by, x, by); g.bezierCurveTo(x + 60, by, x + 82, by - 5, x + 82, by - 40); g.closePath();
    fillPath(g, by - 45, by, hex(BRN, 18), hex(BRN, -25), OUTLINE(BRN));
    g.beginPath(); g.ellipse(x, by - 42, 84, 17, 0, 0, TAU); fillPath(g, by - 60, by - 25, hex(SH, 10), SH, OUTLINE(BRN), 5);
    g.beginPath(); g.ellipse(x, by - 41, 70, 11, 0, 0, TAU); g.fillStyle = SOIL; g.fill();
    mossBed(g, x, by - 40, 64, 10, L2);
    pineTree(g, x + 4, by - 44, 0.44, BR, L, L2);
    shine(g, x - 64, by - 26, x - 50, by - 10, 6, 0.35);

    // 가운데: 둥근잎 나무 · 남색 둥근 화분
    [x, y] = P([0.02, H, 0.02]);
    const ny = y + 4;
    g.beginPath(); g.moveTo(x - 46, ny - 64); g.bezierCurveTo(x - 56, ny - 30, x - 44, ny, x, ny); g.bezierCurveTo(x + 44, ny, x + 56, ny - 30, x + 46, ny - 64); g.closePath();
    g.fillStyle = hgrad(g, x - 56, x + 56, [[0, hex(NAVY, 20)], [0.35, hex(NAVY, 38)], [1, hex(NAVY, -20)]]); g.fill(); g.strokeStyle = OUTLINE(NAVY); g.lineWidth = 5; g.stroke();
    g.beginPath(); g.ellipse(x, ny - 64, 48, 11, 0, 0, TAU); fillPath(g, ny - 75, ny - 53, hex(NAVY, 30), NAVY, OUTLINE(NAVY), 5);
    g.beginPath(); g.ellipse(x, ny - 63, 38, 7, 0, 0, TAU); g.fillStyle = SOIL; g.fill();
    shine(g, x - 32, ny - 48, x - 30, ny - 22, 6, 0.4);
    const tp = branch(g, [[x, ny - 62], [x + 8, ny - 100], [x - 8, ny - 140], [x + 4, ny - 175]], 13, 6, BR, OUTLINE(BR), 7);
    const leafy = [[-40, 0.55, 30], [38, 0.7, 30], [-26, 0.88, 26], [24, 0.95, 28], [0, 1, 32]];
    for (const [dx, t] of leafy) { const p = tp[Math.round(t * (tp.length - 1))]; branch(g, [p, [p[0] + dx * 0.6, p[1] - 6], [p[0] + dx, p[1] - 4]], 6, 4, BR, OUTLINE(BR), 6); }
    for (const [dx, t, r] of leafy) {
      const p = tp[Math.round(t * (tp.length - 1))], cx = p[0] + dx, cy = p[1] - 12, c = [];
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; c.push([cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.4, r * 0.48, i % 2 ? hex(L2, 20) : L2, hex(L, -20)]); }
      c.push([cx, cy - r * 0.15, r * 0.5, hex(L2, 30), L]);
      blob(g, c, L2, L, OUTLINE(L), 4);
    }

    // 오른쪽: 다육 · 흰 네모 화분
    const WO2 = mix(OUTLINE(WH), '#6a7480', 0.5);
    block(g, P, [0.32, 0.72], [H, H + 0.1], [-0.1, 0.14], WH, WO2, 5);
    { const q = [P([0.35, H + 0.1, 0.11]), P([0.69, H + 0.1, 0.11]), P([0.69, H + 0.1, -0.07]), P([0.35, H + 0.1, -0.07])]; poly(g, q); g.fillStyle = SOIL; g.fill(); }
    for (const [sx, sz, r, c] of [[0.4, -0.04, 36, L], [0.62, -0.03, 34, L2], [0.48, 0.05, 44, L2], [0.6, 0.07, 38, L], [0.38, 0.08, 30, hex(L2, 15)]]) {
      [x, y] = P([sx, H + 0.1, sz]); rosette(g, x, y - 6, r * 1.3, c, hex(L, -30));
    }
    { const a = P([0.34, H + 0.08, 0.14]), b = P([0.34, H + 0.02, 0.14]); shine(g, a[0] + 10, a[1], b[0] + 10, b[1], 6, 0.6); }
  },

  // ⑦ 소나무 분재: 남색 네모 화분 (발) · 이끼 흙 · 비튼 줄기 · 층층 솔잎 덩어리
  pine_bonsai: (g, S, item) => {
    const [POT, BR, L, L2, MS] = item?.colors ?? ['#2e3e6a', '#6a5040', '#4e7a3a', '#6e9a4a', '#8ab84a'];
    const PO = OUTLINE(POT), X0 = 212, X1 = 812, TY = 700, RY = 752, BY = 905;
    // 발 (뒤 → 앞)
    for (const x of [262, 702]) { g.beginPath(); rrect(g, x, 880, 60, 58, 10); fillPath(g, 880, 938, hex(POT, 10), hex(POT, -20), PO, 5); }
    // 몸통 (아래로 좁아짐) · 옆 띠 무늬
    poly(g, [[X0 + 8, RY], [X1 - 8, RY], [X1 - 34, BY], [X0 + 34, BY]]);
    g.fillStyle = hgrad(g, X0, X1, [[0, hex(POT, 18)], [0.3, hex(POT, 34)], [0.7, POT], [1, hex(POT, -18)]]); g.fill();
    g.strokeStyle = PO; g.lineWidth = 6; g.lineJoin = 'round'; g.stroke();
    g.strokeStyle = rgba(hex(POT, -30), 0.7); g.lineWidth = 5; g.beginPath(); g.moveTo(X0 + 30, BY - 22); g.lineTo(X1 - 30, BY - 22); g.stroke();
    shine(g, X0 + 40, RY + 40, X0 + 54, BY - 40, 10, 0.3);
    // 위 테 (윗면 띠) · 흙 · 이끼
    g.beginPath(); rrect(g, X0, TY, X1 - X0, RY - TY + 18, 16); fillPath(g, TY, RY + 18, hex(POT, 40), hex(POT, 5), PO);
    g.beginPath(); rrect(g, X0 + 24, TY + 12, X1 - X0 - 48, 40, 12); g.fillStyle = vgrad(g, TY + 10, TY + 52, [[0, '#3a2e22'], [1, '#5a4836']]); g.fill();
    g.strokeStyle = rgba(hex(POT, 60), 0.6); g.lineWidth = 4; g.beginPath(); g.moveTo(X0 + 20, RY + 10); g.lineTo(X1 - 20, RY + 10); g.stroke();
    mossBed(g, CX, TY + 30, 268, 18, MS);
    // 드러난 뿌리
    for (const [dx, w] of [[-90, 18], [95, 16], [40, 12]]) branch(g, [[CX + 20, TY + 22], [CX + 20 + dx * 0.6, TY + 28], [CX + 20 + dx, TY + 36]], w, 6, BR, OUTLINE(BR), 8);
    pineTree(g, CX + 20, TY + 26, 1, BR, L, L2);
  },

  // ⑧ 벚꽃 분재: 흰 둥근 화분 (발 셋) · 이끼 · 굵은 S자 줄기 · 위로 퍼진 분홍 꽃 덩어리
  cherry_blossom_bonsai: (g, S, item) => {
    const [POT, BR, P, P2] = item?.colors ?? ['#f2f0ec', '#5a4636', '#f4c6d6', '#e2a2b8'];
    const PO = mix(OUTLINE(POT), '#6a7480', 0.5), TY = 762, MS = '#8ab84a';
    // 발 (뒤 둘 → 앞 하나는 몸통 다음)
    for (const x of [CX - 92, CX + 92]) { g.beginPath(); g.ellipse(x, 905, 28, 20, 0, 0, TAU); fillPath(g, 885, 925, hex(POT, -5), hex(POT, -45), PO, 5); }
    // 몸통: 둥근 사발
    g.beginPath(); g.moveTo(CX - 150, TY);
    g.bezierCurveTo(CX - 166, 830, CX - 140, 905, CX, 912); g.bezierCurveTo(CX + 140, 905, CX + 166, 830, CX + 150, TY); g.closePath();
    g.fillStyle = hgrad(g, CX - 166, CX + 166, [[0, hex(POT, -12)], [0.3, '#ffffff'], [0.7, hex(POT, -10)], [1, hex(POT, -48)]]); g.fill();
    g.strokeStyle = PO; g.lineWidth = 6; g.lineJoin = 'round'; g.stroke();
    shine(g, CX - 115, 800, CX - 100, 860, 12, 0.6);
    g.beginPath(); g.ellipse(CX, 918, 28, 20, 0, 0, TAU); fillPath(g, 898, 938, hex(POT, -2), hex(POT, -45), PO, 5);
    // 테 · 흙 · 이끼
    g.beginPath(); g.ellipse(CX, TY, 156, 36, 0, 0, TAU); fillPath(g, TY - 36, TY + 36, '#ffffff', hex(POT, -25), PO);
    g.beginPath(); g.ellipse(CX, TY + 2, 136, 26, 0, 0, TAU); g.fillStyle = vgrad(g, TY - 24, TY + 28, [[0, '#3a2e22'], [1, '#5a4836']]); g.fill();
    mossBed(g, CX, TY + 6, 130, 16, MS);
    // 줄기: 밑동 굵게 · S자로 휘어 왼쪽 위 · 오른쪽 · 왼쪽 가지
    g.beginPath(); g.ellipse(CX + 12, TY + 8, 70, 16, 0, 0, TAU); fillPath(g, TY - 8, TY + 24, hex(BR, 12), hex(BR, -20), OUTLINE(BR), 5);
    const tk = branch(g, [[CX + 15, TY + 10], [CX - 45, 680], [CX + 50, 590], [CX + 5, 500], [CX - 110, 420]], 96, 30, BR, OUTLINE(BR), 12);
    const p1 = tk[Math.round(tk.length * 0.66)], p2 = tk[Math.round(tk.length * 0.9)];
    branch(g, [p1, [CX + 90, 470], [CX + 190, 420], [CX + 250, 400]], 34, 12, BR, OUTLINE(BR), 10);
    branch(g, [p2, [CX - 170, 370], [CX - 250, 345]], 26, 10, BR, OUTLINE(BR), 10);
    branch(g, [p2, [CX - 70, 330], [CX - 20, 260]], 22, 9, BR, OUTLINE(BR), 10);
    // 꽃 덩어리: 둥근 구름 (짙은 속 + 테두리) → 위에 꽃송이 촘촘히
    const clouds = [[CX - 110, 330, 150], [CX - 270, 390, 100], [CX + 30, 280, 120], [CX + 190, 365, 110], [CX - 210, 255, 92], [CX + 110, 440, 78], [CX - 30, 420, 92], [CX + 260, 430, 62]];
    const OL = mix(P2, BR, 0.5);
    blob(g, clouds.map(([x, y, r]) => [x, y, r * 0.95]), hex(P, 4), P2, OL, 6);
    const fl = [];
    clouds.forEach(([x, y, r], ci) => {
      const k = Math.round(r * r / 420);
      for (let i = 0; i < k; i++) {
        const a = rnd(ci, i * 3 + 1) * TAU, d = Math.sqrt(rnd(ci, i * 3 + 2)) * r * 0.86, fy = y + Math.sin(a) * d * 0.95;
        fl.push([x + Math.cos(a) * d, fy, 30 + rnd(ci, i * 3 + 3) * 12, rnd(ci, i + 50) * TAU, (fy - y) / r]);
      }
    });
    fl.sort((a, b) => a[1] - b[1]);
    const FO = mix(P2, BR, 0.35);
    for (const [x, y, r, rot] of fl) {
      g.save(); g.strokeStyle = rgba(FO, 0.75); g.lineWidth = 3;
      for (let k = 0; k < 5; k++) { const a = k / 5 * TAU - Math.PI / 2 + rot; g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.5, r * 0.55, r * 0.48, a, 0, TAU); g.stroke(); }
      g.restore();
    }
    for (const [x, y, r, rot, v] of fl) (v > 0.35 ? blossom(g, x, y, r, P2, hex(P2, -22), rot) : blossom(g, x, y, r, P, P2, rot));
    // 덩어리 위 빛
    for (const [x, y, r] of clouds.slice(0, 5)) ellipse(g, x - r * 0.3, y - r * 0.55, r * 0.32, r * 0.12, 'rgba(255,255,255,0.35)', -0.2);
    // 가지 끝 꽃 몇 송이
    for (const [x, y] of [[CX + 250, 400], [CX - 250, 345], [CX + 215, 410]]) blossom(g, x, y, 22, P, P2, 0.4);
  },

  // ⑨ 밀싹 화분: 주황 받침 접시 · 흰 화분 (말린 테) · 촘촘하고 긴 연두 싹
  wheatgrass_pot: (g, S, item) => {
    const [L, L2, POT, SC] = item?.colors ?? ['#7ab84a', '#5a9a36', '#f2f0ec', '#d98a4a'];
    const PO = mix(OUTLINE(POT), '#6a7480', 0.5), SO = OUTLINE(SC), RIM = 575;
    // 받침 접시: 아래 띠 → 윗면 (안쪽 오목)
    g.beginPath(); g.moveTo(CX - 262, 885); g.bezierCurveTo(CX - 255, 925, CX - 200, 940, CX, 940); g.bezierCurveTo(CX + 200, 940, CX + 255, 925, CX + 262, 885); g.closePath();
    fillPath(g, 885, 940, hex(SC, -10), hex(SC, -40), SO);
    g.beginPath(); g.ellipse(CX, 885, 262, 50, 0, 0, TAU); fillPath(g, 835, 935, hex(SC, 25), SC, SO);
    g.beginPath(); g.ellipse(CX, 888, 232, 38, 0, 0, TAU); g.fillStyle = vgrad(g, 850, 926, [[0, hex(SC, -38)], [1, hex(SC, -8)]]); g.fill();
    // 화분 몸통 (아래로 좁아짐)
    g.beginPath(); g.moveTo(CX - 206, RIM + 30); g.bezierCurveTo(CX - 196, 720, CX - 172, 840, CX - 160, 888);
    g.quadraticCurveTo(CX, 912, CX + 160, 888); g.bezierCurveTo(CX + 172, 840, CX + 196, 720, CX + 206, RIM + 30); g.closePath();
    g.fillStyle = hgrad(g, CX - 206, CX + 206, [[0, hex(POT, -14)], [0.28, '#ffffff'], [0.65, hex(POT, -10)], [1, hex(POT, -50)]]); g.fill();
    g.strokeStyle = PO; g.lineWidth = 6; g.lineJoin = 'round'; g.stroke();
    shine(g, CX - 150, 660, CX - 128, 820, 14, 0.55);
    // 테 뒤 반 · 흙
    g.beginPath(); g.ellipse(CX, RIM, 222, 50, 0, 0, TAU); fillPath(g, RIM - 50, RIM + 50, '#ffffff', hex(POT, -20), PO);
    g.beginPath(); g.ellipse(CX, RIM + 2, 186, 34, 0, 0, TAU); g.fillStyle = vgrad(g, RIM - 32, RIM + 36, [[0, '#2e241a'], [1, '#4a3a2c']]); g.fill();
    // 싹: 뒤 → 앞 · 가늘고 긴 뾰족 잎 (가장자리는 바깥으로 기울어짐)
    const bl = [];
    for (let i = 0; i < 80; i++) {
      const a = rnd(i, 1) * TAU, d = Math.sqrt(rnd(i, 2)), bx = CX + Math.cos(a) * d * 178, byy = RIM + 4 + Math.sin(a) * d * 30;
      const lean = (bx - CX) / 178, h = 380 + rnd(i, 3) * 110 - Math.abs(lean) * 70 + (byy - RIM) * 0.6;
      bl.push([bx, byy, bx + lean * (60 + rnd(i, 4) * 60) + (rnd(i, 5) - 0.5) * 50, byy - h, (rnd(i, 6) - 0.5) * 40, 16 + rnd(i, 7) * 7, i % 3 === 0]);
    }
    bl.sort((a, b) => a[1] - b[1]);
    for (const [x0, y0, x1, y1, bend, w, dark] of bl) {
      const mx = (x0 + x1) / 2 + bend, my = (y0 + y1) / 2, c = dark ? L2 : L;
      g.beginPath(); g.moveTo(x0 - w / 2, y0); g.quadraticCurveTo(mx - w * 0.45, my, x1, y1); g.quadraticCurveTo(mx + w * 0.45, my, x0 + w / 2, y0); g.closePath();
      g.fillStyle = vgrad(g, y1, y0, [[0, hex(c, 40)], [0.45, hex(c, 12)], [1, hex(c, -22)]]); g.fill();
      g.strokeStyle = mix(OUTLINE(L2), L2, 0.35); g.lineWidth = 3; g.lineJoin = 'round'; g.stroke();
      g.strokeStyle = rgba(hex(c, 45), 0.6); g.lineWidth = 2; g.beginPath(); g.moveTo(x0 - 1, y0 - 20); g.quadraticCurveTo(mx - 2, my, x1, y1 + 30); g.stroke();
    }
    // 앞 말린 테 (두꺼운 띠)
    g.beginPath(); g.ellipse(CX, RIM, 222, 50, 0, 0, Math.PI); g.ellipse(CX, RIM + 34, 216, 50, 0, Math.PI, 0, true); g.closePath();
    fillPath(g, RIM + 10, RIM + 84, '#ffffff', hex(POT, -26), PO);
    g.beginPath(); g.ellipse(CX, RIM + 12, 214, 46, 0, 0.25, Math.PI - 0.25); g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 6; g.stroke();
    g.beginPath(); g.ellipse(CX, RIM + 40, 208, 46, 0, 0.15, Math.PI - 0.15); g.strokeStyle = rgba(hex(POT, -40), 0.55); g.lineWidth = 4; g.stroke();
  },
};
