// 논현 가구 그림 [벽난로 곁]: 핑크 벽돌 벽난로 · 화이트 플로어 스탠드 · 원목 테이블 램프 · 크림 버섯 스툴 · 열매 나무 화분 · 크림 캣타워
//  정면에서 살짝 위로 · 바닥 y ≈ 940 · 벽돌 · 원목 · 크림은 따뜻한 짙은 선 · 흰 조명은 서늘한 회색 선
//  벽난로 불은 멈춘 한 장 (입구 둘레만 옅은 빛) · 조명은 가장자리에만 은은한 빛
import { TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse, glow } from './kit.js';

const CX = 512;
const COOL = '#9ea4ad'; // 흰 물건 테두리
// 칠 + 테두리 (지금 경로)
const paint = (g, fill, c, w = 6) => { g.fillStyle = fill; g.fill(); if (c) { g.lineJoin = 'round'; g.strokeStyle = c; g.lineWidth = w; g.stroke(); } };
// 선 (둥근 끝)
const line = (g, pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
// 점 목록을 부드러운 곡선 경로로 (중점 2차 곡선)
function curve(g, pts, close = false) {
  g.beginPath(); g.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  g.lineTo(...pts[pts.length - 1]);
  if (close) g.closePath();
}
// 테두리 있는 굵은 줄 (가지 · 끈): 짙은 선 → 색 → 위 빛
function stick(g, pts, w, c, o = OUTLINE(c), hi = 0.28) {
  curve(g, pts); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = o; g.lineWidth = w + 8; g.stroke();
  g.strokeStyle = c; g.lineWidth = w; g.stroke();
  if (hi) { curve(g, pts.map(([x, y]) => [x - w * 0.2, y - w * 0.1])); g.strokeStyle = rgba('#ffffff', hi); g.lineWidth = w * 0.3; g.stroke(); }
}
// 동그란 면 그라데이션 (왼쪽 위 밝음)
function ball(g, x, y, rx, ry, c, d = 30) {
  const r = g.createRadialGradient(x - rx * 0.35, y - ry * 0.45, Math.min(rx, ry) * 0.1, x, y, Math.max(rx, ry) * 1.05);
  r.addColorStop(0, hex(c, d)); r.addColorStop(0.55, c); r.addColorStop(1, hex(c, -d)); return r;
}
// 원통 옆면 가로 그라데이션 (양 끝 그늘 · 왼쪽 가운데 밝음)
const cylGrad = (g, x0, x1, c, d = 26) => hgrad(g, x0, x1, [[0, hex(c, -d)], [0.3, hex(c, Math.round(d * 0.5))], [0.55, c], [1, hex(c, -Math.round(d * 1.2))]]);
// 회전체 옆모습 (r, y) 목록 → 좌우 대칭 윤곽 경로 · k = px/m · 바닥 by
function lathePath(g, prof, k, by, cx = CX) {
  const R = prof.map(([r, y]) => [cx + r * k, by - y * k]), L = prof.map(([r, y]) => [cx - r * k, by - y * k]).reverse();
  curve(g, [...R, ...L], true);
}
// 뾰족한 잎 (밑 (x, y) 에서 각 a 로 len)
function leafPath(g, x, y, a, len, wid) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.3, -wid, len * 0.75, -wid * 0.75, len, 0); g.bezierCurveTo(len * 0.75, wid * 0.75, len * 0.3, wid, 0, 0); g.closePath();
  g.restore();
}
// 불꽃 한 줄기: 밑 (x, by) · 폭 w · 키 h · 끝이 lean 만큼 기욺
function flamePath(g, x, by, w, h, lean = 0) {
  g.beginPath(); g.moveTo(x - w / 2, by - h * 0.12);
  g.bezierCurveTo(x - w * 0.62, by - h * 0.5, x - w * 0.12 + lean * 0.5, by - h * 0.72, x + lean, by - h);
  g.bezierCurveTo(x + w * 0.18 + lean * 0.5, by - h * 0.7, x + w * 0.64, by - h * 0.48, x + w / 2, by - h * 0.12);
  g.quadraticCurveTo(x + w * 0.4, by + h * 0.02, x, by + h * 0.02); g.quadraticCurveTo(x - w * 0.4, by + h * 0.02, x - w / 2, by - h * 0.12);
  g.closePath();
}
// 드럼 갓: 위 가운데 (cx, ty) · 아래 by · 위 반폭 rt · 아래 반폭 rb · 타원 납작 ky · 은은히 켜진 흰 갓
function drumShade(g, cx, ty, by, rt, rb, ky, SHADE, LIGHT, O) {
  // 몸: 아래 둥근 테 → 위 타원 앞쪽
  const body = () => { g.beginPath(); g.moveTo(cx - rt, ty); g.lineTo(cx - rb, by); g.ellipse(cx, by, rb, rb * ky, 0, Math.PI, 0, true); g.lineTo(cx + rt, ty); g.ellipse(cx, ty, rt, rt * ky, 0, 0, Math.PI, false); g.closePath(); };
  body();
  paint(g, hgrad(g, cx - rb, cx + rb, [[0, mix(SHADE, '#d8d2c8', 0.55)], [0.28, mix(SHADE, LIGHT, 0.45)], [0.5, mix(SHADE, LIGHT, 0.55)], [1, mix(SHADE, '#cfc8bc', 0.7)]]), O, 6);
  // 아래로 갈수록 속 불빛이 비침
  g.save(); body(); g.clip();
  g.fillStyle = vgrad(g, ty, by + rb * ky, [[0, rgba(LIGHT, 0)], [0.7, rgba(LIGHT, 0.35)], [1, rgba('#ffe2a8', 0.55)]]); g.fillRect(cx - rb - 10, ty - 10, rb * 2 + 20, by - ty + rb * ky + 20);
  g.restore();
  // 위 덮개 (타원) · 위아래 테 줄
  g.beginPath(); g.ellipse(cx, ty, rt, rt * ky, 0, 0, TAU);
  paint(g, vgrad(g, ty - rt * ky, ty + rt * ky, [[0, mix(SHADE, '#e6e0d6', 0.5)], [1, mix(SHADE, LIGHT, 0.4)]]), O, 6);
  g.beginPath(); g.ellipse(cx, by, rb, rb * ky, 0, 0.08, Math.PI - 0.08); g.strokeStyle = rgba(mix(O, SHADE, 0.4), 0.8); g.lineWidth = 4; g.stroke();
  // 세로 빛 줄
  shine(g, cx - rt * 0.55, ty + rt * ky + 18, cx - rb * 0.58, by - 8, 14, 0.4);
}

