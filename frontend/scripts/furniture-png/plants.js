// 논현 가구 [식물·장식] 7종 그림: 백합 스탠드 · 벚꽃 화병 · 버섯 그루터기 · 마크라메 화분 · 라탄 바구니 · 유리 테라리움 · 행잉 테라리움
//  유리는 반투명 칠 (알파 0.22~0.3) + 흰 빛줄 · 속 물건을 먼저 그리고 앞 유리 · 앞 틀을 위에
import { TAU, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse } from './kit.js';

const CX = 512;

// 점 목록을 부드러운 곡선 경로로 (중점 2차 곡선)
function curvePath(g, pts) {
  g.beginPath(); g.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  g.lineTo(...pts[pts.length - 1]);
}
// 테두리 있는 굵은 줄 (다리 · 끈 · 손잡이)
function rope(g, pts, w, c, o = OUTLINE(c), ow = 6) {
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  curvePath(g, pts); g.strokeStyle = o; g.lineWidth = w + ow * 2; g.stroke();
  curvePath(g, pts); g.strokeStyle = c; g.lineWidth = w; g.stroke();
  g.restore();
}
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
// 끝으로 갈수록 가늘어지는 가지 (테두리 먼저 · 색 나중)
function branch(g, pts, w0, w1, c, o = OUTLINE(c)) {
  const s = sample(pts);
  g.save(); g.lineCap = 'round';
  for (const [col, add] of [[o, 10], [c, 0], [hex(c, 28), -1]]) {
    for (let i = 0; i < s.length - 1; i++) {
      const t = i / (s.length - 1), w = w0 + (w1 - w0) * t;
      g.strokeStyle = col; g.lineWidth = add < 0 ? w * 0.3 : w + add;
      g.beginPath();
      if (add < 0) { g.moveTo(s[i][0] - w * 0.2, s[i][1]); g.lineTo(s[i + 1][0] - w * 0.2, s[i + 1][1]); } else { g.moveTo(...s[i]); g.lineTo(...s[i + 1]); }
      g.stroke();
    }
  }
  g.restore();
  return s;
}
// 뾰족 잎 (+x 쪽으로 len · ang 만큼 돌림) · 잎맥
function leaf(g, x, y, ang, len, wid, c, c2, lw = 5) {
  g.save(); g.translate(x, y); g.rotate(ang);
  g.beginPath(); g.moveTo(0, 0);
  g.bezierCurveTo(len * 0.3, -wid, len * 0.72, -wid * 0.85, len, 0);
  g.bezierCurveTo(len * 0.72, wid * 0.85, len * 0.3, wid, 0, 0); g.closePath();
  g.fillStyle = vgrad(g, -wid, wid, [[0, hex(c, 22)], [0.5, c], [1, c2]]); g.fill();
  g.lineJoin = 'round'; g.strokeStyle = OUTLINE(c2); g.lineWidth = lw; g.stroke();
  g.strokeStyle = rgba(hex(c2, -20), 0.55); g.lineWidth = 2.5; g.beginPath(); g.moveTo(len * 0.08, 0); g.quadraticCurveTo(len * 0.5, -wid * 0.12, len * 0.85, 0); g.stroke();
  g.restore();
}
// 둥근 잎 (유칼립투스 · 덩굴)
function roundLeaf(g, x, y, r, ang, c, c2) {
  g.save(); g.translate(x, y); g.rotate(ang);
  g.beginPath(); g.ellipse(0, 0, r, r * 0.72, 0, 0, TAU);
  g.fillStyle = vgrad(g, -r, r, [[0, hex(c, 25)], [1, c2]]); g.fill();
  g.strokeStyle = OUTLINE(c2); g.lineWidth = 4; g.stroke();
  g.strokeStyle = rgba(hex(c2, -20), 0.5); g.lineWidth = 2; g.beginPath(); g.moveTo(-r * 0.7, 0); g.lineTo(r * 0.7, 0); g.stroke();
  g.restore();
}
// 둥근 면 칠: 지금 경로 · 위→아래 그라데이션 · 테두리
function fillPath(g, y0, y1, light, shade, o, w = 6) {
  g.fillStyle = vgrad(g, y0, y1, [[0, light], [1, shade]]); g.fill();
  if (o) { g.lineJoin = 'round'; g.strokeStyle = o; g.lineWidth = w; g.stroke(); }
}

// ---------- 살짝 위에서 본 3D 투영 (테라리움) ----------
const VIEW = [0, 0.34, 0.94];
const proj = (cx, by, K, y0 = 0) => ([x, y, z]) => [cx + x * K, by - (y - y0) * K * 0.94 + z * K * 0.34];
// 다각형 면 목록 → { pts, vis(보이는 면), n } · 바깥 방향은 중심 c 에서 판단
function facesOf(list, c) {
  return list.map((pts) => {
    const [a, b, d] = pts, u = [0, 1, 2].map((i) => b[i] - a[i]), v = [0, 1, 2].map((i) => d[i] - a[i]);
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const m = [0, 1, 2].map((i) => pts.reduce((s, p) => s + p[i], 0) / pts.length - c[i]);
    if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0) n = n.map((x) => -x);
    return { pts, n, vis: n[0] * VIEW[0] + n[1] * VIEW[1] + n[2] * VIEW[2] > 0 };
  });
}
// 유리 면 (반투명) · 빛줄
function glassFace(g, P, f, color, a) {
  poly(g, f.pts.map(P)); g.fillStyle = rgba(color, a); g.fill();
}
// 철틀 막대: 앞 = 굵고 빛 한 줄 · 뒤 = 가늘고 유리 너머로 흐림
function frameBar(g, P, a, b, c, front, w = 10) {
  const A = P(a), B = P(b);
  g.save(); g.lineCap = 'round';
  g.strokeStyle = front ? c : mix(c, '#c8d6d6', 0.35); g.lineWidth = front ? w : w * 0.65;
  g.beginPath(); g.moveTo(...A); g.lineTo(...B); g.stroke();
  if (front) { g.strokeStyle = rgba(hex(c, 70), 0.8); g.lineWidth = w * 0.25; g.beginPath(); g.moveTo(A[0] - w * 0.2, A[1] - w * 0.2); g.lineTo(B[0] - w * 0.2, B[1] - w * 0.2); g.stroke(); }
  g.restore();
}
// 다육 로제트 (둥근 잎 두 겹 · 납작하게)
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
// 돌 (납작 타원 · 빛)
function stone(g, x, y, r, c) {
  g.beginPath(); g.ellipse(x, y, r, r * 0.62, 0, 0, TAU);
  fillPath(g, y - r, y + r * 0.6, hex(c, 35), hex(c, -25), OUTLINE(c), 4);
  ellipse(g, x - r * 0.3, y - r * 0.22, r * 0.35, r * 0.15, 'rgba(255,255,255,0.45)');
}

