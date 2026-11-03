// 논현 가구 그림 [아늑한 구석]: 벽걸이 밀짚모자 · 크림 테디베어 · 라탄 손가방 · 니트 담요 더미 · 가죽 슬리퍼 · 벤자민 화분
//  정면에서 살짝 위로 · 바닥 y ≈ 940 (모자는 벽에 건 모습 전체) · 짚 · 털 · 가죽 · 니트는 따뜻한 짙은 선 · 슬리퍼는 바닥 소품이라 조금 더 위에서
import { TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse } from './kit.js';

const CX = 512;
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
// 테두리 있는 굵은 줄 (줄기 · 손잡이): 짙은 선 → 색 → 위 빛
function stick(g, pts, w, c, o = OUTLINE(c), hi = 0.28) {
  curve(g, pts); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = o; g.lineWidth = w + 8; g.stroke();
  g.strokeStyle = c; g.lineWidth = w; g.stroke();
  if (hi) { curve(g, pts.map(([x, y]) => [x - w * 0.2, y - w * 0.1])); g.strokeStyle = rgba('#ffffff', hi); g.lineWidth = w * 0.3; g.stroke(); }
}
// 돌린 타원 (가운데 (x, y) · 각 a)
function oval(g, x, y, rx, ry, a, fill, o, w = 6) { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, TAU); paint(g, fill, o, w); }
// 동그란 면 그라데이션 (왼쪽 위 밝음)
function ball(g, x, y, rx, ry, c, d = 30) {
  const r = g.createRadialGradient(x - rx * 0.35, y - ry * 0.45, Math.min(rx, ry) * 0.1, x, y, Math.max(rx, ry) * 1.05);
  r.addColorStop(0, hex(c, d)); r.addColorStop(0.55, c); r.addColorStop(1, hex(c, -d)); return r;
}
// 뾰족한 잎 (밑 (x, y) 에서 각 a 로 len)
function leafPath(g, x, y, a, len, wid) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.3, -wid, len * 0.75, -wid * 0.75, len, 0); g.bezierCurveTo(len * 0.75, wid * 0.75, len * 0.3, wid, 0, 0); g.closePath();
  g.restore();
}

