// 논현 가구 그림 [벽 장식]: 마크라메 태피스트리 · 화이트 로즈 드라이 스웨그 · 솔방울 가랜드 · 드라이플라워 집게 가랜드 · 벽걸이 청소도구 걸이 · 화이트 벽 스위치
//  정면에서 살짝 위로 · 아래 끝 y ≈ 940 · 나무 · 끈 · 꽃은 따뜻한 짙은 선 · 흰 스위치 · 못은 차가운 회색 선
import { TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse } from './kit.js';

const CX = 512;
// 흰 물건 · 쇠 테두리 (차가운 회색)
const COOL = '#9ea4ad';
// 칠 + 테두리 (지금 경로)
const paint = (g, fill, c, w = 6) => { g.fillStyle = fill; g.fill(); if (c) { g.lineJoin = 'round'; g.strokeStyle = c; g.lineWidth = w; g.stroke(); } };
// 선 (둥근 끝)
const line = (g, pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
// 점 목록을 부드러운 곡선 경로로 (중점 2차 곡선)
function curve(g, pts) {
  g.beginPath(); g.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  g.lineTo(...pts[pts.length - 1]);
}
// 테두리 있는 끈 · 줄기 (부드러운 곡선): 짙은 선 → 색 → 위 빛
function rope(g, pts, w, c, o = OUTLINE(c), ow = 4, hi = 0.25) {
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  curve(g, pts); g.strokeStyle = o; g.lineWidth = w + ow * 2; g.stroke();
  g.strokeStyle = c; g.lineWidth = w; g.stroke();
  if (hi) { g.translate(-w * 0.18, -w * 0.12); curve(g, pts); g.strokeStyle = rgba('#ffffff', hi); g.lineWidth = w * 0.3; g.stroke(); }
  g.restore();
}
// 뾰족한 잎 (밑 (x, y) 에서 각 a 로 len) · 가운데 잎맥
function leaf(g, x, y, a, len, wid, c, o = OUTLINE(c), w = 4) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.3, -wid, len * 0.75, -wid * 0.8, len, 0); g.bezierCurveTo(len * 0.75, wid * 0.8, len * 0.3, wid, 0, 0); g.closePath();
  paint(g, hgrad(g, 0, len, [[0, hex(c, -16)], [1, hex(c, 16)]]), o, w);
  g.strokeStyle = rgba(hex(c, -45), 0.5); g.lineWidth = 2.5; g.beginPath(); g.moveTo(len * 0.08, 0); g.lineTo(len * 0.85, 0); g.stroke();
  g.restore();
}
// 둥근 알 (열매 · 꽃송이 · 매듭): 왼쪽 위 빛 · 테두리
function ball(g, x, y, r, c, o = OUTLINE(c), w = 4, hi = 0.6) {
  g.beginPath(); g.arc(x, y, r, 0, TAU);
  const rg = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r); rg.addColorStop(0, hex(c, 30)); rg.addColorStop(0.6, c); rg.addColorStop(1, hex(c, -30));
  paint(g, rg, o, w);
  if (hi) ellipse(g, x - r * 0.35, y - r * 0.42, r * 0.28, r * 0.17, rgba('#ffffff', hi), -0.6);
}
// 벽 못 (둥근 쇠 머리)
function nail(g, x, y, r = 16) {
  g.beginPath(); g.arc(x, y, r, 0, TAU); paint(g, vgrad(g, y - r, y + r, [[0, '#a2a2aa'], [1, '#5a5a62']]), '#3a3a40', 5);
  ellipse(g, x - r * 0.35, y - r * 0.35, r * 0.4, r * 0.28, 'rgba(255,255,255,0.7)');
}
// 나비 리본 (고리 둘 · 꼬리 둘 · 매듭): 가운데 (x, y) · 크기 k
function bow(g, x, y, k, c) {
  const o = OUTLINE(c);
  for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + s * 30 * k, y + 50 * k, x + s * 40 * k, y + 80 * k, x + s * 52 * k, y + 96 * k);
    g.lineTo(x + s * 26 * k, y + 100 * k); g.bezierCurveTo(x + s * 18 * k, y + 70 * k, x + s * 8 * k, y + 40 * k, x, y); g.closePath();
    paint(g, vgrad(g, y, y + 100 * k, [[0, hex(c, 10)], [1, hex(c, -22)]]), o, 4);
  }
  for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + s * 30 * k, y - 50 * k, x + s * 80 * k, y - 34 * k, x + s * 70 * k, y + 2 * k);
    g.bezierCurveTo(x + s * 62 * k, y + 30 * k, x + s * 24 * k, y + 14 * k, x, y); g.closePath();
    paint(g, vgrad(g, y - 40 * k, y + 20 * k, [[0, hex(c, 22)], [1, hex(c, -16)]]), o, 4);
    g.beginPath(); g.ellipse(x + s * 44 * k, y - 4 * k, 12 * k, 7 * k, s * 0.3, 0, TAU); g.fillStyle = rgba(hex(c, -50), 0.45); g.fill();
  }
  g.beginPath(); g.ellipse(x, y, 18 * k, 15 * k, 0, 0, TAU); paint(g, vgrad(g, y - 15 * k, y + 15 * k, [[0, hex(c, 24)], [1, hex(c, -18)]]), o, 4);
}
// 솔방울 (꼭지 (x, y) 에서 아래로 · 위가 넓고 아래 뾰족 · 비늘 줄)
function pinecone(g, x, y, r, c) {
  const o = OUTLINE(c), h = r * 2.3;
  line(g, [[x, y - r * 0.4], [x, y + r * 0.2]], r * 0.28, hex(c, -40));
  const shape = () => { g.beginPath(); g.moveTo(x, y + h); g.bezierCurveTo(x - r * 0.55, y + h * 0.88, x - r * 1.02, y + h * 0.6, x - r, y + h * 0.32); g.bezierCurveTo(x - r * 0.98, y - h * 0.06, x + r * 0.98, y - h * 0.06, x + r, y + h * 0.32); g.bezierCurveTo(x + r * 1.02, y + h * 0.6, x + r * 0.55, y + h * 0.88, x, y + h); g.closePath(); };
  shape(); paint(g, hgrad(g, x - r, x + r, [[0, hex(c, -10)], [0.4, hex(c, 22)], [1, hex(c, -34)]]), o, 5);
  // 비늘: 엇갈린 둥근 끝 (줄마다 아래로 볼록)
  g.save(); shape(); g.clip();
  for (let row = 0; row < 6; row++) {
    const yy = y + h * (0.14 + row * 0.15), wd = r * (1 - Math.max(0, row - 2) * 0.2), n = row % 2 ? 3 : 4;
    for (let i = 0; i < n; i++) {
      const xx = x - wd + ((i + (row % 2 ? 1 : 0.5)) * 2 * wd) / (n + (row % 2 ? 1 : 0));
      g.beginPath(); g.ellipse(xx, yy, wd / n + 4, r * 0.22, 0, 0, Math.PI); g.fillStyle = rgba(hex(c, -34), 0.55); g.fill();
      g.beginPath(); g.ellipse(xx, yy - 3, wd / n, r * 0.16, 0, 0, Math.PI); g.fillStyle = rgba(hex(c, 30), 0.5); g.fill();
    }
  }
  g.restore();
}

