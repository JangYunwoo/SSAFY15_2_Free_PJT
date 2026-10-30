// 논현 가구 그림 [소품·야외]: 관광 쌍안경 · 오크통 · 조개 분수 · 새장 스탠드 · 과일 음료 유리병
//  정면에서 살짝 위로 · 돌림 몸체는 둘레 점 (cx + r·sinθ, y + k·r·cosθ) 로 그림 (k = 내려다보는 정도)
import { S, TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, face, OUTLINE, shine, ellipse } from './kit.js';

const CX = S / 2;
// 원통 음영: 왼쪽 조금 밝고 양 끝 그늘
const cylGrad = (g, cx, R, c, d = 1) => hgrad(g, cx - R, cx + R, [[0, hex(c, Math.round(-45 * d))], [0.32, hex(c, Math.round(26 * d))], [0.58, c], [1, hex(c, Math.round(-62 * d))]]);
// 돌림 몸체 윤곽: prof = [[반지름, y]] (위 → 아래) · 위는 뒤쪽 반 타원 · 아래는 앞쪽 반 타원
function solid(g, cx, prof, k) {
  const pts = [], [r0, y0] = prof[0], [r1, y1] = prof[prof.length - 1];
  for (let i = 0; i <= 24; i++) { const t = Math.PI / 2 - (i / 24) * Math.PI; pts.push([cx + r0 * Math.sin(t), y0 - k * r0 * Math.cos(t)]); }
  for (const [r, y] of prof) pts.push([cx - r, y]);
  for (let i = 0; i <= 24; i++) { const t = -Math.PI / 2 + (i / 24) * Math.PI; pts.push([cx + r1 * Math.sin(t), y1 + k * r1 * Math.cos(t)]); }
  for (let i = prof.length - 1; i >= 0; i--) pts.push([cx + prof[i][0], prof[i][1]]);
  poly(g, pts);
}
// 칠 + 테두리 (지금 경로)
const paint = (g, fill, c, w = 6) => { g.fillStyle = fill; g.fill(); if (c) { g.lineJoin = 'round'; g.strokeStyle = c; g.lineWidth = w; g.stroke(); } };
// 원기둥 한 토막 (위 타원 밝게)
function drum(g, cx, yT, yB, rT, rB, k, c, { top = hex(c, 30), line = OUTLINE(c), w = 6 } = {}) {
  solid(g, cx, [[rT, yT], [rB, yB]], k); paint(g, cylGrad(g, cx, Math.max(rT, rB), c), line, w);
  g.beginPath(); g.ellipse(cx, yT, rT, k * rT, 0, 0, TAU); paint(g, top, line, w * 0.7);
}
// 물결 타원 (n 꽃잎) 경로
function scallop(g, cx, cy, R, k, n, amp) {
  const pts = [];
  for (let i = 0; i < 160; i++) { const t = (i / 160) * TAU, r = R * (1 + amp * Math.cos(n * t)); pts.push([cx + r * Math.sin(t), cy + k * r * Math.cos(t)]); }
  poly(g, pts);
}
// 동그란 테두리 선 (짙은 선 위에 색 선)
function bar(g, pts, c, w, line = OUTLINE(c)) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [col, lw] of [[line, w + 5], [c, w]]) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
}