export const HEARTH_PAINTERS = {
  // ⑨ 핑크 벽돌 벽난로: 회색 받침돌 · 연핑크 벽돌 (줄눈 밝음 · 진한 벽돌 섞임) · 가운데 아치 화구 (둘레 아치 벽돌) · 장작과 불꽃 · 원목 상판
  pink_brick_fireplace: (g, S_, item) => {
    const [BRICK, BRICK2, MORTAR, TOP, STONE, INNER, FLAME, FLAME2, LOG] = item.colors;
    const BO = OUTLINE(BRICK), TO = OUTLINE(TOP), SO = OUTLINE(STONE), LO = OUTLINE(LOG);
    const BL = CX - 414, BR = CX + 414, BT = 520, BB = 872;          // 몸통 앞면
    const AW = 154, AY = 736, RING = 37;                              // 아치 반폭 · 반원 가운데 · 둘레 벽돌
    // 받침돌: 윗면 (몸통 앞으로 나온 곳) · 앞면 · 이음 줄
    poly(g, [[CX - 430, 856], [CX + 430, 856], [CX + 440, 904], [CX - 440, 904]]);
    paint(g, vgrad(g, 856, 904, [[0, hex(STONE, 6)], [1, hex(STONE, 22)]]), SO, 6);
    rrect(g, CX - 440, 904, 880, 36, 6); paint(g, vgrad(g, 904, 940, [[0, hex(STONE, -6)], [1, hex(STONE, -26)]]), SO, 6);
    for (const dx of [-273, 0, 273]) { line(g, [[CX + dx * 0.985, 874], [CX + dx, 904]], 3, rgba(hex(STONE, -40), 0.7)); line(g, [[CX + dx, 908], [CX + dx, 936]], 3, rgba(hex(STONE, -45), 0.6)); }
    line(g, [[CX - 430, 908], [CX + 430, 908]], 3, rgba('#ffffff', 0.35));

    // 몸통: 줄눈 바탕 · 아치 바깥 둘레 경로
    const arch = (r) => { g.moveTo(CX - r, BB); g.lineTo(CX - r, AY); g.arc(CX, AY, r, Math.PI, 0); g.lineTo(CX + r, BB); g.closePath(); };
    g.beginPath(); g.rect(BL, BT, BR - BL, BB - BT); paint(g, vgrad(g, BT, BB, [[0, hex(MORTAR, 4)], [1, hex(MORTAR, -10)]]));
    // 벽돌: 줄마다 엇갈림 · 아치 + 둘레 벽돌 자리는 비움
    g.save(); g.beginPath(); g.rect(BL, BT, BR - BL, BB - BT);
    g.moveTo(CX - AW - 6, BB); g.lineTo(CX - AW - 6, AY); g.lineTo(CX - AW - RING - 6, AY); g.arc(CX, AY, AW + RING + 6, Math.PI, 0); g.lineTo(CX + AW + 6, AY); g.lineTo(CX + AW + 6, BB); g.closePath();
    g.clip('evenodd');
    const rows = 9, rh = (BB - BT) / rows, bw = 96;
    let n = 0;
    const brick = (x0, y0, w, h, c) => {
      rrect(g, x0, y0, w, h, 6);
      paint(g, vgrad(g, y0, y0 + h, [[0, hex(c, 10)], [1, hex(c, -12)]]), rgba(mix(c, BO, 0.55), 0.85), 2.5);
      line(g, [[x0 + 8, y0 + 5], [x0 + w - 10, y0 + 5]], 3, rgba('#ffffff', 0.35));
    };
    for (let r = 0; r < rows; r++) {
      const y0 = BB - (r + 1) * rh + 3.5, off = r % 2 ? 0 : bw / 2;
      for (let x = BL - bw + off; x < BR; x += bw) {
        const l = Math.max(BL + 3, x + 4), rr = Math.min(BR - 3, x + bw - 4);
        if (rr - l > 18) brick(l, y0, rr - l, rh - 7, rnd(n++, 3) < 0.32 ? BRICK2 : BRICK);
      }
    }
    g.restore();
    // 아치 둘레 벽돌: 반원 따라 아홉 (번갈아 진한 색)
    for (let i = 0; i < 9; i++) {
      const a0 = Math.PI + (i * Math.PI) / 9 + 0.03, a1 = Math.PI + ((i + 1) * Math.PI) / 9 - 0.03, c = i % 2 ? BRICK : BRICK2;
      g.beginPath(); g.arc(CX, AY, AW + RING, a0, a1); g.arc(CX, AY, AW + 4, a1, a0, true); g.closePath();
      paint(g, ball(g, CX, AY - AW, AW + RING, AW + RING, c, 10), rgba(mix(c, BO, 0.6), 0.9), 2.5);
    }
    // 몸통 테두리
    g.beginPath(); g.rect(BL, BT, BR - BL, BB - BT); g.lineJoin = 'round'; g.strokeStyle = BO; g.lineWidth = 6; g.stroke();
    // 입구 둘레 옅은 불빛 (몸통 · 받침돌 안에서만)
    g.save(); g.beginPath(); g.rect(BL, BT, BR - BL, BB - BT); g.rect(CX - 440, 856, 880, 84); g.clip(); glow(g, CX, 800, 250, FLAME2, 0.3); g.restore();

    // 화구 속: 짙은 바탕 · 아래쪽 불빛에 따뜻하게 · 양옆 그늘 · 바닥
    g.beginPath(); arch(AW);
    const ig = g.createRadialGradient(CX, 830, 20, CX, 780, 220);
    ig.addColorStop(0, mix(INNER, FLAME, 0.45)); ig.addColorStop(0.5, mix(INNER, FLAME, 0.12)); ig.addColorStop(1, hex(INNER, -10));
    paint(g, ig);
    g.save(); g.beginPath(); arch(AW); g.clip();
    g.fillStyle = hgrad(g, CX - AW, CX + AW, [[0, rgba('#000000', 0.35)], [0.18, rgba('#000000', 0)], [0.82, rgba('#000000', 0)], [1, rgba('#000000', 0.35)]]); g.fillRect(CX - AW, AY - AW, AW * 2, BB - AY + AW);
    ellipse(g, CX, 868, AW - 10, 18, rgba(mix(INNER, STONE, 0.35), 0.9));
    // 장작: 엇갈린 둘 + 위 하나 · 자른 면 밝게 (나이테)
    const cut = mix(LOG, '#e8c890', 0.55);
    const log = (x, y, len, r, a) => {
      g.save(); g.translate(x, y); g.rotate(a);
      rrect(g, -len / 2, -r, len, r * 2, r); paint(g, vgrad(g, -r, r, [[0, hex(LOG, 22)], [1, hex(LOG, -22)]]), LO, 4);
      line(g, [[-len / 2 + r, -r * 0.35], [len / 2 - r * 1.5, -r * 0.45]], 3, rgba(hex(LOG, -40), 0.6));
      g.beginPath(); g.ellipse(len / 2 - r * 0.5, 0, r * 0.55, r * 0.95, 0, 0, TAU); paint(g, cut, LO, 3);
      g.beginPath(); g.ellipse(len / 2 - r * 0.5, 0, r * 0.28, r * 0.5, 0, 0, TAU); g.strokeStyle = rgba(hex(LOG, -10), 0.6); g.lineWidth = 2; g.stroke();
      g.restore();
    };
    log(CX, 820, 170, 17, 0.03);
    // 불꽃: 바깥 주황 (가운데 크게 · 양옆 작게) → 노란 속 → 흰빛 심
    glow(g, CX, 780, 130, FLAME2, 0.45);
    const fl = (x, by, w, h, lean, c1, c2) => { flamePath(g, x, by, w, h, lean); paint(g, vgrad(g, by - h, by, [[0, c1], [1, c2]])); };
    fl(CX - 62, 826, 72, 112, -10, hex(FLAME, 10), FLAME);
    fl(CX + 66, 828, 78, 122, 12, hex(FLAME, 10), FLAME);
    fl(CX, 828, 112, 186, 4, hex(FLAME, 16), FLAME);
    fl(CX - 4, 830, 70, 118, -4, mix(FLAME2, '#ffffff', 0.15), FLAME2);
    fl(CX - 2, 830, 30, 52, 0, '#fff6dc', mix(FLAME2, '#ffffff', 0.5));
    // 앞 장작 둘 (불꽃 밑동을 가림)
    log(CX - 40, 846, 190, 20, 0.14); log(CX + 44, 850, 190, 20, -0.16);
    g.restore();
    // 입구 테두리
    g.beginPath(); arch(AW); g.lineJoin = 'round'; g.strokeStyle = BO; g.lineWidth = 5; g.stroke();

    // 원목 상판: 윗면 (뒤로 좁아짐) · 앞면 두께 · 아래 몰딩
    rrect(g, CX - 424, BT - 4, 848, 18, 5); paint(g, vgrad(g, BT - 4, BT + 14, [[0, hex(TOP, -16)], [1, hex(TOP, -34)]]), TO, 5);
    poly(g, [[CX - 414, 412], [CX + 414, 412], [CX + 440, 480], [CX - 440, 480]]);
    paint(g, vgrad(g, 412, 480, [[0, hex(TOP, 12)], [1, hex(TOP, 22)]]), TO, 6);
    rrect(g, CX - 440, 478, 880, 38, 7); paint(g, vgrad(g, 478, 516, [[0, hex(TOP, 4)], [1, hex(TOP, -22)]]), TO, 6);
    // 나뭇결 · 빛
    for (const [y, x0, x1] of [[432, -300, -60], [446, 40, 330], [462, -220, 120]]) line(g, [[CX + x0, y], [CX + x1, y]], 3, rgba(hex(TOP, -36), 0.4));
    line(g, [[CX - 420, 486], [CX + 420, 486]], 4, rgba('#ffffff', 0.45));
  },

  // ⑥ 화이트 플로어 스탠드: 둥근 흰 받침 · 가는 대 · 큰 흰 드럼 갓 (위 테에 갈색 끈 리본 · 앞 나비 매듭) · 가장자리 은은한 빛
  white_floor_stand_lamp: (g, S_, item) => {
    const [BODY, SHADE, RIB, LIGHT] = item.colors, O = COOL, k = 490, ky = 0.2;
    const ty = BASE_Y - 1.72 * k, by = BASE_Y - 1.42 * k, rt = 0.24 * k, rb = 0.25 * k;
    glow(g, CX, (ty + by) / 2 + 10, 300, LIGHT, 0.6); glow(g, CX, by + 20, 170, '#ffe8b8', 0.35);
    // 받침: 옆 두께 → 윗면 · 가운데 이음 뭉치
    g.beginPath(); g.moveTo(CX - 92, 902); g.lineTo(CX - 92, 920); g.ellipse(CX, 920, 92, 20, 0, Math.PI, 0, true); g.lineTo(CX + 92, 902); g.closePath();
    paint(g, cylGrad(g, CX - 92, CX + 92, mix(BODY, '#d8d2c8', 0.4), 18), O, 6);
    g.beginPath(); g.ellipse(CX, 902, 92, 20, 0, 0, TAU); paint(g, vgrad(g, 882, 922, [[0, hex(BODY, 8)], [1, BODY]]), O, 6);
    ellipse(g, CX - 30, 897, 34, 7, 'rgba(255,255,255,0.6)');
    rrect(g, CX - 18, 878, 36, 24, 9); paint(g, cylGrad(g, CX - 18, CX + 18, BODY, 16), O, 5);
    // 대
    rrect(g, CX - 8, by + rb * ky - 6, 16, 884 - by - rb * ky + 6, 8); paint(g, cylGrad(g, CX - 8, CX + 8, BODY, 18), O, 5);
    // 갓
    drumShade(g, CX, ty, by, rt, rb, ky, SHADE, LIGHT, O);
    // 끈 리본: 위 테 아래 앞쪽 한 줄 · 앞 가운데 나비 매듭 (고리 둘 · 꼬리 둘)
    const ry = ty + 15;
    g.beginPath(); g.ellipse(CX, ry, rt + 1, rt * ky, 0, 0.02, Math.PI - 0.02); g.strokeStyle = RIB; g.lineWidth = 5.5; g.stroke();
    const bx = CX, bY = ry + rt * ky;
    g.lineCap = 'round';
    for (const s of [-1, 1]) {
      g.beginPath(); g.ellipse(bx + s * 22, bY - 5, 21, 11, s * 0.25, 0, TAU); g.strokeStyle = RIB; g.lineWidth = 5.5; g.stroke();
      line(g, [[bx + s * 2, bY + 2], [bx + s * 11, bY + 26], [bx + s * 22, bY + 48]], 5.5, RIB);
    }
    g.beginPath(); g.arc(bx, bY, 6, 0, TAU); paint(g, hex(RIB, 10), hex(RIB, -40), 2);
  },

  // ⑤ 원목 테이블 램프: 둥근 원목 받침 · 깎은 원목 대 (구슬 마디) · 아래가 넓은 흰 드럼 갓 · 가장자리 은은한 빛
  wood_table_lamp: (g, S_, item) => {
    const [WOOD, SHADE, LIGHT] = item.colors, WO = OUTLINE(WOOD), k = 1700, ky = 0.2;
    const ty = BASE_Y - 0.5 * k, by = BASE_Y - 0.32 * k, rt = 0.1 * k, rb = 0.135 * k;
    glow(g, CX, (ty + by) / 2 + 20, 330, LIGHT, 0.42); glow(g, CX, by + 20, 170, '#ffe8b8', 0.25);
    // 받침: 옆 두께 → 윗면
    const bR = 0.088 * k, bT = BASE_Y - 0.032 * k + 6;
    g.beginPath(); g.moveTo(CX - bR, bT); g.lineTo(CX - bR + 4, BASE_Y - 24); g.ellipse(CX, BASE_Y - 24, bR - 4, 24, 0, Math.PI, 0, true); g.lineTo(CX + bR, bT); g.closePath();
    paint(g, cylGrad(g, CX - bR, CX + bR, hex(WOOD, -12), 22), WO, 6);
    g.beginPath(); g.ellipse(CX, bT, bR, 28, 0, 0, TAU); paint(g, vgrad(g, bT - 28, bT + 28, [[0, hex(WOOD, 18)], [1, hex(WOOD, 4)]]), WO, 6);
    g.beginPath(); g.ellipse(CX, bT, bR * 0.62, 17, 0, 0, TAU); g.strokeStyle = rgba(hex(WOOD, -30), 0.45); g.lineWidth = 3; g.stroke();
    // 깎은 대 (회전체 옆모습)
    const prof = [[0.034, 0.032], [0.026, 0.05], [0.02, 0.07], [0.042, 0.1], [0.05, 0.13], [0.042, 0.16], [0.02, 0.185], [0.015, 0.22], [0.016, 0.26], [0.026, 0.28], [0.017, 0.3], [0.012, 0.33]];
    lathePath(g, prof, k, BASE_Y - 6);
    paint(g, cylGrad(g, CX - 0.05 * k, CX + 0.05 * k, WOOD, 26), WO, 6);
    ellipse(g, CX - 0.018 * k, BASE_Y - 6 - 0.13 * k, 14, 30, 'rgba(255,255,255,0.4)');
    // 갓
    drumShade(g, CX, ty, by, rt, rb, ky, SHADE, LIGHT, COOL);
  },

  // ⑩ 크림 버섯 스툴: 짧고 굵은 기둥 (아래 살짝 퍼짐) · 넓고 납작한 둥근 갓 (말린 가장자리 아래 음영)
  cream_mushroom_stool: (g, S_, item) => {
    const [CAP, SH, STEM] = item.colors, O = OUTLINE(SH), k = 1150;
    // 기둥: 위 잘록 → 아래 퍼짐 · 바닥 타원
    const sy = BASE_Y - 0.25 * k;
    g.beginPath(); g.moveTo(CX - 0.114 * k, sy); g.bezierCurveTo(CX - 0.11 * k, 760, CX - 0.13 * k, 860, CX - 0.16 * k, BASE_Y - 22);
    g.ellipse(CX, BASE_Y - 22, 0.16 * k, 22, 0, Math.PI, 0, true);
    g.bezierCurveTo(CX + 0.13 * k, 860, CX + 0.11 * k, 760, CX + 0.114 * k, sy); g.closePath();
    paint(g, cylGrad(g, CX - 0.16 * k, CX + 0.16 * k, STEM, 22), O, 6);
    shine(g, CX - 0.07 * k, sy + 70, CX - 0.085 * k, 900, 16, 0.4);
    // 갓 아래 그늘 (기둥 윗부분)
    g.save(); g.beginPath(); g.rect(CX - 200, sy - 10, 400, 80); g.clip();
    ellipse(g, CX, sy + 8, 0.12 * k, 34, rgba(hex(SH, -30), 0.45)); g.restore();
    // 갓: 말린 가장자리 아랫면 (음영) → 둥근 윗면
    const cy = 640, rx = 0.35 * k, ry = 74;
    g.beginPath(); g.ellipse(CX, cy + 16, rx - 4, ry, 0, 0, TAU); paint(g, vgrad(g, cy - ry, cy + ry + 16, [[0, SH], [1, hex(SH, -20)]]), O, 6);
    const dome = () => { g.beginPath(); g.ellipse(CX, cy, rx, ry, 0, 0, Math.PI); g.bezierCurveTo(CX - rx, cy - 120, CX - rx * 0.62, 450, CX, 448); g.bezierCurveTo(CX + rx * 0.62, 450, CX + rx, cy - 120, CX + rx, cy); g.closePath(); };
    dome();
    const cg = g.createRadialGradient(CX - 120, 500, 30, CX, 560, rx * 1.05);
    cg.addColorStop(0, hex(CAP, 14)); cg.addColorStop(0.55, CAP); cg.addColorStop(1, mix(CAP, SH, 0.75));
    paint(g, cg, O, 6);
    // 윗면 납작한 앉는 자리 (옅은 타원) · 가장자리 말림 빛 · 반짝
    ellipse(g, CX - 10, 500, 230, 40, rgba('#ffffff', 0.22));
    g.save(); dome(); g.clip(); g.beginPath(); g.ellipse(CX, cy - 6, rx - 8, ry - 10, 0, 0.15, Math.PI - 0.15); g.strokeStyle = rgba(hex(SH, -6), 0.45); g.lineWidth = 10; g.stroke(); g.restore();
    ellipse(g, CX - 200, 520, 60, 22, 'rgba(255,255,255,0.55)', -0.35);
    ellipse(g, CX - 262, 556, 12, 9, 'rgba(255,255,255,0.7)');
  },

  // ⑪ 열매 나무 화분: 둥근 화분 (테 · 흙) · 가는 가지 · 초록 잎 · 동그란 크림 열매가 대롱
  fruit_tree_pot: (g, S_, item) => {
    const [LEAF, FRUIT, BRANCH, POT] = item.colors, PO = OUTLINE(POT), FO = OUTLINE(mix(FRUIT, '#c8b890', 0.5)), k = 820, kz = 0.3 * k;
    const P = ([x, y, z]) => [CX + x * k, BASE_Y - y * k + z * kz - 6];
    // 가지 (3D 모형과 같은 자리)
    const B = [[[0, 0.255, 0], [0.01, 0.5, 0.005], 16], [[0.01, 0.5, 0.005], [-0.03, 0.68, 0.01], 13], [[0.01, 0.5, 0.005], [0.16, 0.66, 0.04], 10], [[-0.03, 0.68, 0.01], [-0.2, 0.8, 0.03], 8],
      [[-0.03, 0.68, 0.01], [0.02, 0.9, -0.02], 8], [[0.16, 0.66, 0.04], [0.24, 0.78, 0.06], 7], [[0.01, 0.42, 0.0], [-0.14, 0.5, 0.06], 8], [[0.02, 0.9, -0.02], [0.13, 0.97, -0.04], 6],
      [[-0.01, 0.59, 0.0075], [-0.2, 0.62, 0.02], 6], [[-0.005, 0.79, -0.005], [-0.12, 0.9, -0.05], 6], [[0.07, 0.564, 0.019], [0.1, 0.78, 0.07], 6], [[0.184, 0.696, 0.046], [0.27, 0.68, 0.0], 5], [[0.064, 0.928, -0.028], [0.19, 0.9, 0.03], 5]];
    // 잎 · 열매 자리를 가장 가까운 가지 위로 (3D 모형과 같게)
    const snap = (p) => {
      let best = p, d = Infinity;
      for (const [a, b] of B) {
        const ab = [0, 1, 2].map((i) => b[i] - a[i]), L = ab.reduce((s, v) => s + v * v, 0), t = Math.max(0, Math.min(1, ab.reduce((s, v, i) => s + v * (p[i] - a[i]), 0) / L));
        const q = a.map((v, i) => v + ab[i] * t), dd = q.reduce((s, v, i) => s + (v - p[i]) ** 2, 0);
        if (dd < d) { d = dd; best = q; }
      }
      return best;
    };
    const LV = [[-0.2, 0.8, 0.03, -0.9], [-0.22, 0.83, -0.02, -0.4], [0.02, 0.9, -0.02, 0.3], [-0.04, 0.95, 0.02, -0.3], [0.13, 0.97, -0.04, 0.8], [0.12, 1.0, 0.0, 0.2],
      [0.24, 0.78, 0.06, 1.0], [0.27, 0.8, 0.0, 0.6], [-0.14, 0.5, 0.06, -1.1], [-0.16, 0.53, 0.0, -0.6], [0.16, 0.66, 0.04, 0.9], [-0.03, 0.68, 0.01, -0.2],
      [0.07, 0.58, 0.05, 0.8], [-0.1, 0.74, 0.06, -0.8], [0.06, 0.82, 0.05, 0.5], [0.2, 0.72, -0.04, 1.2], [-0.12, 0.88, -0.05, -0.6],
      [0.18, 0.88, 0.03, 0.9], [-0.2, 0.62, 0.02, -1.0], [0.0, 0.74, -0.06, 0.1], [0.1, 0.76, 0.07, 0.6], [-0.08, 0.98, -0.02, -0.5], [0.26, 0.68, 0.05, 1.3]];
    const FR = [[-0.17, 0.75, 0.05], [-0.06, 0.62, 0.06], [0.12, 0.6, 0.07], [0.22, 0.72, 0.08], [0.0, 0.84, 0.05], [0.1, 0.9, 0.0], [-0.12, 0.45, 0.07], [-0.2, 0.74, -0.04], [0.17, 0.62, -0.05], [-0.05, 0.86, -0.06]];
    const leaf = ([x, y, z, tilt], i) => {
      const [px, py] = P(snap([x, y, z])), len = 76 + rnd(i, 2) * 28, a = -Math.PI / 2 + tilt * 0.95 + (rnd(i, 5) - 0.5) * 0.3, c = z < 0 ? hex(LEAF, -14) : LEAF;
      leafPath(g, px, py, a, len, 25);
      paint(g, hgrad(g, px - len, px + len, [[0, hex(c, 14)], [1, hex(c, -16)]]), OUTLINE(LEAF), 4);
      g.save(); g.translate(px, py); g.rotate(a); line(g, [[6, 0], [len * 0.85, 0]], 2.5, rgba(hex(c, -45), 0.55)); g.restore();
    };
    const fruit = ([x, y, z], i) => {
      const r = (0.036 + rnd(i, 4) * 0.012) * k * 0.95, [px, py0] = P(snap([x, y, z])), py = py0 + 0.012 * k;
      line(g, [[px, py0], [px + 2, py + 10]], 4, BRANCH);
      g.beginPath(); g.ellipse(px, py + 6 + r, r, r * 0.95, 0, 0, TAU); paint(g, ball(g, px, py + 6 + r, r, r, z < 0 ? hex(FRUIT, -10) : FRUIT, 18), FO, 4);
      ellipse(g, px - r * 0.35, py + 6 + r * 0.6, r * 0.28, r * 0.18, 'rgba(255,255,255,0.75)', -0.5);
    };
    // 화분: 둥근 배 · 받침 · 입 테 · 흙 (먼저 그림 → 줄기는 흙에서 올라옴)
    const potProf = [[0.1, 0.012], [0.13, 0.035], [0.16, 0.09], [0.165, 0.16], [0.15, 0.22], [0.14, 0.245]];
    rrect(g, CX - 0.11 * k, BASE_Y - 22, 0.22 * k, 22, 8); paint(g, vgrad(g, BASE_Y - 22, BASE_Y, [[0, hex(POT, -26)], [1, hex(POT, -44)]]), PO, 5);
    lathePath(g, potProf, k, BASE_Y - 4);
    paint(g, cylGrad(g, CX - 0.165 * k, CX + 0.165 * k, POT, 26), PO, 6);
    const ry = BASE_Y - 4 - 0.262 * k;
    g.beginPath(); g.ellipse(CX, ry, 0.158 * k, 28, 0, 0, TAU); paint(g, vgrad(g, ry - 28, ry + 28, [[0, hex(POT, 22)], [1, hex(POT, 0)]]), PO, 6);
    g.beginPath(); g.ellipse(CX, ry + 2, 0.128 * k, 19, 0, 0, TAU); paint(g, vgrad(g, ry - 18, ry + 20, [[0, '#4a3628'], [1, '#6a5040']]), hex(POT, -40), 3);
    shine(g, CX - 0.12 * k, BASE_Y - 160, CX - 0.125 * k, BASE_Y - 70, 14, 0.4);
    // 뒤쪽 잎 · 열매 → 가지 → 앞쪽 잎 · 열매
    LV.forEach((l, i) => l[2] < 0 && leaf(l, i));
    FR.forEach((f, i) => f[2] < 0 && fruit(f, i));
    for (const [a, b, w] of B) stick(g, [P(a), P(b)], w, BRANCH, OUTLINE(BRANCH), 0.2);
    LV.forEach((l, i) => l[2] >= 0 && leaf(l, i));
    FR.forEach((f, i) => f[2] >= 0 && fruit(f, i));
  },

  // ⑫ 크림 캣타워: 넓은 바닥판 · 숨숨집 (둥근 짙은 입구) · 밧줄 감은 기둥 · 판 둘 · 꼭대기 둥근 침대 · 방울 장난감
  cream_cat_tower: (g, S_, item) => {
    const [BOARD, SH, POST, HOLE] = item.colors, O = OUTLINE(SH), ROPE = mix(POST, '#a0784a', 0.25), RO = OUTLINE(POST), k = 480, kz = 0.28 * k;
    // 3D → 그림: 앞(z 0.43) 바닥이 940 · 뒤로 갈수록 위로 · 살짝 좁아짐
    const sc = (z) => 1 - (0.43 - z) * 0.12;
    const P = (x, y, z) => [CX + x * k * sc(z), BASE_Y - y * k - (0.43 - z) * kz];
    // 상자: 윗면 (사다리꼴) · 앞면
    const box3 = (x0, x1, y0, y1, z0, z1, c = BOARD, top = true) => {
      const a = P(x0, y1, z1), b = P(x1, y1, z1), c0 = P(x1, y0, z1), d = P(x0, y0, z1);
      poly(g, [a, b, c0, d]); paint(g, vgrad(g, a[1], d[1], [[0, hex(c, 2)], [1, mix(c, SH, 0.55)]]), O, 5);
      if (top) { poly(g, [P(x0, y1, z0), P(x1, y1, z0), b, a]); paint(g, vgrad(g, P(0, y1, z0)[1], a[1], [[0, hex(c, 4)], [1, hex(c, 14)]]), O, 5); line(g, [[a[0] + 10, a[1] + 4], [b[0] - 10, b[1] + 4]], 3, rgba('#ffffff', 0.5)); }
    };
    // 판: 크림 판 + 아래 음영 띠
    const board = (x0, x1, y, z0, z1, t = 0.05) => { if (y - t > 0.02) box3(x0 + 0.01, x1 - 0.01, y - t - 0.02, y - t, z0 + 0.01, z1 - 0.01, SH, false); box3(x0, x1, y - t, y, z0, z1); };
    // 밧줄 기둥: 세로 원통 + 감은 줄 무늬
    const post = (x, z, y0, y1, r = 0.05) => {
      const [l, t] = P(x - r, y1, z), [rr, b] = P(x + r, y0, z);
      g.beginPath(); g.rect(l, t, rr - l, b - t); paint(g, cylGrad(g, l, rr, ROPE, 22), RO, 4);
      g.save(); g.beginPath(); g.rect(l, t, rr - l, b - t); g.clip();
      for (let y = b - 5; y > t; y -= 9) { g.beginPath(); g.moveTo(l, y - 3); g.quadraticCurveTo((l + rr) / 2, y + 3, rr, y - 3); g.strokeStyle = rgba(hex(ROPE, -40), 0.6); g.lineWidth = 2.5; g.stroke(); }
      g.restore();
      g.beginPath(); g.rect(l, t, rr - l, b - t); g.strokeStyle = RO; g.lineWidth = 4; g.stroke();
    };
    const P1 = 0.62, P2 = 1.04, P3 = 1.46;
    // 바닥판
    board(-0.43, 0.43, 0.06, -0.43, 0.43, 0.06);
    // 뒤 기둥 (왼쪽 뒤 · 오른쪽 뒤) · 판2 는 왼쪽 뒤 위
    post(-0.3, -0.3, 0.06, P2 - 0.05);
    post(0.27, -0.24, 0.06, P1 - 0.05);
    // 숨숨집: 상자 · 둥근 입구 (음영 테 · 짙은 속) · 지붕판
    const HX = -0.17, HZ = 0.12, HW = 0.42, HH = 0.36;
    box3(HX - HW / 2, HX + HW / 2, 0.06, 0.06 + HH, HZ - HW / 2, HZ + HW / 2, BOARD, false);
    const [hx, hy] = P(HX, 0.06 + HH * 0.47, HZ + HW / 2);
    g.beginPath(); g.arc(hx, hy, 0.122 * k, 0, TAU); paint(g, SH, O, 4);
    g.beginPath(); g.arc(hx, hy, 0.1 * k, 0, TAU); paint(g, vgrad(g, hy - 50, hy + 50, [[0, hex(HOLE, -14)], [1, hex(HOLE, 14)]]), hex(HOLE, -20), 3);
    board(HX - 0.23, HX + 0.23, 0.06 + HH + 0.04, HZ - 0.23, HZ + 0.23, 0.04);
    // 오른쪽 앞 기둥 · 판1 · 가운데 기둥 · 판2
    post(0.27, 0.22, 0.06, P1 - 0.05, 0.045);
    board(-0.01, 0.41, P1, -0.35, 0.35);
    // 방울 장난감 (판1 앞 가장자리에서 대롱)
    const [sx, sy0] = P(0.3, P1 - 0.05, 0.3), [, sy1] = P(0.3, P1 - 0.27, 0.3);
    line(g, [[sx, sy0], [sx, sy1]], 3, hex(SH, -30));
    g.beginPath(); g.arc(sx, sy1 + 16, 17, 0, TAU); paint(g, ball(g, sx, sy1 + 16, 17, 17, mix(BOARD, '#ffffff', 0.4), 16), O, 4);
    post(0.1, -0.1, P1, P3 - 0.05);
    board(-0.46, -0.02, P2, -0.44, 0);
    // 꼭대기 둥근 침대: 받침판 → 도톰한 테 (안쪽 방석)
    const [bx, byT] = P(0.06, P3, -0.08), rx = 0.265 * k, ryE = 0.265 * kz * 1.35;
    g.beginPath(); g.moveTo(bx - 0.25 * k, byT); g.lineTo(bx - 0.25 * k, byT + 26); g.ellipse(bx, byT + 26, 0.25 * k, ryE * 0.9, 0, Math.PI, 0, true); g.lineTo(bx + 0.25 * k, byT); g.closePath();
    paint(g, vgrad(g, byT, byT + 26 + ryE, [[0, BOARD], [1, mix(BOARD, SH, 0.7)]]), O, 5);
    g.beginPath(); g.ellipse(bx, byT - 22, rx, ryE + 10, 0, 0, TAU); paint(g, ball(g, bx, byT - 22, rx, ryE + 10, BOARD, 14), O, 6);
    g.beginPath(); g.ellipse(bx, byT - 30, rx - 34, ryE - 16, 0, 0, TAU); paint(g, vgrad(g, byT - 30 - ryE, byT - 30 + ryE, [[0, hex(SH, -18)], [1, SH]]), rgba(O, 0.7), 4);
    ellipse(g, bx - rx * 0.55, byT - 34, 26, 10, 'rgba(255,255,255,0.6)', -0.3);
  },
};