// ---------- 백합 꽃: 여섯 꽃잎 (살짝 눕힘) · 꽃술 ----------
function lily(g, x, y, R, rot, F, F2, ST, tilt = 0.8) {
  g.save(); g.translate(x, y); g.scale(1, tilt); g.rotate(rot);
  const petal = (a, c, c2) => {
    g.save(); g.rotate(a);
    g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(R * 0.34, R * 0.18, R * 0.3, R * 0.75, 0, R);
    g.bezierCurveTo(-R * 0.3, R * 0.75, -R * 0.34, R * 0.18, 0, 0); g.closePath();
    const gr = g.createLinearGradient(0, 0, 0, R); gr.addColorStop(0, mix(c2, '#b9cf8a', 0.35)); gr.addColorStop(0.35, c2); gr.addColorStop(0.7, c); gr.addColorStop(1, c);
    g.fillStyle = gr; g.fill(); g.strokeStyle = mix(OUTLINE(c2), c2, 0.25); g.lineWidth = 4.5; g.lineJoin = 'round'; g.stroke();
    g.strokeStyle = rgba(c2, 0.9); g.lineWidth = 2.5; g.beginPath(); g.moveTo(0, R * 0.15); g.lineTo(0, R * 0.8); g.stroke();
    g.restore();
  };
  for (let k = 0; k < 3; k++) petal(k * TAU / 3 + TAU / 6, hex(F2, 10), hex(F2, -12));
  for (let k = 0; k < 3; k++) petal(k * TAU / 3, F, F2);
  ellipse(g, 0, 0, R * 0.16, R * 0.16, mix(F2, '#9fbf6a', 0.4));
  // 꽃술
  g.lineCap = 'round';
  for (let k = 0; k < 6; k++) {
    const a = k * TAU / 6 + 0.5, ex = Math.cos(a) * R * 0.42, ey = Math.sin(a) * R * 0.42;
    g.strokeStyle = mix(F2, '#9fbf6a', 0.5); g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(ex, ey); g.stroke();
    g.beginPath(); g.ellipse(ex, ey, 7, 4.5, a, 0, TAU); g.fillStyle = ST; g.fill(); g.strokeStyle = OUTLINE(ST); g.lineWidth = 2; g.stroke();
  }
  g.restore();
}

// ---------- 벚꽃 한 송이 (꽃잎 다섯) ----------
function blossomOutline(g, x, y, r, o) {
  g.fillStyle = o;
  for (let k = 0; k < 5; k++) { const a = k / 5 * TAU - Math.PI / 2; ellipse(g, x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.5, r * 0.55 + 3.5, r * 0.5 + 3.5, o); }
}
function blossom(g, x, y, r, c, c2, rot) {
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * TAU - Math.PI / 2 + rot, px = x + Math.cos(a) * r * 0.55, py = y + Math.sin(a) * r * 0.5;
    g.beginPath(); g.ellipse(px, py, r * 0.55, r * 0.5, a, 0, TAU);
    const gr = g.createRadialGradient(x, y, 0, x, y, r * 1.1); gr.addColorStop(0, c2); gr.addColorStop(0.55, c); gr.addColorStop(1, hex(c, 8));
    g.fillStyle = gr; g.fill();
  }
  ellipse(g, x, y, r * 0.2, r * 0.2, mix(c2, '#a0405a', 0.45));
  for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + rot; ellipse(g, x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.3, 2.2, 2.2, '#c98a3a'); }
}

// ---------- 버섯 (옆으로 난 갈색 갓) ----------
function mushroom(g, x, y, s, side, CAP, STEM) {
  const cx = x + side * s * 0.75, cy = y - s * 0.2;
  // 줄기
  g.beginPath();
  if (side) rrect(g, Math.min(x, cx), y - s * 0.17, Math.abs(cx - x), s * 0.34, s * 0.15);
  else rrect(g, x - s * 0.2, cy, s * 0.4, s * 0.55, s * 0.15);
  fillPath(g, y - s * 0.2, y + s * 0.3, STEM, hex(STEM, -35), OUTLINE(STEM), 4);
  // 갓 밑면 · 갓
  g.beginPath(); g.ellipse(cx, cy + s * 0.05, s * 0.92, s * 0.24, 0, 0, TAU);
  fillPath(g, cy - s * 0.2, cy + s * 0.3, hex(STEM, -15), hex(STEM, -55), OUTLINE(CAP), 4.5);
  g.beginPath(); g.moveTo(cx - s, cy);
  g.bezierCurveTo(cx - s * 0.95, cy - s * 0.95, cx + s * 0.95, cy - s * 0.95, cx + s, cy);
  g.quadraticCurveTo(cx, cy + s * 0.2, cx - s, cy); g.closePath();
  fillPath(g, cy - s * 0.75, cy + s * 0.1, hex(CAP, 32), hex(CAP, -28), OUTLINE(CAP), 5);
  ellipse(g, cx - s * 0.35, cy - s * 0.48, s * 0.28, s * 0.12, 'rgba(255,255,255,0.38)', -0.35);
  for (let i = 0; i < 4; i++) ellipse(g, cx + (rnd(x + i) - 0.5) * s * 1.1, cy - s * (0.2 + rnd(y + i) * 0.4), s * 0.06, s * 0.04, rgba(hex(CAP, -45), 0.5));
}