export const PROP_PAINTERS = {
  // ⑥ 관광 쌍안경: 볼트 받침 · 굵은 기둥 · 동전 상자 · 네모 머리에 큰 렌즈 두 알 · 옆 손잡이
  tourist_binoculars: (g) => {
    const body = '#2a2a2e', shade = '#18181b', rim = '#6a6a72', lens = '#bfd3e0', k = 0.3, L = hex(body, -10);
    // 받침판 · 볼트
    drum(g, CX, 895, 920, 165, 172, k, shade, { top: hex(shade, 26), line: '#0a0a0c' });
    for (let i = 0; i < 6; i++) { const t = (i / 6) * TAU + 0.5, x = CX + 132 * Math.sin(t), y = 895 + k * 132 * Math.cos(t); ellipse(g, x, y, 11, 7, rim); ellipse(g, x - 3, y - 2, 4, 3, hex(rim, 60)); }
    drum(g, CX, 840, 892, 72, 110, k, body, { line: L });
    drum(g, CX, 620, 845, 62, 68, k, body, { line: L });
    drum(g, CX, 590, 628, 80, 80, k, shade, { line: '#0a0a0c' });
    drum(g, CX, 420, 600, 44, 48, k, body, { line: L });
    // 동전 상자: 구멍 · 단추 두 개
    rrect(g, CX - 58, 470, 116, 130, 18); face(g, 470, 600, { light: hex(body, 34), shade: hex(body, -6), outline: L });
    rrect(g, CX - 30, 498, 60, 11, 5); g.fillStyle = hex(rim, 30); g.fill();
    for (const dx of [-20, 20]) { ellipse(g, CX + dx, 548, 11, 11, rim); ellipse(g, CX + dx - 3, 545, 4, 4, hex(rim, 70)); }
    drum(g, CX, 385, 425, 56, 50, k, shade, { line: '#0a0a0c' });
    // 머리: 윗면 · 앞면 · 위 덮개
    const hx = 222, hT = 175, hB = 395;
    rrect(g, CX - hx, hT, hx * 2, hB - hT, 40); face(g, hT, hB, { light: hex(body, 30), shade: hex(body, -8), outline: L });
    rrect(g, CX - hx + 14, hT - 34, hx * 2 - 28, 70, 26); face(g, hT - 34, hT + 36, { light: hex(body, 48), shade: hex(body, 16), outline: L });
    rrect(g, CX - hx + 40, hT - 46, hx * 2 - 80, 44, 18); face(g, hT - 46, hT, { light: hex(shade, 40), shade: shade, outline: '#0a0a0c' });
    // 옆 손잡이
    for (const s of [-1, 1]) {
      rrect(g, s > 0 ? CX + hx - 6 : CX - hx - 48, 285, 54, 30, 12); face(g, 285, 315, { light: hex(shade, 40), shade, outline: '#0a0a0c' });
      ellipse(g, CX + s * (hx + 56), 300, 26, 30); face(g, 270, 330, { light: hex(shade, 46), shade, outline: '#0a0a0c' });
    }
    // 렌즈: 테두리 통 · 하늘빛 유리 · 짙은 가운데 · 반짝
    for (const s of [-1, 1]) {
      const x = CX + s * 100, y = 292;
      g.beginPath(); g.arc(x, y, 88, 0, TAU); paint(g, vgrad(g, y - 88, y + 88, [[0, hex(rim, 40)], [1, hex(rim, -30)]]), '#0a0a0c', 6);
      g.beginPath(); g.arc(x, y, 68, 0, TAU); paint(g, hex(rim, -40));
      const lg = g.createRadialGradient(x - 18, y - 20, 6, x, y, 62); lg.addColorStop(0, '#ffffff'); lg.addColorStop(0.35, lens); lg.addColorStop(1, hex(lens, -50));
      g.beginPath(); g.arc(x, y + 2, 60, 0, TAU); paint(g, lg, hex(lens, -110), 4);
      g.beginPath(); g.arc(x + 4, y + 6, 27, 0, TAU); paint(g, shade);
      ellipse(g, x - 20, y - 22, 13, 10, 'rgba(255,255,255,0.95)');
      ellipse(g, x + 18, y + 26, 6, 5, 'rgba(255,255,255,0.7)');
    }
  },

  // ⑨ 오크통: 불룩한 몸통 · 널 무늬 · 철 띠 (위아래 테 + 굵은 띠 두 줄) · 윗면 둥근 뚜껑
  oak_barrel: (g) => {
    const wood = '#a87a4e', shade = '#7e5534', iron = '#3a3a3e', top = '#c69a66', k = 0.3;
    const yT = 230, yB = 862, Re = 262, Rm = 318, R = (y) => Re + (Rm - Re) * Math.sin(Math.PI * (y - yT) / (yB - yT));
    const P = (t, y, d = 0) => [CX + (R(y) + d) * Math.sin(t), y + k * (R(y) + d) * Math.cos(t)];
    const prof = Array.from({ length: 25 }, (_, i) => { const y = yT + ((yB - yT) * i) / 24; return [R(y), y]; });
    solid(g, CX, prof, k); paint(g, cylGrad(g, CX, Rm, wood), OUTLINE(wood), 7);
    // 널: 세로 홈 (가장자리로 갈수록 촘촘) · 나뭇결
    g.save(); solid(g, CX, prof, k); g.clip();
    for (let i = 1; i < 12; i++) {
      const t = -Math.PI / 2 + (i / 12) * Math.PI, pts = [];
      for (let y = yT; y <= yB; y += 12) pts.push(P(t, y));
      g.strokeStyle = rgba(hex(shade, -30), 0.85); g.lineWidth = 4; g.beginPath(); pts.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      g.strokeStyle = 'rgba(255,240,215,0.22)'; g.lineWidth = 3; g.beginPath(); pts.forEach(([x, y], j) => (j ? g.lineTo(x + 5, y) : g.moveTo(x + 5, y))); g.stroke();
    }
    for (let i = 0; i < 46; i++) {
      const t = -1.35 + rnd(i, 1) * 2.7, y0 = yT + 30 + rnd(i, 2) * (yB - yT - 80), len = 40 + rnd(i, 3) * 90;
      const [x0, a0] = P(t, y0), [x1, a1] = P(t + 0.02, y0 + len);
      g.strokeStyle = rgba(shade, 0.35); g.lineWidth = 2.5; g.beginPath(); g.moveTo(x0, a0); g.quadraticCurveTo(x0 + 6, (a0 + a1) / 2, x1, a1); g.stroke();
    }
    g.restore();
    // 철 띠
    const band = (y0, y1) => {
      const pts = [];
      for (let i = 0; i <= 40; i++) pts.push(P(-Math.PI / 2 + (i / 40) * Math.PI, y0, 6));
      for (let i = 40; i >= 0; i--) pts.push(P(-Math.PI / 2 + (i / 40) * Math.PI, y1, 6));
      poly(g, pts); paint(g, cylGrad(g, CX, Rm + 6, iron, 0.8), '#1a1a1c', 5);
      const hl = []; for (let i = 3; i <= 37; i++) hl.push(P(-Math.PI / 2 + (i / 40) * Math.PI, y0 + 7, 6));
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 4; g.beginPath(); hl.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      return (y0 + y1) / 2;
    };
    band(yT + 4, yT + 40); band(yB - 42, yB - 6);
    for (const yc of [band(yT + 150, yT + 205), band(yB - 205, yB - 150)]) for (const t of [-1.05, -0.35, 0.35, 1.05]) { const [x, y] = P(t, yc, 8); ellipse(g, x, y, 8, 8, '#5a5a60'); ellipse(g, x - 2, y - 2, 3, 3, '#9a9aa2'); }
    // 윗면: 널 끝 테 · 살짝 들어간 뚜껑 · 가운데 둥근 판
    g.beginPath(); g.ellipse(CX, yT, Re, k * Re, 0, 0, TAU); paint(g, vgrad(g, yT - k * Re, yT + k * Re, [[0, hex(wood, 40)], [1, hex(wood, 10)]]), OUTLINE(wood), 6);
    g.beginPath(); g.ellipse(CX, yT + 8, Re - 22, k * (Re - 22), 0, 0, TAU); paint(g, vgrad(g, yT - 70, yT + 85, [[0, hex(top, 18)], [1, hex(top, -14)]]), hex(shade, -10), 4);
    g.beginPath(); g.ellipse(CX, yT + 10, Re - 100, k * (Re - 100), 0, 0, TAU); g.strokeStyle = rgba(shade, 0.5); g.lineWidth = 4; g.stroke();
    for (let i = 0; i < 5; i++) { const x = CX - 150 + i * 75; g.strokeStyle = rgba(shade, 0.25); g.lineWidth = 3; g.beginPath(); g.moveTo(x, yT - 45 + Math.abs(i - 2) * 8); g.lineTo(x + 2, yT + 60 - Math.abs(i - 2) * 8); g.stroke(); }
    shine(g, CX - 150, yT - 20, CX - 70, yT - 50, 10, 0.3);
  },

  // ⑯ 조개 분수: 크림 돌 받침 · 물결 테 큰 수반 · 작은 윗 수반 · 꼭대기 벌어진 조개 + 진주 · 흘러내리는 물
  shell_fountain: (g) => {
    const stone = '#e6dcc6', shade = '#c9bc9f', water = '#bfe3ea', hi = '#ffffff', k = 0.3, s = 640;
    const Y = (m) => BASE_Y - 40 - m * s, line = OUTLINE(stone);
    // 받침
    solid(g, CX, [[0.1 * s, Y(0.38)], [0.068 * s, Y(0.32)], [0.062 * s, Y(0.24)], [0.085 * s, Y(0.15)], [0.15 * s, Y(0.1)], [0.22 * s, Y(0.07)], [0.25 * s, Y(0.03)], [0.25 * s, Y(0)]], k);
    paint(g, cylGrad(g, CX, 0.25 * s, shade), line);
    // 아래 수반: 몸 · 두께 · 윗 테 · 물
    const rim = (R, yR, n, amp, wR, by) => {
      solid(g, CX, [[R, yR + 10], [R * 0.93, yR + 0.05 * s], [R * 0.75, yR + 0.1 * s], [R * 0.45, yR + 0.15 * s], [by[0], by[1]]].filter(([, y]) => y <= by[1]), k); paint(g, cylGrad(g, CX, R, stone), line);
      scallop(g, CX, yR + 14, R, k, n, amp); paint(g, hex(stone, -18), line);
      scallop(g, CX, yR, R, k, n, amp); paint(g, vgrad(g, yR - k * R, yR + k * R, [[0, hex(stone, 18)], [1, hex(stone, -4)]]), line, 5);
      scallop(g, CX, yR + 3, wR, k, n, amp); paint(g, vgrad(g, yR - k * wR, yR + k * wR, [[0, hex(water, -24)], [1, water]]), hex(shade, -40), 4);
      for (const t of [0.35, 0.7]) { g.beginPath(); g.ellipse(CX, yR + 6, wR * t, k * wR * t, 0, 0, TAU); g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 4; g.stroke(); }
    };
    rim(0.47 * s, Y(0.6), 8, 0.05, 0.4 * s, [0.1 * s, Y(0.37)]);
    // 가운데 기둥
    drum(g, CX, Y(0.8), Y(0.6) + 8, 0.05 * s, 0.07 * s, k, stone, { line });
    rim(0.265 * s, Y(0.9), 6, 0.08, 0.215 * s, [0.08 * s, Y(0.79)]);
    // 위 수반 → 아래 수반 물줄기 (앞쪽만) · 물방울 · 물보라
    const stream = (x0, y0, x1, y1, dx) => {
      for (const [c, w] of [[rgba(hex(water, -30), 0.75), 20], [rgba(water, 0.9), 13], ['rgba(255,255,255,0.85)', 4]]) {
        g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x0 + dx, y0 - 6, x1, y1); g.stroke();
      }
    };
    for (const t of [-1.6, -0.55, 0.55, 1.6]) {
      const r0 = 0.27 * s, x0 = CX + r0 * Math.sin(t), y0 = Y(0.9) + k * r0 * Math.cos(t), x1 = CX + 0.36 * s * Math.sin(t), y1 = Y(0.6) + k * 0.36 * s * Math.cos(t) - 4;
      stream(x0, y0, x1, y1, Math.sign(t) * 40);
      g.beginPath(); g.ellipse(x1, y1 + 4, 26, 8, 0, 0, TAU); g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 4; g.stroke();
      ellipse(g, x1 + Math.sign(t) * 22, y1 - 22, 6, 6, 'rgba(255,255,255,0.95)');
    }
    // 조개: 받침 · 위 껍데기 (부채 · 골) · 아래 껍데기 (앞으로 벌어짐) · 진주
    drum(g, CX, Y(0.97), Y(0.9) + 6, 0.035 * s, 0.05 * s, k, stone, { line });
    const hx = CX, hy = Y(0.97);
    const fan = (R, sy, dir, span, fill) => {
      const pts = [];
      for (let i = 0; i <= 90; i++) {
        const a = -span / 2 + (i / 90) * span, w = Math.cos(a * (9 * TAU) / span);
        const r = R * (1 - 0.35 * (a / (span / 2)) ** 4) * (1 + 0.04 * w);
        pts.push([hx + r * Math.sin(a), hy - dir * sy * r * Math.cos(a)]);
      }
      pts.push([hx, hy]); poly(g, pts); paint(g, fill, line, 6);
      for (let i = 0; i < 9; i++) {
        const a = -span / 2 + ((i + 0.5) / 9) * span, r = R * (1 - 0.35 * (a / (span / 2)) ** 4) * 0.96;
        g.strokeStyle = rgba(hex(shade, -30), 0.6); g.lineWidth = 4; g.lineCap = 'round';
        g.beginPath(); g.moveTo(hx + 14 * Math.sin(a), hy - dir * sy * 14 * Math.cos(a)); g.lineTo(hx + r * Math.sin(a), hy - dir * sy * r * Math.cos(a)); g.stroke();
        if (i === 8) continue;
        const b = a + span / 18, rb = R * (1 - 0.35 * (b / (span / 2)) ** 4) * 0.9;
        g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 5;
        g.beginPath(); g.moveTo(hx + 30 * Math.sin(b), hy - dir * sy * 30 * Math.cos(b)); g.lineTo(hx + rb * Math.sin(b), hy - dir * sy * rb * Math.cos(b)); g.stroke();
      }
    };
    fan(0.3 * s, 0.95, 1, 2.7, vgrad(g, hy - 0.3 * s, hy, [[0, hex(stone, 22)], [1, hex(stone, -16)]]));
    fan(0.22 * s, 0.42, -1, 2.6, vgrad(g, hy, hy + 0.1 * s, [[0, hex(stone, -10)], [1, hex(stone, 14)]]));
    g.beginPath(); g.arc(hx, hy - 4, 10, 0, TAU); paint(g, shade, line, 4);
    const pg = g.createRadialGradient(hx - 10, hy - 30, 4, hx, hy - 18, 34); pg.addColorStop(0, '#ffffff'); pg.addColorStop(1, mix(stone, '#f6efe0', 0.4));
    g.beginPath(); g.arc(hx, hy - 18, 32, 0, TAU); paint(g, pg, line, 5);
    ellipse(g, hx - 10, hy - 30, 9, 7, hi);
  },

  // ㉑ 새장 스탠드: 둥근 받침 · 깎은 나무 기둥 · 접시 위 동 새장 (세로 살 · 둥근 지붕 · 고리) · 횃대 위 초록 공
  birdcage_stand: (g) => {
    const cage = '#a85a3a', stand = '#8a4a30', deco = '#8ab84a', k = 0.3, s = 520;
    const Y = (m) => BASE_Y - 34 - m * s, line = OUTLINE(stand), cl = OUTLINE(cage);
    // 받침 · 기둥 · 마디
    solid(g, CX, [[0.06 * s, Y(0.1)], [0.1 * s, Y(0.07)], [0.2 * s, Y(0.05)], [0.22 * s, Y(0.025)], [0.215 * s, Y(0)]], k); paint(g, cylGrad(g, CX, 0.22 * s, stand), line);
    drum(g, CX, Y(0.95), Y(0.09), 0.03 * s, 0.036 * s, k, stand, { line });
    for (const [m, r] of [[0.14, 0.055], [0.45, 0.048], [0.75, 0.048]]) { g.beginPath(); g.ellipse(CX, Y(m), r * s, r * s * 0.55, 0, 0, TAU); paint(g, cylGrad(g, CX, r * s, stand), line, 5); }
    drum(g, CX, Y(0.965), Y(0.88), 0.09 * s, 0.03 * s, k, stand, { line });
    // 접시
    drum(g, CX, Y(1.01), Y(0.965), 0.22 * s, 0.2 * s, k, stand, { line, top: hex(stand, 20) });
    // 새장
    const R = 0.19 * s, y0 = Y(1.02), y1 = Y(1.38), N = 14;
    const P = (t, y, r = R) => [CX + r * Math.sin(t), y + k * r * Math.cos(t)];
    const dome = (t) => Array.from({ length: 13 }, (_, i) => { const f = (i / 12) * (Math.PI / 2), r = R * Math.cos(f); return [CX + r * Math.sin(t), y1 - 0.85 * R * Math.sin(f) + k * r * Math.cos(t)]; });
    const ringPts = (y, back) => Array.from({ length: 31 }, (_, i) => P(back ? Math.PI / 2 + (i / 30) * Math.PI : -Math.PI / 2 + (i / 30) * Math.PI, y));
    // 뒤쪽 (어둡게): 살 · 지붕 살 · 고리 뒤 반
    const backC = hex(cage, -35);
    for (let i = 0; i < N; i++) { const t = (i / N) * TAU; if (Math.cos(t) >= 0) continue; bar(g, [P(t, y0), P(t, y1)], backC, 5, hex(backC, -60)); bar(g, dome(t), backC, 5, hex(backC, -60)); }
    for (const y of [Y(1.06), Y(1.24), y1]) bar(g, ringPts(y, true), backC, 7, hex(backC, -60));
    // 안: 횃대 · 초록 공 · 모이 그릇
    bar(g, [[CX - R + 6, Y(1.17)], [CX + R - 6, Y(1.17)]], stand, 7, line);
    const bx = CX + 6, by = Y(1.245), br = 0.07 * s;
    const bg = g.createRadialGradient(bx - 12, by - 12, 4, bx, by, br); bg.addColorStop(0, hex(deco, 60)); bg.addColorStop(0.5, deco); bg.addColorStop(1, hex(deco, -40));
    g.beginPath(); g.arc(bx, by, br, 0, TAU); paint(g, bg, OUTLINE(deco), 5);
    ellipse(g, bx - 11, by - 13, 9, 7, 'rgba(255,255,255,0.9)');
    drum(g, CX - 40, Y(1.06), Y(1.025), 22, 17, k, cage, { line: cl, w: 4 });
    // 앞쪽: 살 · 지붕 살 · 고리 앞 반
    for (let i = 0; i < N; i++) { const t = (i / N) * TAU; if (Math.cos(t) < 0) continue; bar(g, [P(t, y0), P(t, y1)], cage, 6, cl); bar(g, dome(t), cage, 6, cl); }
    bar(g, ringPts(y0 + 2), stand, 10, line);
    for (const [y, w] of [[Y(1.06), 9], [Y(1.24), 7], [y1, 10]]) bar(g, ringPts(y), cage, w, cl);
    // 꼭대기 꼭지 · 매다는 고리
    const ty = y1 - 0.85 * R;
    g.beginPath(); g.arc(CX, ty, 16, 0, TAU); paint(g, cylGrad(g, CX, 16, cage), cl, 5);
    g.beginPath(); g.arc(CX, ty - 44, 26, 0, TAU); g.strokeStyle = cl; g.lineWidth = 15; g.stroke(); g.strokeStyle = cage; g.lineWidth = 9; g.stroke();
    g.beginPath(); g.arc(CX, ty - 44, 26, Math.PI * 1.1, Math.PI * 1.5); g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 4; g.stroke();
    shine(g, CX - R + 26, Y(1.32), CX - R + 26, Y(1.1), 5, 0.35);
  },

  // ㉓ 과일 음료 유리병: 반투명 유리 안에 오렌지 · 레몬 · 키위 · 딸기 조각 · 연한 음료 · 갈색 뚜껑 · 앞 아래 꼭지
  fruit_drink_jar: (g) => {
    const gl = '#e6f0f0', lid = '#6a5040', orange = '#f0a040', lemon = '#f2d45a', kiwi = '#8ab84a', berry = '#e0505a', tap = '#8a7a68';
    const k = 0.22, s = 1000, Y = (m) => 892 - m * s;
    const jar = [[0.215, 0.625], [0.215, 0.612], [0.228, 0.595], [0.262, 0.56], [0.272, 0.5], [0.272, 0.07], [0.262, 0.025], [0.22, 0.002]].map(([r, m]) => [r * s, Y(m)]);
    const liq = [[0.262, 0.5], [0.262, 0.07], [0.252, 0.03], [0.21, 0.012]].map(([r, m]) => [r * s, Y(m)]);
    // 음료 (연한 초록빛)
    solid(g, CX, liq, k); g.fillStyle = 'rgba(200,232,196,0.2)'; g.fill();
    // 과일 조각: 둥근 단면 (껍질 · 속 · 결) · 딸기 · 키위
    const slice = (x, y, r, rot, sq, c) => {
      g.save(); g.translate(x, y); g.rotate(rot); g.scale(1, sq);
      const ln = OUTLINE(c);
      if (c === berry) {
        g.beginPath(); g.moveTo(0, -r * 0.9); g.bezierCurveTo(r * 1.1, -r * 1.05, r * 0.9, r * 0.4, 0, r); g.bezierCurveTo(-r * 0.9, r * 0.4, -r * 1.1, -r * 1.05, 0, -r * 0.9);
        paint(g, berry, ln, 4);
        g.beginPath(); g.moveTo(0, -r * 0.55); g.bezierCurveTo(r * 0.6, -r * 0.6, r * 0.45, r * 0.3, 0, r * 0.62); g.bezierCurveTo(-r * 0.45, r * 0.3, -r * 0.6, -r * 0.6, 0, -r * 0.55);
        g.fillStyle = mix(berry, '#ffffff', 0.55); g.fill();
        for (let i = 0; i < 6; i++) ellipse(g, Math.sin(i * 2.1) * r * 0.62, -r * 0.35 + i * r * 0.2, 2.5, 3.5, '#f6e27a');
        g.restore(); return;
      }
      if (c === kiwi) {
        g.beginPath(); g.arc(0, 0, r, 0, TAU); paint(g, '#7a5a3a', '#4a3020', 4);
        const kg = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 0.9); kg.addColorStop(0, mix(kiwi, '#ffffff', 0.7)); kg.addColorStop(0.35, mix(kiwi, '#ffffff', 0.2)); kg.addColorStop(1, kiwi);
        g.beginPath(); g.arc(0, 0, r * 0.88, 0, TAU); g.fillStyle = kg; g.fill();
        for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; ellipse(g, Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42, 3, 4.5, '#2a2018', a); }
        g.restore(); return;
      }
      g.beginPath(); g.arc(0, 0, r, 0, TAU); paint(g, hex(c, -10), ln, 4);
      g.beginPath(); g.arc(0, 0, r * 0.86, 0, TAU); g.fillStyle = mix(c, '#ffffff', 0.3); g.fill();
      for (let i = 0; i < 9; i++) {
        const a0 = (i / 9) * TAU + 0.08, a1 = ((i + 1) / 9) * TAU - 0.08;
        g.beginPath(); g.moveTo(Math.cos((a0 + a1) / 2) * r * 0.12, Math.sin((a0 + a1) / 2) * r * 0.12); g.arc(0, 0, r * 0.78, a0, a1); g.closePath(); g.fillStyle = hex(c, 8); g.fill();
      }
      g.restore();
    };
    g.save(); solid(g, CX, liq, k); g.clip();
    const kinds = [orange, lemon, kiwi, berry];
    for (let i = 0; i < 52; i++) {
      const c = kinds[(i * 3 + (i >> 2)) % 4], x = CX + (rnd(i, 1) - 0.5) * 2 * 0.23 * s, y = Y(0.03 + rnd(i, 2) * 0.47), z = 0.85 + rnd(i, 5) * 0.3;
      slice(x, y, (c === berry ? 40 : c === kiwi ? 50 : 58) * z, rnd(i, 3) * TAU, 0.35 + rnd(i, 4) * 0.65, c);
    }
    g.restore();
    // 음료 윗면
    g.beginPath(); g.ellipse(CX, Y(0.5), 0.262 * s, k * 0.262 * s, 0, 0, TAU); g.fillStyle = 'rgba(214,240,214,0.35)'; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 4; g.stroke();
    // 유리: 가장자리 짙고 가운데 옅은 반투명 · 테두리 · 바닥 · 반짝 줄
    solid(g, CX, jar, k);
    g.fillStyle = hgrad(g, CX - 0.272 * s, CX + 0.272 * s, [[0, rgba(hex(gl, -40), 0.55)], [0.12, rgba(gl, 0.3)], [0.5, rgba(gl, 0.2)], [0.88, rgba(gl, 0.3)], [1, rgba(hex(gl, -50), 0.6)]]); g.fill();
    g.lineJoin = 'round'; g.strokeStyle = rgba(OUTLINE(gl), 0.9); g.lineWidth = 6; g.stroke();
    g.beginPath(); g.ellipse(CX, Y(0.02), 0.24 * s, k * 0.24 * s, 0, 0, Math.PI); g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 5; g.stroke();
    shine(g, CX - 0.215 * s, Y(0.47), CX - 0.215 * s, Y(0.1), 22, 0.55);
    shine(g, CX - 0.17 * s, Y(0.44), CX - 0.17 * s, Y(0.3), 8, 0.5);
    shine(g, CX + 0.225 * s, Y(0.45), CX + 0.225 * s, Y(0.3), 9, 0.4);
    shine(g, CX - 0.12 * s, Y(0.575), CX + 0.02 * s, Y(0.59), 8, 0.5);
    // 뚜껑 · 손잡이
    drum(g, CX, Y(0.672), Y(0.612), 0.238 * s, 0.24 * s, k, lid, { top: hex(lid, 18) });
    drum(g, CX, Y(0.7), Y(0.672), 0.205 * s, 0.232 * s, k, lid, { top: vgrad(g, Y(0.7) - 45, Y(0.7) + 45, [[0, hex(lid, 36)], [1, hex(lid, 8)]]) });
    drum(g, CX, Y(0.732), Y(0.7), 0.045 * s, 0.055 * s, k, lid, { top: hex(lid, 40) });
    shine(g, CX - 140, Y(0.7) - 6, CX - 60, Y(0.7) - 28, 8, 0.3);
    // 꼭지: 병에 붙는 둥근 판 · 몸통 · 아래 주둥이 · 위 손잡이
    const tx = CX + 0.1 * s, ty = Y(0.13), tl = OUTLINE(tap);
    g.beginPath(); g.ellipse(tx, ty, 50, 46, 0, 0, TAU); paint(g, vgrad(g, ty - 46, ty + 46, [[0, hex(tap, 30)], [1, hex(tap, -20)]]), tl);
    rrect(g, tx - 14, ty + 18, 28, 64, 10); face(g, ty + 18, ty + 82, { light: hex(tap, 10), shade: hex(tap, -30), outline: tl });
    rrect(g, tx - 12, ty - 92, 24, 76, 10); face(g, ty - 92, ty - 16, { light: hex(tap, 34), shade: hex(tap, -10), outline: tl });
    const rg = g.createRadialGradient(tx - 12, ty - 12, 3, tx, ty, 34); rg.addColorStop(0, hex(tap, 60)); rg.addColorStop(1, hex(tap, -24));
    g.beginPath(); g.arc(tx, ty, 34, 0, TAU); paint(g, rg, tl, 5);
    ellipse(g, tx - 12, ty - 13, 8, 6, 'rgba(255,255,255,0.7)');
  },
};