export const COZY_NOOK_PAINTERS = {
  // ⑯ 벽걸이 밀짚모자: 벽에 납작한 넓은 챙 (살짝 물결) · 앞으로 볼록한 둥근 머리 · 동심 땋은 무늬 · 크림 리본 띠 + 오른쪽 아래 나비 매듭 · 위 못
  wall_straw_hat: (g, S_, item) => {
    const [ST, WV, RIB] = item.colors, O = OUTLINE(ST), cy = 512, R = 400, ky = 0.95, ccx = CX - 4, ccy = cy + 16, CR = 186;
    const rAt = (a) => R * (1 + 0.012 * Math.sin(5 * a + 0.4) + 0.006 * Math.sin(2 * a + 1.1));
    const brim = (k = 1, dx = 0, dy = 0) => { g.beginPath(); for (let i = 0; i <= 120; i++) { const a = (i / 120) * TAU, r = rAt(a) * k; i ? g.lineTo(CX + dx + Math.cos(a) * r, cy + dy + Math.sin(a) * r * ky) : g.moveTo(CX + dx + Math.cos(a) * r, cy + dy + Math.sin(a) * r * ky); } g.closePath(); };
    // 챙: 아래 말린 두께 (조금 짙게) → 윗면
    brim(1, 0, 10); paint(g, hex(ST, -34), O, 7);
    brim();
    const bg = g.createRadialGradient(CX - 120, cy - 150, 60, CX, cy, R * 1.05);
    bg.addColorStop(0, hex(ST, 22)); bg.addColorStop(0.6, ST); bg.addColorStop(1, hex(ST, -22));
    paint(g, bg, O, 7);
    // 챙 땋은 무늬: 동심 띠 경계 + 띠마다 비스듬한 눈 (띠마다 방향 바꿈)
    g.save(); brim(0.985); g.clip();
    for (let k = 0, r0 = CR + 34; r0 < R + 10; k++, r0 += 30) {
      g.strokeStyle = rgba(hex(WV, -10), 0.75); g.lineWidth = 3.5; brim(r0 / R); g.stroke();
      const rm = (r0 + 15) / R, n = Math.round((TAU * r0) / 15);
      g.strokeStyle = rgba(WV, 0.85); g.lineWidth = 3; g.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU, r = rAt(a) * rm, t = k % 2 ? 0.25 : -0.25;
        const x = CX + Math.cos(a) * r, y = cy + Math.sin(a) * r * ky, tx = -Math.sin(a), ty = Math.cos(a) * ky;
        g.beginPath(); g.moveTo(x - Math.cos(a) * 10 + tx * 6 * t * 4, y - Math.sin(a) * 10 * ky + ty * 6 * t * 4); g.lineTo(x + Math.cos(a) * 10 - tx * 6 * t * 4, y + Math.sin(a) * 10 * ky - ty * 6 * t * 4); g.stroke();
      }
    }
    // 챙 끝 말림 빛 (위) · 그늘 (아래)
    g.strokeStyle = rgba('#ffffff', 0.35); g.lineWidth = 8; g.beginPath(); g.ellipse(CX, cy, R * 0.955, R * 0.955 * ky, 0, Math.PI * 1.1, Math.PI * 1.75); g.stroke();
    g.restore();
    // 머리 둘레 챙에 옅은 그늘 (볼록한 머리 밑)
    const ao = g.createRadialGradient(ccx + 10, ccy + 14, CR + 20, ccx + 10, ccy + 14, CR + 90);
    ao.addColorStop(0, rgba(hex(WV, -30), 0.3)); ao.addColorStop(1, rgba(hex(WV, -30), 0));
    g.save(); brim(0.99); g.clip(); g.fillStyle = ao; g.fillRect(0, 0, 1024, 1024); g.restore();
    // 리본 띠 (머리 둘레 고리)
    const RO = mix(OUTLINE(RIB), O, 0.5);
    g.beginPath(); g.arc(ccx, ccy, CR + 30, 0, TAU); paint(g, ball(g, ccx, ccy, CR + 30, CR + 30, RIB, 18), RO, 6);
    g.strokeStyle = rgba(hex(RIB, -40), 0.5); g.lineWidth = 3;
    for (const r of [CR + 6, CR + 24]) { g.beginPath(); g.arc(ccx, ccy, r, 0, TAU); g.stroke(); }
    // 머리 (앞으로 볼록): 둥근 면 · 동심 띠 (꼭대기가 살짝 아래로)
    g.beginPath(); g.arc(ccx, ccy, CR, 0, TAU);
    const cg = g.createRadialGradient(ccx - 60, ccy - 70, 20, ccx, ccy, CR);
    cg.addColorStop(0, hex(ST, 30)); cg.addColorStop(0.65, hex(ST, 6)); cg.addColorStop(1, hex(ST, -26));
    paint(g, cg, O, 7);
    g.save(); g.beginPath(); g.arc(ccx, ccy, CR - 4, 0, TAU); g.clip();
    for (let k = 0, r = 26; r < CR; k++, r += 26) {
      const t = r / CR, x = ccx, y = ccy + 14 * (1 - t);
      g.strokeStyle = rgba(hex(WV, -14), 0.7); g.lineWidth = 3.5; g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
      const n = Math.max(6, Math.round((TAU * (r - 13)) / 15));
      g.strokeStyle = rgba(WV, 0.8); g.lineWidth = 3; g.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU, rr = r - 13, s = k % 2 ? 1 : -1;
        const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr, dx = Math.cos(a + s * 0.7) * 10, dy = Math.sin(a + s * 0.7) * 10;
        g.beginPath(); g.moveTo(px - dx, py - dy); g.lineTo(px + dx, py + dy); g.stroke();
      }
    }
    ellipse(g, ccx - 70, ccy - 85, 60, 30, rgba('#ffffff', 0.35), -0.6);
    g.restore();
    // 나비 매듭 (띠 오른쪽 아래): 꼬리 둘 → 고리 둘 → 매듭
    const ba = 0.85, bx = ccx + Math.cos(ba) * (CR + 18), by = ccy + Math.sin(ba) * (CR + 18), tA = ba + Math.PI / 2;
    for (const [dx, dy, a] of [[30, 120, 0.25], [80, 95, -0.3]]) {
      g.save(); g.translate(bx, by); g.rotate(a);
      poly(g, [[-16 + dx * 0.1, 0], [16 + dx * 0.1, 0], [dx * 0.4 + 24, dy], [dx * 0.4 + 6, dy - 16], [dx * 0.4 - 14, dy]]);
      paint(g, vgrad(g, 0, dy, [[0, RIB], [1, hex(RIB, -24)]]), RO, 5); g.restore();
    }
    for (const s of [-1, 1]) {
      const lx = bx + Math.cos(tA) * s * 52, ly = by + Math.sin(tA) * s * 52;
      oval(g, lx, ly, 56, 32, tA, ball(g, lx, ly, 56, 32, RIB, 16), RO, 5);
      oval(g, lx + Math.cos(tA) * s * 8, ly + Math.sin(tA) * s * 8, 26, 10, tA, rgba(hex(RIB, -36), 0.55));
    }
    oval(g, bx, by, 26, 24, 0, ball(g, bx, by, 26, 24, hex(RIB, -6), 16), RO, 5);
    // 못 (챙 위 끝)
    g.beginPath(); g.arc(CX, 104, 17, 0, TAU); paint(g, ball(g, CX, 104, 17, 17, '#a8987e', 30), '#5a4a3a', 5);
  },

  // ⑰ 크림 테디베어: 앉은 곰 (다리 앞으로 · 발바닥 보임) · 팔 아래로 · 둥근 귀 (안쪽 음영) · 밝은 주둥이 · 짙은 코 · 눈 (반짝) · 배 밝게
  cream_teddy_bear: (g, S_, item) => {
    const [FUR, SH, EYE] = item.colors, O = OUTLINE(FUR), MUZ = mix(FUR, '#ffffff', 0.4);
    // 털 결: 면 안에 옅은 짧은 곡선
    const fuzz = (x, y, rx, ry, seed) => {
      g.save(); g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.clip(); g.lineCap = 'round'; g.lineWidth = 3;
      for (let i = 0; i < 18; i++) {
        const px = x + (rnd(i, seed) - 0.5) * rx * 1.7, py = y + (rnd(i, seed + 1) - 0.5) * ry * 1.7;
        g.strokeStyle = rgba(hex(SH, -10), 0.22);
        g.beginPath(); g.arc(px, py, 9, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
      }
      g.restore();
    };
    // 몸 · 배
    oval(g, CX, 690, 200, 215, 0, ball(g, CX, 690, 200, 215, FUR, 22), O, 7);
    fuzz(CX, 690, 200, 215, 1);
    oval(g, CX, 724, 122, 132, 0, ball(g, CX, 724, 122, 132, MUZ, 14));
    // 팔 (몸 옆 · 아래로 벌어짐) · 손바닥
    for (const s of [-1, 1]) {
      oval(g, CX + s * 196, 676, 66, 142, -s * 0.3, ball(g, CX + s * 196, 676, 66, 142, FUR, 22), O, 7);
      oval(g, CX + s * 232, 794, 40, 30, -s * 0.3, ball(g, CX + s * 232, 794, 40, 30, SH, 14), mix(O, SH, 0.4), 4);
    }
    // 다리 (앞으로) · 발 · 발바닥
    for (const s of [-1, 1]) {
      oval(g, CX + s * 112, 818, 100, 88, 0, ball(g, CX + s * 112, 818, 100, 88, FUR, 20), O, 7);
      oval(g, CX + s * 120, 866, 84, 72, 0, ball(g, CX + s * 120, 866, 84, 72, FUR, 18), O, 7);
      oval(g, CX + s * 120, 872, 52, 44, 0, ball(g, CX + s * 120, 872, 52, 44, SH, 16), mix(O, SH, 0.4), 4);
      for (const [dx, dy] of [[-40, -36], [0, -48], [40, -36]]) oval(g, CX + s * 120 + dx * 0.9, 872 + dy * 0.95, 14, 11, 0, SH);
    }
    // 귀 (머리 뒤) · 안쪽
    for (const s of [-1, 1]) {
      g.beginPath(); g.arc(CX + s * 172, 196, 78, 0, TAU); paint(g, ball(g, CX + s * 172, 196, 78, 78, FUR, 22), O, 7);
      g.beginPath(); g.arc(CX + s * 170, 204, 44, 0, TAU); paint(g, ball(g, CX + s * 170, 204, 44, 44, SH, -14));
    }
    // 머리
    oval(g, CX, 345, 232, 205, 0, ball(g, CX, 345, 232, 205, FUR, 24), O, 7);
    fuzz(CX, 330, 220, 190, 5);
    ellipse(g, CX - 110, 220, 60, 30, rgba('#ffffff', 0.4), -0.5);
    // 주둥이 · 코 · 입 · 눈
    oval(g, CX, 428, 102, 76, 0, ball(g, CX, 428, 102, 76, MUZ, 12), rgba(hex(SH, -30), 0.6), 4);
    g.beginPath(); g.moveTo(CX - 40, 388); g.quadraticCurveTo(CX, 372, CX + 40, 388); g.quadraticCurveTo(CX + 36, 420, CX, 424); g.quadraticCurveTo(CX - 36, 420, CX - 40, 388); g.closePath();
    paint(g, vgrad(g, 375, 424, [[0, hex(EYE, 30)], [1, hex(EYE, -16)]]), hex(EYE, -30), 4);
    ellipse(g, CX - 12, 389, 12, 6, rgba('#ffffff', 0.65), -0.2);
    line(g, [[CX, 424], [CX, 446]], 6, EYE);
    g.lineCap = 'round'; g.strokeStyle = EYE; g.lineWidth = 6;
    for (const s of [-1, 1]) { g.beginPath(); g.arc(CX + s * 20, 444, 20, Math.PI * 0.05, Math.PI * 0.9); g.stroke(); }
    for (const s of [-1, 1]) {
      g.beginPath(); g.arc(CX + s * 92, 316, 21, 0, TAU); paint(g, EYE);
      ellipse(g, CX + s * 92 - 7, 309, 7, 6, '#ffffff');
    }
    for (const s of [-1, 1]) ellipse(g, CX + s * 150, 410, 30, 16, rgba(SH, 0.45));
  },

  // ㉑ 라탄 손가방: 네모 바구니 (앞면 · 위 덮개) · 바구니 엮음 (가로 결 · 세로 결 번갈아) · 말린 테 · 감은 줄 무늬 아치 손잡이
  rattan_handbag: (g, S_, item) => {
    const [RT, SH] = item.colors, O = OUTLINE(RT), DK = hex(SH, -26);
    const x0 = 197, x1 = 827, yF = 478, yB = 940, tx0 = 232, tx1 = 792, tyB = 372;
    // 덮개 윗면 (사다리꼴) · 엮음
    const T = (u, v) => [x0 + (tx0 - x0) * v + ((x1 + (tx1 - x1) * v) - (x0 + (tx0 - x0) * v)) * u, yF + (tyB - yF) * v];
    poly(g, [T(0, 0), T(1, 0), T(1, 1), T(0, 1)]); paint(g, DK, O, 6);
    const cells = (Q, cu, cv, rows) => {
      for (let r = 0; r < cv; r++) for (let c = 0; c < cu; c++) {
        const horiz = (r + c) % 2 === 0;
        for (let k = 0; k < 3; k++) {
          const a = (k + 0.12) / 3, b = (k + 0.88) / 3;
          const [u0, u1, v0, v1] = horiz ? [(c + 0.06) / cu, (c + 0.94) / cu, (r + a) / cv, (r + b) / cv] : [(c + a) / cu, (c + b) / cu, (r + 0.06) / cv, (r + 0.94) / cv];
          poly(g, [Q(u0, v0), Q(u1, v0), Q(u1, v1), Q(u0, v1)]);
          const [px, py] = Q((u0 + u1) / 2, (v0 + v1) / 2);
          g.fillStyle = horiz ? vgrad(g, py - 12, py + 12, [[0, hex(RT, 20)], [1, hex(RT, -12)]]) : hgrad(g, px - 12, px + 12, [[0, hex(RT, 14)], [1, hex(RT, -16)]]);
          g.fill(); g.strokeStyle = rgba(hex(SH, -20), 0.7); g.lineWidth = 2; g.stroke();
        }
      }
    };
    cells(T, 6, 3);
    // 손잡이: 덮개 가운데 줄에서 솟은 아치 · 감은 줄 (비스듬한 눈) · 밑동 매듭
    const hy = 425, hrx = 232, hry = 318, HW = 34;
    g.lineCap = 'butt';
    g.strokeStyle = O; g.lineWidth = HW + 12; g.beginPath(); g.ellipse(CX, hy, hrx, hry, 0, Math.PI, TAU); g.stroke();
    g.strokeStyle = hgrad(g, CX - hrx, CX + hrx, [[0, hex(RT, -8)], [0.4, hex(RT, 16)], [1, hex(RT, -14)]]); g.lineWidth = HW; g.beginPath(); g.ellipse(CX, hy, hrx, hry, 0, Math.PI, TAU); g.stroke();
    g.strokeStyle = rgba(hex(SH, -16), 0.85); g.lineWidth = 4; g.lineCap = 'round';
    for (let i = 1; i < 46; i++) {
      const a = Math.PI + (i / 46) * Math.PI, px = CX + Math.cos(a) * hrx, py = hy + Math.sin(a) * hry;
      const nx = Math.cos(a) / hrx, ny = Math.sin(a) / hry, nl = Math.hypot(nx, ny), ux = nx / nl, uy = ny / nl;
      g.beginPath(); g.moveTo(px - ux * 15 - uy * 6, py - uy * 15 + ux * 6); g.lineTo(px + ux * 15 + uy * 6, py + uy * 15 - ux * 6); g.stroke();
    }
    g.strokeStyle = rgba('#ffffff', 0.3); g.lineWidth = 6; g.beginPath(); g.ellipse(CX, hy, hrx - 8, hry - 8, 0, Math.PI * 1.15, Math.PI * 1.6); g.stroke();
    for (const s of [-1, 1]) oval(g, CX + s * hrx, hy + 6, 34, 20, 0, ball(g, CX + s * hrx, hy + 6, 34, 20, SH, 16), O, 5);
    // 앞면 · 엮음
    rrect(g, x0, yF, x1 - x0, yB - yF, 14); paint(g, DK, O, 7);
    const F = (u, v) => [x0 + 10 + (x1 - x0 - 20) * u, yF + 36 + (yB - 34 - yF - 36) * v];
    cells(F, 6, 5);
    // 앞면 양 끝 그늘 (둥근 모서리)
    g.save(); rrect(g, x0, yF, x1 - x0, yB - yF, 14); g.clip();
    g.fillStyle = hgrad(g, x0, x1, [[0, rgba(DK, 0.35)], [0.12, rgba(DK, 0)], [0.88, rgba(DK, 0)], [1, rgba(DK, 0.4)]]); g.fillRect(x0, yF, x1 - x0, yB - yF);
    g.restore();
    // 말린 테 (위) · 바닥 테 · 테 감은 눈
    const band = (y, h) => {
      rrect(g, x0 - 12, y, x1 - x0 + 24, h, h / 2); paint(g, vgrad(g, y, y + h, [[0, hex(RT, 24)], [1, hex(RT, -18)]]), O, 6);
      g.strokeStyle = rgba(hex(SH, -10), 0.8); g.lineWidth = 3.5;
      for (let x = x0 + 4; x < x1; x += 22) { g.beginPath(); g.moveTo(x, y + 5); g.lineTo(x + 12, y + h - 5); g.stroke(); }
    };
    band(yF - 8, 42); band(yB - 34, 34);
    shine(g, x0 + 20, yF + 6, x1 - 20, yF + 6, 5, 0.35);
  },

  // ㉒ 니트 담요 더미: 접은 크림 담요 셋 (아래가 가장 넓음 · 살짝 엇갈림) · 앞 접힌 면과 맨 위 윗면에 꽈배기 세 줄 · 홈 · 메리야스 골
  knit_blanket_pile: (g, S_, item) => {
    const [K, KS] = item.colors, O = OUTLINE(K);
    // 꽈배기 마디 하나 (가운데 · 각 · 크기)
    const lobe = (x, y, rx, ry, a, c) => {
      g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, TAU);
      paint(g, vgrad(g, -ry, ry, [[0, hex(c, 18)], [1, hex(c, -16)]]), rgba(hex(KS, -30), 0.85), 3);
      g.restore();
    };
    // [폭 px, 두께 px, 윗면 깊이 px, x 어긋남, 뒤 끝 비틀림, 밝기] · 윗면은 모두 그림 (아래 담요는 위 담요 옆으로 턱만 보임)
    const stack = [[850, 120, 120, 0, 0, -6], [776, 110, 120, 12, 14, 0], [712, 100, 128, -10, -12, 8]];
    let yb = BASE_Y;
    stack.forEach(([w, h, dp, dx, tw, dl], si) => {
      const C = hex(K, dl), cx = CX + dx, xl = cx - w / 2, xr = cx + w / 2, yt = yb - h;
      // 윗면: 뒤로 좁아지는 둥근 모서리 판 (살짝 비틀림)
      const P = (u, v) => [xl + 18 + (w - 36) * u + (u - 0.5) * -0.1 * w * v + tw * v, yt + 22 - dp * v];
      const top = () => {
        const c = [P(0, 0), P(0, 1), P(1, 1), P(1, 0)], R = 26;
        g.beginPath(); g.moveTo((c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2);
        for (let i = 1; i <= 4; i++) g.arcTo(...c[i % 4], ...(i < 4 ? [(c[i % 4][0] + c[(i + 1) % 4][0]) / 2, (c[i % 4][1] + c[(i + 1) % 4][1]) / 2] : [(c[1][0] + c[0][0]) / 2, (c[1][1] + c[0][1]) / 2]), R);
        g.closePath();
      };
      top(); paint(g, vgrad(g, yt - dp, yt + 22, [[0, hex(C, -10)], [1, hex(C, 14)]]), O, 6);
      g.save(); top(); g.clip();
      for (const cu of [0.2, 0.5, 0.8]) {
        for (const s of [-1, 1]) line(g, [P(cu + s * 0.055, 0.0), P(cu + s * 0.05, 1)], 6, rgba(KS, 0.85));
        for (let k = 0; k < 8; k++) { const v = 0.04 + k * 0.13, [x, y] = P(cu, v); lobe(x, y, 18 * (1 - v * 0.15), 9, k % 2 ? 0.75 : -0.75, C); }
      }
      g.restore();
      // 앞 접힌 면 (둥근 끝) · 양 끝 그늘 · 접힌 층 줄
      rrect(g, xl, yt, w, h, h * 0.36); paint(g, vgrad(g, yt, yb, [[0, hex(C, 16)], [0.55, C], [1, hex(C, -20)]]), O, 7);
      g.save(); rrect(g, xl, yt, w, h, h * 0.36); g.clip();
      g.fillStyle = hgrad(g, xl, xr, [[0, rgba(KS, 0.55)], [0.07, rgba(KS, 0)], [0.93, rgba(KS, 0)], [1, rgba(KS, 0.6)]]); g.fillRect(xl, yt, w, h);
      for (const s of [-1, 1]) { g.strokeStyle = rgba(hex(KS, -20), 0.6); g.lineWidth = 3; g.beginPath(); g.ellipse(s > 0 ? xr - 4 : xl + 4, yt + h * 0.5, 26, h * 0.3, 0, s > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, s > 0 ? Math.PI * 1.5 : Math.PI * 0.5); g.stroke(); }
      // 메리야스 골 (작은 v 줄)
      g.strokeStyle = rgba(KS, 0.45); g.lineWidth = 2.5;
      for (let x = xl + 40; x < xr - 30; x += 22) {
        if ([0.2, 0.5, 0.8].some((cu) => Math.abs(x - (xl + w * cu)) < 60)) continue;
        for (let y = yt + 20; y < yb - 12; y += 20) { g.beginPath(); g.moveTo(x - 6, y - 5); g.lineTo(x, y + 3); g.lineTo(x + 6, y - 5); g.stroke(); }
      }
      // 꽈배기 세 줄 (위 → 아래) + 양옆 홈
      for (const cu of [0.2, 0.5, 0.8]) {
        const x = xl + w * cu;
        for (const s of [-1, 1]) line(g, [[x + s * 44, yt + 8], [x + s * 44, yb - 8]], 7, rgba(hex(KS, -10), 0.85));
        for (let k = 0, y = yt + 18; y < yb - 10; k++, y += 24) lobe(x, y, 20, 15, k % 2 ? 0.6 : -0.6, C);
      }
      g.restore();
      shine(g, xl + h * 0.4, yt + 8, xr - h * 0.4, yt + 8, 5, 0.3);
      yb = yt - 6;
    });
  },

  // ㉓ 가죽 슬리퍼: 나란한 한 켤레 (앞코가 앞) · 조금 더 위에서 · 짙은 밑창 두께 · 밝은 깔창 · 앞을 덮는 둥근 등가죽 (뒤꿈치 열림) · 박음 줄
  leather_slippers: (g, S_, item) => {
    const [L, SH] = item.colors, O = OUTLINE(L), SO = OUTLINE(SH), IN = mix(L, '#f2e6d2', 0.45);
    // 발 모양 (슬리퍼 가운데 원점 · 뒤꿈치 위 -y · 앞코 아래 +y · 조금 위에서 내려다봐 앞뒤가 줄어든 꼴)
    const sole = (k = 1, dy = 0) => {
      const P = (x, y) => [x * k, y * k + dy];
      g.beginPath(); g.moveTo(...P(0, -220));
      g.bezierCurveTo(...P(58, -220), ...P(66, -175), ...P(64, -125));
      g.bezierCurveTo(...P(62, -55), ...P(58, -5), ...P(68, 60));
      g.bezierCurveTo(...P(78, 130), ...P(72, 222), ...P(0, 222));
      g.bezierCurveTo(...P(-72, 222), ...P(-78, 130), ...P(-68, 60));
      g.bezierCurveTo(...P(-58, -5), ...P(-62, -55), ...P(-64, -125));
      g.bezierCurveTo(...P(-66, -175), ...P(-58, -220), ...P(0, -220));
      g.closePath();
    };
    // 등가죽 윤곽: 뒤 입 테 (아치 · 높이만큼 위로) → 오른쪽 옆 → 앞코 (밑창보다 살짝 안) → 왼쪽 옆
    const vamp = () => {
      g.beginPath(); g.moveTo(-70, 0);
      g.bezierCurveTo(-66, -62, 66, -62, 70, 0);
      g.bezierCurveTo(74, 60, 80, 140, 60, 180); g.bezierCurveTo(40, 212, -40, 212, -60, 180);
      g.bezierCurveTo(-80, 140, -74, 60, -70, 0); g.closePath();
    };
    const one = (x, y, rot, sc) => {
      g.save(); g.translate(x, y); g.rotate(rot); g.scale(sc, sc);
      // 밑창 두께 → 밑창 윗면 → 깔창
      sole(1, 16); paint(g, hex(SH, -26), SO, 6);
      sole(); paint(g, vgrad(g, -220, 222, [[0, hex(SH, 12)], [1, hex(SH, -6)]]), SO, 6);
      sole(0.86, -12); paint(g, vgrad(g, -200, 100, [[0, hex(IN, 10)], [1, hex(IN, -18)]]), rgba(hex(SH, -10), 0.7), 3);
      // 뒤꿈치 깔창 눌린 자국 · 발가락 아래 그늘
      ellipse(g, 0, -150, 30, 36, rgba(hex(IN, -24), 0.35));
      ellipse(g, 0, 10, 56, 26, rgba(hex(SH, -40), 0.35));
      // 등가죽
      vamp(); paint(g, vgrad(g, -50, 210, [[0, hex(L, 30)], [0.45, L], [1, hex(L, -22)]]), O, 6);
      g.save(); vamp(); g.clip();
      g.fillStyle = hgrad(g, -80, 80, [[0, rgba(hex(SH, -20), 0.4)], [0.25, rgba(SH, 0)], [0.75, rgba(SH, 0)], [1, rgba(hex(SH, -20), 0.45)]]); g.fillRect(-90, -70, 180, 290);
      // 박음 줄: 둘레 안쪽 · 가운데 (입 테 → 앞코)
      g.setLineDash([11, 9]); g.strokeStyle = rgba(hex(SH, -30), 0.8); g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-56, 10); g.bezierCurveTo(-60, 70, -64, 140, -46, 170); g.bezierCurveTo(-30, 194, 30, 194, 46, 170); g.bezierCurveTo(64, 140, 60, 70, 56, 10); g.stroke();
      g.beginPath(); g.moveTo(0, -36); g.bezierCurveTo(2, 40, 2, 120, 0, 190); g.stroke(); g.setLineDash([]);
      g.restore();
      // 입 테 (말린 가죽 띠)
      g.beginPath(); g.moveTo(-70, 0); g.bezierCurveTo(-66, -62, 66, -62, 70, 0);
      g.lineCap = 'round'; g.strokeStyle = O; g.lineWidth = 24; g.stroke(); g.strokeStyle = hex(L, -12); g.lineWidth = 14; g.stroke();
      g.strokeStyle = rgba('#ffffff', 0.35); g.lineWidth = 4; g.beginPath(); g.moveTo(-50, -30); g.bezierCurveTo(-30, -48, 0, -50, 20, -46); g.stroke();
      // 반짝
      shine(g, -38, 30, -46, 110, 14, 0.4);
      ellipse(g, -30, 140, 8, 6, rgba('#ffffff', 0.5));
      g.restore();
    };
    one(CX - 178, 628, 0.07, 1.3);
    one(CX + 178, 604, -0.07, 1.3);
  },

  // ㉔ 벤자민 화분: 엮은 라탄 화분 (감은 줄 띠 · 굵은 테) · 짙은 흙 · 꼬아 올린 가는 줄기 · 늘어진 가지 끝 잔잎 덩어리 (뒤 짙음 · 앞 위 밝음)
  benjamin_tree: (g, S_, item) => {
    const [LF, LF2, ST, POT, SOIL] = item.colors, SC = 482, Y0 = BASE_Y;
    const PJ = (x, y, z) => [CX + x * SC, Y0 - y * SC + z * SC * 0.22];
    // 화분 치수 (px)
    const pT = 728, pB = 936, rT = 128, rB = 104, rimY = pT - 6;
    // 테 뒤쪽 · 흙
    g.beginPath(); g.ellipse(CX, rimY, rT + 12, 30, 0, Math.PI, TAU); g.lineWidth = 32; g.strokeStyle = OUTLINE(POT); g.stroke(); g.lineWidth = 24; g.strokeStyle = hex(POT, -10); g.stroke();
    oval(g, CX, rimY + 2, rT - 4, 24, 0, vgrad(g, rimY - 24, rimY + 24, [[0, hex(SOIL, -16)], [1, SOIL]]), OUTLINE(SOIL), 4);
    for (let i = 0; i < 8; i++) ellipse(g, CX + (rnd(i) - 0.5) * 190, rimY + (rnd(i, 1) - 0.5) * 22, 12, 6, rgba(hex(SOIL, 22), 0.7));
    // 줄기 셋 (꼬임) → 가지 (덩어리로)
    const cl = [[0, 1.62, 0, 0.18]];
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.4; cl.push([Math.cos(a) * 0.19, 1.43 + rnd(i, 3) * 0.04, Math.sin(a) * 0.17, 0.175]); }
    for (let i = 0; i < 5; i++) { const a = i * 1.257 + 0.1; cl.push([Math.cos(a) * 0.26, 1.19 + rnd(i, 4) * 0.05, Math.sin(a) * 0.24, 0.175]); }
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.95; cl.push([Math.cos(a) * 0.29, 0.96 + rnd(i, 5) * 0.04, Math.sin(a) * 0.26, 0.15]); }
    const stemTop = PJ(0, 1.02, 0);
    for (let s = 0; s < 3; s++) {
      const pts = [];
      for (let i = 0; i <= 10; i++) { const t = i / 10, a = s * 2.094 + t * 7.5; pts.push([CX + Math.cos(a) * 11 * (1 - t * 0.4), rimY + 4 + (stemTop[1] - rimY - 4) * t]); }
      stick(g, pts, 11 - s, hex(ST, s * 8), OUTLINE(ST), 0.2);
    }
    for (const [x, y, z] of cl) {
      const from = [CX + (x > 0 ? 4 : -4), Y0 - Math.min(1.0, 0.85 + (y - 0.95) * 0.3) * SC], to = PJ(x * 0.85, y, z);
      stick(g, [from, [(from[0] + to[0]) / 2, Math.min(from[1], to[1]) - 20], to], 6, ST, OUTLINE(ST), 0);
    }
    // 화분 몸: 감은 줄 띠 아홉 (아래 → 위 · 색 번갈아) · 띠마다 엮음 눈
    for (let i = 8; i >= 0; i--) {
      const t0 = i / 9, t1 = (i + 1) / 9, ya = pB - (pB - pT) * t0, yb2 = pB - (pB - pT) * t1, ra = rB + (rT - rB) * t0, rb = rB + (rT - rB) * t1, c = i % 2 ? hex(POT, -16) : POT;
      g.beginPath(); g.moveTo(CX - rb, yb2); g.lineTo(CX - ra, ya); g.ellipse(CX, ya, ra, 14, 0, Math.PI, 0, true); g.lineTo(CX + rb, yb2); g.ellipse(CX, yb2, rb, 14, 0, 0, Math.PI, false); g.closePath();
      paint(g, hgrad(g, CX - ra, CX + ra, [[0, hex(c, -24)], [0.35, hex(c, 14)], [1, hex(c, -30)]]), OUTLINE(POT), 4);
      g.strokeStyle = rgba(hex(POT, -48), 0.5); g.lineWidth = 3;
      for (let j = 0; j < 12; j++) { const u = -0.92 + (j + (i % 2) * 0.5) * 0.16; if (u > 0.95) continue; const x = CX + u * (ra + rb) / 2, yy = (ya + yb2) / 2 + Math.sqrt(1 - u * u) * 14; g.beginPath(); g.moveTo(x - 5, yy - 8); g.lineTo(x + 5, yy + 8); g.stroke(); }
    }
    // 테 앞쪽 (굵게) · 감은 눈
    g.beginPath(); g.ellipse(CX, rimY, rT + 12, 30, 0, 0, Math.PI); g.lineWidth = 36; g.strokeStyle = OUTLINE(POT); g.stroke(); g.lineWidth = 27; g.strokeStyle = hex(POT, 10); g.stroke();
    g.strokeStyle = rgba(hex(POT, -40), 0.6); g.lineWidth = 4;
    for (let j = 1; j < 22; j++) { const a = (j / 22) * Math.PI, x = CX + Math.cos(a) * (rT + 12), y = rimY + Math.sin(a) * 30; g.beginPath(); g.moveTo(x - 6, y - 11); g.lineTo(x + 6, y + 11); g.stroke(); }
    shine(g, CX - rT + 10, rimY + 18, CX - rT * 0.4, rimY + 28, 6, 0.4);
    // 잎 덩어리: 뒤 → 앞 · 덩어리마다 짙은 바탕 + 잔잎 (구 위 고른 점 · 뒤 → 앞)
    const LO = mix(OUTLINE(LF2), LF2, 0.3);
    [...cl].sort((a, b) => a[2] - b[2] || a[1] - b[1]).forEach(([x, y, z, r], ci) => {
      const [px, py] = PJ(x, y, z), R = r * SC;
      g.beginPath(); g.arc(px, py, R * 0.86, 0, TAU); paint(g, ball(g, px, py, R * 0.86, R * 0.86, hex(LF2, -6), 14), LO, 5);
      const N = 110, leaves = [];
      for (let i = 0; i < N; i++) {
        const t = (i + 0.5) / N, phi = Math.acos(1 - 2 * t), th = i * 2.39996 + ci;
        const nx = Math.sin(phi) * Math.cos(th), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(th);
        if (nz < -0.25) continue;
        leaves.push([nx, ny, nz, i]);
      }
      leaves.sort((a, b) => a[2] - b[2]);
      for (const [nx, ny, nz, i] of leaves) {
        const rr = R * (0.82 + rnd(i, ci) * 0.2), lx = px + nx * rr, ly = py - ny * rr * 0.95 + nz * rr * 0.15;
        const a = Math.atan2(-ny * 0.6 + 0.9, nx) + (rnd(i, ci + 2) - 0.5) * 0.8, len = 30 + rnd(i, ci + 4) * 10;
        const lit = ny * 0.6 + nz * 0.5 - nx * 0.2 + (rnd(i, ci + 6) - 0.5) * 0.5, c = lit > 0.45 ? hex(LF, 18) : lit > -0.05 ? LF : LF2;
        leafPath(g, lx - Math.cos(a) * len * 0.4, ly - Math.sin(a) * len * 0.4, a, len, 9);
        paint(g, vgrad(g, ly - 14, ly + 14, [[0, hex(c, 10)], [1, hex(c, -8)]]), mix(LO, c, 0.45), 2.5);
        if (lit > 0.45) { g.strokeStyle = rgba('#ffffff', 0.25); g.lineWidth = 2; g.beginPath(); g.moveTo(lx - Math.cos(a) * len * 0.3, ly - Math.sin(a) * len * 0.3); g.lineTo(lx + Math.cos(a) * len * 0.4, ly + Math.sin(a) * len * 0.4); g.stroke(); }
      }
    });
  },
};
