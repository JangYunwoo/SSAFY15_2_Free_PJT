// 논현 가구 그림 [거실 가구] 5종: 평면 TV · 원목 선베드 · 화이트 모듈 소파 2 · 화이트 파티션 (정면에서 살짝 위)
import { S, TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, shine, ellipse } from './kit.js';

// 겉 윤곽: draw 로 따로 그린 조각 묶음을 w px 짙은 선으로 두른 뒤 얹음 (뒤 묶음부터 차례로)
function outlined(g, col, draw, w = 6) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const L = mk(), T = mk(), t = T.getContext('2d');
  draw(L.getContext('2d'));
  t.drawImage(L, 0, 0); t.globalCompositeOperation = 'source-in'; t.fillStyle = col; t.fillRect(0, 0, S, S);
  for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; g.drawImage(T, Math.cos(a) * w, Math.sin(a) * w); }
  g.drawImage(L, 0, 0);
}
// 가는 안쪽 선
function line(g, col, w, path) { g.save(); g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); path(); g.stroke(); g.restore(); }
// 둥근 모서리 다각형
function rpoly(g, pts, r) {
  const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  g.beginPath(); const m0 = mid(pts[n - 1], pts[0]); g.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; g.arcTo(p[0], p[1], ...mid(p, q), r); }
  g.closePath();
}
// 좌우 대칭 (x → 1024 - x) 으로 한 번 더 그림
const both = (g, draw) => { draw(g, 1); g.save(); g.translate(S, 0); g.scale(-1, 1); draw(g, -1); g.restore(); };

