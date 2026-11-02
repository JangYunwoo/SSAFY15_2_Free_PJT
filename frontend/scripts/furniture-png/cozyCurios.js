// 논현 가구 그림 [아늑한 방 소품]: 클래식 알람시계 · 데이지 미니 화병 · 화이트 새 오브제 · 미니 나무 오브제 · 펼친 그림책 · 커피잔 · 백합 화병 · 잉크와 편지지
//  정면에서 살짝 위로 · 바닥 y ≈ 940 · 나무는 따뜻한 짙은 선 · 흰 물건 · 유리 · 은빛은 차가운 회색 선 · 글자 · 숫자 없음 (눈금 · 줄로)
import { TAU, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse } from './kit.js';

const CX = 512;
// 흰 물건 · 유리 · 은빛 테두리 (차가운 회색)
const COOL = '#9ea4ad';
// 칠 + 테두리 (지금 경로)
const paint = (g, fill, c, w = 6) => { g.fillStyle = fill; g.fill(); if (c) { g.lineJoin = 'round'; g.strokeStyle = c; g.lineWidth = w; g.stroke(); } };
// 선 (둥근 끝)
const line = (g, pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
// 테두리 있는 막대 (줄기 · 다리): 짙은 선 → 색 → 위 빛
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
// 납작한 꽃잎 (가운데 (x, y) · 각 a · 반지름 rx 길이 ry)
function petal(g, x, y, rx, ry, a, c, o, w = 3) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, TAU); paint(g, vgrad(g, -ry, ry, [[0, hex(c, 14)], [1, hex(c, -14)]]), o, w);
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