// 라탄 바구니 그림 (㉒ 라탄 바구니 · 3차 담요 라탄 바구니 같이 씀): 감아 올린 줄 타원 바구니 · 양옆 고리 손잡이
//  RT 줄 색 · RT2 짙은 줄 · inside() = 바구니 안 (뒤 테 다음 · 몸통 앞) · front() = 앞 테 너머로 늘어진 것 (손잡이 전)
//  테 가운데 (512, 600) · 가로 반지름 330 · 바닥 y 862
export function drawRattanBasket(g, RT, RT2, inside, front) {
  const RO = OUTLINE(RT), RY = 600, RX = 330, BRX = 268, BRY = 862;
  // 안쪽 (어두운 바닥) · 뒤 테
  g.beginPath(); g.ellipse(CX, RY, RX - 12, 88, 0, 0, TAU); g.fillStyle = vgrad(g, RY - 90, RY + 90, [[0, hex(RT2, -10)], [1, hex(RT2, -40)]]); g.fill();
  const rim = (a0, a1) => {
    for (const [c, w] of [[RO, 46], [RT, 34], [rgba(hex(RT, 45), 0.7), 8]]) { g.beginPath(); g.ellipse(CX, RY - (w === 8 ? 8 : 0), RX, 92, 0, a0, a1); g.strokeStyle = c; g.lineWidth = w; g.stroke(); }
  };
  rim(Math.PI, TAU);
  inside?.();
  // 몸통: 감은 줄 층 (테 아래 → 바닥)
  const body = () => {
    g.beginPath(); g.moveTo(CX - RX, RY);
    g.bezierCurveTo(CX - RX + 5, 720, CX - BRX - 20, 820, CX - BRX, BRY);
    g.ellipse(CX, BRY, BRX, 78, 0, Math.PI, 0, true);
    g.bezierCurveTo(CX + BRX + 20, 820, CX + RX - 5, 720, CX + RX, RY);
    g.ellipse(CX, RY, RX, 92, 0, 0, Math.PI); g.closePath();
  };
  body(); g.fillStyle = RT2; g.fill();
  g.save(); body(); g.clip();
  for (let i = 0; i < 7; i++) {
    const t = (i + 0.6) / 7, cy = RY + 30 + t * (BRY - RY - 20), rx = RX - (RX - BRX) * t, ry = 92 - 14 * t;
    for (const [c, w, dy] of [[hex(RT2, -15), 44, 4], [RT, 34, 0], [rgba(hex(RT, 40), 0.6), 7, -9]]) { g.beginPath(); g.ellipse(CX, cy + dy, rx + 20, ry, 0, 0.05, Math.PI - 0.05); g.strokeStyle = c; g.lineWidth = w; g.stroke(); }
    g.strokeStyle = rgba(RT2, 0.55); g.lineWidth = 3;
    for (let a = 0.12; a < Math.PI - 0.1; a += 0.13) {
      const x = CX + Math.cos(a) * (rx + 20), y = cy + Math.sin(a) * ry;
      g.beginPath(); g.moveTo(x - 6, y - 12); g.lineTo(x + 6, y + 12); g.stroke();
    }
  }
  g.fillStyle = hgrad(g, CX - RX, CX + RX, [[0, 'rgba(255,255,255,0.08)'], [0.6, 'rgba(0,0,0,0)'], [1, 'rgba(40,20,0,0.28)']]); g.fillRect(0, 0, 1024, 1024);
  g.restore();
  body(); g.strokeStyle = RO; g.lineWidth = 6; g.lineJoin = 'round'; g.stroke();
  rim(0, Math.PI);
  front?.();
  // 양옆 고리 손잡이 (꼰 줄)
  for (const s of [-1, 1]) {
    const pts = [[CX + s * 300, RY + 48], [CX + s * 365, 520], [CX + s * 330, 440], [CX + s * 260, 470], [CX + s * 262, RY - 60]];
    rope(g, pts, 26, RT, RO, 6);
    const sp = sample(pts, 10);
    g.strokeStyle = RT2; g.lineWidth = 4; g.lineCap = 'round';
    for (let k = 2; k < sp.length - 2; k += 3) { const [x, y] = sp[k], [nx, ny] = sp[k + 1], a = Math.atan2(ny - y, nx - x) + 0.9; g.beginPath(); g.moveTo(x - Math.cos(a) * 11, y - Math.sin(a) * 11); g.lineTo(x + Math.cos(a) * 11, y + Math.sin(a) * 11); g.stroke(); }
  }
}