// 화이트 모듈 소파 (㉝ 코너 · ㉞ 1인): 검은 받침 · 흰 가죽 앉는 쿠션 · 가로 누빔 2 줄 등받이 · 코너는 왼쪽 등받이 + 앞 오른쪽 파인 모서리
//  살짝 위에서 본 원근: 뒤(등받이)는 양옆으로 D px 좁고 앞(쿠션 앞면 · 받침)은 넓음 → 앉는 면이 사다리꼴로 눕혀 보임
function modularSofa(g, item, corner) {
  const [hide, shade, base] = item.colors, OL = mix(OUTLINE(shade), '#2e3440', 0.3), BOL = mix(hex(base, -30), '#000000', 0.4);
  const X0 = 132, X1 = 892, D = 34, BX0 = X0 + D, BX1 = X1 - D;
  const W = corner ? 152 : 0, WB = corner ? 140 : 0, XI = X0 + W, NX = corner ? 772 : X1;
  const yTop = 158, yBack = 500, yFront = 640, ySeatB = 845, yWing = 300;
  const fN = 0.8, yNotch = corner ? yBack + (yFront - yBack) * fN : yFront, NR = BX1 + D * fN; // 파인 모서리 앞 끝 (조금 뒤)
  const leather = (y0, y1) => vgrad(g, y0, y1, [[0, hex(hide, 6)], [0.55, hide], [1, shade]]);
  // 받침 (검은 띠: 위 옅은 반사 줄)
  const plinth = (g, x0, x1, y0, y1) => {
    rrect(g, x0, y0, x1 - x0, y1 - y0, 14); g.fillStyle = vgrad(g, y0, y1, [[0, hex(base, 22)], [0.25, base], [1, hex(base, -14)]]); g.fill();
    line(g, rgba('#ffffff', 0.16), 4, () => { g.moveTo(x0 + 18, y0 + 10); g.lineTo(x1 - 18, y0 + 10); });
  };
  // 가로 누빔 한 줄 (볼록한 둥근 띠 · 위 반짝임 · 아래 그늘)
  const pad = (g, x0, x1, y0, y1) => {
    rrect(g, x0, y0, x1 - x0, y1 - y0, (y1 - y0) / 2.3); g.fillStyle = vgrad(g, y0, y1, [[0, hex(hide, 8)], [0.45, hide], [1, hex(shade, -6)]]); g.fill();
    g.strokeStyle = rgba(hex(shade, -30), 0.55); g.lineWidth = 3.5; g.stroke();
    ellipse(g, x0 + (x1 - x0) * 0.32, y0 + (y1 - y0) * 0.24, (x1 - x0) * 0.22, 12, rgba('#ffffff', 0.6));
  };
  // 뒤 등받이 (꼭대기 둥근 말이 윗면 보임) · 누빔 2 줄
  outlined(g, OL, (g) => {
    rrect(g, BX0, yTop, BX1 - BX0, yBack + 40 - yTop, 44); g.fillStyle = vgrad(g, yTop, yBack + 40, [[0, hex(hide, 4)], [0.12, hex(shade, 4)], [0.2, hide], [1, shade]]); g.fill();
    ellipse(g, (BX0 + BX1) / 2 - 80, yTop + 16, (BX1 - BX0) * 0.33, 9, rgba('#ffffff', 0.7));
    const p0 = BX0 + WB + 20, p1 = BX1 - 20, pm = yTop + 40 + (yBack - yTop - 40) / 2;
    pad(g, p0, p1, yTop + 40, pm - 3); pad(g, p0, p1, pm + 3, yBack + 34);
  });
  // 코너: 왼쪽 등받이 (윗면이 뒤에서 앞으로 넓어지며 내려옴 · 앞 끝 면)
  if (corner) outlined(g, OL, (g) => {
    rpoly(g, [[BX0, yTop + 4], [BX0 + WB, yTop + 4], [XI, yWing + 30], [X0, yWing + 30]], 40);
    g.fillStyle = hgrad(g, X0, XI, [[0, hex(shade, 2)], [0.35, hex(hide, 6)], [1, hex(shade, -4)]]); g.fill();
    line(g, rgba('#ffffff', 0.65), 8, () => { g.moveTo(BX0 + 44, yTop + 26); g.lineTo(X0 + 44, yWing - 10); });
    line(g, rgba(hex(shade, -26), 0.5), 3, () => { g.moveTo(BX0 + WB - 20, yTop + 34); g.lineTo(XI - 22, yWing); });
    rrect(g, X0, yWing, W, ySeatB - yWing, 40); g.fillStyle = hgrad(g, X0, XI, [[0, hex(shade, -4)], [0.3, hide], [1, hex(shade, -10)]]); g.fill();
    g.fillStyle = vgrad(g, yWing, ySeatB, [[0, rgba('#ffffff', 0.25)], [0.4, rgba(shade, 0)], [1, rgba(hex(shade, -30), 0.3)]]); g.fill();
    ellipse(g, X0 + 60, yWing + 24, 44, 10, rgba('#ffffff', 0.6));
    line(g, rgba(hex(shade, -24), 0.55), 3, () => { g.moveTo(X0 + 22, 500); g.lineTo(XI - 22, 500); });
  });
  // 받침 (코너: 파인 모서리 쪽은 조금 뒤라 화면에서 위 · 한 덩어리로 두름)
  outlined(g, BOL, (g) => {
    if (corner) { plinth(g, NX - 30, NR - 8, ySeatB - (yFront - yNotch), BASE_Y - (yFront - yNotch)); line(g, rgba('#000000', 0.5), 4, () => { g.moveTo(NX, ySeatB); g.lineTo(NX, BASE_Y - 4); }); }
    plinth(g, X0 + 8, corner ? NX : X1 - 8, ySeatB - 6, BASE_Y);
  });
  // 앉는 쿠션: 앞면 · 윗면 사다리꼴 (코너는 ㄴ 자) · 등받이 아래 그늘 · 앞 모서리 둥근 말이 반짝임
  outlined(g, OL, (g) => {
    if (corner) {
      const yn = ySeatB - (yFront - yNotch);
      rrect(g, NX - 30, yNotch, NR - NX + 30, yn - yNotch, 30); g.fillStyle = leather(yNotch, yn); g.fill();
      g.fillStyle = vgrad(g, yn - 40, yn, [[0, rgba(shade, 0)], [1, rgba(hex(shade, -24), 0.6)]]); g.fill();
    }
    rrect(g, XI - (corner ? 6 : 0), yFront - 10, NX - XI + (corner ? 6 : 0), ySeatB - yFront + 10, 34); g.fillStyle = leather(yFront - 10, ySeatB); g.fill();
    g.fillStyle = vgrad(g, ySeatB - 40, ySeatB, [[0, rgba(shade, 0)], [1, rgba(hex(shade, -24), 0.6)]]); g.fill();
    const bl = BX0 + WB, top = corner
      ? [[bl, yBack], [BX1, yBack], [NR, yNotch], [NX, yNotch], [NX, yFront], [XI, yFront]]
      : [[bl, yBack], [BX1, yBack], [X1, yFront], [X0, yFront]];
    rpoly(g, top, 26); g.fillStyle = vgrad(g, yBack, yFront + 10, [[0, hex(shade, -26)], [0.22, hex(shade, 2)], [0.6, hex(hide, 4)], [1, hex(hide, 8)]]); g.fill();
    ellipse(g, (XI + NX) / 2 - 60, yFront - 6, (NX - XI) * 0.34, 11, rgba('#ffffff', 0.8));
    ellipse(g, (bl + BX1) / 2 - 40, yBack + 70, (BX1 - bl) * 0.26, 12, rgba('#ffffff', 0.4));
    if (corner) {
      // 쿠션 솔기: 파인 모서리에서 ㄱ 으로 꺾임 · 파인 쪽 앞 반짝임
      line(g, rgba(hex(shade, -26), 0.7), 3, () => { g.moveTo(NX, yFront - 4); g.lineTo(NX - 4, yBack + 18); });
      line(g, rgba(hex(shade, -26), 0.7), 3, () => { g.moveTo(NX + 4, yNotch); g.lineTo(NR - 16, yNotch); });
      ellipse(g, NX + 50, yNotch + 12, 40, 7, rgba('#ffffff', 0.7));
    }
    line(g, rgba(hex(shade, -18), 0.6), 3, () => { g.moveTo(XI + 24, ySeatB - 30); g.lineTo(NX - 24, ySeatB - 30); });
  });
}