export const COZY_CURIO_PAINTERS = {
  // ⑧ 클래식 알람시계: 흰 둥근 몸 (위로 살짝 보이는 두께) · 은빛 테 · 위 양쪽 은빛 종 둘 + 가운데 망치 · 짧은 은빛 다리 · 시계판 눈금 열둘 · 바늘 둘
  classic_alarm_clock: (g, S_, item) => {
    const [BODY, BELL, INK] = item.colors, cy = 586, R = 268, BO = mix(COOL, '#6a7078', 0.3);
    const metal = (x0, x1) => hgrad(g, x0, x1, [[0, hex(BELL, -30)], [0.3, '#f4f6f8'], [0.65, BELL], [1, hex(BELL, -40)]]);
    // 다리 (벌어짐) · 둥근 발
    for (const s of [-1, 1]) {
      stick(g, [[CX + s * 120, cy + 200], [CX + s * 182, 904]], 30, BELL, BO, 0.4);
      g.beginPath(); g.ellipse(CX + s * 186, 912, 40, 26, 0, 0, TAU); paint(g, metal(CX + s * 186 - 40, CX + s * 186 + 40), BO, 6);
    }
    // 망치 (종 사이 · 몸 위)
    stick(g, [[CX, cy - R + 10], [CX, cy - R - 92]], 16, BELL, BO, 0.4);
    rrect(g, CX - 46, cy - R - 120, 92, 36, 12); paint(g, metal(CX - 46, CX + 46), BO, 6);
    // 종 둘 (비스듬한 반구 · 아래 테 · 꼭지)
    for (const s of [-1, 1]) {
      const a = s * 0.66;
      g.save(); g.translate(CX + Math.sin(a) * (R + 14), cy - Math.cos(a) * (R + 14)); g.rotate(a);
      g.beginPath(); g.arc(0, -86, 26, 0, TAU); paint(g, metal(-26, 26), BO, 6);
      g.beginPath(); g.moveTo(-128, 0); g.bezierCurveTo(-128, -84, -70, -128, 0, -128); g.bezierCurveTo(70, -128, 128, -84, 128, 0); g.closePath();
      const bg = g.createRadialGradient(-50, -90, 10, 0, -40, 150); bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.45, BELL); bg.addColorStop(1, hex(BELL, -40));
      paint(g, bg, BO, 7);
      g.beginPath(); g.ellipse(0, 0, 132, 20, 0, 0, TAU); paint(g, vgrad(g, -20, 20, [[0, hex(BELL, 10)], [1, hex(BELL, -44)]]), BO, 6);
      ellipse(g, -56, -80, 26, 12, 'rgba(255,255,255,0.75)', -0.6);
      g.restore();
    }
    // 몸 두께 (뒤로 · 위에서 살짝 보임)
    g.beginPath(); g.arc(CX, cy - 26, R, 0, TAU); paint(g, vgrad(g, cy - R - 26, cy + R, [[0, hex(BODY, 4)], [1, hex(BODY, -40)]]), COOL, 7);
    // 은빛 테 · 흰 시계판
    g.beginPath(); g.arc(CX, cy, R, 0, TAU);
    const rg = g.createRadialGradient(CX - 90, cy - 110, 20, CX, cy, R); rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.7, BELL); rg.addColorStop(1, hex(BELL, -36));
    paint(g, rg, BO, 7);
    g.beginPath(); g.arc(CX, cy, R - 30, 0, TAU);
    const fg = g.createRadialGradient(CX - 60, cy - 80, 20, CX, cy, R - 30); fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.75, BODY); fg.addColorStop(1, hex(BODY, -22));
    paint(g, fg, mix(BELL, COOL, 0.5), 4);
    // 눈금 열둘 (3 · 6 · 9 · 12 는 길게)
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU, big = k % 3 === 0, r0 = R - 62 - (big ? 34 : 14), r1 = R - 62;
      line(g, [[CX + Math.sin(a) * r0, cy - Math.cos(a) * r0], [CX + Math.sin(a) * r1, cy - Math.cos(a) * r1]], big ? 16 : 9, INK);
    }
    // 바늘 (10시 10분쯤) · 가운데 꼭지
    const hand = (a, len, w) => { g.beginPath(); g.moveTo(CX + Math.cos(a) * w, cy + Math.sin(a) * w); g.lineTo(CX + Math.sin(a) * len, cy - Math.cos(a) * len); g.lineTo(CX - Math.cos(a) * w, cy - Math.sin(a) * w); g.closePath(); g.fillStyle = INK; g.fill(); };
    hand(-TAU / 6, 118, 13); hand(TAU / 6, 168, 10);
    g.beginPath(); g.arc(CX, cy, 20, 0, TAU); paint(g, metal(CX - 20, CX + 20), INK, 4);
    // 반짝 (테 · 판 유리)
    g.save(); g.lineCap = 'round'; g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 10; g.beginPath(); g.arc(CX, cy, R - 15, Math.PI * 1.08, Math.PI * 1.4); g.stroke(); g.restore();
    ellipse(g, CX - 120, cy - 120, 44, 20, 'rgba(255,255,255,0.55)', -0.75);
  },

  // ⑨ 데이지 미니 화병: 투명 유리 꽃병 (둥근 몸 · 가는 목 · 입 테) · 물 조금 · 초록 줄기 + 잎 하나 · 흰 데이지 (꽃잎 열넷 · 노란 가운데 · 살짝 앞 위를 봄)
  daisy_mini_vase: (g, S_, item) => {
    const [PET, MID, STEM, GL] = item.colors, SO = OUTLINE(STEM), PO = COOL;
    // 병 윤곽 (둥근 몸 + 목)
    const vase = () => {
      g.beginPath(); g.moveTo(CX - 52, 610); g.lineTo(CX - 54, 690);
      g.bezierCurveTo(CX - 60, 730, CX - 196, 740, CX - 196, 830); g.bezierCurveTo(CX - 196, 912, CX - 120, 940, CX, 940);
      g.bezierCurveTo(CX + 120, 940, CX + 196, 912, CX + 196, 830); g.bezierCurveTo(CX + 196, 740, CX + 60, 730, CX + 54, 690); g.lineTo(CX + 52, 610); g.closePath();
    };
    // 줄기 (병 속부터) · 잎
    const stem = [[CX - 6, 920], [CX + 2, 700], [CX + 16, 420], [CX + 28, 250]];
    g.save(); curve(g, stem); g.lineCap = 'round'; g.strokeStyle = SO; g.lineWidth = 26; g.stroke(); g.strokeStyle = STEM; g.lineWidth = 16; g.stroke(); g.restore();
    leaf(g, CX + 14, 470, -0.75, 150, 34, STEM);
    // 물 (병 아래)
    g.save(); vase(); g.clip();
    g.fillStyle = vgrad(g, 830, 940, [[0, rgba('#cfe2da', 0.45)], [1, rgba('#a8c4ba', 0.55)]]); g.fillRect(CX - 200, 830, 400, 120);
    ellipse(g, CX, 830, 192, 18, rgba('#e6f2ee', 0.7));
    g.restore();
    // 유리: 옅은 칠 · 양옆 그늘 · 테두리 · 입 테
    vase(); g.fillStyle = rgba(GL, 0.32); g.fill();
    g.save(); vase(); g.clip();
    g.fillStyle = hgrad(g, CX - 196, CX + 196, [[0, rgba('#a6b6b0', 0.45)], [0.25, rgba(GL, 0.04)], [0.75, rgba(GL, 0.04)], [1, rgba('#a6b6b0', 0.5)]]); g.fillRect(CX - 200, 600, 400, 340);
    g.restore();
    vase(); g.lineJoin = 'round'; g.strokeStyle = PO; g.lineWidth = 6; g.stroke();
    g.beginPath(); g.ellipse(CX, 610, 64, 16, 0, 0, TAU); paint(g, rgba(GL, 0.6), PO, 5);
    ellipse(g, CX, 610, 44, 9, rgba('#6a7a74', 0.25));
    // 입 위 줄기 다시 앞에
    g.save(); g.beginPath(); g.rect(0, 0, 1024, 604); g.clip(); curve(g, stem); g.lineCap = 'round'; g.strokeStyle = SO; g.lineWidth = 26; g.stroke(); g.strokeStyle = STEM; g.lineWidth = 16; g.stroke(); g.restore();
    // 반짝 (유리)
    shine(g, CX - 140, 790, CX - 120, 880, 16, 0.6);
    shine(g, CX - 116, 760, CX - 98, 748, 10, 0.5);
    shine(g, CX - 30, 630, CX - 30, 690, 8, 0.5);
    // 데이지 (살짝 앞 위를 봄 → 세로로 눌린 동그라미)
    const fx = CX + 28, fy = 232;
    g.save(); g.translate(fx, fy); g.scale(1, 0.72);
    for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU + 0.1; petal(g, Math.cos(a) * 92, Math.sin(a) * 92, 28, 72, a + Math.PI / 2, PET, PO, 5); }
    for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU + 0.1; ellipse(g, Math.cos(a) * 70, Math.sin(a) * 70, 20, 7, rgba('#e8ecf0', 0.7), a); }
    g.beginPath(); g.arc(0, 0, 56, 0, TAU);
    const mg = g.createRadialGradient(-16, -18, 6, 0, 0, 56); mg.addColorStop(0, hex(MID, 40)); mg.addColorStop(1, hex(MID, -24));
    paint(g, mg, OUTLINE(MID), 5);
    for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 8 + Math.sqrt(i / 16) * 36; ellipse(g, Math.cos(a) * r, Math.sin(a) * r, 4, 4, rgba(hex(MID, -60), 0.45)); }
    ellipse(g, -18, -20, 14, 9, 'rgba(255,255,255,0.55)', -0.5);
    g.restore();
  },

  // ⑩ 화이트 새 오브제: 앉은 흰 도자기 새 (왼쪽을 봄) · 둥근 몸 · 머리 · 짧은 부리 · 위로 들린 꼬리 · 음영색 날개 · 까만 점 눈 + 반짝
  white_bird_figurine: (g, S_, item) => {
    const [BODY, SHADE, EYE] = item.colors, O = COOL;
    // 몸 + 머리 + 꼬리 한 덩이 윤곽: 굵은 선 먼저 → 칠
    const shape = () => {
      g.beginPath();
      g.moveTo(232, 560);
      g.bezierCurveTo(200, 430, 290, 360, 370, 360);           // 머리 뒤 → 위
      g.bezierCurveTo(470, 360, 520, 440, 520, 520);           // 머리 뒤통수 → 목
      g.bezierCurveTo(600, 560, 700, 590, 780, 560);           // 등
      g.bezierCurveTo(840, 530, 890, 470, 930, 420);           // 꼬리 위
      g.bezierCurveTo(944, 440, 930, 490, 900, 560);           // 꼬리 끝
      g.bezierCurveTo(870, 640, 860, 720, 830, 800);           // 꼬리 밑 → 엉덩이
      g.bezierCurveTo(790, 900, 690, 940, 520, 940);           // 배 밑
      g.bezierCurveTo(330, 940, 210, 880, 200, 760);           // 가슴
      g.bezierCurveTo(194, 670, 236, 610, 232, 560);           // 목 앞
      g.closePath();
    };
    // 부리 (몸 윤곽보다 먼저 · 뒤에서 나옴)
    poly(g, [[250, 470], [150, 500], [252, 524]]); paint(g, vgrad(g, 470, 524, [[0, hex(SHADE, 10)], [1, hex(SHADE, -20)]]), O, 6);
    shape(); g.lineJoin = 'round'; g.strokeStyle = O; g.lineWidth = 12; g.stroke();
    const rg = g.createRadialGradient(380, 470, 30, 540, 700, 470);
    rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.5, BODY); rg.addColorStop(1, mix(BODY, SHADE, 0.85));
    shape(); g.fillStyle = rg; g.fill();
    // 배 아래 그늘
    g.save(); shape(); g.clip();
    g.fillStyle = vgrad(g, 820, 940, [[0, rgba(SHADE, 0)], [1, rgba(hex(SHADE, -20), 0.75)]]); g.fillRect(150, 820, 800, 130);
    g.restore();
    // 날개 (등 위 · 음영색 · 끝이 꼬리 쪽으로)
    g.beginPath(); g.moveTo(450, 640);
    g.bezierCurveTo(470, 560, 600, 540, 720, 580); g.bezierCurveTo(800, 600, 860, 600, 900, 580);
    g.bezierCurveTo(860, 680, 760, 790, 610, 800); g.bezierCurveTo(500, 806, 440, 720, 450, 640); g.closePath();
    paint(g, vgrad(g, 560, 800, [[0, hex(SHADE, 18)], [1, hex(SHADE, -14)]]), mix(O, SHADE, 0.3), 5);
    // 날개 깃 줄 (옅게)
    g.strokeStyle = rgba(hex(SHADE, -50), 0.45); g.lineWidth = 4; g.lineCap = 'round';
    for (const [x0, y0, x1, y1] of [[600, 720, 790, 640], [560, 680, 760, 610], [640, 760, 830, 660]]) { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 20, x1, y1); g.stroke(); }
    // 눈 · 반짝
    g.beginPath(); g.arc(318, 470, 22, 0, TAU); paint(g, EYE);
    ellipse(g, 311, 462, 7, 7, 'rgba(255,255,255,0.9)');
    // 몸 반짝
    ellipse(g, 330, 400, 40, 18, 'rgba(255,255,255,0.8)', -0.5);
    ellipse(g, 300, 700, 26, 56, 'rgba(255,255,255,0.45)', 0.2);
  },

  // ⑪ 미니 나무 오브제: 원목 고깔 나무 둘 (왼쪽 큰 것 · 오른쪽 작은 것) · 둥근 받침 · 짧은 줄기 · 고깔 몸 (나뭇결 · 옅은 띠)
  mini_wood_trees: (g, S_, item) => {
    const [WOOD, SHADE] = item.colors, L = OUTLINE(WOOD);
    const tree = (x, by, H, R) => {
      // 받침 (옆면 · 윗면)
      const br = R * 0.92, bt = 30;
      g.beginPath(); g.moveTo(x - br, by - bt); g.lineTo(x - br, by - 14); g.ellipse(x, by - 14, br, 14, 0, Math.PI, 0, true); g.lineTo(x + br, by - bt); g.closePath();
      paint(g, hgrad(g, x - br, x + br, [[0, hex(SHADE, 8)], [1, hex(SHADE, -26)]]), L, 6);
      g.beginPath(); g.ellipse(x, by - bt, br, 16, 0, 0, TAU); paint(g, hex(SHADE, 24), L, 5);
      // 줄기
      rrect(g, x - R * 0.17, by - bt - 76, R * 0.34, 82, 8); paint(g, hgrad(g, x - R * 0.17, x + R * 0.17, [[0, hex(SHADE, 10)], [1, hex(SHADE, -24)]]), L, 6);
      // 고깔 몸 (밑 둥근 · 끝 둥근)
      const ty = by - H, yb = by - bt - 60;
      const cone = () => { g.beginPath(); g.moveTo(x - 10, ty + 8); g.quadraticCurveTo(x, ty - 6, x + 10, ty + 8); g.lineTo(x + R, yb); g.ellipse(x, yb, R, 24, 0, 0, Math.PI); g.closePath(); };
      cone(); paint(g, hgrad(g, x - R, x + R, [[0, hex(WOOD, 10)], [0.35, hex(WOOD, 22)], [1, hex(SHADE, -10)]]), L, 7);
      // 결 (세로 · 옅게) · 띠 둘
      g.save(); cone(); g.clip();
      g.strokeStyle = rgba(hex(SHADE, -40), 0.22); g.lineWidth = 3;
      for (let i = 0; i < 7; i++) { const t = (i + 0.5) / 7 - 0.5, xx = x + t * 2 * R * 0.9; g.beginPath(); g.moveTo(x + t * 16, ty + 20); g.quadraticCurveTo((x + xx) / 2 + (rnd(i, 5) - 0.5) * 20, (ty + yb) / 2, xx, yb + 20); g.stroke(); }
      for (const t of [0.42, 0.72]) {
        const yy = ty + (yb - ty) * t, rr = R * t;
        g.strokeStyle = rgba(hex(SHADE, -30), 0.6); g.lineWidth = 6; g.beginPath(); g.ellipse(x, yy, rr, rr * 0.2, 0, 0.05, Math.PI - 0.05); g.stroke();
        g.strokeStyle = rgba('#ffffff', 0.35); g.lineWidth = 3; g.beginPath(); g.ellipse(x, yy - 6, rr, rr * 0.2, 0, 0.3, Math.PI - 0.3); g.stroke();
      }
      g.restore();
      shine(g, x - R * 0.3, ty + 90, x - R * 0.62, yb - 30, 10, 0.4);
    };
    tree(CX + 150, 920, 560, 118);
    tree(CX - 120, 940, 780, 150);
  },

  // ⑫ 펼친 그림책: 세이지 표지 (종이보다 조금 큼) · 양쪽 종이 (가운데 책등으로 오목 · 바깥 끝 살짝 들림) · 종이 묶음 옆면 · 왼쪽 꽃 그림 · 오른쪽 새 그림 · 회색 글줄
  open_picture_book: (g, S_, item) => {
    const [PAPER, IL1, IL2, TXT, COVER] = item.colors, PO = mix(COOL, '#a89c84', 0.4), CO = OUTLINE(COVER);
    // 표지 (아래 깔림 · 앞 두께)
    poly(g, [[CX - 400, 586], [CX + 400, 586], [CX + 450, 900], [CX - 450, 900]]); paint(g, vgrad(g, 586, 900, [[0, hex(COVER, 14)], [1, hex(COVER, -10)]]), CO, 7);
    rrect(g, CX - 452, 890, 904, 46, 12); paint(g, vgrad(g, 890, 936, [[0, hex(COVER, -6)], [1, hex(COVER, -34)]]), CO, 7);
    // 한쪽 면 (s = -1 왼쪽 · 1 오른쪽): 종이 묶음 옆면 → 윗면
    const top = (s) => {
      g.beginPath(); g.moveTo(CX, 600);
      g.quadraticCurveTo(CX + s * 160, 540, CX + s * 372, 556);
      g.lineTo(CX + s * 424, 846);
      g.quadraticCurveTo(CX + s * 200, 828, CX, 892);
      g.closePath();
    };
    for (const s of [-1, 1]) {
      // 묶음 옆면 (앞 · 바깥)
      g.beginPath(); g.moveTo(CX, 892); g.quadraticCurveTo(CX + s * 200, 828, CX + s * 424, 846); g.lineTo(CX + s * 428, 892); g.quadraticCurveTo(CX + s * 200, 874, CX, 916); g.closePath();
      paint(g, hex(PAPER, -18), PO, 5);
      g.strokeStyle = rgba(hex(PAPER, -60), 0.35); g.lineWidth = 2;
      for (let i = 1; i < 4; i++) { const d = i * 6; g.beginPath(); g.moveTo(CX + s * 8, 892 + d); g.quadraticCurveTo(CX + s * 200, 828 + d, CX + s * 424, 846 + d); g.stroke(); }
      top(s); paint(g, hgrad(g, CX, CX + s * 424, [[0, hex(PAPER, -26)], [0.18, PAPER], [1, hex(PAPER, 6)]]), PO, 6);
    }
    // 책등 그늘
    line(g, [[CX, 604], [CX, 888]], 6, rgba(hex(PAPER, -70), 0.5));
    // 글줄 (면 기울기 따라 · 회색 · 짧게 끊음)
    const rows = (s, ys, x0, x1) => ys.forEach((y, i) => {
      const k = (y - 560) / 300, a = CX + s * (x0 + k * 30), b = CX + s * (x1 + k * 40) * (i % 3 === 2 ? 0.7 : 1);
      line(g, [[a, y - (1 - k) * 8], [b, y - (1 - k) * 18]], 7, rgba(TXT, 0.85));
    });
    rows(-1, [742, 772, 802], 60, 340);
    rows(1, [636, 664, 776, 806], 60, 340);
    // 왼쪽 꽃 그림 (줄기 · 잎 둘 · 꽃잎 다섯 · 가운데)
    const fx = CX - 200, fy = 636;
    line(g, [[fx + 4, fy + 84], [fx, fy + 4]], 6, hex(IL1, -18));
    leaf(g, fx + 2, fy + 64, -2.5, 52, 14, IL1, hex(IL1, -40), 3);
    leaf(g, fx + 2, fy + 50, -0.55, 52, 14, IL1, hex(IL1, -40), 3);
    for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU - Math.PI / 2; petal(g, fx + Math.cos(a) * 22, fy + Math.sin(a) * 15, 14, 20, a + Math.PI / 2, IL2, hex(IL2, -50), 3); }
    g.beginPath(); g.arc(fx, fy, 11, 0, TAU); paint(g, hex(IL2, -40), hex(IL2, -70), 3);
    // 오른쪽 새 그림 (가지 위 · 몸 · 머리 · 날개 · 꼬리 · 부리 · 열매)
    const bx = CX + 214, by = 716;
    line(g, [[bx - 110, by + 34], [bx + 110, by + 22]], 6, hex(IL1, -30));
    for (const [x, y] of [[bx - 84, by + 46], [bx + 92, by + 34]]) { g.beginPath(); g.arc(x, y, 9, 0, TAU); paint(g, IL2, hex(IL2, -50), 2.5); }
    poly(g, [[bx + 42, by - 6], [bx + 104, by - 34], [bx + 92, by + 4]]); paint(g, hex(IL1, -12), hex(IL1, -50), 3);
    g.beginPath(); g.ellipse(bx, by, 62, 32, -0.08, 0, TAU); paint(g, IL1, hex(IL1, -50), 3);
    g.beginPath(); g.arc(bx - 52, by - 30, 24, 0, TAU); paint(g, IL1, hex(IL1, -50), 3);
    poly(g, [[bx - 74, by - 34], [bx - 96, by - 28], [bx - 74, by - 22]]); paint(g, IL2, hex(IL2, -50), 2);
    g.beginPath(); g.ellipse(bx + 6, by - 4, 34, 16, -0.3, 0, TAU); paint(g, hex(IL1, -22), hex(IL1, -55), 2.5);
    ellipse(g, bx - 58, by - 34, 4, 4, TXT);
    // 종이 빛
    for (const s of [-1, 1]) shine(g, CX + s * 120, 574, CX + s * 330, 566, 6, 0.4);
  },

  // ⑭ 커피잔: 흰 받침 접시 (윗면 · 테 · 잔 자리) · 흰 잔 (아래 좁음) · 짙은 커피 · 오른쪽 둥근 손잡이 · 차가운 회색 선
  coffee_cup: (g, S_, item) => {
    const [CUP, COF] = item.colors, O = COOL;
    // 받침 접시: 아래 두께 · 윗면 · 안쪽 오목
    g.beginPath(); g.moveTo(CX - 380, 860); g.bezierCurveTo(CX - 370, 930, CX - 200, 940, CX, 940); g.bezierCurveTo(CX + 200, 940, CX + 370, 930, CX + 380, 860); g.closePath();
    paint(g, vgrad(g, 860, 940, [[0, hex(CUP, -14)], [1, hex(CUP, -44)]]), O, 6);
    g.beginPath(); g.ellipse(CX, 846, 384, 82, 0, 0, TAU); paint(g, vgrad(g, 764, 928, [[0, '#ffffff'], [1, hex(CUP, -18)]]), O, 6);
    g.beginPath(); g.ellipse(CX, 852, 260, 50, 0, 0, TAU); paint(g, vgrad(g, 802, 902, [[0, hex(CUP, -22)], [1, hex(CUP, 2)]]), rgba(O, 0.5), 3);
    // 손잡이 (오른쪽 고리)
    const tx = 236, bx = 164, ty = 476, by = 846;
    g.save(); g.lineCap = 'round';
    g.strokeStyle = O; g.lineWidth = 52; g.beginPath(); g.arc(CX + 230, 620, 82, -Math.PI * 0.55, Math.PI * 0.5); g.stroke();
    g.strokeStyle = CUP; g.lineWidth = 36; g.beginPath(); g.arc(CX + 230, 620, 82, -Math.PI * 0.55, Math.PI * 0.5); g.stroke();
    g.strokeStyle = rgba(hex(CUP, -30), 0.6); g.lineWidth = 8; g.beginPath(); g.arc(CX + 236, 624, 86, -Math.PI * 0.1, Math.PI * 0.45); g.stroke();
    g.restore();
    // 잔 몸 (위 넓고 아래 둥글게 좁음)
    g.beginPath(); g.moveTo(CX - tx, ty); g.bezierCurveTo(CX - tx, ty + 200, CX - bx - 30, by - 60, CX - bx + 20, by - 14);
    g.ellipse(CX, by - 14, bx - 20, 30, 0, Math.PI, 0, true);
    g.bezierCurveTo(CX + bx + 30, by - 60, CX + tx, ty + 200, CX + tx, ty); g.closePath();
    paint(g, hgrad(g, CX - tx, CX + tx, [[0, hex(CUP, -30)], [0.28, '#ffffff'], [0.7, CUP], [1, hex(CUP, -40)]]), O, 7);
    // 입 (테 · 커피)
    g.beginPath(); g.ellipse(CX, ty, tx, 52, 0, 0, TAU); paint(g, '#ffffff', O, 7);
    g.beginPath(); g.ellipse(CX, ty + 8, tx - 22, 38, 0, 0, TAU); paint(g, vgrad(g, ty - 30, ty + 46, [[0, hex(COF, -26)], [1, hex(COF, 20)]]));
    ellipse(g, CX - 70, ty + 2, 44, 10, rgba('#ffffff', 0.3));
    // 반짝
    shine(g, CX - tx + 50, ty + 80, CX - bx + 10, by - 90, 18, 0.65);
    shine(g, CX - 290, 832, CX - 210, 812, 10, 0.6);
  },

  // ⑮ 백합 화병: 흰 원기둥 화병 (아래 조금 좁음 · 입 테) · 긴 초록 잎 · 활짝 핀 흰 백합 넷 (꽃잎 여섯 · 노란 꽃술) + 꽃봉오리
  lily_vase: (g, S_, item) => {
    const [PET, STAM, LEAF, VASE] = item.colors, O = COOL, LO = OUTLINE(LEAF), vTop = 600, vR = 118;
    // 줄기 (화병 입에서 꽃으로)
    const heads = [[CX - 196, 336, 1, -0.45], [CX + 200, 300, 1, 0.5], [CX - 10, 230, 1.05, 0.05], [CX + 96, 430, 0.85, 0.3]];
    const stems = () => { for (const [x, y] of heads) stick(g, [[CX + (x - CX) * 0.08, vTop + 20], [CX + (x - CX) * 0.55, (y + vTop) / 2 + 30], [x, y + 20]], 9, LEAF, LO, 0.2); stick(g, [[CX - 20, vTop + 20], [CX - 70, 300], [CX - 96, 150]], 8, LEAF, LO, 0.2); };
    stems();
    // 잎 (입에서 비스듬히)
    leaf(g, CX - 40, vTop + 6, -2.5, 230, 34, LEAF);
    leaf(g, CX + 40, vTop + 6, -0.6, 230, 34, hex(LEAF, -8));
    leaf(g, CX - 10, vTop + 4, -1.95, 250, 30, hex(LEAF, 8));
    leaf(g, CX + 20, vTop + 4, -1.2, 220, 28, LEAF);
    // 꽃봉오리 (가늘고 긴 · 위)
    g.save(); g.translate(CX - 96, 150); g.rotate(-0.25);
    g.beginPath(); g.moveTo(0, -80); g.bezierCurveTo(30, -50, 32, 40, 0, 56); g.bezierCurveTo(-32, 40, -30, -50, 0, -80); g.closePath();
    paint(g, vgrad(g, -80, 56, [[0, '#ffffff'], [0.7, PET], [1, mix(PET, LEAF, 0.4)]]), O, 6);
    line(g, [[0, -66], [2, 40]], 3, rgba(mix(PET, LEAF, 0.6), 0.6));
    g.restore();
    // 백합 한 송이: 가운데 (x, y) · 크기 k · 기울기 a · 꽃잎 여섯 (뒤 셋 → 앞 셋) · 꽃술
    const lily = (x, y, k, a) => {
      g.save(); g.translate(x, y); g.rotate(a); g.scale(k, k);
      const pet = (ang, len, wid, shade) => {
        g.save(); g.rotate(ang);
        g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(wid, -len * 0.25, wid * 0.9, -len * 0.75, 0, -len); g.bezierCurveTo(-wid * 0.9, -len * 0.75, -wid, -len * 0.25, 0, 0); g.closePath();
        paint(g, vgrad(g, -len, 0, [[0, shade ? hex(PET, -16) : '#ffffff'], [0.6, shade ? hex(PET, -22) : PET], [1, mix(PET, LEAF, 0.35)]]), O, 5);
        line(g, [[0, -10], [0, -len * 0.8]], 3, rgba(mix(PET, STAM, 0.5), 0.5));
        g.restore();
      };
      for (let i = 0; i < 3; i++) pet((i / 3) * TAU + Math.PI / 3, 112, 42, true);
      for (let i = 0; i < 3; i++) pet((i / 3) * TAU, 120, 46, false);
      // 목 (안쪽 연두빛)
      g.beginPath(); g.arc(0, 0, 26, 0, TAU); paint(g, mix(LEAF, '#e8e8b8', 0.55));
      // 꽃술 여섯
      for (let i = 0; i < 6; i++) {
        const t = (i / 6) * TAU + 0.5, ex = Math.cos(t) * 62, ey = Math.sin(t) * 50 - 16;
        line(g, [[0, 0], [ex, ey]], 4, mix(LEAF, '#d8d8a0', 0.5));
        g.beginPath(); g.ellipse(ex, ey, 11, 6, t, 0, TAU); paint(g, STAM, OUTLINE(STAM), 2.5);
      }
      g.restore();
    };
    for (const [x, y, k, a] of heads) lily(x, y, k, a);
    // 화병: 몸 · 입 테 · 안 그늘
    g.beginPath(); g.moveTo(CX - vR, vTop); g.lineTo(CX - vR + 12, 912); g.quadraticCurveTo(CX - vR + 14, 940, CX - vR + 40, 940); g.lineTo(CX + vR - 40, 940); g.quadraticCurveTo(CX + vR - 14, 940, CX + vR - 12, 912); g.lineTo(CX + vR, vTop); g.closePath();
    paint(g, hgrad(g, CX - vR, CX + vR, [[0, hex(VASE, -24)], [0.3, '#ffffff'], [0.72, VASE], [1, hex(VASE, -36)]]), O, 7);
    g.beginPath(); g.ellipse(CX, vTop, vR + 4, 26, 0, 0, TAU); paint(g, hex(VASE, 6), O, 6);
    g.beginPath(); g.ellipse(CX, vTop + 2, vR - 18, 16, 0, 0, TAU); paint(g, '#5e6a56');
    // 입 위 줄기 · 잎 밑동 다시 앞에 (입 안에서 나옴)
    g.save(); g.beginPath(); g.ellipse(CX, vTop + 2, vR - 18, 16, 0, Math.PI, TAU); g.rect(0, 0, 1024, vTop + 2); g.clip();
    for (const [x, y] of heads) stick(g, [[CX + (x - CX) * 0.08, vTop + 10], [CX + (x - CX) * 0.55, (y + vTop) / 2 + 30]], 9, LEAF, LO, 0);
    g.restore();
    shine(g, CX - 70, vTop + 60, CX - 62, 900, 16, 0.55);
    shine(g, CX + 76, vTop + 90, CX + 72, vTop + 200, 7, 0.35);
  },

  // ⑱ 잉크와 편지지: 흰 편지지 두 장 (엇갈림 · 옅은 괘선) · 뒤오른쪽 까만 잉크병 (둥근 네모 · 목 · 뚜껑 · 윤기) · 종이 위 비스듬한 까만 만년필 (금 펜촉 · 금 띠 · 금 클립)
  ink_and_letter: (g, S_, item) => {
    const [PAPER, INK, PEN, NIB] = item.colors, PO = COOL, IO = '#101014', NO = OUTLINE(NIB);
    // 아래 종이 (살짝 돌림)
    poly(g, [[CX - 300, 560], [CX + 170, 520], [CX + 300, 900], [CX - 250, 938]]);
    paint(g, vgrad(g, 520, 938, [[0, hex(PAPER, -14)], [1, hex(PAPER, -30)]]), PO, 6);
    // 위 종이 (반대로 살짝) · 두께
    const P = [[CX - 230, 548], [CX + 260, 556], [CX + 370, 908], [CX - 330, 902]];
    poly(g, [P[3], P[2], [P[2][0], P[2][1] + 8], [P[3][0], P[3][1] + 8]]); paint(g, hex(PAPER, -40), PO, 4);
    poly(g, P); paint(g, vgrad(g, 548, 908, [[0, hex(PAPER, -6)], [1, '#ffffff']]), PO, 6);
    // 괘선 (옅은 회청)
    const LN = rgba('#9aa4b4', 0.45);
    for (let i = 1; i < 10; i++) {
      const t = i / 10, l = [P[0][0] + (P[3][0] - P[0][0]) * t, P[0][1] + (P[3][1] - P[0][1]) * t], r = [P[1][0] + (P[2][0] - P[1][0]) * t, P[1][1] + (P[2][1] - P[1][1]) * t];
      line(g, [[l[0] + (r[0] - l[0]) * 0.08, l[1] + (r[1] - l[1]) * 0.08], [l[0] + (r[0] - l[0]) * 0.92, l[1] + (r[1] - l[1]) * 0.92]], 3, LN);
    }
    // 잉크병 (뒤오른쪽 · 종이 너머)
    const ix = CX + 250, iby = 600;
    rrect(g, ix - 120, iby - 190, 240, 196, 40); paint(g, hgrad(g, ix - 120, ix + 120, [[0, hex(INK, 30)], [0.35, hex(INK, 12)], [1, hex(INK, -10)]]), IO, 7);
    g.beginPath(); g.ellipse(ix, iby - 190, 104, 30, 0, 0, TAU); paint(g, hex(INK, 34), IO, 6);
    rrect(g, ix - 52, iby - 260, 104, 74, 14); paint(g, hgrad(g, ix - 52, ix + 52, [[0, hex(INK, 46)], [0.4, hex(INK, 22)], [1, hex(INK, -6)]]), IO, 6);
    g.beginPath(); g.ellipse(ix, iby - 260, 52, 15, 0, 0, TAU); paint(g, hex(INK, 56), IO, 5);
    shine(g, ix - 86, iby - 150, ix - 86, iby - 40, 14, 0.5);
    shine(g, ix - 30, iby - 244, ix - 30, iby - 206, 8, 0.45);
    ellipse(g, ix - 50, iby - 196, 26, 7, 'rgba(255,255,255,0.3)');
    // 만년필 (왼쪽 아래 → 오른쪽 위로 비스듬히 · 펜촉 왼쪽 아래)
    const a = -0.42, px = CX - 20, py = 768, Lp = 560;
    g.save(); g.translate(px, py); g.rotate(a);
    // 몸통 (뚜껑 쪽 둥근 끝 · 오른쪽)
    rrect(g, -Lp / 2 + 70, -26, Lp - 70, 52, 26); paint(g, vgrad(g, -26, 26, [[0, hex(PEN, 46)], [0.4, hex(PEN, 14)], [1, hex(PEN, -8)]]), IO, 6);
    // 쥐는 곳 (조금 가늘게) · 펜촉
    rrect(g, -Lp / 2 + 30, -19, 60, 38, 10); paint(g, vgrad(g, -19, 19, [[0, hex(PEN, 36)], [1, hex(PEN, -6)]]), IO, 5);
    g.beginPath(); g.moveTo(-Lp / 2 + 34, -17); g.quadraticCurveTo(-Lp / 2 - 20, -12, -Lp / 2 - 54, 0); g.quadraticCurveTo(-Lp / 2 - 20, 12, -Lp / 2 + 34, 17); g.closePath();
    paint(g, vgrad(g, -17, 17, [[0, hex(NIB, 40)], [0.5, NIB], [1, hex(NIB, -30)]]), NO, 5);
    line(g, [[-Lp / 2 + 10, 0], [-Lp / 2 - 40, 0]], 3, hex(NIB, -70));
    g.beginPath(); g.arc(-Lp / 2 + 10, 0, 4, 0, TAU); g.fillStyle = hex(NIB, -70); g.fill();
    // 금 띠 · 클립
    rrect(g, -Lp / 2 + 150, -28, 22, 56, 5); paint(g, vgrad(g, -28, 28, [[0, hex(NIB, 40)], [1, hex(NIB, -30)]]), NO, 4);
    rrect(g, Lp / 2 - 170, -36, 150, 16, 8); paint(g, vgrad(g, -36, -20, [[0, hex(NIB, 40)], [1, hex(NIB, -20)]]), NO, 4);
    shine(g, -Lp / 2 + 190, -12, Lp / 2 - 30, -12, 7, 0.4);
    g.restore();
  },
};