export const WALL_DECOR_PAINTERS = {
  // ㉔ 마크라메 태피스트리: 못 · 끈 삼각 고리 · 원목 막대 · 크림 직물 (위 매듭 줄 · 다이아 무늬 띠 · U 자 끈 두 줄 · 세로 결) · V 자로 긴 술
  macrame_tapestry: (g, S_, item) => {
    const [CORD, SHADE, ROD] = item.colors, CO = OUTLINE(SHADE), RO = OUTLINE(ROD), RY = 196, W = 186, SIDE = 560, TIP = 760;
    // 매다는 끈 · 못
    for (const s of [-1, 1]) rope(g, [[CX, 66], [CX + s * 120, 130], [CX + s * 236, RY]], 6, SHADE, CO, 3, 0);
    nail(g, CX, 64, 18);
    // 술 (몸판 뒤): V 자 끝에서 아래로 · 가운데가 가장 김
    const tas = [];
    for (let i = 0; i < 9; i++) { const t = (i - 4) / 4, x = CX + t * (W - 16), top = SIDE + (1 - Math.abs(t)) * (TIP - SIDE) - 30; tas.push([x, top, 150 + (1 - Math.abs(t)) * 150, i]); }
    tas.sort((a, b) => a[2] - b[2]).forEach(([x, top, len, i]) => {
      const c = i % 2 ? SHADE : CORD, bot = Math.min(BASE_Y - 4, top + len + 30);
      g.beginPath(); g.moveTo(x - 15, top); g.bezierCurveTo(x - 18, top + len * 0.4, x - 26, bot - 30, x - 20, bot - 6);
      g.quadraticCurveTo(x, bot + 4, x + 20, bot - 6); g.bezierCurveTo(x + 26, bot - 30, x + 18, top + len * 0.4, x + 15, top); g.closePath();
      paint(g, vgrad(g, top, bot, [[0, hex(c, 6)], [1, hex(c, -18)]]), CO, 5);
      for (let k = -1; k <= 1; k++) line(g, [[x + k * 7, top + 34], [x + k * 11, bot - 14]], 2.5, rgba(hex(SHADE, -40), 0.4));
      // 감은 띠
      rrect(g, x - 19, top + 6, 38, 22, 9); paint(g, vgrad(g, top + 6, top + 28, [[0, hex(SHADE, 10)], [1, hex(SHADE, -20)]]), CO, 4);
    });
    // 몸판: 위 네모 · 아래 V
    const body = () => { g.beginPath(); g.moveTo(CX - W, RY + 8); g.lineTo(CX + W, RY + 8); g.lineTo(CX + W, SIDE); g.quadraticCurveTo(CX + W * 0.5, SIDE + (TIP - SIDE) * 0.52, CX, TIP); g.quadraticCurveTo(CX - W * 0.5, SIDE + (TIP - SIDE) * 0.52, CX - W, SIDE); g.closePath(); };
    body(); paint(g, vgrad(g, RY, TIP, [[0, hex(CORD, 8)], [1, hex(CORD, -16)]]), CO, 6);
    g.save(); body(); g.clip();
    // 세로 결 (아래쪽)
    for (let i = 0; i < 15; i++) { const x = CX - W + 12 + i * ((2 * W - 24) / 14); line(g, [[x, 410], [x, TIP]], 3, rgba(hex(SHADE, -30), 0.35)); }
    // 다이아 무늬 띠: 엇갈린 사선 + 매듭 알
    g.fillStyle = rgba(SHADE, 0.6); g.fillRect(CX - W, 250, 2 * W, 150);
    for (let i = -6; i <= 6; i++) {
      const x = CX + i * 58;
      line(g, [[x - 75, 250], [x + 75, 400]], 14, rgba(hex(SHADE, -26), 0.7)); line(g, [[x + 75, 250], [x - 75, 400]], 14, rgba(hex(SHADE, -26), 0.7));
      line(g, [[x - 75, 250], [x + 75, 400]], 8, hex(CORD, 6)); line(g, [[x + 75, 250], [x - 75, 400]], 8, hex(CORD, 6));
    }
    for (let r = 0; r < 3; r++) for (let i = -4; i <= 4; i++) { const x = CX + i * 58 + (r % 2 ? 29 : 0), y = 268 + r * 57; if (Math.abs(x - CX) < W - 14) { g.beginPath(); g.ellipse(x, y, 20, 15, 0, 0, TAU); paint(g, vgrad(g, y - 15, y + 15, [[0, hex(CORD, 14)], [1, hex(SHADE, -6)]]), rgba(CO, 0.7), 3); } }
    g.restore();
    // 띠 위 · 아래 가로 매듭 줄
    for (const y of [250, 402]) for (let i = 0; i < 12; i++) { const x = CX - W + 16 + i * ((2 * W - 32) / 11); g.beginPath(); g.ellipse(x, y, 17, 11, 0, 0, TAU); paint(g, vgrad(g, y - 11, y + 11, [[0, hex(CORD, 10)], [1, hex(SHADE, -10)]]), CO, 3); }
    // U 자로 늘어진 끈 두 줄
    rope(g, [[CX - W + 14, 440], [CX - W * 0.6, 560], [CX, 600], [CX + W * 0.6, 560], [CX + W - 14, 440]], 13, SHADE, CO, 3);
    rope(g, [[CX - W + 40, 452], [CX - W * 0.45, 520], [CX, 540], [CX + W * 0.45, 520], [CX + W - 40, 452]], 11, hex(CORD, 6), CO, 3);
    // 원목 막대 · 막대에 감은 고리 매듭
    rrect(g, CX - 262, RY - 17, 524, 34, 17); paint(g, vgrad(g, RY - 17, RY + 17, [[0, hex(ROD, 30)], [0.5, ROD], [1, hex(ROD, -30)]]), RO, 6);
    line(g, [[CX - 240, RY - 7], [CX + 240, RY - 7]], 5, rgba('#ffffff', 0.35));
    for (let i = 0; i < 10; i++) { const x = CX - W + 18 + i * ((2 * W - 36) / 9); g.beginPath(); g.ellipse(x, RY + 6, 15, 24, 0, 0, TAU); paint(g, vgrad(g, RY - 18, RY + 30, [[0, hex(CORD, 12)], [1, hex(SHADE, -8)]]), CO, 4); }
  },

  // ㉕ 화이트 로즈 드라이 스웨그: 못 · 마끈 고리 · 위로 곧은 마른 줄기 묶음 · 마끈 나비 리본 · 아래로 퍼지는 흰 장미 송이 (겹꽃잎 소용돌이) · 마른 잎
  white_rose_swag: (g, S_, item) => {
    const [ROSE, SHADE, LEAF, RIB] = item.colors, STEM = '#8e9470', TIE = 360, RO = mix(OUTLINE(SHADE), COOL, 0.25);
    // 못 · 마끈 고리 (줄기 뒤)
    for (const s of [-1, 1]) rope(g, [[CX, 92], [CX + s * 22, 220], [CX + s * 26, TIE - 10]], 5, RIB, OUTLINE(RIB), 3, 0);
    nail(g, CX, 88);
    // 줄기: 묶은 곳 위로 곧게 (살짝 부채)
    for (let i = 0; i < 6; i++) {
      const t = (i - 2.5) / 2.5, tx = CX + t * 70, ty = 150 + Math.abs(t) * 40 - rnd(i) * 30;
      rope(g, [[CX + t * 14, TIE + 30], [CX + t * 40, (TIE + ty) / 2], [tx, ty]], 11, i % 2 ? STEM : hex(STEM, -14), OUTLINE(STEM), 3);
      g.beginPath(); g.ellipse(tx, ty, 7, 5, 0, 0, TAU); g.fillStyle = hex(STEM, -40); g.fill();
    }
    // 마른 잎 (송이 둘레 밖으로 · 장미 뒤)
    for (let i = 0; i < 12; i++) {
      const s = i % 2 ? 1 : -1, y = 430 + (i >> 1) * 80, half = 50 + (y - 400) * 0.48;
      leaf(g, CX + s * (half - 30), y, s > 0 ? -0.5 + rnd(i) * 0.9 : Math.PI + 0.5 - rnd(i) * 0.9, 110 + rnd(i, 2) * 30, 22, i % 3 ? LEAF : hex(LEAF, -18));
    }
    // 송이 속 (잎색 그늘)
    g.beginPath(); g.moveTo(CX - 40, TIE + 30); g.bezierCurveTo(CX - 190, 520, CX - 280, 760, CX - 230, 870); g.bezierCurveTo(CX - 170, 950, CX + 170, 950, CX + 230, 870); g.bezierCurveTo(CX + 280, 760, CX + 190, 520, CX + 40, TIE + 30); g.closePath();
    paint(g, vgrad(g, TIE, 940, [[0, hex(LEAF, -20)], [1, hex(LEAF, -50)]]), OUTLINE(LEAF), 5);
    // 장미: 위 좁고 아래 넓게 (뒤 → 앞)
    const roses = [], rows = [[450, 1], [545, 2], [645, 3], [750, 4], [850, 3]];
    let k = 0;
    for (const [y, n] of rows) {
      const half = (n - 1) * 78;
      for (let i = 0; i < n; i++, k++) roses.push([CX + (n === 1 ? 0 : -half + (2 * half * i) / (n - 1)) + (rnd(k, 3) - 0.5) * 24, y + (rnd(k, 1) - 0.5) * 16, 66 + rnd(k, 4) * 12, k]);
    }
    roses.forEach(([x, y, r, i]) => {
      ball(g, x, y, r, ROSE, RO, 5, 0);
      g.beginPath(); g.arc(x, y, r, 0, TAU);
      const rg = g.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r); rg.addColorStop(0, rgba('#ffffff', 0.7)); rg.addColorStop(0.6, rgba(ROSE, 0)); rg.addColorStop(1, rgba(SHADE, 0.9));
      g.fillStyle = rg; g.fill();
      // 겹꽃잎: 바깥 호 → 안 소용돌이
      g.save(); g.lineCap = 'round'; g.strokeStyle = rgba(hex(SHADE, -36), 0.85); g.lineWidth = 5;
      const a0 = rnd(i, 5) * TAU;
      for (let j = 0; j < 4; j++) { const rr = r * (0.82 - j * 0.19); g.beginPath(); g.arc(x + j * 3, y + j * 2, rr, a0 + j * 1.9, a0 + j * 1.9 + 2.6); g.stroke(); }
      g.restore();
      ellipse(g, x + 4, y + 2, r * 0.13, r * 0.1, rgba(hex(SHADE, -40), 0.6));
      ellipse(g, x - r * 0.42, y - r * 0.45, r * 0.2, r * 0.12, 'rgba(255,255,255,0.7)', -0.6);
    });
    // 마끈 감은 띠 · 나비 리본
    rrect(g, CX - 38, TIE - 6, 76, 44, 14); paint(g, vgrad(g, TIE - 6, TIE + 38, [[0, hex(RIB, 20)], [1, hex(RIB, -20)]]), OUTLINE(RIB), 5);
    line(g, [[CX - 34, TIE + 10], [CX + 34, TIE + 10]], 3, rgba(hex(RIB, -50), 0.5)); line(g, [[CX - 34, TIE + 24], [CX + 34, TIE + 24]], 3, rgba(hex(RIB, -50), 0.5));
    bow(g, CX, TIE + 16, 1.25, RIB);
  },

  // ㉖ 솔방울 가랜드: 못 둘 사이 가로 덩굴 · 길이 다른 초록 덩굴 넷 · 작은 잎 · 붉은 · 크림 열매 · 끝 솔방울 (+ 짧은 줄 둘에 작은 솔방울)
  pinecone_garland: (g, S_, item) => {
    const [VINE, CONE, BERRY, BERRY2] = item.colors, K = 720, YB = 1.24, TOP = 2.4;
    const X = (x) => CX + x * K, Y = (y) => BASE_Y - 6 - (y - YB) * K, sag = (x) => Math.sin(((x + 0.36) / 0.72) * Math.PI) * 0.035;
    const strands = [[-0.25, 0.86], [-0.09, 0.55], [0.08, 0.98], [0.24, 0.7]], shorts = [[-0.17, 0.25], [0.16, 0.3]];
    // 짧은 줄 · 작은 솔방울 (뒤)
    for (const [x, l] of shorts) { rope(g, [[X(x), Y(TOP - sag(x))], [X(x), Y(TOP - l)]], 6, VINE, OUTLINE(VINE), 3, 0); pinecone(g, X(x), Y(TOP - l), 0.04 * K, CONE); }
    // 늘어진 덩굴: 줄 · 잎 · 열매 · 솔방울
    strands.forEach(([x0, len], si) => {
      const y0 = TOP - sag(x0), wob = (y) => Math.sin(y * 9 + si * 2) * 0.012, pts = Array.from({ length: 9 }, (_, i) => { const y = y0 - (len * i) / 8; return [X(x0 + wob(y)), Y(y)]; });
      rope(g, pts, 8, VINE, OUTLINE(VINE), 3);
      const nl = Math.round(len / 0.2);
      for (let i = 0; i < nl; i++) { const y = y0 - 0.08 - i * 0.18, s = i % 2 ? 1 : -1; leaf(g, X(x0 + wob(y)), Y(y), s > 0 ? -0.5 : Math.PI + 0.5, 50, 15, i % 2 ? VINE : hex(VINE, -18)); }
      const by = y0 - len * 0.45 - (si % 2) * 0.05, bx = x0 + wob(by);
      [[0, 0, BERRY], [0.022, -0.018, BERRY2], [-0.02, -0.022, si % 2 ? BERRY : BERRY2]].forEach(([dx, dy, c]) => ball(g, X(bx + dx), Y(by + dy), 0.02 * K, c, OUTLINE(c), 4));
      pinecone(g, X(x0 + wob(y0 - len)), Y(y0 - len), (si === 1 ? 0.05 : 0.062) * K, CONE);
    });
    // 위 가로 덩굴 · 잎 몇 장 · 못 둘
    const top = Array.from({ length: 9 }, (_, i) => { const x = -0.38 + i * 0.095; return [X(x), Y(TOP - sag(x) + Math.sin(i * 1.7) * 0.008)]; });
    rope(g, top, 12, VINE, OUTLINE(VINE), 4);
    for (let i = 0; i < 6; i++) { const x = -0.3 + i * 0.12, s = i % 2 ? 1 : -1; leaf(g, X(x), Y(TOP - sag(x)), s > 0 ? -0.4 : -Math.PI + 0.4, 46, 13, i % 2 ? VINE : hex(VINE, -16)); }
    for (const s of [-1, 1]) nail(g, X(s * 0.34), Y(TOP - sag(s * 0.34)), 14);
  },

  // ㉚ 드라이플라워 집게 가랜드: 양 끝 못 · 살짝 처진 끈 · 원목 빨래집게 다섯 · 거꾸로 매단 작은 꽃다발 (복숭아 · 크림 · 마른 갈색) · 마른 잎
  dried_flower_clip_garland: (g, S_, item) => {
    const [CORD, CLIP, F1, F2, F3] = item.colors, K = 470, X0 = 0.92, SAG = 0.08, YT = 2.3, YB = 1.76, FK = K * 1.35, STEM = '#8a8a62';
    const X = (x) => CX + x * K, Y = (y) => BASE_Y - 8 - (y - YB) * K, yAt = (x) => YT - SAG * (1 - (x / X0) ** 2);
    rope(g, Array.from({ length: 21 }, (_, i) => { const x = -X0 + (i / 20) * X0 * 2; return [X(x), Y(yAt(x))]; }), 5, hex(CORD, 20), OUTLINE(CORD), 3, 0);
    for (const s of [-1, 1]) nail(g, X(s * X0), Y(YT), 15);
    const FL = [F1, F2, F3];
    for (let b = 0; b < 5; b++) {
      const x = (b - 2) * 0.36, y = yAt(x), main = [0, 2, 1, 0, 2][b], len = (0.3 + rnd(b, 1) * 0.08) * FK, tilt = (rnd(b, 2) - 0.5) * 0.12;
      g.save(); g.translate(X(x), Y(y - 0.06)); g.rotate(-tilt);
      // 줄기 묶음 · 마른 잎 · 끈 띠
      for (let i = -1; i <= 1; i++) rope(g, [[i * 3, 8], [i * 18, len * 0.45]], 6, STEM, OUTLINE(STEM), 2, 0);
      for (const s of [-1, 1]) leaf(g, s * 8, len * 0.4, s > 0 ? 0.5 : Math.PI - 0.5, 46, 12, '#a8a884');
      // 꽃: 아래로 퍼지는 송이 (뒤 → 앞) · 가운데 짙은 점
      const pts = [[-0.07, 0.8, 0.032], [0.07, 0.78, 0.034], [0, 0.55, 0.045], [-0.05, 0.62, 0.04], [0.05, 0.64, 0.042], [-0.03, 0.82, 0.045], [0.035, 0.84, 0.042], [0, 0.98, 0.04]];
      pts.forEach(([px, py, r], i) => {
        const c = FL[i % 3 === 2 ? (main + 1 + (b % 2)) % 3 : main], R = r * FK * 0.95, fx = px * FK, fy = py * len;
        ball(g, fx, fy, R, c, OUTLINE(c), 4, 0.45);
        for (let j = 0; j < 6; j++) { const a = (j / 6) * TAU + i; line(g, [[fx + Math.cos(a) * R * 0.35, fy + Math.sin(a) * R * 0.35], [fx + Math.cos(a) * R * 0.8, fy + Math.sin(a) * R * 0.8]], 2.5, rgba(hex(c, -40), 0.4)); }
        ellipse(g, fx, fy, R * 0.28, R * 0.28, hex(c, -38));
      });
      rrect(g, -9, 4, 18, 14, 5); paint(g, hex(CORD, 10), OUTLINE(CORD), 3);
      g.restore();
      // 빨래집게 (끈 위 · 앞에서): 원목 판 · 쇠 용수철
      const cx = X(x), cy = Y(y) + 2;
      rrect(g, cx - 10, cy - 30, 20, 56, 6); paint(g, vgrad(g, cy - 30, cy + 26, [[0, hex(CLIP, 22)], [1, hex(CLIP, -18)]]), OUTLINE(CLIP), 4);
      line(g, [[cx - 4, cy - 24], [cx - 4, cy + 18]], 3, rgba('#ffffff', 0.4));
      rrect(g, cx - 13, cy - 6, 26, 8, 3); paint(g, '#a6a6ae', '#5a5a62', 2);
    }
  },

  // ㉜ 벽걸이 청소도구 걸이: 연한 원목 걸이판 (위 두께 살짝) · 둥근 못 셋 · 왼쪽 수수 빗자루 (매듭 띠 둘) · 오른쪽 짙은 솔 · 끈 고리
  wall_cleaning_rack: (g, S_, item) => {
    const [WOOD, STRAW, BRUSH] = item.colors, K = 1240, RY = 1.6, YB = 1.07;
    const X = (x) => CX + x * K, Y = (y) => BASE_Y - 4 - (y - YB) * K, WO = OUTLINE(WOOD), pegs = [-0.17, 0.02, 0.2];
    // 끈 고리 (못 뒤로 걸림)
    const loopTo = (x, y1) => { g.beginPath(); g.ellipse(X(x), Y(RY) - 4, 20, 26, 0, 0, TAU); g.lineWidth = 9; g.strokeStyle = OUTLINE(BRUSH); g.stroke(); g.lineWidth = 5; g.strokeStyle = BRUSH; g.stroke(); line(g, [[X(x), Y(RY) + 20], [X(x), Y(y1)]], 6, BRUSH); };
    // 걸이판 (위 두께 · 앞면) · 나사
    poly(g, [[X(-0.33), Y(RY + 0.0425)], [X(0.33), Y(RY + 0.0425)], [X(0.33) - 8, Y(RY + 0.0425) - 16], [X(-0.33) + 8, Y(RY + 0.0425) - 16]]); paint(g, hex(WOOD, 30), WO, 5);
    rrect(g, X(-0.33), Y(RY + 0.0425), 0.66 * K, 0.085 * K, 12); paint(g, vgrad(g, Y(RY + 0.04), Y(RY - 0.04), [[0, hex(WOOD, 14)], [1, hex(WOOD, -20)]]), WO, 6);
    for (let i = 0; i < 3; i++) line(g, [[X(-0.3) + i * 30, Y(RY) - 20 + i * 14], [X(0.3) - i * 50, Y(RY) - 20 + i * 14]], 2.5, rgba(hex(WOOD, -40), 0.3));
    for (const s of [-1, 1]) { g.beginPath(); g.arc(X(s * 0.28), Y(RY), 10, 0, TAU); paint(g, hex(WOOD, -40), WO, 3); line(g, [[X(s * 0.28) - 6, Y(RY)], [X(s * 0.28) + 6, Y(RY)]], 3, hex(WOOD, -80)); }
    // 빗자루: 고리 → 손잡이 → 목 · 매듭 띠 → 수수 머리
    const bx = pegs[0];
    loopTo(bx, RY - 0.06);
    rrect(g, X(bx) - 16, Y(RY - 0.05), 32, (0.27) * K, 14); paint(g, hgrad(g, X(bx) - 16, X(bx) + 16, [[0, hex(WOOD, -14)], [0.35, hex(WOOD, 24)], [1, hex(WOOD, -24)]]), WO, 5);
    g.beginPath(); g.moveTo(X(bx - 0.03), Y(1.35)); g.lineTo(X(bx + 0.03), Y(1.35)); g.bezierCurveTo(X(bx + 0.06), Y(1.25), X(bx + 0.12), Y(1.12), X(bx + 0.12), Y(1.075));
    g.quadraticCurveTo(X(bx), Y(1.06), X(bx - 0.12), Y(1.075)); g.bezierCurveTo(X(bx - 0.12), Y(1.12), X(bx - 0.06), Y(1.25), X(bx - 0.03), Y(1.35)); g.closePath();
    paint(g, hgrad(g, X(bx - 0.12), X(bx + 0.12), [[0, hex(STRAW, -20)], [0.4, hex(STRAW, 22)], [1, hex(STRAW, -30)]]), OUTLINE(STRAW), 6);
    g.save(); g.clip();
    for (let i = 0; i < 13; i++) { const t = (i - 6) / 6; line(g, [[X(bx + t * 0.025), Y(1.33)], [X(bx + t * 0.115), Y(1.06)]], 3, rgba(hex(STRAW, -46), 0.45)); }
    g.restore();
    for (const [y, w] of [[1.29, 0.046], [1.22, 0.074]]) { rrect(g, X(bx - w), Y(y) - 11, w * 2 * K, 22, 8); paint(g, vgrad(g, Y(y) - 11, Y(y) + 11, [[0, hex(BRUSH, 24)], [1, hex(BRUSH, -18)]]), OUTLINE(BRUSH), 4); }
    // 솔: 고리 → 긴 손잡이 (구멍) → 원목 몸 → 짙은 털
    const rx = pegs[2];
    loopTo(rx, RY - 0.05);
    rrect(g, X(rx) - 21, Y(RY - 0.04), 42, 0.25 * K, 18); paint(g, hgrad(g, X(rx) - 21, X(rx) + 21, [[0, hex(WOOD, -14)], [0.35, hex(WOOD, 24)], [1, hex(WOOD, -24)]]), WO, 5);
    g.beginPath(); g.arc(X(rx), Y(RY - 0.06), 7, 0, TAU); paint(g, hex(WOOD, -50), WO, 2);
    rrect(g, X(rx - 0.06), Y(1.27), 0.12 * K, 0.1 * K, 8); paint(g, vgrad(g, Y(1.27), Y(1.17), [[0, hex(BRUSH, -10)], [1, hex(BRUSH, 14)]]), OUTLINE(BRUSH), 5);
    g.save(); g.clip(); for (let i = 0; i < 12; i++) line(g, [[X(rx - 0.052) + i * 12, Y(1.26)], [X(rx - 0.052) + i * 12, Y(1.16)]], 3, rgba(hex(BRUSH, -50), 0.5)); g.restore();
    rrect(g, X(rx - 0.07), Y(1.315), 0.14 * K, 0.06 * K, 12); paint(g, vgrad(g, Y(1.315), Y(1.255), [[0, hex(WOOD, 18)], [1, hex(WOOD, -20)]]), WO, 5);
    line(g, [[X(rx - 0.055), Y(1.305)], [X(rx + 0.04), Y(1.305)]], 5, rgba('#ffffff', 0.35));
    // 둥근 못 (앞으로 · 위에서 보여 위로 짧게)
    for (const x of pegs) {
      rrect(g, X(x) - 12, Y(RY) - 34, 24, 34, 10); paint(g, hgrad(g, X(x) - 12, X(x) + 12, [[0, hex(WOOD, -20)], [1, hex(WOOD, 10)]]), WO, 4);
      g.beginPath(); g.ellipse(X(x), Y(RY) - 38, 22, 17, 0, 0, TAU); paint(g, vgrad(g, Y(RY) - 55, Y(RY) - 21, [[0, hex(WOOD, 24)], [1, hex(WOOD, -14)]]), WO, 5);
      ellipse(g, X(x) - 7, Y(RY) - 44, 7, 4, 'rgba(255,255,255,0.6)');
    }
  },

  // ㉛ 화이트 벽 스위치: 흰 네모 판 둘 나란히 (위 두께 살짝) · 판마다 넓은 누름 단추 (둘레 홈) + 작은 점
  white_wall_switch: (g, S_, item) => {
    const [PANEL, BTN] = item.colors, P = 390, GAP = 44, top = BASE_Y - 8 - P, O = mix(COOL, '#6a7078', 0.25);
    for (const s of [-1, 1]) {
      const x = CX + s * (P / 2 + GAP / 2) - P / 2;
      // 두께 (위 · 오른쪽 살짝)
      rrect(g, x + 6, top - 12, P, P, 34); paint(g, hex(BTN, -18), O, 6);
      rrect(g, x, top, P, P, 34); paint(g, vgrad(g, top, top + P, [[0, '#ffffff'], [0.4, PANEL], [1, hex(PANEL, -16)]]), O, 6);
      // 단추: 홈 → 단추 판 · 위 빛
      const bw = P * 0.6, bh = P * 0.64, bx = x + (P - bw) / 2, by = top + (P - bh) / 2;
      rrect(g, bx - 8, by - 8, bw + 16, bh + 16, 26); paint(g, vgrad(g, by, by + bh, [[0, hex(BTN, -14)], [1, BTN]]), rgba(O, 0.6), 3);
      rrect(g, bx, by, bw, bh, 20); paint(g, vgrad(g, by, by + bh, [[0, '#fdfbf6'], [0.6, PANEL], [1, BTN]]), rgba(O, 0.8), 4);
      line(g, [[bx + 22, by + 18], [bx + bw - 22, by + 18]], 6, 'rgba(255,255,255,0.8)');
      g.beginPath(); g.arc(x + P / 2, by + bh * 0.2, 11, 0, TAU); paint(g, hex(BTN, -16), rgba(O, 0.6), 2);
      shine(g, x + 26, top + 40, x + 26, top + 120, 10, 0.6);
    }
  },
};