// 평면 TV (㉛ 평면 TV · 화이트 평면 TV 같이 씀): 얇은 테 · 짙은 화면 + 비스듬한 반사광 · 넓고 납작한 발 (발 위에 선 모습)
//  OL = 겉 윤곽 색 (흰 테는 차가운 회색) · white = 흰 테 안쪽 옅은 회색 선
export function flatTvPng(g, item, { OL, white = false } = {}) {
  const [frame, screen, refl] = item.colors;
  OL ||= mix(hex(frame, -24), '#000000', 0.4);
  const X0 = 122, X1 = 902, Y0 = 300, Y1 = 790, IN = 26;
  // 목 · 발 (위에서 보이는 윗면 + 앞 두께)
  outlined(g, OL, (g) => {
    rrect(g, 462, Y1 - 20, 100, 104, 14); g.fillStyle = hgrad(g, 462, 562, [[0, hex(frame, 10)], [0.4, hex(frame, 26)], [1, hex(frame, -8)]]); g.fill();
    rpoly(g, [[346, 872], [678, 872], [728, 916], [296, 916]], 22); g.fillStyle = vgrad(g, 872, 916, [[0, hex(frame, 30)], [1, hex(frame, 6)]]); g.fill();
    rrect(g, 296, 902, 432, BASE_Y - 902, 14); g.fillStyle = vgrad(g, 902, BASE_Y, [[0, hex(frame, 4)], [1, hex(frame, -10)]]); g.fill();
    line(g, rgba('#ffffff', 0.2), 4, () => { g.moveTo(360, 882); g.lineTo(560, 882); });
    // 흰 발: 윗면 · 앞 두께 나눔 선 · 목 옆 그늘
    if (white) { line(g, rgba(hex(frame, -70), 0.55), 3, () => { g.moveTo(300, 904); g.lineTo(724, 904); }); line(g, rgba(hex(frame, -50), 0.5), 3, () => { g.moveTo(548, Y1); g.lineTo(548, 868); }); }
  });
  // 테두리 · 윗면 얇은 띠 · 화면 · 반사광
  outlined(g, OL, (g) => {
    rpoly(g, [[X0 + 12, Y0 - 16], [X1 - 12, Y0 - 16], [X1, Y0 + 4], [X0, Y0 + 4]], 8); g.fillStyle = hex(frame, 34); g.fill();
    rrect(g, X0, Y0, X1 - X0, Y1 - Y0, 16); g.fillStyle = vgrad(g, Y0, Y1, [[0, hex(frame, 20)], [0.5, frame], [1, hex(frame, -8)]]); g.fill();
    g.strokeStyle = rgba('#ffffff', 0.12); g.lineWidth = 3; rrect(g, X0 + 5, Y0 + 5, X1 - X0 - 10, Y1 - Y0 - 10, 12); g.stroke();
    const sx0 = X0 + IN, sy0 = Y0 + IN, sx1 = X1 - IN, sy1 = Y1 - IN - 8;
    rrect(g, sx0, sy0, sx1 - sx0, sy1 - sy0, 6); g.fillStyle = vgrad(g, sy0, sy1, [[0, hex(screen, 8)], [1, hex(screen, -10)]]); g.fill();
    // 흰 테: 화면 둘레 안쪽 그늘 선 · 윗면 띠 아래 선
    if (white) {
      g.strokeStyle = rgba(hex(frame, -80), 0.6); g.lineWidth = 4; g.stroke();
      line(g, rgba(hex(frame, -60), 0.5), 3, () => { g.moveTo(X0 + 10, Y0 + 3); g.lineTo(X1 - 10, Y0 + 3); });
    }
    g.save(); rrect(g, sx0, sy0, sx1 - sx0, sy1 - sy0, 6); g.clip();
    // 비스듬한 반사광: 넓은 띠 + 가는 띠 (왼쪽 아래 → 오른쪽 위)
    poly(g, [[sx0 + 40, sy1], [sx0 + 250, sy1], [sx0 + 560, sy0], [sx0 + 350, sy0]]);
    g.fillStyle = hgrad(g, sx0 + 40, sx0 + 560, [[0, rgba(refl, 0.55)], [0.5, rgba(refl, 0.95)], [1, rgba(refl, 0.5)]]); g.fill();
    poly(g, [[sx0 + 300, sy1], [sx0 + 350, sy1], [sx0 + 660, sy0], [sx0 + 610, sy0]]); g.fillStyle = rgba(refl, 0.8); g.fill();
    shine(g, sx0 + 120, sy1 - 30, sx0 + 380, sy0 + 40, 6, 0.18);
    g.restore();
    // 아래 테: 로고 자리 · 전원 불빛
    rrect(g, 482, Y1 - 24, 60, 8, 4); g.fillStyle = hex(refl, 20); g.fill();
    ellipse(g, X1 - 46, Y1 - 20, 5, 5, '#7fd3ff'); ellipse(g, X1 - 46, Y1 - 20, 10, 10, rgba('#7fd3ff', 0.25));
  }, 6);
}

