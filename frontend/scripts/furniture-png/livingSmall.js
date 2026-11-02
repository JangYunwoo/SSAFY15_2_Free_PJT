// 논현 가구 그림 [거실 소품]: 양 무드등 · 리드 디퓨저 · 압화 액자 · 원목 랜턴 · 티 트레이 세트 · 케이크 상자 더미
//  정면에서 살짝 위로 · 바닥 y ≈ 940 · 나무 · 분홍은 따뜻한 짙은 선 · 흰 물건 · 유리는 차가운 회색 선 · 조명은 가장자리만 은은한 빛
import { TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse, glow } from './kit.js';

const CX = 512;
// 칠 + 테두리 (지금 경로)
const paint = (g, fill, c, w = 6) => { g.fillStyle = fill; g.fill(); if (c) { g.lineJoin = 'round'; g.strokeStyle = c; g.lineWidth = w; g.stroke(); } };
// 선 (둥근 끝)
const line = (g, pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
// 테두리 있는 막대 (리드 막대 · 줄기): 짙은 선 → 색 → 위 빛
function stick(g, pts, w, c, o = OUTLINE(c), hi = 0.28) {
  line(g, pts, w + 8, o); line(g, pts, w, c);
  if (hi) line(g, pts.map(([x, y]) => [x - w * 0.18, y]), w * 0.3, rgba('#ffffff', hi));
}
// 점 목록을 부드러운 곡선 경로로 (중점 2차 곡선)
function curve(g, pts) {
  g.beginPath(); g.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  g.lineTo(...pts[pts.length - 1]);
}
// 납작한 꽃잎 · 잎 (가운데 (x, y) · 각 a · 반지름 rx 길이 ry)
function petal(g, x, y, rx, ry, a, c, o, w = 3) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, TAU); paint(g, vgrad(g, -ry, ry, [[0, hex(c, 18)], [1, hex(c, -14)]]), o, w);
  g.restore();
}
// 뾰족한 잎 (밑 (x, y) 에서 각 a 로 len) · 가운데 잎맥
function leaf(g, x, y, a, len, wid, c) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.3, -wid, len * 0.75, -wid * 0.8, len, 0); g.bezierCurveTo(len * 0.75, wid * 0.8, len * 0.3, wid, 0, 0); g.closePath();
  paint(g, hgrad(g, 0, len, [[0, hex(c, -16)], [1, hex(c, 16)]]), OUTLINE(c), 3.5);
  g.strokeStyle = rgba(hex(c, -45), 0.55); g.lineWidth = 2.5; g.beginPath(); g.moveTo(len * 0.08, 0); g.lineTo(len * 0.85, 0); g.stroke();
  g.restore();
}

