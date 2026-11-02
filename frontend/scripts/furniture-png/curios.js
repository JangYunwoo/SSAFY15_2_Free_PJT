// 논현 가구 그림 [소품]: 원목 악보대 · 흩어진 종이 · 책 더미 · 반려동물 바구니 침대 · 고양이 화장실
//  정면에서 살짝 위로 · 바닥 y ≈ 940 · 나무는 따뜻한 짙은 선 · 흰 물건은 차가운 회색 선
import { S, TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse } from './kit.js';

const CX = S / 2;
const COOL = '#76828c';
// 칠 + 테두리 (지금 경로)
const paint = (g, fill, c, w = 6) => { g.fillStyle = fill; g.fill(); if (c) { g.lineJoin = 'round'; g.strokeStyle = c; g.lineWidth = w; g.stroke(); } };
// 굵은 막대 (짙은 선 위에 색 선 · 위쪽 빛 한 줄)
function bar(g, pts, c, w, line = OUTLINE(c), hi = 0.3) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [col, lw] of [[line, w + 10], [c, w], [rgba('#ffffff', hi), w * 0.28]]) {
    g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x - (lw < w ? w * 0.2 : 0), y) : g.moveTo(x - (lw < w ? w * 0.2 : 0), y))); g.stroke();
  }
}
// 원통 음영 (왼쪽 조금 밝고 양 끝 그늘)
const cylGrad = (g, x0, x1, c) => hgrad(g, x0, x1, [[0, hex(c, -40)], [0.3, hex(c, 28)], [0.6, c], [1, hex(c, -60)]]);
// 둥근 모서리 다각형 경로
function rpoly(g, pts, r) {
  const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  g.beginPath(); const m0 = mid(pts[n - 1], pts[0]); g.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; g.arcTo(p[0], p[1], ...mid(p, q), r); }
  g.closePath();
}

// 책 한 권 그림 (눕힌 꼴 · 앞에서 본 등/책장 + 위로 기운 윗면 표지 + 옆 책장 면)
//  왼 x0 · 가로 w · 아래 yb · 두께 h · 윗면 깊이 D · 기운 정도 sk · spine: 앞이 등(1)/책장(0) · top: 맨 위 책 (윗면 반짝 · 제목 띠) · lw: 선 굵기 배율
//  책 더미 · 원목 책 벽선반 (캔버스를 돌려 세워 그림) 이 같이 씀
export function paintBook(g, { x0, w, yb, h, D, sk, col, PG, band, spine, top = false, lw = 1 }) {
  const L = OUTLINE(col), x1 = x0 + w, yt = yb - h, ct = 13;
  // 옆면 (기운 쪽 · 책장 + 위아래 표지 끝)
  const sx = sk > 0 ? x1 : x0;
  poly(g, [[sx, yb], [sx, yt], [sx + sk, yt - D], [sx + sk, yb - D]]); paint(g, vgrad(g, yt - D, yb, [[0, PG], [1, hex(PG, -40)]]), L, 5 * lw);
  g.strokeStyle = rgba(hex(PG, -80), 0.35); g.lineWidth = 2 * lw;
  for (let l = 1; l < 5; l++) { const t = l / 5, y0 = yt + ct + (h - 2 * ct) * t; g.beginPath(); g.moveTo(sx, y0); g.lineTo(sx + sk, y0 - D); g.stroke(); }
  for (const yy of [yt, yb - ct]) { poly(g, [[sx, yy + ct], [sx, yy], [sx + sk, yy - D], [sx + sk, yy + ct - D]]); paint(g, hex(col, -20), L, 4 * lw); }
  // 윗면 (앞표지): 맨 위 책만 다 보이고 아래 책은 위 책에 가림
  poly(g, [[x0, yt], [x1, yt], [x1 + sk, yt - D], [x0 + sk, yt - D]]);
  paint(g, vgrad(g, yt - D, yt, [[0, hex(col, 10)], [1, hex(col, 36)]]), L, 6 * lw);
  if (top) {
    shine(g, x0 + sk + 40, yt - D + 18, x0 + 160, yt - 16, 8 * lw, 0.28);
    rrect(g, x0 + w / 2 - 90 + sk / 2, yt - D / 2 - 16, 180, 32, 6); paint(g, rgba(hex(col, -50), 0.35));
  }
  // 앞면
  if (spine) {
    rrect(g, x0, yt, w, h, 10); paint(g, vgrad(g, yt, yb, [[0, hex(col, 26)], [1, hex(col, -26)]]), L, 6 * lw);
    for (const bx of [x0 + 56, x1 - 70]) { g.fillStyle = band; g.fillRect(bx, yt + 8, 14, h - 16); }
    rrect(g, x0 + w / 2 - 70, yt + h / 2 - 12, 140, 24, 5); paint(g, rgba(band, 0.85));
    shine(g, x0 + 16, yt + 14, x1 - 16, yt + 14, 5 * lw, 0.3);
  } else {
    rrect(g, x0, yt, w, h, 8); paint(g, col, L, 6 * lw);
    rrect(g, x0 + 12, yt + ct, w - 16, h - ct * 2, 4); paint(g, vgrad(g, yt, yb, [[0, PG], [1, hex(PG, -34)]]), hex(PG, -110), 3 * lw);
    g.strokeStyle = rgba(hex(PG, -80), 0.35); g.lineWidth = 2 * lw;
    for (let l = 1; l < 5; l++) { const y0 = yt + ct + ((h - ct * 2) * l) / 5; g.beginPath(); g.moveTo(x0 + 18, y0); g.lineTo(x1 - 8, y0); g.stroke(); }
  }
}