export const SOFT_LOUNGE_PAINTERS = {
  // ㉛ 평면 TV: 얇은 검은 테 · 짙은 화면 + 비스듬한 반사광 · 넓고 납작한 발 (사진처럼 발 위에 선 모습)
  flat_tv: (g, S_, item) => flatTvPng(g, item),

  // ㉜ 원목 선베드: 원목 틀 · 비스듬히 벌어진 다리 · 흰 매트 2 판 (왼쪽 등받이 판은 비스듬히 들림)
  wood_sunbed: (g, S_, item) => {
    const [wood, shade, mat] = item.colors, OL = mix(OUTLINE(shade), '#1a120c', 0.3), MOL = mix(OUTLINE(mat), '#3a3430', 0.35);
    const matS = mix(mat, shade, 0.22);
    const plank = (g, x0, y0, x1, y1, h) => {
      rrect(g, x0, y0, x1 - x0, h, Math.min(10, h / 2)); g.fillStyle = vgrad(g, y0, y0 + h, [[0, hex(wood, 18)], [0.5, wood], [1, shade]]); g.fill();
      for (let i = 0; i < 3; i++) { const fx = x0 + 40 + rnd(i + x0, 3) * (x1 - x0 - 200); line(g, rgba(hex(shade, -24), 0.4), 2.5, () => { g.moveTo(fx, y0 + h * (0.35 + i * 0.15)); g.lineTo(fx + 90 + rnd(i, 4) * 80, y0 + h * (0.4 + i * 0.15)); }); }
    };
    const leg = (g, xt, yt, xb, yb, w) => {
      poly(g, [[xt - w / 2, yt], [xt + w / 2, yt], [xb + w / 2, yb], [xb - w / 2, yb]]);
      g.fillStyle = hgrad(g, Math.min(xt, xb) - w / 2, Math.max(xt, xb) + w / 2, [[0, hex(wood, 14)], [0.5, wood], [1, shade]]); g.fill();
    };
    // 등받이 아래 받침 막대 · 뒤 다리 (조금 짧고 안쪽) · 뒤 틀
    outlined(g, OL, (g) => {
      leg(g, 270, 560, 236, 690, 24);
      both(g, (g) => leg(g, 236, 700, 186, 904, 34));
      plank(g, 112, 668, 912, 690, 40);
    });
    // 앞 다리 · 앞 틀
    outlined(g, OL, (g) => {
      both(g, (g) => leg(g, 214, 740, 150, BASE_Y, 40));
      plank(g, 82, 706, 942, 730, 50);
      for (const x of [104, 920]) { ellipse(g, x, 731, 7, 7, hex(shade, -30)); ellipse(g, x - 2, 729, 2.5, 2.5, rgba('#ffffff', 0.5)); }
    });
    // 평평한 매트 (윗면 + 앞 두께)
    outlined(g, MOL, (g) => {
      rpoly(g, [[466, 628], [914, 628], [934, 676], [440, 676]], 16); g.fillStyle = vgrad(g, 628, 676, [[0, hex(mat, -6)], [1, hex(mat, 6)]]); g.fill();
      rrect(g, 440, 664, 494, 52, 14); g.fillStyle = vgrad(g, 664, 716, [[0, hex(mat, 4)], [1, matS]]); g.fill();
      line(g, rgba(hex(matS, -20), 0.7), 2.5, () => { g.moveTo(456, 676); g.lineTo(918, 676); });
      ellipse(g, 640, 648, 140, 9, rgba('#ffffff', 0.7));
    });
    // 등받이: 원목 판 + 매트 (접힘 자리에서 왼쪽 위로)
    outlined(g, OL, (g) => {
      poly(g, [[452, 690], [440, 712], [96, 520], [108, 498]]); g.fillStyle = vgrad(g, 498, 712, [[0, hex(wood, 10)], [1, shade]]); g.fill();
    });
    outlined(g, MOL, (g) => {
      // 윗면 (뒤로 살짝) · 앞 두께
      rpoly(g, [[450, 628], [468, 618], [146, 408], [118, 420]], 14); g.fillStyle = hgrad(g, 118, 468, [[0, hex(mat, 4)], [1, hex(mat, -8)]]); g.fill();
      rpoly(g, [[118, 420], [450, 628], [450, 694], [104, 488]], 14); g.fillStyle = vgrad(g, 420, 694, [[0, hex(mat, 6)], [1, matS]]); g.fill();
      line(g, rgba(hex(matS, -20), 0.7), 2.5, () => { g.moveTo(132, 436); g.lineTo(436, 626); });
      line(g, rgba('#ffffff', 0.7), 9, () => { g.moveTo(150, 446); g.lineTo(330, 556); });
      // 접힘 골
      line(g, rgba(hex(matS, -30), 0.8), 4, () => { g.moveTo(452, 640); g.lineTo(452, 700); });
    });
  },

  // ㉝ 화이트 코너 소파 · ㉞ 화이트 1인 소파 (같은 모듈 시리즈)
  white_corner_sofa: (g, S_, item) => modularSofa(g, item, true),
  white_single_sofa: (g, S_, item) => modularSofa(g, item, false),

  // ㉟ 화이트 파티션: 흰 판 · 얇은 회색 테 · 아래 굵은 받침 띠 · 발
  white_partition: (g, S_, item) => {
    const [panel, rim] = item.colors, OL = mix(OUTLINE(rim), '#2e3440', 0.3);
    const X0 = 316, X1 = 708, Y0 = 72, YB = 868;
    outlined(g, OL, (g) => {
      // 발 (앞으로 뻗은 끝 · 받침 띠 아래)
      both(g, (g) => { rrect(g, 330, 896, 96, BASE_Y - 896, 16); g.fillStyle = vgrad(g, 896, BASE_Y, [[0, hex(rim, 14)], [1, hex(rim, -26)]]); g.fill(); });
      // 테두리 (윗면 얇은 띠 보임) · 판
      rpoly(g, [[X0 + 8, Y0 - 12], [X1 - 8, Y0 - 12], [X1, Y0 + 4], [X0, Y0 + 4]], 6); g.fillStyle = hex(rim, 22); g.fill();
      rrect(g, X0, Y0, X1 - X0, YB - Y0, 12); g.fillStyle = hgrad(g, X0, X1, [[0, hex(rim, 8)], [0.3, hex(rim, 20)], [1, hex(rim, -18)]]); g.fill();
      const px0 = X0 + 22, px1 = X1 - 22, py0 = Y0 + 22, py1 = YB - 6;
      rrect(g, px0, py0, px1 - px0, py1 - py0, 6); g.fillStyle = vgrad(g, py0, py1, [[0, hex(panel, 10)], [0.6, panel], [1, hex(panel, -16)]]); g.fill();
      g.fillStyle = hgrad(g, px0, px1, [[0, rgba('#ffffff', 0.25)], [0.4, rgba('#ffffff', 0)], [1, rgba(hex(rim, -40), 0.18)]]); g.fill();
      line(g, rgba(hex(rim, -30), 0.55), 3, () => { g.moveTo(px0, py0 + 2); g.lineTo(px1, py0 + 2); });
      shine(g, px0 + 40, py0 + 120, px0 + 120, py0 + 40, 10, 0.4);
      shine(g, px0 + 40, py0 + 200, px0 + 200, py0 + 40, 6, 0.25);
      // 아래 받침 띠 (앞으로 살짝 도톰)
      rrect(g, X0 - 14, YB - 10, X1 - X0 + 28, 46, 14); g.fillStyle = vgrad(g, YB - 10, YB + 36, [[0, hex(rim, 26)], [0.4, rim], [1, hex(rim, -30)]]); g.fill();
      line(g, rgba('#ffffff', 0.55), 4, () => { g.moveTo(X0 + 4, YB - 2); g.lineTo(X1 - 4, YB - 2); });
      // 위 모서리 둥근 마개
      both(g, (g) => { ellipse(g, X0 + 10, Y0 - 4, 14, 10, hex(rim, 16)); ellipse(g, X0 + 6, Y0 - 7, 5, 3, rgba('#ffffff', 0.7)); });
    }, 6);
  },
};