export const LIVING_SMALL_PAINTERS = {
  // ③ 양 무드등: 둥근 흰 양 (정수리 털 몽실) · 크림빛 얼굴판 · 감은 눈 ◡◡ · 입 ω · 분홍 볼 · 양옆 처진 분홍 귀 · 짧은 발 · 가장자리 은은한 빛
  sheep_mood_lamp: (g, S_, item) => {
    const [BODY, EAR, LINE, LIGHT] = item.colors, O = '#bba8a2', cy = 592, rx = 322, ry = 300;
    glow(g, CX, cy, 490, LIGHT, 0.7); glow(g, CX, cy, 400, '#ffe2b4', 0.28);
    // 발
    for (const s of [-1, 1]) { rrect(g, CX + s * 112 - 48, 856, 96, 84, 36); paint(g, vgrad(g, 856, 940, [[0, BODY], [1, mix(BODY, '#d8c4bc', 0.6)]]), O, 6); }
    // 몸 + 정수리 털 (한 덩이 윤곽: 굵은 선 먼저 → 칠)
    const tufts = [[CX - 72, 306, 74], [CX + 64, 300, 70], [CX - 4, 276, 64]];
    const shape = () => { g.beginPath(); g.ellipse(CX, cy, rx, ry, 0, 0, TAU); for (const [x, y, r] of tufts) { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); } };
    g.save(); g.shadowColor = rgba(LIGHT, 1); g.shadowBlur = 60; shape(); g.strokeStyle = O; g.lineWidth = 12; g.lineJoin = 'round'; g.stroke(); g.restore();
    const rg = g.createRadialGradient(CX - 100, cy - 200, 30, CX, cy - 40, rx + 80);
    rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.45, mix(BODY, LIGHT, 0.35)); rg.addColorStop(0.82, BODY); rg.addColorStop(1, mix(BODY, '#d6c2ba', 0.7));
    shape(); g.fillStyle = rg; g.fill();
    // 털 송이마다 옅은 볼록 빛
    for (const [x, y, r] of tufts) ellipse(g, x - r * 0.2, y - r * 0.3, r * 0.45, r * 0.25, 'rgba(255,255,255,0.7)', -0.4);
    // 얼굴판: 크림빛 둥근 판 · 옅은 테
    g.beginPath(); g.arc(CX, 652, 152, 0, TAU);
    const fg = g.createRadialGradient(CX - 40, 610, 20, CX, 652, 152); fg.addColorStop(0, '#fffdf4'); fg.addColorStop(1, mix(LIGHT, '#f2dcc0', 0.35));
    paint(g, fg, rgba(mix(O, LINE, 0.3), 0.55), 4);
    // 감은 눈 ◡◡ · 입 ω · 볼
    for (const s of [-1, 1]) { g.lineCap = 'round'; g.strokeStyle = LINE; g.lineWidth = 9; g.beginPath(); g.arc(CX + s * 58, 606, 32, Math.PI * 0.18, Math.PI * 0.82); g.stroke(); }
    g.lineWidth = 8; for (const s of [-1, 1]) { g.beginPath(); g.arc(CX + s * 17, 678, 17, Math.PI * 0.05, Math.PI * 0.95); g.stroke(); }
    for (const s of [-1, 1]) ellipse(g, CX + s * 108, 690, 30, 18, rgba(EAR, 0.75));
    // 귀: 몸 가장자리 위쪽에서 밖 · 아래로 처짐
    const EO = OUTLINE(EAR);
    for (const s of [-1, 1]) {
      g.save(); g.translate(CX + s * 300, 474); g.rotate(-s * 0.78);
      g.beginPath(); g.ellipse(0, 0, 60, 108, 0, 0, TAU); paint(g, vgrad(g, -108, 108, [[0, hex(EAR, 14)], [1, hex(EAR, -26)]]), EO, 6);
      ellipse(g, 0, 10, 34, 70, rgba(mix(EAR, '#ffffff', 0.4), 0.75));
      g.restore();
    }
    // 반짝 · 앞에 살짝 덮는 빛
    ellipse(g, CX - 175, cy - 150, 58, 30, 'rgba(255,255,255,0.6)', -0.65);
    ellipse(g, CX - 225, cy - 82, 13, 10, 'rgba(255,255,255,0.75)');
    g.save(); g.globalCompositeOperation = 'lighter'; glow(g, CX, cy, 340, LIGHT, 0.1); g.restore();
  },

  // ④ 리드 디퓨저: 둥근 네모 반투명 유리병 (어깨 · 목 · 입 테) · 호박빛 향액 · 나무 막대 여섯이 부채처럼
  reed_diffuser: (g, S_, item) => {
    const [GL, ST] = item.colors, O = '#93a3aa', LQ = '#c49a62';
    const tops = [[-210, 98], [-125, 56], [-42, 128], [36, 64], [120, 104], [202, 74]];
    const sticks = () => tops.forEach(([dx, ty]) => stick(g, [[CX + dx * 0.07, 908], [CX + dx, ty]], 13, ST, OUTLINE(ST), 0.25));
    sticks();
    // 병 윤곽
    const bottle = () => {
      g.beginPath(); g.moveTo(CX - 56, 522); g.lineTo(CX - 56, 556);
      g.bezierCurveTo(CX - 60, 600, CX - 166, 590, CX - 168, 655); g.lineTo(CX - 168, 878); g.quadraticCurveTo(CX - 168, 940, CX - 106, 940);
      g.lineTo(CX + 106, 940); g.quadraticCurveTo(CX + 168, 940, CX + 168, 878); g.lineTo(CX + 168, 655);
      g.bezierCurveTo(CX + 166, 590, CX + 60, 600, CX + 56, 556); g.lineTo(CX + 56, 522); g.closePath();
    };
    // 향액 (병 안 · 윗면 타원)
    g.save(); bottle(); g.clip();
    g.fillStyle = vgrad(g, 770, 940, [[0, rgba(LQ, 0.5)], [1, rgba(hex(LQ, -30), 0.65)]]); g.fillRect(CX - 170, 780, 340, 160);
    ellipse(g, CX, 780, 166, 22, rgba(hex(LQ, 30), 0.6));
    g.restore();
    // 유리: 옅은 칠 · 양옆 그늘 · 두꺼운 바닥 · 테두리
    bottle(); g.fillStyle = rgba(GL, 0.3); g.fill();
    g.save(); bottle(); g.clip();
    g.fillStyle = hgrad(g, CX - 168, CX + 168, [[0, rgba('#a6bac2', 0.45)], [0.22, rgba(GL, 0.05)], [0.75, rgba(GL, 0.05)], [1, rgba('#a6bac2', 0.5)]]); g.fillRect(CX - 170, 500, 340, 440);
    g.fillStyle = rgba('#d4e2e6', 0.45); g.fillRect(CX - 170, 904, 340, 40);
    line(g, [[CX - 150, 906], [CX + 150, 906]], 4, rgba('#ffffff', 0.5));
    g.restore();
    bottle(); g.lineJoin = 'round'; g.strokeStyle = O; g.lineWidth = 6; g.stroke();
    // 입 테 (위에서 보이는 고리)
    g.beginPath(); g.ellipse(CX, 520, 70, 19, 0, 0, TAU); paint(g, rgba(GL, 0.6), O, 5);
    ellipse(g, CX, 520, 50, 11, rgba('#6a7a80', 0.28));
    // 입 위로 나온 막대는 다시 앞에
    g.save(); g.beginPath(); g.rect(0, 0, 1024, 516); g.clip(); sticks(); g.restore();
    // 반짝
    shine(g, CX - 128, 690, CX - 128, 868, 16, 0.6);
    shine(g, CX - 100, 640, CX - 82, 624, 10, 0.5);
    shine(g, CX - 36, 532, CX - 36, 552, 8, 0.55);
    shine(g, CX + 132, 760, CX + 132, 820, 8, 0.35);
  },

  // ⑤ 압화 액자: 스스로 서는 나무 액자 (위 두께가 살짝 보임) · 미색 바탕 · 눌린 꽃 (주황 송이 · 노란 데이지 둘 · 초록 잎 · 마른 풀) · 묶은 줄기 · 옅은 유리 반사
  pressed_flower_frame: (g, S_, item) => {
    const [FR, BACK, F1, F2, F3] = item.colors, L = OUTLINE(FR), x0 = CX - 330, x1 = CX + 330, yT = 120, yB = 934, BW = 78;
    // 받침다리 끝 (뒤에서 살짝)
    poly(g, [[CX - 26, 880], [CX + 26, 880], [CX + 20, 912], [CX - 20, 912]]); paint(g, hex(FR, -40), L, 5);
    // 위 두께 (뒤로 기욺 · 위에서 보임)
    poly(g, [[x0 + 8, yT + 6], [x0 + 22, yT - 22], [x1 - 22, yT - 22], [x1 - 8, yT + 6]]); paint(g, vgrad(g, yT - 22, yT + 6, [[0, hex(FR, 40)], [1, hex(FR, 18)]]), L, 6);
    // 테 앞면
    rrect(g, x0, yT, x1 - x0, yB - yT, 16); paint(g, vgrad(g, yT, yB, [[0, hex(FR, 22)], [1, hex(FR, -22)]]), L, 7);
    // 나뭇결 (옅은 줄)
    g.save(); rrect(g, x0, yT, x1 - x0, yB - yT, 16); g.clip(); g.strokeStyle = rgba(hex(FR, -50), 0.18); g.lineWidth = 3;
    for (let i = 0; i < 7; i++) { const y = yT + 18 + i * 9 + rnd(i) * 4; g.beginPath(); g.moveTo(x0 + 20, y); g.quadraticCurveTo(CX, y + 6 * (rnd(i, 2) - 0.5), x1 - 20, y); g.stroke(); }
    for (let i = 0; i < 7; i++) { const y = yB - 70 + i * 9 + rnd(i, 3) * 4; g.beginPath(); g.moveTo(x0 + 20, y); g.quadraticCurveTo(CX, y + 6 * (rnd(i, 4) - 0.5), x1 - 20, y); g.stroke(); }
    g.restore();
    // 안쪽 턱 (비스듬한 테 안면) · 바탕
    const ix0 = x0 + BW, ix1 = x1 - BW, iyT = yT + BW, iyB = yB - BW;
    rrect(g, ix0 - 12, iyT - 12, ix1 - ix0 + 24, iyB - iyT + 24, 8); paint(g, hex(FR, -30), L, 5);
    rrect(g, ix0, iyT, ix1 - ix0, iyB - iyT, 4); paint(g, vgrad(g, iyT, iyB, [[0, hex(BACK, -10)], [0.15, BACK], [1, hex(BACK, -6)]]), hex(FR, -55), 4);
    // 눌린 꽃 (바탕 안으로 잘라 그림)
    g.save(); rrect(g, ix0, iyT, ix1 - ix0, iyB - iyT, 4); g.clip();
    // 테 그림자 (위 · 왼쪽 안쪽)
    g.fillStyle = vgrad(g, iyT, iyT + 40, [[0, rgba('#8a6a48', 0.25)], [1, rgba('#8a6a48', 0)]]); g.fillRect(ix0, iyT, ix1 - ix0, 40);
    g.fillStyle = hgrad(g, ix0, ix0 + 30, [[0, rgba('#8a6a48', 0.18)], [1, rgba('#8a6a48', 0)]]); g.fillRect(ix0, iyT, 30, iyB - iyT);
    const STEM = mix(F3, '#7a6a48', 0.4), FO = (c) => mix(OUTLINE(c), c, 0.35), BX = CX + 50, BY = 760;
    // 마른 풀 (깃털 모양 · 옅은 분홍 베이지)
    const GR = mix(F1, BACK, 0.55);
    for (const [ex, ey, a] of [[CX - 140, 300, -0.5], [CX - 70, 270, -0.25]]) {
      stick(g, [[BX - 6, BY], [(BX + ex) / 2 - 10, (BY + ey) / 2], [ex, ey]], 4, STEM, FO(STEM), 0);
      for (let k = 0; k < 9; k++) {
        const t = 0.45 + k * 0.06, px = BX + (ex - BX) * t - 6, py = BY + (ey - BY) * t;
        for (const s of [-1, 1]) petal(g, px + s * 12, py - 4, 6, 16, a + s * 0.6, GR, FO(GR), 2);
      }
    }
    // 줄기 묶음 (꽃 · 잎으로)
    const ends = [[CX - 80, 470], [CX + 20, 390], [CX + 120, 560], [CX + 130, 300], [CX - 140, 340], [CX - 30, 610]];
    for (const [ex, ey] of ends) stick(g, [[BX + (rnd(ex) - 0.5) * 16, BY + 40], [(BX + ex) / 2, (BY + ey) / 2 + 20], [ex, ey]], 5, STEM, FO(STEM), 0.2);
    // 잎
    leaf(g, CX - 140, 340, -2.2, 130, 30, F3);
    leaf(g, CX + 130, 300, -1.25, 120, 26, F3);
    leaf(g, CX - 30, 610, -2.8, 110, 26, hex(F3, -12));
    leaf(g, CX + 120, 560, -0.5, 100, 24, hex(F3, 10));
    leaf(g, CX + 40, 520, -1.0, 90, 20, hex(F3, -6));
    // 주황 송이: 작은 둥근 꽃잎 뭉치
    for (let i = 0; i < 13; i++) {
      const a = i * 2.4, r = 8 + Math.sqrt(i / 13) * 58, c = i % 3 ? F1 : hex(F1, -20);
      g.beginPath(); g.arc(CX - 80 + Math.cos(a) * r, 470 + Math.sin(a) * r * 0.85, 30 - i * 0.6, 0, TAU); paint(g, vgrad(g, 440, 520, [[0, hex(c, 16)], [1, hex(c, -10)]]), FO(F1), 3);
    }
    // 노란 데이지 둘
    for (const [x, y, k] of [[CX + 20, 390, 1], [CX + 120, 560, 0.85]]) {
      for (let p = 0; p < 8; p++) { const a = (p / 8) * TAU + 0.2; petal(g, x + Math.cos(a) * 40 * k, y + Math.sin(a) * 40 * k, 15 * k, 34 * k, a + Math.PI / 2, F2, FO(F2), 3); }
      g.beginPath(); g.arc(x, y, 20 * k, 0, TAU); paint(g, hex(F2, -60), FO(hex(F2, -60)), 3);
      ellipse(g, x - 5 * k, y - 6 * k, 6 * k, 4 * k, rgba('#ffffff', 0.45));
    }
    // 작은 꽃봉오리
    for (const [x, y] of [[CX - 170, 560], [CX + 175, 420], [CX - 40, 280]]) { g.beginPath(); g.arc(x, y, 13, 0, TAU); paint(g, F1, FO(F1), 3); }
    // 묶은 끈 (매듭)
    const TW = hex(FR, -10);
    rrect(g, BX - 26, BY + 20, 52, 20, 8); paint(g, TW, L, 3);
    for (const s of [-1, 1]) petal(g, BX + s * 26, BY + 30, 9, 18, s * 1.1, TW, L, 3);
    // 유리 반사
    g.fillStyle = rgba('#ffffff', 0.08); g.fillRect(ix0, iyT, ix1 - ix0, iyB - iyT);
    shine(g, ix0 + 40, iyT + 180, ix0 + 180, iyT + 30, 26, 0.35);
    shine(g, ix0 + 60, iyT + 260, ix0 + 250, iyT + 60, 10, 0.3);
    shine(g, ix1 - 120, iyB - 30, ix1 - 20, iyB - 140, 14, 0.25);
    g.restore();
    // 테 윗면 빛 한 줄
    shine(g, x0 + 24, yT + 20, x1 - 24, yT + 20, 6, 0.3);
    shine(g, x0 + 18, yT + 30, x0 + 18, yB - 30, 5, 0.22);
  },

  // ⑧ 원목 랜턴: 받침판 · 네 기둥 (뒤 기둥 · 바닥이 유리 너머로) · 반투명 유리 · 크림색 초 + 불꽃 빛 · 위 판 · 낮은 네모 지붕 · 꼭지 · 둥근 고리
  wood_lantern: (g, S_, item) => {
    const [WD, GL, LIGHT] = item.colors, L = OUTLINE(WD), yB = 936, yBase = 880, yTop = 412, X = 250;
    const wood = (y0, y1, d = 0) => vgrad(g, y0, y1, [[0, hex(WD, 26 + d)], [1, hex(WD, -18 + d)]]);
    glow(g, CX, 650, 450, LIGHT, 0.6);
    // 안쪽: 뒤 기둥 · 바닥 윗면 · 뒤 위 가로대
    for (const s of [-1, 1]) { rrect(g, CX + s * 176 - 16, yTop - 10, 32, yBase - yTop - 10, 6); paint(g, wood(yTop, yBase, -30), L, 4); }
    poly(g, [[CX - 210, yBase], [CX - 176, yBase - 26], [CX + 176, yBase - 26], [CX + 210, yBase]]); paint(g, vgrad(g, yBase - 26, yBase, [[0, hex(WD, 10)], [1, hex(WD, 34)]]), L, 4);
    // 초 · 불꽃 · 안 빛
    const cy0 = 870, cy1 = 700, cr = 82;
    glow(g, CX, 640, 230, LIGHT, 0.75);
    g.beginPath(); g.moveTo(CX - cr, cy1); g.lineTo(CX - cr, cy0 - 4); g.ellipse(CX, cy0 - 4, cr, 18, 0, Math.PI, 0, true); g.lineTo(CX + cr, cy1); g.closePath();
    paint(g, hgrad(g, CX - cr, CX + cr, [[0, '#f2e2c8'], [0.35, '#fffaf0'], [1, '#e8d2b0']]), '#c8a882', 5);
    g.beginPath(); g.ellipse(CX, cy1, cr, 18, 0, 0, TAU); paint(g, '#fff4dc', '#c8a882', 4);
    ellipse(g, CX, cy1, 34, 7, rgba('#e8c890', 0.6));
    line(g, [[CX, cy1], [CX + 2, cy1 - 22]], 5, '#5a4a3a');
    glow(g, CX, cy1 - 60, 110, LIGHT, 0.9);
    g.beginPath(); g.moveTo(CX, cy1 - 118); g.bezierCurveTo(CX + 30, cy1 - 70, CX + 28, cy1 - 26, CX, cy1 - 22); g.bezierCurveTo(CX - 28, cy1 - 26, CX - 30, cy1 - 70, CX, cy1 - 118); g.closePath();
    paint(g, vgrad(g, cy1 - 118, cy1 - 22, [[0, '#ffe9a8'], [0.6, LIGHT], [1, '#ffb860']]), '#e8a050', 4);
    g.beginPath(); g.ellipse(CX, cy1 - 48, 10, 20, 0, 0, TAU); g.fillStyle = '#fffbe8'; g.fill();
    // 유리 (앞 · 옅은 노을빛)
    rrect(g, CX - 214, yTop, 428, yBase - yTop, 4);
    g.fillStyle = vgrad(g, yTop, yBase, [[0, rgba(GL, 0.3)], [0.55, rgba(mix(GL, LIGHT, 0.5), 0.26)], [1, rgba(GL, 0.4)]]); g.fill();
    // 받침판 (앞 · 둥근 모서리)
    rrect(g, CX - X, yBase, X * 2, yB - yBase, 12); paint(g, wood(yBase, yB), L, 6);
    shine(g, CX - X + 20, yBase + 12, CX + X - 20, yBase + 12, 5, 0.3);
    // 앞 기둥 둘
    for (const s of [-1, 1]) { rrect(g, CX + s * 210 - 30, yTop - 6, 60, yBase - yTop + 12, 8); paint(g, hgrad(g, CX + s * 210 - 30, CX + s * 210 + 30, [[0, hex(WD, 22)], [1, hex(WD, -22)]]), L, 6); }
    // 위 판: 윗면 띠 · 앞면
    poly(g, [[CX - X, 352], [CX - X + 26, 330], [CX + X - 26, 330], [CX + X, 352]]); paint(g, hex(WD, 40), L, 5);
    rrect(g, CX - X, 350, X * 2, yTop - 350 + 6, 10); paint(g, wood(350, yTop + 6, 6), L, 6);
    // 지붕 (네모뿔 · 앞면 · 위로 갈수록 좁음)
    poly(g, [[CX - X + 26, 332], [CX - 64, 262], [CX + 64, 262], [CX + X - 26, 332]]); paint(g, vgrad(g, 262, 332, [[0, hex(WD, 30)], [1, hex(WD, -10)]]), L, 6);
    // 꼭지 · 고리
    rrect(g, CX - 40, 230, 80, 38, 12); paint(g, wood(230, 268), L, 5);
    g.save(); g.lineCap = 'round';
    g.strokeStyle = L; g.lineWidth = 38; g.beginPath(); g.arc(CX, 160, 62, Math.PI * 0.62, Math.PI * 2.38); g.stroke();
    g.strokeStyle = hex(WD, -6); g.lineWidth = 26; g.beginPath(); g.arc(CX, 160, 62, Math.PI * 0.62, Math.PI * 2.38); g.stroke();
    g.strokeStyle = rgba('#ffffff', 0.35); g.lineWidth = 7; g.beginPath(); g.arc(CX, 160, 60, Math.PI * 1.1, Math.PI * 1.5); g.stroke();
    g.restore();
    // 유리 반사 · 위 판 빛 · 앞에 살짝 덮는 빛
    shine(g, CX - 160, yTop + 40, CX - 160, yBase - 60, 16, 0.5);
    shine(g, CX - 128, yTop + 60, CX - 128, yTop + 200, 7, 0.45);
    shine(g, CX + 150, yBase - 160, CX + 150, yBase - 50, 8, 0.3);
    shine(g, CX - X + 22, 366, CX + X - 22, 366, 5, 0.32);
    g.save(); g.globalCompositeOperation = 'lighter'; glow(g, CX, 640, 280, LIGHT, 0.12); g.restore();
  },

  // ⑪ 티 트레이 세트: 금빛 네모 쟁반 (위에서 보인 윗면 · 낮은 테 · 앞면 · 결 무늬) · 흰 티포트 (분홍 뚜껑 · 분홍 소용돌이 · 주둥이 · 손잡이) · 커피잔 둘
  tea_tray_set: (g, S_, item) => {
    const [TR, POT, LID, CUP, COF] = item.colors, TL = OUTLINE(TR), PO = '#b3a7a6', LO = OUTLINE(LID);
    // 쟁반: 테 윗면 (사다리꼴) · 안 바닥 · 안쪽 테 면 · 앞면
    const fy = 596, ny = 862, fx = 352, nx = 420;
    poly(g, [[CX - fx, fy], [CX + fx, fy], [CX + nx, ny], [CX - nx, ny]]); paint(g, hex(TR, 30), TL, 6);
    const ify = 632, iny = 836, ifx = 318, inx = 384;
    poly(g, [[CX - ifx, ify], [CX + ifx, ify], [CX + inx, iny], [CX - inx, iny]]); paint(g, vgrad(g, ify, iny, [[0, hex(TR, -26)], [1, hex(TR, 4)]]), hex(TR, -60), 4);
    poly(g, [[CX - fx + 12, fy + 6], [CX + fx - 12, fy + 6], [CX + ifx, ify], [CX - ifx, ify]]); paint(g, hex(TR, -36));
    // 결 (바닥 세로 줄 · 옅게)
    g.save(); poly(g, [[CX - ifx, ify], [CX + ifx, ify], [CX + inx, iny], [CX - inx, iny]]); g.clip();
    g.strokeStyle = rgba(hex(TR, -70), 0.22); g.lineWidth = 3;
    for (let i = 1; i < 12; i++) { const t = i / 12; g.beginPath(); g.moveTo(CX - ifx + 2 * ifx * t, ify); g.lineTo(CX - inx + 2 * inx * t, iny); g.stroke(); }
    g.restore();
    // 앞면
    g.beginPath(); g.moveTo(CX - nx, ny); g.lineTo(CX + nx, ny); g.lineTo(CX + nx - 4, 924); g.quadraticCurveTo(CX + nx - 6, 938, CX + nx - 22, 938); g.lineTo(CX - nx + 22, 938); g.quadraticCurveTo(CX - nx + 6, 938, CX - nx + 4, 924); g.closePath();
    paint(g, vgrad(g, ny, 938, [[0, hex(TR, 6)], [1, hex(TR, -34)]]), TL, 6);
    shine(g, CX - nx + 24, ny + 14, CX + nx - 24, ny + 14, 5, 0.35);
    shine(g, CX - fx + 30, fy + 2, CX + fx - 30, fy + 2, 4, 0.4);
    // 커피잔 하나 (바닥 가운데 (x, by) · 크기 k)
    const cup = (x, by, k) => {
      const tw = 82 * k, bw = 66 * k, h = 140 * k, ty = by - h;
      // 손잡이 (오른쪽 고리)
      g.save(); g.lineCap = 'round';
      g.strokeStyle = PO; g.lineWidth = 30 * k; g.beginPath(); g.arc(x + tw - 6 * k, ty + h * 0.45, 34 * k, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
      g.strokeStyle = CUP; g.lineWidth = 17 * k; g.beginPath(); g.arc(x + tw - 6 * k, ty + h * 0.45, 34 * k, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
      g.restore();
      g.beginPath(); g.moveTo(x - tw, ty); g.lineTo(x - bw, by - 6 * k); g.ellipse(x, by - 6 * k, bw, 16 * k, 0, Math.PI, 0, true); g.lineTo(x + tw, ty); g.closePath();
      paint(g, hgrad(g, x - tw, x + tw, [[0, hex(CUP, -26)], [0.3, '#ffffff'], [0.75, CUP], [1, hex(CUP, -34)]]), PO, 6);
      g.beginPath(); g.ellipse(x, ty, tw, 22 * k, 0, 0, TAU); paint(g, '#ffffff', PO, 6);
      g.beginPath(); g.ellipse(x, ty + 5 * k, tw - 12 * k, 15 * k, 0, 0, TAU); paint(g, vgrad(g, ty - 10 * k, ty + 20 * k, [[0, hex(COF, -24)], [1, hex(COF, 18)]]));
      ellipse(g, x - 26 * k, ty + 2 * k, 14 * k, 4 * k, rgba('#ffffff', 0.35));
      shine(g, x - tw * 0.55, ty + 34 * k, x - bw * 0.6, by - 30 * k, 9 * k, 0.6);
    };
    // 티포트 (뒤오른쪽)
    const px = CX + 98, pcy = 570, prx = 172, pry = 192;
    // 손잡이 (오른쪽 C 고리)
    g.save(); g.lineCap = 'round';
    g.strokeStyle = PO; g.lineWidth = 46; g.beginPath(); g.arc(px + 168, 560, 82, -Math.PI * 0.55, Math.PI * 0.45); g.stroke();
    g.strokeStyle = POT; g.lineWidth = 32; g.beginPath(); g.arc(px + 168, 560, 82, -Math.PI * 0.55, Math.PI * 0.45); g.stroke();
    g.restore();
    // 주둥이 (왼쪽 위로 가늘게)
    g.beginPath(); g.moveTo(px - 140, 650); g.bezierCurveTo(px - 210, 640, px - 230, 560, px - 280, 456); g.lineTo(px - 250, 444); g.bezierCurveTo(px - 210, 520, px - 180, 560, px - 130, 560); g.closePath();
    paint(g, hgrad(g, px - 280, px - 130, [[0, hex(POT, -20)], [0.5, '#ffffff'], [1, hex(POT, -10)]]), PO, 6);
    g.beginPath(); g.ellipse(px - 265, 450, 18, 9, -0.4, 0, TAU); paint(g, hex(POT, -40), PO, 4);
    // 굽 · 몸
    g.beginPath(); g.ellipse(px, pcy + pry - 12, 98, 24, 0, 0, TAU); paint(g, hex(POT, -22), PO, 5);
    g.beginPath(); g.ellipse(px, pcy, prx, pry, 0, 0, TAU);
    const pg = g.createRadialGradient(px - 60, pcy - 70, 20, px, pcy, prx + 20); pg.addColorStop(0, '#ffffff'); pg.addColorStop(0.6, POT); pg.addColorStop(1, mix(POT, '#c8bcbc', 0.75));
    paint(g, pg, PO, 6);
    // 소용돌이 무늬 (분홍 나선)
    const sp = [];
    for (let i = 0; i <= 60; i++) { const t = i / 60, a = t * Math.PI * 4.6, r = 6 + t * 70; sp.push([px + Math.cos(a) * r, 618 + Math.sin(a) * r * 0.9]); }
    line(g, sp, 15, hex(LID, -18)); line(g, sp, 9, LID);
    // 뚜껑: 테 · 볼록 뚜껑 · 꼭지
    g.beginPath(); g.ellipse(px, 392, 116, 30, 0, 0, TAU); paint(g, vgrad(g, 362, 422, [[0, hex(LID, 16)], [1, hex(LID, -20)]]), LO, 6);
    g.beginPath(); g.moveTo(px - 108, 390); g.bezierCurveTo(px - 104, 310, px - 50, 296, px, 296); g.bezierCurveTo(px + 50, 296, px + 104, 310, px + 108, 390); g.ellipse(px, 390, 108, 24, 0, 0, Math.PI); g.closePath();
    paint(g, vgrad(g, 296, 414, [[0, hex(LID, 24)], [1, hex(LID, -14)]]), LO, 6);
    g.beginPath(); g.arc(px, 270, 40, 0, TAU); paint(g, vgrad(g, 230, 310, [[0, hex(LID, 28)], [1, hex(LID, -18)]]), LO, 6);
    ellipse(g, px - 14, 256, 13, 8, 'rgba(255,255,255,0.75)', -0.5);
    shine(g, px - 70, 340, px - 40, 318, 10, 0.5);
    // 몸 반짝
    ellipse(g, px - 92, pcy - 92, 36, 20, 'rgba(255,255,255,0.75)', -0.7);
    // 커피잔 둘 (뒤왼쪽 → 앞)
    cup(CX - 250, 752, 0.95);
    cup(CX - 92, 832, 1.05);
  },

  // ⑫ 케이크 상자 더미: 뚜껑 덮은 빨간 상자 (윗면 · 뚜껑 띠 · 몸) 위에 살짝 돌린 분홍 케이크 상자 (구멍 손잡이 판) · 분홍 상자 앞 손글씨 라벨 (읽히는 글씨 없음)
  cake_box_stack: (g, S_, item) => {
    const [RED, PINK, LABEL] = item.colors, RL = OUTLINE(RED), PL = mix(OUTLINE(PINK), PINK, 0.15), INK = '#8a5a5a';
    // 빨간 상자: 몸 (앞) · 뚜껑 윗면 · 뚜껑 앞 띠
    rrect(g, CX - 376, 730, 752, 206, 14); paint(g, vgrad(g, 730, 936, [[0, hex(RED, -6)], [1, hex(RED, -40)]]), RL, 7);
    poly(g, [[CX - 395, 648], [CX - 352, 520], [CX + 352, 520], [CX + 395, 648]]); paint(g, vgrad(g, 520, 648, [[0, hex(RED, 8)], [1, hex(RED, 26)]]), RL, 7);
    rrect(g, CX - 398, 640, 796, 92, 14); paint(g, vgrad(g, 640, 732, [[0, hex(RED, 14)], [1, hex(RED, -22)]]), RL, 7);
    shine(g, CX - 372, 656, CX + 372, 656, 6, 0.3);
    shine(g, CX - 340, 536, CX + 300, 536, 5, 0.22);
    // 분홍 상자 그림자 (뚜껑 위)
    g.save(); g.filter = 'blur(10px)'; poly(g, [[CX - 300, 668], [CX + 236, 640], [CX + 210, 590], [CX - 320, 610]]); g.fillStyle = rgba(hex(RED, -80), 0.35); g.fill(); g.restore();
    // 분홍 상자: 앞면 (오른쪽이 살짝 뒤로) · 왼옆 · 윗면 · 손잡이 판
    const fl = [CX - 282, 654], fr = [CX + 230, 628], H = 236, dx = -44, dy = -106, k = (fr[1] - fl[1]) / (fr[0] - fl[0]);
    poly(g, [[fl[0], fl[1] - H], [fl[0] + dx, fl[1] - H + dy], [fl[0] + dx, fl[1] + dy], fl]); paint(g, vgrad(g, fl[1] - H + dy, fl[1], [[0, hex(PINK, -24)], [1, hex(PINK, -44)]]), PL, 6);
    poly(g, [[fl[0], fl[1] - H], [fr[0], fr[1] - H], [fr[0] + dx, fr[1] - H + dy], [fl[0] + dx, fl[1] - H + dy]]); paint(g, vgrad(g, fr[1] - H + dy, fl[1] - H, [[0, hex(PINK, 6)], [1, hex(PINK, 22)]]), PL, 6);
    // 윗면 가운데 접힌 줄
    line(g, [[fl[0] + dx / 2 + 8, fl[1] - H + dy / 2], [fr[0] + dx / 2 - 8, fr[1] - H + dy / 2]], 4, rgba(hex(PINK, -50), 0.5));
    // 손잡이 판 (윗면 가운데에 세움 · 구멍)
    g.save(); g.translate((fl[0] + fr[0]) / 2 + dx / 2, (fl[1] + fr[1]) / 2 - H + dy / 2 + 4); g.transform(1, k, 0, 1, 0, 0);
    rrect(g, -140, -96, 280, 100, 26); paint(g, vgrad(g, -96, 4, [[0, hex(PINK, 22)], [1, hex(PINK, -4)]]), PL, 6);
    g.beginPath(); g.ellipse(0, -52, 70, 17, 0, 0, TAU); paint(g, hex(PINK, -30), PL, 4);
    shine(g, -118, -80, 118, -80, 5, 0.4);
    g.restore();
    // 앞면 (기울기 k 로 기운 사각) · 라벨 · 낙서
    g.save(); g.translate(fl[0], fl[1]); g.transform(1, k, 0, 1, 0, 0);
    const FW = fr[0] - fl[0];
    rrect(g, 0, -H, FW, H, 8); paint(g, vgrad(g, -H, 0, [[0, hex(PINK, 14)], [1, hex(PINK, -16)]]), PL, 7);
    rrect(g, 0, -H, FW, 22, 6); paint(g, rgba(hex(PINK, -30), 0.35));
    shine(g, 18, -H + 36, FW - 18, -H + 36, 5, 0.35);
    const lx = FW / 2 - 140, ly = -H + 66;
    rrect(g, lx, ly, 280, 120, 12); paint(g, vgrad(g, ly, ly + 120, [[0, LABEL], [1, hex(LABEL, -16)]]), mix(OUTLINE(PINK), '#8a6a6a', 0.3), 5);
    const wave = (x0, x1, y, amp, n, seed) => Array.from({ length: n }, (_, i) => { const t = i / (n - 1); return [x0 + (x1 - x0) * t, y + Math.sin(t * Math.PI * (n / 2.2)) * amp + (rnd(i, seed) - 0.5) * amp * 0.7]; });
    line(g, wave(lx + 34, lx + 236, ly + 46, 12, 14, 3), 7, INK);
    line(g, wave(lx + 34, lx + 150, ly + 84, 9, 9, 5), 6, INK);
    line(g, [[lx + 168, ly + 92], [lx + 228, ly + 82]], 5, rgba(INK, 0.7));
    g.restore();
  },
};