export const PLANT_PAINTERS = {
  // ⑤ 백합 플라워 스탠드: 흰 세발 받침 + 둥근 꽃다발 (백합 · 긴 잎)
  lily_flower_stand: (g) => {
    const [F, F2, ST, L, L2, SD] = ['#fafaf2', '#dde3cf', '#e8c04a', '#5e8c4a', '#3f6b33', '#ede6d8'];
    const SO = mix(OUTLINE(SD), SD, 0.15);
    // 받침: 뒤 다리 → 앞 두 다리 → 고리 → 감싼 띠
    rope(g, [[CX, 640], [CX, 905]], 22, hex(SD, -18), SO);
    ellipse(g, CX, 908, 22, 10, hex(SD, -25));
    for (const s of [-1, 1]) {
      rope(g, [[CX + s * 16, 640], [CX + s * 60, 790], [CX + s * 138, 924]], 24, SD, SO);
      g.beginPath(); g.ellipse(CX + s * 140, 926, 28, 12, 0, 0, TAU); fillPath(g, 914, 938, SD, hex(SD, -30), SO, 5);
    }
    g.beginPath(); g.ellipse(CX, 790, 66, 16, 0, 0, Math.PI); g.strokeStyle = SO; g.lineWidth = 22; g.stroke(); g.strokeStyle = SD; g.lineWidth = 10; g.stroke();
    // 줄기 묶음 · 감싼 띠
    g.beginPath(); rrect(g, CX - 26, 560, 52, 70, 14); fillPath(g, 560, 630, L, L2, OUTLINE(L2), 5);
    g.beginPath(); poly(g, [[CX - 48, 600], [CX + 48, 600], [CX + 38, 690], [CX - 38, 690]]); fillPath(g, 600, 690, '#ffffff', hex(SD, -20), SO, 6);
    g.beginPath(); rrect(g, CX - 46, 618, 92, 18, 8); fillPath(g, 618, 636, F2, hex(F2, -25), SO, 4);
    shine(g, CX - 26, 650, CX - 22, 680, 6, 0.6);
    // 꽃다발: 뒤 잎 (부채꼴) → 초록 덩어리 → 백합 → 앞 잎 · 봉오리
    const O = [CX, 470];
    for (let i = 0; i < 15; i++) {
      const a = -Math.PI - 0.32 + i * (Math.PI + 0.64) / 14, len = 210 + rnd(i, 1) * 110;
      leaf(g, O[0] + Math.cos(a) * 70, O[1] + Math.sin(a) * 60, a + (rnd(i, 2) - 0.5) * 0.2, len, 30, i % 2 ? L : hex(L2, 10), L2);
    }
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i - 2) * 0.22;
      leaf(g, CX + (i - 2) * 30, 330, a, 230 + rnd(i, 3) * 40, 22, i % 2 ? L : hex(L2, 15), L2);
    }
    g.beginPath(); g.ellipse(CX, 430, 250, 175, 0, 0, TAU);
    const gm = g.createRadialGradient(CX - 40, 380, 30, CX, 430, 260); gm.addColorStop(0, L); gm.addColorStop(1, hex(L2, -15));
    g.fillStyle = gm; g.fill(); g.strokeStyle = OUTLINE(L2); g.lineWidth = 6; g.stroke();
    // 덩어리 위 잔잎
    for (let i = 0; i < 10; i++) {
      const a = rnd(i, 4) * TAU, r = 120 + rnd(i, 5) * 90;
      leaf(g, CX + Math.cos(a) * r * 0.8, 430 + Math.sin(a) * r * 0.6, a, 90, 20, L, L2, 4);
    }
    const flowers = [
      [430, 270, 70, 0.2], [560, 250, 74, 1.1], [660, 300, 66, 0.6], [350, 350, 70, 1.4], [480, 345, 80, 0.3], [610, 380, 78, 0.9],
      [720, 400, 64, 0.1], [300, 450, 66, 0.7], [410, 440, 78, 1.2], [540, 470, 84, 0.5], [670, 485, 70, 1.5], [380, 530, 66, 0.2], [600, 560, 68, 1.0],
    ];
    for (const [x, y, r, rot] of flowers) lily(g, x, y, r * 1.3, rot, F, F2, ST);
    // 봉오리
    for (const [x, y, a] of [[265, 330, -2.4], [760, 330, -0.7], [540, 175, -1.5], [250, 520, 2.8], [785, 520, 0.3]]) {
      leaf(g, x, y, a + Math.PI, 30, 12, L, L2, 4);
      leaf(g, x, y, a, 75, 20, F, F2, 4);
    }
    // 앞 아래 잎
    for (const [x, y, a, len] of [[CX - 30, 585, 2.35, 170], [CX + 30, 585, 0.8, 170], [CX - 10, 600, 2.0, 120], [CX + 10, 600, 1.15, 120]]) leaf(g, x, y, a, len, 28, L, L2);
  },

  // ⑬ 벚꽃 가지 화병: 검은 항아리 + 갈래 가지 · 분홍 꽃송이
  cherry_blossom_vase: (g) => {
    const [P, P2, BR, VS] = ['#f4d6e0', '#e8b4c8', '#5a4636', '#3a3a40'];
    // 화병 입구 (안쪽 어둠)
    g.beginPath(); g.ellipse(CX, 712, 56, 15, 0, 0, TAU); g.fillStyle = '#18181c'; g.fill(); g.strokeStyle = OUTLINE(VS); g.lineWidth = 6; g.stroke();
    const mains = [
      [[505, 735], [495, 580], [445, 430], [385, 290], [345, 160]],
      [[512, 735], [522, 540], [545, 350], [538, 200], [520, 75]],
      [[518, 735], [565, 590], [640, 450], [710, 330], [745, 235]],
      [[506, 735], [470, 630], [380, 560], [282, 505]],
    ];
    const twigs = [[[445, 430], [478, 330], [478, 240]], [[640, 450], [655, 350], [620, 270]], [[545, 350], [615, 270], [660, 175]], [[385, 290], [320, 230], [270, 215]], [[495, 580], [430, 520]]];
    const pts = [];
    mains.forEach((b) => pts.push(...branch(g, b, 26, 9, BR).filter((_, i, a) => i > a.length * 0.3)));
    twigs.forEach((b) => pts.push(...branch(g, b, 13, 6, BR).filter((_, i) => i > 2)));
    // 꽃: 가지를 따라 송이 (테두리 먼저 한 번에 → 꽃 칠)
    const fl = [];
    pts.forEach((p, i) => {
      if (i % 3) return;
      const n = 1 + Math.floor(rnd(i, 1) * 2);
      for (let k = 0; k < n; k++) fl.push([p[0] + (rnd(i, k + 2) - 0.5) * 80, p[1] + (rnd(i, k + 5) - 0.5) * 60, 17 + rnd(i, k + 8) * 9, rnd(i, k + 11) * TAU, (i + k) % 3 === 0]);
    });
    const OL = mix(P2, BR, 0.55);
    fl.forEach(([x, y, r]) => blossomOutline(g, x, y, r, OL));
    fl.forEach(([x, y, r, rot, dark]) => (dark ? blossom(g, x, y, r, P2, hex(P2, -18), rot) : blossom(g, x, y, r, P, P2, rot)));
    // 봉오리 몇 개
    for (let i = 0; i < 14; i++) { const p = pts[Math.floor(rnd(i, 20) * pts.length)]; const x = p[0] + (rnd(i, 21) - 0.5) * 70, y = p[1] + (rnd(i, 22) - 0.5) * 50; g.beginPath(); g.arc(x, y, 8, 0, TAU); g.fillStyle = P2; g.fill(); g.strokeStyle = OL; g.lineWidth = 3; g.stroke(); }
    // 화병 몸통: 입술 → 목 → 어깨 → 배 → 바닥
    const prof = [[56, 712], [42, 748], [86, 796], [104, 862], [74, 932]];
    g.beginPath(); g.moveTo(CX - prof[0][0], prof[0][1]);
    g.bezierCurveTo(CX - 46, 728, CX - 40, 738, CX - 42, 748);
    g.bezierCurveTo(CX - 50, 770, CX - 80, 776, CX - 86, 796);
    g.bezierCurveTo(CX - 108, 830, CX - 108, 880, CX - 74, 932);
    g.quadraticCurveTo(CX, 950, CX + 74, 932);
    g.bezierCurveTo(CX + 108, 880, CX + 108, 830, CX + 86, 796);
    g.bezierCurveTo(CX + 80, 776, CX + 50, 770, CX + 42, 748);
    g.bezierCurveTo(CX + 40, 738, CX + 46, 728, CX + 56, 712);
    g.ellipse(CX, 712, 56, 15, 0, 0, Math.PI);
    g.closePath();
    g.fillStyle = hgrad(g, CX - 104, CX + 104, [[0, hex(VS, 10)], [0.3, hex(VS, 38)], [0.6, VS], [1, hex(VS, -22)]]); g.fill();
    g.strokeStyle = OUTLINE(VS); g.lineWidth = 6; g.lineJoin = 'round'; g.stroke();
    g.beginPath(); g.ellipse(CX, 712, 56, 15, 0, 0, Math.PI); g.strokeStyle = hex(VS, 45); g.lineWidth = 4; g.stroke();
    shine(g, CX - 62, 815, CX - 70, 880, 10, 0.4);
    shine(g, CX - 30, 760, CX - 26, 772, 6, 0.3);
  },

  // ⑰ 버섯 그루터기: 짙은 껍질 원통 · 위 나이테 · 옆 갈색 버섯
  mushroom_stump: (g) => {
    const [TOP, RING, BARK, CAP, STEM] = ['#e9d9a6', '#cdb57a', '#4a3a2c', '#9a7458', '#eadfc8'];
    const TY = 365, BY = 835;
    // 몸통 경로
    const body = () => {
      g.beginPath(); g.moveTo(CX - 300, TY);
      g.bezierCurveTo(CX - 290, 500, CX - 300, 720, CX - 322, BY);
      g.ellipse(CX, BY, 322, 105, 0, Math.PI, 0, true);
      g.bezierCurveTo(CX + 300, 720, CX + 292, 500, CX + 300, TY);
      g.ellipse(CX, TY, 300, 105, 0, 0, Math.PI); g.closePath();
    };
    body(); g.fillStyle = hgrad(g, CX - 320, CX + 320, [[0, hex(BARK, 22)], [0.3, hex(BARK, 12)], [0.65, BARK], [1, hex(BARK, -25)]]); g.fill();
    // 껍질 결: 원통을 따라 세로 골 (가장자리로 갈수록 촘촘)
    g.save(); body(); g.clip(); g.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const th = -Math.PI / 2 + (i + 0.5) / 26 * Math.PI, x = CX + Math.sin(th) * 305;
      const pts = []; for (let y = TY + 60; y <= 960; y += 40) pts.push([x + Math.sin(y * 0.03 + i * 1.7) * 7 * Math.cos(th), y + Math.cos(th) * 100]);
      curvePath(g, pts); g.strokeStyle = rgba(hex(BARK, -30), 0.9); g.lineWidth = 9 * Math.cos(th) + 2; g.stroke();
      if (i % 2) { g.save(); g.translate(5, 0); curvePath(g, pts); g.strokeStyle = rgba(hex(BARK, 35), 0.55); g.lineWidth = 3; g.stroke(); g.restore(); }
    }
    for (let i = 0; i < 20; i++) ellipse(g, CX - 260 + rnd(i, 1) * 520, 470 + rnd(i, 2) * 420, 10 + rnd(i, 3) * 10, 4, rgba(hex(BARK, 40), 0.35));
    g.restore();
    body(); g.strokeStyle = OUTLINE(BARK); g.lineWidth = 7; g.lineJoin = 'round'; g.stroke();
    // 윗면: 껍질 테 → 밝은 나무 → 나이테 · 틈
    g.beginPath(); g.ellipse(CX, TY, 300, 105, 0, 0, TAU); g.fillStyle = hex(BARK, 15); g.fill(); g.strokeStyle = OUTLINE(BARK); g.lineWidth = 7; g.stroke();
    g.beginPath(); g.ellipse(CX, TY + 2, 278, 90, 0, 0, TAU);
    const tg = g.createRadialGradient(CX - 40, TY - 20, 20, CX, TY, 290); tg.addColorStop(0, hex(TOP, 18)); tg.addColorStop(1, hex(TOP, -12));
    g.fillStyle = tg; g.fill(); g.strokeStyle = hex(RING, -30); g.lineWidth = 4; g.stroke();
    for (const [rx, k] of [[232, 0], [180, 1], [128, 2], [78, 3], [32, 4]]) {
      g.beginPath();
      for (let j = 0; j <= 64; j++) { const a = j / 64 * TAU, w = 1 + 0.025 * Math.sin(a * 5 + k * 2); g.lineTo(CX + 12 + Math.cos(a) * rx * w, TY + 4 + Math.sin(a) * rx * 0.32 * w); }
      g.strokeStyle = RING; g.lineWidth = 7; g.stroke();
    }
    g.strokeStyle = hex(RING, -40); g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(CX - 10, TY + 10); g.lineTo(CX - 80, TY + 48); g.lineTo(CX - 120, TY + 80); g.stroke();
    // 버섯: 왼옆 · 앞 · 오른옆 · 윗가장자리
    for (const [x, y, s, side] of [[CX - 296, 470, 62, -1], [CX - 300, 580, 48, -1], [CX - 312, 720, 40, -1], [CX + 300, 520, 52, 1], [CX + 306, 690, 42, 1],
      [CX - 110, 600, 46, 0], [CX + 60, 640, 62, 0], [CX - 40, 760, 50, 0], [CX + 160, 790, 44, 0], [CX + 190, 560, 38, 0]]) mushroom(g, x, y, s * 1.3, side, CAP, STEM);
    mushroom(g, CX - 262, TY - 18, 66, 0, CAP, STEM);
    mushroom(g, CX + 252, TY - 30, 78, 0, CAP, STEM);
  },

  // ⑱ 행잉 마크라메 화분: 천장 고리 · 매듭 끈 넷 · 둥근 화분 · 위로 솟고 늘어진 잎 · 아래 술
  hanging_macrame_planter: (g) => {
    const [CORD, POT, L, L2, HOOK] = ['#e8dcc0', '#d9b26a', '#6fa84a', '#4c8536', '#3a3a3e'];
    const CO = mix(OUTLINE(CORD), CORD, 0.1), RY = 618;
    // 천장 받침 · 고리
    g.beginPath(); rrect(g, CX - 40, 58, 80, 20, 6); fillPath(g, 58, 78, hex(HOOK, 40), HOOK, OUTLINE(HOOK), 5);
    g.beginPath(); g.arc(CX, 106, 24, 0, TAU); g.strokeStyle = OUTLINE(HOOK); g.lineWidth = 18; g.stroke(); g.strokeStyle = hex(HOOK, 25); g.lineWidth = 9; g.stroke();
    // 끈 (뒤 둘 → 앞 둘) · 중간 매듭
    const cords = [[-170, RY, 410], [170, RY, 410], [-70, RY + 40, 430], [70, RY + 40, 430]];
    for (const [dx, y1, ky] of cords.slice(0, 2)) rope(g, [[CX + dx * 0.08, 200], [CX + dx * 0.45, ky], [CX + dx, y1]], 9, hex(CORD, -18), CO, 4);
    // 위로 솟은 잎 (대나무 잎): 화분 뒤에서 위로
    const stems = [[-60, 330, -0.25], [-20, 270, -0.08], [30, 300, 0.1], [75, 345, 0.3], [-110, 400, -0.5], [120, 410, 0.55]];
    stems.forEach(([dx, top, lean], i) => {
      const x0 = CX + dx * 0.6, x1 = CX + dx + lean * 80;
      rope(g, [[x0, RY], [x0 + (x1 - x0) * 0.4, (RY + top) / 2], [x1, top]], 5, L2, OUTLINE(L2), 3);
      for (let k = 0; k < 4; k++) {
        const t = 0.3 + k * 0.2, x = x0 + (x1 - x0) * t * t, y = RY + (top - RY) * t, sd = k % 2 ? 1 : -1;
        leaf(g, x, y, -Math.PI / 2 + sd * (0.9 + rnd(i, k) * 0.3) + lean * 0.3, 85 + rnd(i, k + 3) * 20, 15, (i + k) % 2 ? L : hex(L2, 12), L2, 4);
      }
      leaf(g, x1, top + 8, -Math.PI / 2 + lean * 0.6, 70, 14, L, L2, 4);
    });
    for (const [dx, y1, ky] of cords.slice(2)) rope(g, [[CX + dx * 0.15, 200], [CX + dx * 0.9, ky], [CX + dx, y1]], 9, CORD, CO, 4);
    // 위 감은 매듭
    g.beginPath(); rrect(g, CX - 20, 128, 40, 30, 10); fillPath(g, 128, 158, CORD, hex(CORD, -30), CO, 5);
    g.beginPath(); rrect(g, CX - 26, 156, 52, 56, 14); fillPath(g, 156, 212, CORD, hex(CORD, -35), CO, 5);
    for (let y = 168; y < 206; y += 11) { g.strokeStyle = rgba(hex(CORD, -55), 0.6); g.lineWidth = 3; g.beginPath(); g.moveTo(CX - 22, y); g.lineTo(CX + 22, y + 4); g.stroke(); }
    for (const [dx, , ky] of cords) { const x = CX + dx * (Math.abs(dx) > 100 ? 0.45 : 0.9); g.beginPath(); g.arc(x, ky, 13, 0, TAU); fillPath(g, ky - 13, ky + 13, CORD, hex(CORD, -35), CO, 4); }
    // 화분: 사발 몸통 → 테 → 이끼 흙
    g.beginPath(); g.moveTo(CX - 185, RY);
    g.bezierCurveTo(CX - 185, 720, CX - 110, 790, CX, 792); g.bezierCurveTo(CX + 110, 790, CX + 185, 720, CX + 185, RY); g.closePath();
    g.fillStyle = hgrad(g, CX - 185, CX + 185, [[0, hex(POT, 20)], [0.35, hex(POT, 30)], [0.7, POT], [1, hex(POT, -35)]]); g.fill();
    g.strokeStyle = OUTLINE(POT); g.lineWidth = 6; g.stroke();
    g.beginPath(); g.ellipse(CX, RY, 188, 40, 0, 0, TAU); g.fillStyle = hex(POT, 25); g.fill(); g.strokeStyle = OUTLINE(POT); g.lineWidth = 6; g.stroke();
    g.beginPath(); g.ellipse(CX, RY + 3, 168, 30, 0, 0, TAU); g.fillStyle = vgrad(g, RY - 30, RY + 30, [[0, hex(L2, -25)], [1, L2]]); g.fill();
    for (let i = 0; i < 18; i++) ellipse(g, CX - 140 + rnd(i, 1) * 280, RY - 15 + rnd(i, 2) * 30, 9, 5, rgba(hex(L, 30), 0.5));
    shine(g, CX - 140, 660, CX - 105, 735, 12, 0.35);
    // 화분을 감싼 앞 끈 → 밑 매듭
    for (const [dx, y1] of [[-70, RY + 40], [70, RY + 40]]) rope(g, [[CX + dx, y1], [CX + dx * 0.95, 730], [CX + dx * 0.2, 800]], 8, CORD, CO, 4);
    for (const dx of [-170, 170]) rope(g, [[CX + dx, RY + 5], [CX + dx * 0.85, 715], [CX + dx * 0.25, 805]], 8, hex(CORD, -12), CO, 4);
    g.beginPath(); rrect(g, CX - 24, 790, 48, 40, 12); fillPath(g, 790, 830, CORD, hex(CORD, -35), CO, 5);
    // 술
    g.beginPath(); g.moveTo(CX - 20, 826); g.lineTo(CX + 20, 826); g.quadraticCurveTo(CX + 44, 880, CX + 40, 934); g.lineTo(CX - 40, 934); g.quadraticCurveTo(CX - 44, 880, CX - 20, 826); g.closePath();
    fillPath(g, 826, 934, CORD, hex(CORD, -30), CO, 5);
    for (let i = -3; i <= 3; i++) { g.strokeStyle = rgba(hex(CORD, -55), 0.55); g.lineWidth = 3; g.beginPath(); g.moveTo(CX + i * 5, 836); g.lineTo(CX + i * 10, 928); g.stroke(); }
    // 테 너머로 늘어진 덩굴 (양옆)
    for (const [s, len] of [[-1, 230], [1, 200], [-1, 150], [1, 260]]) {
      const x0 = CX + s * (len > 220 ? 150 : 120), pts = [[x0, RY - 10], [x0 + s * 80, RY + 10], [x0 + s * 95, RY + len * 0.6], [x0 + s * 80, RY + len]];
      rope(g, pts, 5, L2, OUTLINE(L2), 3);
      const sp = sample(pts, 8);
      for (let k = 6; k < sp.length; k += 5) leaf(g, sp[k][0], sp[k][1], Math.PI / 2 + (k % 2 ? 0.7 : -0.7) * s, 58, 13, k % 3 ? L : hex(L2, 12), L2, 4);
    }
  },

  // ㉒ 라탄 바구니: 감아 올린 줄 타원 바구니 · 양옆 고리 손잡이 · 접은 흰 수건 · 둥근 잎 가지
  rattan_basket: (g) => {
    const [RT, RT2, TW, L] = ['#a87a3e', '#7e5a2a', '#f6f4ee', '#6fa84a'];
    // 잎 가지
    const sprig = (pts, n, sd0 = 1) => {
      rope(g, pts, 5, '#4c8536', OUTLINE('#4c8536'), 3);
      const sp = sample(pts, 10);
      for (let k = 4, j = 0; k < sp.length; k += Math.ceil(sp.length / n), j++) {
        const [x, y] = sp[k], [nx, ny] = sp[Math.min(sp.length - 1, k + 1)], a = Math.atan2(ny - y, nx - x), sd = j % 2 ? 1 : -1;
        roundLeaf(g, x + Math.cos(a + sd * Math.PI / 2) * 24 * sd0, y + Math.sin(a + sd * Math.PI / 2) * 24, 30, a + sd * 0.9, j % 3 === 2 ? hex(L, -15) : L, hex(L, -45));
      }
    };
    drawRattanBasket(g, RT, RT2, () => {
      // 뒤 잎 가지
      sprig([[CX - 60, 560], [CX - 130, 470], [CX - 220, 430]], 6);
      sprig([[CX + 90, 560], [CX + 160, 470], [CX + 250, 455]], 5);
      // 접은 수건 (두 장 겹침 · 앞 접힌 둥근 끝)
      const towel = (x, y, w, h) => {
        g.beginPath(); rrect(g, x, y, w, h, 26); fillPath(g, y, y + h, TW, hex(TW, -30), mix(OUTLINE(TW), TW, 0.3), 6);
        g.beginPath(); rrect(g, x + 12, y + 8, w - 24, h * 0.35, 14); g.fillStyle = 'rgba(255,255,255,0.7)'; g.fill();
        g.strokeStyle = rgba(hex(TW, -45), 0.5); g.lineWidth = 3; g.beginPath(); g.moveTo(x + 20, y + h * 0.72); g.lineTo(x + w - 20, y + h * 0.72); g.stroke();
      };
      towel(CX - 205, 575, 390, 100);
      towel(CX - 180, 500, 350, 96);
      sprig([[CX + 40, 540], [CX + 80, 460], [CX + 50, 400]], 4);
    }, () => {
      // 앞으로 늘어진 잎 가지 (왼쪽 테 너머)
      sprig([[CX - 150, 590], [CX - 240, 610], [CX - 285, 700]], 5);
    });
  },

  // ㉔ 유리 테라리움: 검은 철틀 육각 기둥 + 뾰족 지붕 · 반투명 유리 · 흙 · 돌 · 다육 · 붉은 잎
  glass_terrarium: (g) => {
    const [FR, GL, SOIL, PL, PL2, ST] = ['#2a2a2e', '#e6f0f0', '#6a4a32', '#6fa84a', '#a85a6a', '#9a9aa0'];
    const R = 0.3, Y0 = 0.05, Y1 = 0.43, TOP = 0.7, P = proj(CX, 833, 1100);
    const hexAt = (r, y) => Array.from({ length: 6 }, (_, i) => [Math.cos(i * Math.PI / 3) * r, y, Math.sin(i * Math.PI / 3) * r]);
    const prism = (r, y0, y1) => { const lo = hexAt(r, y0), hi = hexAt(r, y1); return [...lo.map((_, i) => [lo[i], lo[(i + 1) % 6], hi[(i + 1) % 6], hi[i]]), hi]; };
    // 받침 철판
    for (const f of facesOf(prism(R + 0.028, 0, Y0), [0, Y0 / 2, 0]).filter((f) => f.vis)) {
      poly(g, f.pts.map(P)); const q = f.pts.map(P), ys = q.map((p) => p[1]);
      fillPath(g, Math.min(...ys), Math.max(...ys), f.n[1] > 0.5 ? hex(FR, 30) : hex(FR, 15), FR, OUTLINE(FR), 5);
    }
    // 유리 면 · 모서리
    const lo = hexAt(R, Y0), hi = hexAt(R, Y1), apex = [0, TOP, 0];
    const walls = facesOf([...lo.map((_, i) => [lo[i], lo[(i + 1) % 6], hi[(i + 1) % 6], hi[i]]), ...hi.map((_, i) => [hi[i], hi[(i + 1) % 6], apex])], [0, 0.3, 0]);
    const vis = (i) => walls[i].vis, edges = [];
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6, pv = (i + 5) % 6;
      edges.push([lo[i], lo[j], vis(i)], [hi[i], hi[j], vis(i) || vis(6 + i)], [lo[i], hi[i], vis(i) || vis(pv)], [hi[i], apex, vis(6 + i) || vis(6 + pv)]);
    }
    walls.filter((f) => !f.vis).forEach((f) => glassFace(g, P, f, GL, 0.28));
    edges.filter((e) => !e[2]).forEach(([a, b]) => frameBar(g, P, a, b, FR, false));
    // 흙 (두 겹 결) · 윗면
    const soil = facesOf(prism(R - 0.012, Y0, Y0 + 0.1), [0, Y0 + 0.05, 0]).filter((f) => f.vis);
    for (const f of soil) {
      const q = f.pts.map(P), ys = q.map((p) => p[1]); poly(g, q);
      if (f.n[1] > 0.5) { g.fillStyle = vgrad(g, Math.min(...ys), Math.max(...ys), [[0, hex(SOIL, -10)], [1, hex(SOIL, 22)]]); g.fill(); }
      else {
        fillPath(g, Math.min(...ys), Math.max(...ys), hex(SOIL, 10), hex(SOIL, -25));
        g.save(); poly(g, q); g.clip();
        for (let k = 0; k < 3; k++) { g.strokeStyle = rgba(k % 2 ? '#c9a36a' : hex(SOIL, -40), 0.6); g.lineWidth = 6; g.beginPath(); g.moveTo(q[0][0], (q[0][1] + q[3][1]) / 2 + (k - 1) * 22); g.lineTo(q[1][0], (q[1][1] + q[2][1]) / 2 + (k - 1) * 22 + 6); g.stroke(); }
        g.restore();
      }
    }
    for (let i = 0; i < 26; i++) { const [x, y] = P([(rnd(i, 1) - 0.5) * 0.48, Y0 + 0.1, (rnd(i, 2) - 0.5) * 0.4]); ellipse(g, x, y, 5, 3, rgba(hex(SOIL, -45), 0.6)); }
    // 붉은 잎 풀 (뒤 가운데) · 초록 뾰족 풀 (왼쪽 뒤)
    const S0 = Y0 + 0.1;
    let [x, y] = P([0.04, S0, -0.1]);
    for (let i = 0; i < 9; i++) leaf(g, x, y, -Math.PI / 2 + (i - 4) * 0.17 + (rnd(i, 3) - 0.5) * 0.1, 230 + rnd(i, 4) * 90 - Math.abs(i - 4) * 18, 20, i % 2 ? PL2 : hex(PL2, 18), hex(PL2, -35), 4);
    [x, y] = P([-0.14, S0, -0.06]);
    for (let i = 0; i < 7; i++) leaf(g, x, y, -Math.PI / 2 + (i - 3) * 0.22, 170 + rnd(i, 5) * 60, 15, i % 2 ? PL : hex(PL, -20), hex(PL, -50), 4);
    [x, y] = P([0.17, S0, -0.12]);
    for (let i = 0; i < 5; i++) leaf(g, x, y, -Math.PI / 2 + (i - 2) * 0.3, 110 + rnd(i, 6) * 40, 13, hex(PL, -15), hex(PL, -50), 4);
    // 돌 · 다육
    for (const [sx, sz, r] of [[-0.18, 0.13, 30], [-0.1, 0.18, 22], [0.2, -0.01, 26], [0.06, 0.2, 24], [0.16, 0.17, 20], [-0.22, -0.02, 22]]) { const [px, py] = P([sx, S0, sz]); stone(g, px, py, r, ST); }
    [x, y] = P([0.09, S0 + 0.02, 0.06]); rosette(g, x, y, 92, PL, hex(PL, -35));
    [x, y] = P([-0.07, S0 + 0.02, 0.1]); rosette(g, x, y, 68, hex(PL, 10), hex(PL, -30));
    [x, y] = P([0.2, S0 + 0.01, 0.1]); rosette(g, x, y, 44, PL2, hex(PL2, -30));
    // 앞 유리 · 빛줄 · 앞 틀
    walls.filter((f) => f.vis).forEach((f) => glassFace(g, P, f, GL, 0.22));
    const s1 = P([-0.1, 0.38, 0.27]), s2 = P([-0.04, 0.12, 0.27]); shine(g, s1[0], s1[1], s2[0], s2[1], 16, 0.55);
    const s3 = P([-0.0, 0.36, 0.27]), s4 = P([0.02, 0.26, 0.27]); shine(g, s3[0], s3[1], s4[0], s4[1], 8, 0.5);
    const s5 = P([-0.12, 0.6, 0.06]), s6 = P([-0.2, 0.47, 0.17]); shine(g, s5[0], s5[1], s6[0], s6[1], 10, 0.45);
    edges.filter((e) => e[2]).forEach(([a, b]) => frameBar(g, P, a, b, FR, true, 12));
    for (const p of hi) { const q = P(p); if (p[2] >= -0.01) ellipse(g, q[0], q[1], 8, 8, FR); }
    const ap = P(apex); g.beginPath(); g.arc(ap[0], ap[1], 12, 0, TAU); g.fillStyle = FR; g.fill();
  },

  // ㉕ 행잉 테라리움: 벽 받침 · 사슬 · 위아래 사각뿔 유리 · 흙 · 잎 · 아래로 늘어진 덩굴
  hanging_terrarium: (g) => {
    const [FR, GL, SOIL, PL, PL2, ST] = ['#2a2a2e', '#e6f0f0', '#6a4a32', '#6fa84a', '#a85a6a', '#9a9aa0'];
    const MID = 1.72, TOPY = 1.93, BOT = 1.5, A = 0.15, P = proj(CX, 515, 1150, MID);
    // 벽 받침판 · 팔 (앞으로 · 끝 고리) · 사슬
    g.beginPath(); rrect(g, CX - 28, 56, 56, 130, 10); fillPath(g, 56, 186, hex(FR, 35), FR, OUTLINE(FR), 6);
    for (const y of [78, 164]) { g.beginPath(); g.arc(CX, y, 8, 0, TAU); g.fillStyle = '#8a8a92'; g.fill(); }
    g.beginPath(); rrect(g, CX - 13, 104, 26, 54, 12); fillPath(g, 104, 158, hex(FR, 50), FR, OUTLINE(FR), 5);
    g.beginPath(); g.arc(CX, 160, 14, 0, TAU); fillPath(g, 146, 174, hex(FR, 45), FR, OUTLINE(FR), 5);
    for (let i = 0; i < 7; i++) {
      const y = 180 + i * 17;
      g.beginPath(); if (i % 2) g.ellipse(CX, y, 4, 11, 0, 0, TAU); else g.ellipse(CX, y, 9, 12, 0, 0, TAU);
      g.strokeStyle = FR; g.lineWidth = i % 2 ? 7 : 5; g.stroke();
    }
    // 사각뿔 둘: 면 · 모서리
    const C = [[A, MID, A], [-A, MID, A], [-A, MID, -A], [A, MID, -A]], tp = [0, TOPY, 0], bt = [0, BOT, 0];
    const fs = facesOf([...C.map((_, i) => [C[i], C[(i + 1) % 4], tp]), ...C.map((_, i) => [C[(i + 1) % 4], C[i], bt])], [0, MID, 0]);
    const vis = (i) => fs[i].vis, edges = [];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, pv = (i + 3) % 4;
      edges.push([C[i], C[j], vis(i) || vis(4 + i)], [C[i], tp, vis(i) || vis(pv)], [C[i], bt, vis(4 + i) || vis(4 + pv)]);
    }
    fs.filter((f) => !f.vis).forEach((f) => glassFace(g, P, f, GL, 0.28));
    edges.filter((e) => !e[2]).forEach(([a, b]) => frameBar(g, P, a, b, FR, false, 9));
    // 흙 (아래 뿔을 채움) · 윗면
    const sy = MID - 0.035, sw = A * (sy - BOT) / (MID - BOT) - 0.01, SC = [[sw, sy, sw], [-sw, sy, sw], [-sw, sy, -sw], [sw, sy, -sw]], sb = [0, BOT + 0.025, 0];
    for (const f of facesOf([...SC.map((_, i) => [SC[(i + 1) % 4], SC[i], sb]), SC], [0, sy - 0.05, 0]).filter((f) => f.vis)) {
      const q = f.pts.map(P), ys = q.map((p) => p[1]); poly(g, q);
      fillPath(g, Math.min(...ys), Math.max(...ys), f.n[1] > 0.5 ? hex(SOIL, 15) : hex(SOIL, 5), f.n[1] > 0.5 ? hex(SOIL, -5) : hex(SOIL, -35));
    }
    // 잎 · 돌 · 작은 붉은 다육
    let [x, y] = P([0.02, sy, -0.03]);
    for (let i = 0; i < 7; i++) leaf(g, x, y, -Math.PI / 2 + (i - 3) * 0.26, 120 + rnd(i, 1) * 50 - Math.abs(i - 3) * 10, 16, i % 2 ? PL : hex(PL, -20), hex(PL, -50), 4);
    [x, y] = P([0.07, sy, 0.06]); stone(g, x, y, 22, ST);
    [x, y] = P([-0.08, sy, -0.02]); stone(g, x, y, 17, ST);
    [x, y] = P([-0.06, sy + 0.01, 0.06]); rosette(g, x, y, 46, PL2, hex(PL2, -30));
    // 앞 유리 · 빛줄 · 앞 틀
    fs.filter((f) => f.vis).forEach((f) => glassFace(g, P, f, GL, 0.22));
    const s1 = P([-0.08, MID - 0.03, A]), s2 = P([-0.03, BOT + 0.06, 0.05]); shine(g, s1[0], s1[1], s2[0], s2[1], 12, 0.55);
    const s3 = P([-0.07, MID + 0.04, A * 0.6]), s4 = P([-0.03, TOPY - 0.07, 0.03]); shine(g, s3[0], s3[1], s4[0], s4[1], 8, 0.45);
    edges.filter((e) => e[2]).forEach(([a, b]) => frameBar(g, P, a, b, FR, true, 11));
    for (const p of [...C, tp, bt]) { const q = P(p); if (p[2] >= 0 || p === tp || p === bt) ellipse(g, q[0], q[1], 8, 8, FR); }
    // 늘어진 덩굴 (양 앞 모서리 너머로)
    const L2 = hex(PL, -45);
    for (const [s, sx, len] of [[-1, -A, 360], [1, A, 290], [1, 0.05, 170]]) {
      const [x0, y0] = P([sx * 0.8, MID - 0.01, A * 0.8]);
      const pts = [[x0 - s * 30, y0 - 20], [x0 + s * 20, y0 + 10], [x0 + s * 30, y0 + len * 0.5], [x0 + s * 10, y0 + len]];
      rope(g, pts, 5, L2, OUTLINE(L2), 3);
      const sp = sample(pts, 8);
      for (let k = 5; k < sp.length; k += 4) roundLeaf(g, sp[k][0] + (k % 8 ? 18 : -18), sp[k][1], 22, k % 8 ? 0.6 : -0.6, k % 3 ? PL : hex(PL, -15), L2);
    }
  },
};