export const CURIO_PAINTERS = {
  // ㊱ 원목 악보대: 세 다리 · 두 단 기둥 (조임 고리 + 손잡이) · 테 두른 받침판 · 아래 턱 · 펼친 악보 두 쪽
  wood_music_stand: (g, S_, item) => {
    const [W, SH, P, INK] = item?.colors ?? ['#b86a3a', '#8a4a28', '#faf6ec', '#3a3a3e'];
    const L = OUTLINE(W), LS = OUTLINE(SH);
    // 뒤 다리 둘 (멀리 · 발이 조금 위)
    for (const s of [-1, 1]) { bar(g, [[CX + s * 12, 800], [CX + s * 248, 902]], W, 20, L); ellipse(g, CX + s * 252, 904, 20, 13); paint(g, vgrad(g, 890, 918, [[0, hex(SH, 30)], [1, SH]]), LS, 5); }
    // 기둥: 가는 위 · 조임 고리 · 굵은 아래 · 다리 모임
    rrect(g, CX - 13, 480, 26, 220, 8); paint(g, cylGrad(g, CX - 13, CX + 13, W), L, 6);
    rrect(g, CX - 18, 700, 36, 100, 10); paint(g, cylGrad(g, CX - 18, CX + 18, W), L, 6);
    rrect(g, CX - 26, 680, 52, 36, 12); paint(g, cylGrad(g, CX - 26, CX + 26, SH), LS, 6);
    bar(g, [[CX + 26, 698], [CX + 44, 698]], SH, 10, LS, 0.2);
    ellipse(g, CX + 50, 698, 14, 17); paint(g, vgrad(g, 682, 715, [[0, hex(SH, 40)], [1, SH]]), LS, 5);
    rrect(g, CX - 30, 788, 60, 40, 14); paint(g, cylGrad(g, CX - 30, CX + 30, SH), LS, 6);
    // 앞 다리 (가까움 · 아래로 길게)
    bar(g, [[CX, 820], [CX + 6, 918]], W, 22, L);
    ellipse(g, CX + 6, 924, 22, 14); paint(g, vgrad(g, 910, 938, [[0, hex(SH, 30)], [1, SH]]), LS, 5);
    // 받침판 뒤 고정쇠
    rrect(g, CX - 30, 452, 60, 46, 10); paint(g, vgrad(g, 452, 498, [[0, hex(SH, 20)], [1, hex(SH, -10)]]), LS, 6);
    // 받침판: 윗면 띠 · 테 · 안쪽 판 (조금 들어감)
    const x0 = CX - 292, x1 = CX + 292, yT = 96, yB = 440;
    rrect(g, x0 + 6, yT - 16, x1 - x0 - 12, 30, 10); paint(g, vgrad(g, yT - 16, yT + 14, [[0, hex(W, 50)], [1, hex(W, 20)]]), L, 6);
    rrect(g, x0, yT, x1 - x0, yB - yT, 16); paint(g, vgrad(g, yT, yB, [[0, hex(W, 22)], [1, hex(W, -18)]]), L, 7);
    rrect(g, x0 + 26, yT + 24, x1 - x0 - 52, yB - yT - 40, 8); paint(g, vgrad(g, yT + 24, yB, [[0, hex(SH, -6)], [1, hex(SH, 14)]]), hex(SH, -40), 4);
    shine(g, x0 + 14, yT + 30, x0 + 14, yB - 30, 6, 0.28);
    // 악보 두 쪽: 가운데 접힌 곳으로 살짝 내려앉은 윗변
    for (const s of [-1, 1]) {
      const ox = CX + s * 252, ix = CX + s * 4;
      g.beginPath(); g.moveTo(ox, 132); g.quadraticCurveTo((ox + ix) / 2, 122, ix, 146); g.lineTo(ix, 430); g.quadraticCurveTo((ox + ix) / 2, 420, ox, 426); g.closePath();
      paint(g, hgrad(g, ox, ix, [[0, hex(P, -8)], [0.25, P], [0.8, hex(P, -4)], [1, hex(P, -40)]]), mix(OUTLINE(P), '#5a4a3a', 0.4), 5);
      // 오선 넷 · 음표 (쪽마다 다르게)
      g.save(); g.clip();
      for (let st = 0; st < 4; st++) {
        const y0 = 176 + st * 64, xa = Math.min(ox, ix) + 22, xb = Math.max(ox, ix) - 22;
        g.strokeStyle = rgba(INK, 0.7); g.lineWidth = 2.4;
        for (let l = 0; l < 5; l++) { g.beginPath(); g.moveTo(xa, y0 + l * 8); g.lineTo(xb, y0 + l * 8); g.stroke(); }
        g.lineWidth = 3; g.beginPath(); g.moveTo(xb, y0); g.lineTo(xb, y0 + 32); g.stroke();
        for (let n = 0; n < 5; n++) {
          const nx = xa + 30 + n * 40, ny = y0 + 4 + Math.floor(rnd(st * 5 + n + (s > 0 ? 40 : 0)) * 6) * 4;
          ellipse(g, nx, ny, 9, 6.5, INK, -0.45);
          g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(nx + 8, ny - 2); g.lineTo(nx + 8, ny - 32); g.stroke();
          if (n % 2 === 0 && n < 4) { g.lineWidth = 5; g.beginPath(); g.moveTo(nx + 8, ny - 32); g.lineTo(nx + 48, y0 + 4 + Math.floor(rnd(st * 5 + n + 1 + (s > 0 ? 40 : 0)) * 6) * 4 - 32); g.stroke(); }
        }
      }
      g.restore();
    }
    // 접힌 곳 그늘
    g.fillStyle = hgrad(g, CX - 18, CX + 18, [[0, rgba(P, 0)], [0.5, rgba('#8a7a62', 0.45)], [1, rgba(P, 0)]]); g.fillRect(CX - 18, 140, 36, 290);
    // 아래 턱: 윗면 · 앞면 · 앞 턱 끝
    rrect(g, x0 - 14, 418, x1 - x0 + 28, 26, 8); paint(g, vgrad(g, 418, 444, [[0, hex(W, 40)], [1, hex(W, 15)]]), L, 6);
    rrect(g, x0 - 18, 440, x1 - x0 + 36, 40, 12); paint(g, vgrad(g, 440, 480, [[0, hex(W, 8)], [1, hex(SH, -6)]]), L, 7);
    shine(g, x0 + 10, 452, x1 - 10, 452, 5, 0.3);
  },

  // ㊲ 흩어진 종이: 바닥에 놓인 종이 다섯 장 (위에서 내려다본 꼴) · 회색 글줄 · 한 장은 귀퉁이 접힘
  scattered_papers: (g, S_, item) => {
    const [P, LN] = item?.colors ?? ['#f6f6f2', '#8a8e96'];
    const k = 0.62, line = mix(COOL, '#4a525c', 0.3);
    // [가운데 x, y, 돌림]
    const sheets = [[CX - 170, 780, 0.35], [CX + 150, 760, -0.55], [CX + 10, 840, 0.12], [CX - 240, 860, -0.95], [CX + 250, 860, 0.8]];
    sheets.forEach(([cx, cy, a], i) => {
      const hw = 120, hh = 160, P2 = (u, v) => [cx + u * Math.cos(a) - v * Math.sin(a), cy + k * (u * Math.sin(a) + v * Math.cos(a))];
      const quad = (u0, v0, u1, v1) => [P2(u0, v0), P2(u1, v0), P2(u1, v1), P2(u0, v1)];
      // 종이 두께 (아래로 살짝) · 종이 면
      poly(g, quad(-hw, -hh, hw, hh).map(([x, y]) => [x, y + 5])); paint(g, hex(P, -40), line, 5);
      const pts = i === 2 ? [P2(-hw, -hh), P2(hw, -hh), P2(hw, hh - 46), P2(hw - 46, hh), P2(-hw, hh)] : quad(-hw, -hh, hw, hh);
      poly(g, pts); paint(g, vgrad(g, cy - 130, cy + 130, [[0, '#ffffff'], [0.5, P], [1, hex(P, -16)]]), line, 5);
      // 글줄: 제목 한 줄 (굵고 짧게) + 본문
      poly(g, quad(-hw + 26, -hh + 30, -hw + 26 + 110, -hh + 48)); paint(g, hex(LN, -10));
      for (let l = 0; l < 7; l++) {
        const len = l === 6 ? 110 : 188 - rnd(i * 7 + l) * 40, v = -hh + 78 + l * 30;
        poly(g, quad(-hw + 26, v, -hw + 26 + len, v + 9)); paint(g, rgba(LN, 0.85));
      }
      // 접힌 귀퉁이 (뒷면 그늘)
      if (i === 2) { poly(g, [P2(hw, hh - 46), P2(hw - 46, hh - 46), P2(hw - 46, hh)]); paint(g, vgrad(g, cy, cy + 120, [[0, hex(P, -10)], [1, hex(P, -34)]]), line, 4); }
    });
  },

  // ㊳ 책 더미: 크기 · 색이 다른 책 여덟 권 (등 앞 · 책장 앞 섞임 · 삐뚤게) · 위 책 윗면
  book_pile: (g, S_, item) => {
    const c = item?.colors ?? ['#b83a3a', '#4e7a5a', '#2f4a6e', '#8a5a3a', '#e8c88a', '#f6f2e6'];
    const PG = c[5], D = 78;
    // [가로, 두께, 색, 앞이 등(1)/책장(0), 가운데 x 어긋남, 뒤로 기운 정도(윗면 비틀림)]
    const books = [
      [660, 90, 2, 1, 0, 24], [600, 76, 0, 1, 18, -30], [560, 86, 4, 0, -16, 34], [580, 72, 1, 1, 24, -14],
      [520, 90, 3, 1, -26, 40], [540, 68, 0, 0, 10, -36], [480, 82, 2, 1, -14, 20], [440, 72, 4, 1, 22, -28],
    ];
    let yb = BASE_Y;
    books.forEach(([w, h, ci, spine, dx, sk], i) => {
      paintBook(g, { x0: CX + dx - w / 2, w, yb, h, D, sk, col: c[ci], PG, band: ci === 4 ? c[3] : '#ecd59a', spine, top: i === books.length - 1 });
      yb -= h;
    });
  },

  // ㊴ 반려동물 바구니 침대: 낮고 넓은 둥근 라탄 바구니 (감은 줄 · 엮은 테) · 흰 방석 · 세 빛깔 공
  pet_basket_bed: (g, S_, item) => {
    const [RT, RT2, CU, B1, B2, B3] = item?.colors ?? ['#c9a26a', '#a8834e', '#f6f2ea', '#e85a5a', '#5aa8e8', '#f2d45a'];
    const RO = OUTLINE(RT), RY = 600, RX = 410, RRY = 130, BRX = 350, BRY = 832, BRYY = 106, CO = mix(COOL, '#8a8070', 0.4);
    const rim = (a0, a1) => {
      for (const [col, w, dy] of [[RO, 58, 0], [RT, 46, 0], [rgba(hex(RT2, -10), 0.5), 6, 6], [rgba(hex(RT, 50), 0.75), 9, -10]]) { g.beginPath(); g.ellipse(CX, RY + dy, RX, RRY, 0, a0, a1); g.strokeStyle = col; g.lineWidth = w; g.stroke(); }
      // 엮은 눈: 테를 감은 비스듬한 마디
      g.strokeStyle = rgba(hex(RT2, -30), 0.75); g.lineWidth = 4; g.lineCap = 'round';
      for (let a = a0 + 0.06; a < a1 - 0.03; a += 0.11) {
        const x = CX + Math.cos(a) * RX, y = RY + Math.sin(a) * RRY;
        g.beginPath(); g.moveTo(x - 9, y - 19); g.lineTo(x + 9, y + 19); g.stroke();
      }
    };
    // 안쪽 (어두운 바닥)
    g.beginPath(); g.ellipse(CX, RY, RX - 14, RRY - 10, 0, 0, TAU); g.fillStyle = vgrad(g, RY - RRY, RY + RRY, [[0, hex(RT2, -40)], [1, hex(RT2, -10)]]); g.fill();
    // 방석: 둥글게 부푼 가장자리 · 살짝 꺼진 가운데 · 바느질 점선
    g.beginPath(); g.ellipse(CX, RY + 6, RX - 40, RRY - 26, 0, 0, TAU); paint(g, vgrad(g, RY - 100, RY + 110, [[0, '#ffffff'], [0.6, CU], [1, hex(CU, -30)]]), CO, 6);
    g.beginPath(); g.ellipse(CX, RY + 16, RX - 120, RRY - 62, 0, 0, TAU); paint(g, vgrad(g, RY - 50, RY + 70, [[0, hex(CU, -30)], [1, hex(CU, 2)]]), rgba(CO, 0.45), 3);
    g.setLineDash([12, 12]); g.strokeStyle = rgba(hex(CU, -70), 0.5); g.lineWidth = 3;
    g.beginPath(); g.ellipse(CX, RY + 12, RX - 82, RRY - 46, 0, 0, TAU); g.stroke(); g.setLineDash([]);
    // 몸통: 감은 줄 층 (테 아래 → 바닥)
    const body = () => {
      g.beginPath(); g.moveTo(CX - RX, RY);
      g.bezierCurveTo(CX - RX + 2, 700, CX - BRX - 20, 790, CX - BRX, BRY);
      g.ellipse(CX, BRY, BRX, BRYY, 0, Math.PI, 0, true);
      g.bezierCurveTo(CX + BRX + 20, 790, CX + RX - 2, 700, CX + RX, RY);
      g.ellipse(CX, RY, RX, RRY, 0, 0, Math.PI); g.closePath();
    };
    body(); g.fillStyle = RT2; g.fill();
    g.save(); body(); g.clip();
    for (let i = 0; i < 5; i++) {
      const t = (i + 0.7) / 5, cy = RY + 22 + t * (BRY - RY - 14), rx = RX - (RX - BRX) * t, ry = RRY - (RRY - BRYY) * t;
      for (const [col, w, dy] of [[hex(RT2, -18), 46, 4], [i % 2 ? hex(RT, -12) : RT, 36, 0], [rgba(hex(RT, 45), 0.6), 7, -10]]) { g.beginPath(); g.ellipse(CX, cy + dy, rx + 18, ry, 0, 0.05, Math.PI - 0.05); g.strokeStyle = col; g.lineWidth = w; g.stroke(); }
      g.strokeStyle = rgba(RT2, 0.6); g.lineWidth = 3;
      for (let a = 0.12 + (i % 2) * 0.06; a < Math.PI - 0.1; a += 0.12) {
        const x = CX + Math.cos(a) * (rx + 18), y = cy + Math.sin(a) * ry;
        g.beginPath(); g.moveTo(x - 6, y - 12); g.lineTo(x + 6, y + 12); g.stroke();
      }
    }
    g.fillStyle = hgrad(g, CX - RX, CX + RX, [[0, 'rgba(255,255,255,0.1)'], [0.6, 'rgba(0,0,0,0)'], [1, 'rgba(40,20,0,0.28)']]); g.fillRect(0, 0, S, S);
    g.restore();
    body(); g.strokeStyle = RO; g.lineWidth = 6; g.lineJoin = 'round'; g.stroke();
    // 테: 한 바퀴 통째로 (방석보다 높아 뒤쪽도 방석 가장자리를 덮음)
    rim(0, TAU);
    // 공: 꼭대기에서 나뉜 세 빛깔 조각 · 둥근 음영 · 반짝
    const bx = CX + 96, by = RY - 46, br = 74;
    [B1, B2, B3].forEach((col, i) => {
      const a0 = -Math.PI / 2 + 0.5 + (i * TAU) / 3;
      g.beginPath(); g.moveTo(bx - 14, by - 26); g.arc(bx, by, br, a0, a0 + TAU / 3); g.closePath(); g.fillStyle = col; g.fill();
    });
    const sg = g.createRadialGradient(bx - 26, by - 30, 6, bx, by, br);
    sg.addColorStop(0, 'rgba(255,255,255,0.45)'); sg.addColorStop(0.5, 'rgba(255,255,255,0)'); sg.addColorStop(1, 'rgba(40,20,30,0.3)');
    g.beginPath(); g.arc(bx, by, br, 0, TAU); paint(g, sg, '#4a2e2e', 6);
    ellipse(g, bx - 28, by - 34, 16, 11, 'rgba(255,255,255,0.85)', -0.5);
  },

  // ㊵ 고양이 화장실: 흰 네모 통 · 둘레 덧테 · 뒤 가림판 · 하늘빛 모래 (덩이 · 알갱이) · 꽂힌 주황 삽
  cat_litter_box: (g, S_, item) => {
    const [W, SD, SC] = item?.colors ?? ['#f2f2f0', '#9fc8e0', '#e8a040'];
    const L = COOL, WS = hex(W, -26), SL = OUTLINE(SC);
    // 뒤 가림판 (덧테 뒤로 솟음) · 통 위쪽은 모두 30 내려 그림 (낮고 넓은 통)
    const DY = 30;
    g.save(); g.translate(0, DY);
    rrect(g, CX - 330, 452, 660, 80, 26); paint(g, vgrad(g, 452, 532, [[0, '#ffffff'], [1, WS]]), L, 6);
    g.restore();
    // 통 앞면 (아래로 살짝 좁아짐)
    const front = [[CX - 360, 660 + DY], [CX + 360, 660 + DY], [CX + 334, 936], [CX - 334, 936]];
    rpoly(g, front, 30); paint(g, vgrad(g, 660 + DY, 936, [[0, hex(W, 6)], [0.7, WS], [1, hex(WS, -12)]]), L, 7);
    g.strokeStyle = rgba(hex(WS, -30), 0.6); g.lineWidth = 4; g.beginPath(); g.moveTo(CX - 336, 874); g.lineTo(CX + 336, 874); g.stroke();
    g.fillStyle = hgrad(g, CX - 360, CX + 360, [[0, 'rgba(255,255,255,0.25)'], [0.5, 'rgba(255,255,255,0)'], [1, 'rgba(60,80,100,0.12)']]);
    rpoly(g, front, 30); g.fill();
    g.save(); g.translate(0, DY);
    // 덧테 윗면 (안쪽 구멍) · 앞 두께
    rrect(g, CX - 392, 652, 784, 48, 22); paint(g, vgrad(g, 652, 700, [[0, hex(W, 4)], [1, WS]]), L, 6);
    rpoly(g, [[CX - 352, 510], [CX + 352, 510], [CX + 392, 676], [CX - 392, 676]], 26); paint(g, vgrad(g, 510, 676, [[0, '#ffffff'], [1, hex(W, -8)]]), L, 6);
    // 구멍: 안쪽 뒷벽 그늘 → 모래
    rpoly(g, [[CX - 300, 540], [CX + 300, 540], [CX + 330, 640], [CX - 330, 640]], 16); paint(g, vgrad(g, 540, 640, [[0, hex(WS, -30)], [1, WS]]), hex(L, -10), 5);
    g.save(); rpoly(g, [[CX - 300, 540], [CX + 300, 540], [CX + 330, 640], [CX - 330, 640]], 16); g.clip();
    g.beginPath(); g.moveTo(CX - 340, 572); g.quadraticCurveTo(CX, 556, CX + 340, 572); g.lineTo(CX + 340, 650); g.lineTo(CX - 340, 650); g.closePath();
    g.fillStyle = vgrad(g, 560, 645, [[0, hex(SD, 26)], [1, hex(SD, -14)]]); g.fill();
    // 덩이: 작은 알 두셋이 뭉친 꼴 (위 밝고 아래 그늘)
    for (let i = 0; i < 6; i++) {
      const x = CX - 260 + rnd(i, 5) * 380, y = 588 + rnd(i, 6) * 40;
      for (let j = 0; j < 3; j++) {
        const r = 10 + rnd(i * 3 + j, 7) * 6, px = x + (j - 1) * 13, py = y + (j % 2) * 5;
        ellipse(g, px, py, r * 0.8, r * 0.5); paint(g, vgrad(g, py - r * 0.5, py + r * 0.5, [[0, hex(SD, -18)], [1, hex(SD, -52)]]));
      }
    }
    for (let i = 0; i < 320; i++) { const x = CX - 320 + rnd(i, 3) * 640, y = 568 + rnd(i, 4) * 76; ellipse(g, x, y, 2.6, 1.8, i % 3 ? rgba(hex(SD, -55), 0.5) : rgba('#ffffff', 0.75)); }
    g.restore();
    // 삽: 모래에 꽂힌 날 (구멍 줄 · 옆 턱) + 뒤로 올라간 손잡이
    bar(g, [[CX + 196, 562], [CX + 272, 400]], SC, 22, SL, 0.35);
    ellipse(g, CX + 276, 392, 20, 20); paint(g, vgrad(g, 372, 412, [[0, hex(SC, 40)], [1, hex(SC, -20)]]), SL, 5);
    rpoly(g, [[CX + 120, 560], [CX + 238, 540], [CX + 250, 626], [CX + 128, 642]], 12); paint(g, vgrad(g, 540, 640, [[0, hex(SC, 30)], [1, hex(SC, -18)]]), SL, 6);
    for (let i = 0; i < 4; i++) { const t = (i + 1) / 5; bar(g, [[CX + 145 + t * 4, 570 - t * 4 + i * 0], [CX + 150 + t * 6, 620]].map(([x, y]) => [x + i * 22 - 4, y - i * 3]), hex(SC, -70), 4, hex(SC, -110), 0); }
    // 날 아래를 덮는 모래 더미
    g.save(); rpoly(g, [[CX - 300, 540], [CX + 300, 540], [CX + 330, 640], [CX - 330, 640]], 16); g.clip();
    g.beginPath(); g.moveTo(CX + 100, 650); g.quadraticCurveTo(CX + 130, 626, CX + 186, 628); g.quadraticCurveTo(CX + 250, 626, CX + 276, 650); g.closePath();
    g.fillStyle = vgrad(g, 626, 650, [[0, hex(SD, 16)], [1, hex(SD, -12)]]); g.fill();
    for (let i = 0; i < 26; i++) ellipse(g, CX + 130 + rnd(i, 8) * 120, 634 + rnd(i, 9) * 14, 2.4, 1.6, i % 3 ? rgba(hex(SD, -55), 0.5) : rgba('#ffffff', 0.75));
    g.restore();
    // 반짝
    shine(g, CX - 330, 676, CX + 300, 676, 6, 0.5);
    shine(g, CX - 320, 520, CX - 120, 520, 6, 0.6);
    g.restore();
  },
};
