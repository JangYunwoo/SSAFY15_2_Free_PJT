// 논현 가구 그림 [의자·소파] 5종: 정면에서 살짝 위 · 조각 묶음마다 바깥 윤곽을 짙은 선으로 두름 (outlined)
import { S, TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, hgrad, OUTLINE, ellipse } from './kit.js';

// 겉 윤곽: draw 로 따로 그린 조각 묶음을 w px 짙은 선으로 두른 뒤 얹음 (뒤 묶음부터 차례로 부르면 겹친 경계에도 선이 생김)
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
// 원기둥 가로 음영 (빛은 왼쪽 위)
const cylGrad = (g, x0, x1, c, k = 1) => hgrad(g, x0, x1, [[0, hex(c, Math.round(-22 * k))], [0.3, hex(c, Math.round(24 * k))], [0.62, c], [1, hex(c, Math.round(-46 * k))]]);
// 둥근 모서리 다각형
function rpoly(g, pts, r) {
  const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  g.beginPath(); const m0 = mid(pts[n - 1], pts[0]); g.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; g.arcTo(p[0], p[1], ...mid(p, q), r); }
  g.closePath();
}
// 쿠션 윗면 사다리꼴 안의 점 (u 왼→오 · v 뒤→앞)
const quad = (b0, b1, f0, f1, yb, yf) => (u, v) => [mix2(b0, b1, u) + (mix2(f0, f1, u) - mix2(b0, b1, u)) * v, yb + (yf - yb) * v];
const mix2 = (a, b, t) => a + (b - a) * t;
// 좌우 대칭 (x → 1024 - x) 으로 한 번 더 그림
const both = (g, draw) => { draw(g, 1); g.save(); g.translate(S, 0); g.scale(-1, 1); draw(g, -1); g.restore(); };

export const SEATING_PAINTERS = {
  // ③ 자작나무 그루터기 스툴: 흰 껍질 · 짧은 검은 가로 무늬 · 윗면 나이테
  birch_stump_stool: (g, S_, item) => {
    const [bark, mark, top, ring] = item.colors;
    const cx = 512, rx = 300, ryT = 108, yT = 420, ryB = 96, yB = BASE_Y - ryB - 4;
    const body = (g) => {
      g.beginPath(); g.moveTo(cx - rx, yT);
      g.bezierCurveTo(cx - rx - 8, yT + 200, cx - rx + 2, yB - 90, cx - rx - 22, yB);
      g.ellipse(cx, yB, rx + 22, ryB, 0, Math.PI, 0, true);
      g.bezierCurveTo(cx + rx - 2, yB - 90, cx + rx + 8, yT + 200, cx + rx, yT);
      g.ellipse(cx, yT, rx, ryT, 0, 0, Math.PI, true); g.closePath();
    };
    outlined(g, OUTLINE(bark), (g) => {
      body(g); g.fillStyle = cylGrad(g, cx - rx - 22, cx + rx + 22, bark, 0.9); g.fill();
      g.save(); body(g); g.clip();
      // 밑동 쪽 그늘 · 껍질 얼룩 (회색 반점)
      g.fillStyle = vgrad(g, yT, BASE_Y, [[0, rgba('#ffffff', 0.12)], [0.6, rgba(mark, 0)], [1, rgba(mark, 0.16)]]); g.fillRect(0, 0, S, S);
      for (let i = 0; i < 46; i++) {
        const a = 0.08 * Math.PI + rnd(i, 7) * 0.84 * Math.PI, h = yT + 40 + rnd(i, 8) * (yB - yT - 20);
        ellipse(g, cx + Math.cos(a) * rx, h + Math.sin(a) * ryT, 10 + rnd(i, 9) * 22, 4 + rnd(i, 10) * 5, rgba(mark, 0.07 + rnd(i, 11) * 0.06));
      }
      // 짧은 검은 가로 무늬: 몸통 둘레를 따라 휜 짧은 줄 (가장자리일수록 좁아 보임)
      for (let i = 0; i < 34; i++) {
        const a = 0.06 * Math.PI + rnd(i, 1) * 0.88 * Math.PI, h = yT + 50 + rnd(i, 2) * (yB - yT - 40), len = (24 + rnd(i, 3) * 46) / rx;
        g.strokeStyle = mark; g.lineCap = 'round'; g.lineWidth = 5 + rnd(i, 4) * 6;
        g.beginPath(); g.ellipse(cx, h, rx + 4, ryT * 0.95, 0, a, a + len); g.stroke();
      }
      // 옹이 (짙은 타원 + 밝은 테)
      for (const [a, h, r] of [[1.15, 600, 20], [2.3, 700, 15], [0.45, 760, 12]]) {
        const x = cx + Math.cos(a) * rx * 0.98, y = h + Math.sin(a) * ryT, sx = Math.max(0.35, Math.sin(a));
        ellipse(g, x, y, r * sx + 5, r * 0.75 + 4, rgba('#ffffff', 0.35));
        ellipse(g, x, y, r * sx, r * 0.75, hex(mark, 10));
      }
      g.restore();
      // 윗면: 껍질 테 안쪽 잘린 면 (밝은 크림) · 형성층 띠 · 나이테 · 심
      const ix = rx - 22, iy = ryT - 10, ty = yT + 3;
      ellipse(g, cx, yT, rx, ryT, hex(bark, -6));
      g.beginPath(); g.ellipse(cx, ty, ix, iy, 0, 0, TAU);
      g.fillStyle = vgrad(g, ty - iy, ty + iy, [[0, hex(top, 8)], [1, hex(top, -10)]]); g.fill();
      g.strokeStyle = ring; g.lineWidth = 10; g.beginPath(); g.ellipse(cx, ty, ix - 6, iy - 3, 0, 0, TAU); g.stroke();
      for (let k = 1; k <= 5; k++) {
        const f = k / 6.2; g.strokeStyle = rgba(hex(ring, -6), 0.85); g.lineWidth = 3.5;
        g.beginPath();
        for (let j = 0; j <= 48; j++) { const a = (j / 48) * TAU, w = 1 + (rnd(k * 50 + (j % 48), 5) - 0.5) * 0.05; const x = cx + 14 + Math.cos(a) * (ix - 18) * f * w, y = ty + 4 + Math.sin(a) * (iy - 8) * f * w; j ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.closePath(); g.stroke();
      }
      ellipse(g, cx + 14, ty + 4, 9, 4, hex(ring, -20));
      line(g, rgba(hex(ring, -30), 0.6), 3, () => { g.moveTo(cx + 40, ty + 2); g.lineTo(cx + 150, ty - 30); });
      // 윗면 반짝임 · 앞 테두리 안쪽 선
      ellipse(g, cx - 110, ty - 30, 90, 22, rgba('#ffffff', 0.28), -0.08);
      line(g, rgba(hex(bark, -70), 0.55), 3, () => g.ellipse(cx, yT, rx - 2, ryT - 2, 0, 0.05, Math.PI - 0.05));
    }, 7);
  },

  // ④ 크림 2인 소파: 둥글게 말린 팔걸이 · 등쿠션 2 · 앉는 쿠션 2 · 짧은 다리
  cream_sofa: (g, S_, item) => {
    const [hide, shade, seam] = item.colors, OL = OUTLINE(seam), seamLn = rgba(hex(seam, -10), 0.9);
    const puff = (y0, y1) => vgrad(g, y0, y1, [[0, hex(hide, 10)], [0.55, hide], [1, shade]]);
    // 다리 · 등받이 틀 · 등쿠션
    outlined(g, OL, (g) => {
      both(g, (g) => { rrect(g, 116, 880, 36, 58, 10); g.fillStyle = hgrad(g, 116, 152, [[0, hex(seam, -20)], [1, hex(seam, -55)]]); g.fill(); });
      rrect(g, 170, 296, 684, 360, 70); g.fillStyle = vgrad(g, 296, 656, [[0, hex(hide, 8)], [1, shade]]); g.fill();
      ellipse(g, 512, 318, 300, 14, rgba('#ffffff', 0.35));
      for (const x0 of [212, 516]) {
        rrect(g, x0, 334, 296, 300, 66); g.fillStyle = vgrad(g, 334, 634, [[0, hex(hide, 12)], [0.5, hide], [1, shade]]); g.fill();
        g.strokeStyle = rgba(OL, 0.45); g.lineWidth = 4; g.stroke();
        rrect(g, x0 + 14, 348, 268, 272, 54); g.strokeStyle = seamLn; g.lineWidth = 3; g.setLineDash([10, 8]); g.stroke(); g.setLineDash([]);
        ellipse(g, x0 + 110, 390, 80, 22, rgba('#ffffff', 0.35), -0.05);
      }
    });
    // 받침 · 앉는 쿠션 2 (윗면 + 앞면)
    outlined(g, OL, (g) => {
      rrect(g, 226, 748, 572, 150, 26); g.fillStyle = vgrad(g, 748, 898, [[0, shade], [1, hex(shade, -16)]]); g.fill();
      line(g, seamLn, 4, () => { g.moveTo(244, 868); g.lineTo(780, 868); });
      for (const s of [-1, 1]) {
        const xo = s < 0 ? 230 : 514, xi = s < 0 ? 510 : 794;
        rrect(g, xo, 668, 280, 110, 34); g.fillStyle = vgrad(g, 668, 778, [[0, hide], [1, hex(shade, -6)]]); g.fill();
        g.strokeStyle = rgba(OL, 0.45); g.lineWidth = 4; g.stroke();
        const bx0 = s < 0 ? 244 : 516, bx1 = s < 0 ? 508 : 780;
        rpoly(g, [[bx0, 590], [bx1, 590], [xi - 2, 708], [xo + 2, 708]], 30); g.fillStyle = puff(590, 720); g.fill();
        g.strokeStyle = rgba(OL, 0.4); g.lineWidth = 3; g.stroke();
        line(g, seamLn, 3, () => { g.moveTo(xo + 26, 700); g.quadraticCurveTo((xo + xi) / 2, 712, xi - 26, 700); });
        ellipse(g, (xo + xi) / 2 - 40, 628, 90, 18, rgba('#ffffff', 0.4));
      }
    });
    // 팔걸이: 말린 윗부분 (위에서 보임) + 앞 몸통 + 소용돌이 면
    outlined(g, OL, (g) => both(g, (g) => {
      rrect(g, 74, 560, 158, 348, 36); g.fillStyle = hgrad(g, 74, 232, [[0, hex(shade, -4)], [0.35, hide], [1, shade]]); g.fill();
      rrect(g, 62, 470, 176, 150, 76); g.fillStyle = vgrad(g, 470, 620, [[0, hex(hide, 12)], [0.6, hide], [1, shade]]); g.fill();
      ellipse(g, 132, 496, 56, 14, rgba('#ffffff', 0.45));
      ellipse(g, 150, 604, 88, 70); g.fillStyle = vgrad(g, 534, 674, [[0, hex(hide, 10)], [1, hex(shade, 4)]]); g.fill();
      g.strokeStyle = rgba(OL, 0.5); g.lineWidth = 4; g.stroke();
      line(g, seamLn, 3.5, () => g.ellipse(152, 608, 62, 48, 0, -2.6, 2.4));
      line(g, rgba(hex(shade, -12), 0.8), 4, () => g.ellipse(160, 612, 30, 22, 0, -2.2, 2.0));
      line(g, rgba(hex(shade, -14), 0.6), 3, () => { g.moveTo(206, 668); g.lineTo(206, 880); });
    }));
  },

  // ⑧ 통나무 암체어: 둥근 통나무 틀 · 등받이 세로 통나무 2 · 분홍 방석 · 기둥 윗면 단면
  log_armchair: (g, S_, item) => {
    const [log, bark, cut, cush, cushS] = item.colors, OL = mix(OUTLINE(log), '#1a120c', 0.3);
    // 세로 통나무 (윗면 단면 · 껍질 결 · 옹이)
    const vlog = (g, x, y0, y1, r, end = true, seed = 0) => {
      g.beginPath(); g.moveTo(x - r, y0); g.lineTo(x - r, y1 - r * 0.3); g.ellipse(x, y1 - r * 0.3, r, r * 0.38, 0, Math.PI, 0, true); g.lineTo(x + r, y0); g.closePath();
      g.fillStyle = cylGrad(g, x - r, x + r, log); g.fill();
      for (let i = 0; i < 4; i++) {
        const fx = x - r * 0.7 + rnd(seed + i, 1) * r * 1.4, a = y0 + 20 + rnd(seed + i, 2) * (y1 - y0) * 0.5;
        line(g, rgba(bark, 0.55), 3, () => { g.moveTo(fx, a); g.lineTo(fx + 3, a + 40 + rnd(seed + i, 3) * (y1 - y0) * 0.4); });
      }
      const ky = y0 + (y1 - y0) * (0.35 + rnd(seed, 4) * 0.3);
      ellipse(g, x + r * 0.25, ky, r * 0.5, 10, rgba(bark, 0.9)); ellipse(g, x + r * 0.2, ky - 3, r * 0.3, 5, rgba(hex(log, 30), 0.8));
      if (end) {
        ellipse(g, x, y0, r, r * 0.38, hex(bark, 6));
        ellipse(g, x, y0 + 1, r - 6, r * 0.38 - 4, cut);
        line(g, rgba(hex(cut, -40), 0.8), 2.5, () => g.ellipse(x, y0 + 1, r * 0.45, r * 0.17, 0, 0, TAU));
        ellipse(g, x - r * 0.3, y0 - 2, r * 0.3, 4, rgba('#ffffff', 0.5));
      }
    };
    // 가로 통나무 (위 밝음 → 아래 그늘)
    const hlog = (g, x0, x1, y, r) => {
      rrect(g, x0, y - r, x1 - x0, 2 * r, r); g.fillStyle = vgrad(g, y - r, y + r, [[0, hex(log, -14)], [0.3, hex(log, 26)], [0.65, log], [1, hex(log, -44)]]); g.fill();
      for (let i = 0; i < 5; i++) { const fx = x0 + 20 + rnd(i + x0, 5) * (x1 - x0 - 80); line(g, rgba(bark, 0.5), 3, () => { g.moveTo(fx, y + (rnd(i, 6) - 0.5) * r); g.lineTo(fx + 40 + rnd(i, 7) * 50, y + (rnd(i, 8) - 0.5) * r); }); }
    };
    // 앞뒤로 비스듬한 통나무 (옆 가로대: 뒤 기둥 → 앞 기둥)
    const slog = (g, x0, y0, x1, y1, r) => {
      g.save(); g.lineCap = 'round';
      g.strokeStyle = hex(log, -40); g.lineWidth = 2 * r; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      g.strokeStyle = log; g.lineWidth = 2 * r - 12; g.beginPath(); g.moveTo(x0 - 2, y0 - 4); g.lineTo(x1 - 2, y1 - 4); g.stroke();
      g.strokeStyle = hex(log, 26); g.lineWidth = r * 0.5; g.beginPath(); g.moveTo(x0 - 4, y0 - r * 0.45); g.lineTo(x1 - 4, y1 - r * 0.45); g.stroke();
      g.restore();
    };
    // 뒤: 기둥 2 · 세로 통나무 2 · 위아래 가로대 (뒤 바닥 y 800 · 앞 바닥 940)
    outlined(g, OL, (g) => {
      for (const x of [446, 578]) vlog(g, x, 240, 606, 30, false, x);
      hlog(g, 252, 772, 604, 26);
      hlog(g, 252, 772, 226, 34);
      vlog(g, 236, 156, 800, 42, true, 1); vlog(g, 788, 156, 800, 42, true, 2);
    });
    // 옆 아래 가로대
    outlined(g, OL, (g) => both(g, (g) => slog(g, 238, 684, 204, 806, 24)));
    // 방석 (앞면 · 윗면) · 앞 가로대
    outlined(g, OL, (g) => {
      hlog(g, 200, 824, 792, 32);
      rrect(g, 226, 668, 572, 84, 30); g.fillStyle = vgrad(g, 668, 752, [[0, cushS], [1, hex(cushS, -18)]]); g.fill();
      rrect(g, 230, 640, 564, 82, 30); g.fillStyle = vgrad(g, 640, 722, [[0, cush], [1, hex(cush, -12)]]); g.fill();
      rpoly(g, [[268, 540], [756, 540], [796, 668], [228, 668]], 36); g.fillStyle = vgrad(g, 540, 668, [[0, hex(cush, -6)], [0.5, hex(cush, 6)], [1, cush]]); g.fill();
      line(g, rgba(hex(cushS, -24), 0.8), 3, () => { g.moveTo(252, 680); g.quadraticCurveTo(512, 692, 772, 680); });
      ellipse(g, 440, 580, 150, 22, rgba('#ffffff', 0.4));
    });
    // 팔걸이 가로대 (뒤 기둥 → 앞 기둥) · 앞 기둥
    outlined(g, OL, (g) => {
      both(g, (g) => slog(g, 238, 430, 204, 528, 30));
      vlog(g, 204, 500, 940, 46, true, 3); vlog(g, 820, 500, 940, 46, true, 4);
    });
  },

  // ⑫ 철제 원목 벤치: 노란 원목 가로 널 · 검은 주물 팔걸이 (앞 소용돌이) · 다리
  iron_wood_bench: (g, S_, item) => {
    const [wood, shade, iron] = item.colors, OL = mix(OUTLINE(shade), '#1a120c', 0.4);
    const ironStroke = (g, w, path) => {
      g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
      g.strokeStyle = iron; g.lineWidth = w; g.beginPath(); path(); g.stroke();
      g.strokeStyle = rgba('#ffffff', 0.22); g.lineWidth = w * 0.25; g.translate(-w * 0.18, -w * 0.12); g.beginPath(); path(); g.stroke();
      g.restore();
    };
    const plank = (g, x0, x1, y, h, shear = 0) => {
      rpoly(g, [[x0 + shear, y], [x1 - shear, y], [x1, y + h], [x0, y + h]], 10);
      g.fillStyle = vgrad(g, y, y + h, [[0, hex(wood, 14)], [0.6, wood], [1, shade]]); g.fill();
      for (let i = 0; i < 3; i++) { const fx = x0 + 60 + rnd(i + y, 1) * (x1 - x0 - 260); line(g, rgba(hex(shade, -20), 0.45), 2.5, () => { g.moveTo(fx, y + h * (0.3 + i * 0.2)); g.lineTo(fx + 120 + rnd(i, y) * 100, y + h * (0.35 + i * 0.2)); }); }
    };
    // 뒤 기둥 · 등받이 널 4 장 (양끝 볼트)
    outlined(g, OL, (g) => {
      both(g, (g) => ironStroke(g, 28, () => { g.moveTo(140, 362); g.quadraticCurveTo(122, 600, 128, 858); }));
      both(g, (g) => { g.save(); g.fillStyle = iron; g.beginPath(); g.ellipse(128, 862, 24, 10, 0, 0, TAU); g.fill(); g.restore(); });
      for (let i = 0; i < 4; i++) {
        const y = 378 + i * 56; plank(g, 142 - i * 2, 882 + i * 2, y, 44, 4);
        for (const x of [162 - i * 2, 862 + i * 2]) { ellipse(g, x, y + 22, 7, 7, iron); ellipse(g, x - 2, y + 20, 2.5, 2.5, rgba('#ffffff', 0.5)); }
      }
    });
    // 앉는 널 4 장 (위에서 보이는 윗면 + 맨 앞 두께) · 받침
    outlined(g, OL, (g) => {
      both(g, (g) => ironStroke(g, 22, () => { g.moveTo(136, 650); g.lineTo(116, 770); }));
      rrect(g, 112, 752, 800, 30, 10); g.fillStyle = vgrad(g, 752, 782, [[0, shade], [1, hex(shade, -30)]]); g.fill();
      // 널 사이 틈 (짙은 바닥) · 등받이 그늘
      rpoly(g, [[152, 640], [S - 152, 640], [S - 112, 760], [112, 760]], 8); g.fillStyle = hex(shade, -70); g.fill();
      for (let i = 0; i < 4; i++) {
        const v0 = i / 4, v1 = (i + 0.84) / 4, y0 = 640 + v0 * 120, y1 = 640 + v1 * 120;
        const xa = 152 - v0 * 40, xb = 152 - v1 * 40;
        rpoly(g, [[xa, y0], [S - xa, y0], [S - xb, y1], [xb, y1]], 8);
        g.fillStyle = vgrad(g, y0, y1, [[0, i ? hex(wood, 20) : hex(shade, -6)], [1, hex(wood, 2)]]); g.fill();
        line(g, rgba('#ffffff', 0.35), 3, () => { g.moveTo(xa + 40, y0 + 5); g.lineTo(S - xa - 300, y0 + 5); });
      }
    });
    // 앞다리 · 팔걸이 (뒤 기둥에서 앞으로 · 끝은 아래로 말린 소용돌이) · 발
    outlined(g, OL, (g) => both(g, (g) => {
      ironStroke(g, 28, () => { g.moveTo(108, 712); g.bezierCurveTo(116, 790, 98, 860, 104, 918); });
      g.save(); g.fillStyle = iron; g.beginPath(); g.ellipse(98, 924, 32, 13, 0, 0, TAU); g.fill(); g.restore();
      ironStroke(g, 26, () => {
        g.moveTo(138, 540); g.bezierCurveTo(120, 566, 70, 584, 66, 630);
        g.bezierCurveTo(62, 684, 124, 700, 132, 662); g.bezierCurveTo(138, 634, 102, 626, 98, 650);
      });
      ironStroke(g, 22, () => { g.moveTo(108, 716); g.quadraticCurveTo(94, 690, 98, 676); });
    }));
  },

  // ⑭ 화이트 버튼 벤치: 사각 쿠션 · 단추 6 개 오목 자국 · 네 다리 · 옆 손잡이
  white_button_bench: (g, S_, item) => {
    const [white, shade, btn] = item.colors, OL = mix(OUTLINE(shade), '#3a3430', 0.2);
    // 뒤 다리
    outlined(g, OL, (g) => both(g, (g) => { rrect(g, 258, 690, 40, 196, 12); g.fillStyle = hgrad(g, 258, 298, [[0, shade], [1, hex(shade, -26)]]); g.fill(); }));
    // 틀 · 옆 손잡이 · 앞 다리 (아래로 살짝 가늘어짐)
    outlined(g, OL, (g) => {
      rrect(g, 192, 640, 640, 82, 18); g.fillStyle = vgrad(g, 640, 722, [[0, white], [1, hex(shade, -8)]]); g.fill();
      both(g, (g) => {
        rrect(g, 160, 640, 40, 52, 14); g.fillStyle = hgrad(g, 160, 200, [[0, hex(btn, 10)], [1, hex(btn, -30)]]); g.fill();
        ellipse(g, 168, 652, 6, 12, rgba('#ffffff', 0.5));
        poly(g, [[194, 700], [262, 700], [252, 936], [206, 936]]); g.fillStyle = hgrad(g, 194, 262, [[0, hex(shade, 4)], [0.3, white], [1, hex(shade, -12)]]); g.fill();
      });
    });
    // 쿠션: 앞면 · 윗면 (단추 6 개 오목 자국 · 단추 사이 주름)
    outlined(g, OL, (g) => {
      rrect(g, 150, 540, 724, 112, 44); g.fillStyle = vgrad(g, 540, 652, [[0, white], [0.6, hex(shade, 8)], [1, hex(shade, -10)]]); g.fill();
      const P = quad(214, 810, 152, 872, 410, 588);
      rpoly(g, [P(0, 0), P(1, 0), P(1, 1), P(0, 1)], 46); g.fillStyle = vgrad(g, 410, 600, [[0, hex(shade, 6)], [0.35, white], [1, hex(white, 4)]]); g.fill();
      const pts = []; for (const v of [0.32, 0.72]) for (const u of [0.2, 0.5, 0.8]) pts.push(P(u, v));
      // 단추끼리 잇는 옅은 주름 (다이아몬드)
      g.strokeStyle = rgba(hex(shade, -16), 0.55); g.lineWidth = 3; g.lineCap = 'round';
      for (const [a, b] of [[0, 4], [1, 3], [1, 5], [2, 4], [0, 1], [1, 2], [3, 4], [4, 5]]) {
        g.beginPath(); g.moveTo(...pts[a]); g.lineTo(...pts[b]); g.stroke();
      }
      // 단추 사이 볼록한 부분 (밝은 반짝임)
      for (const v of [0.12, 0.52, 0.92]) for (const u of [0.35, 0.65]) { const [x, y] = P(u, v); ellipse(g, x, y, 60, 14, rgba('#ffffff', 0.55)); }
      for (const v of [0.52]) for (const u of [0.06, 0.94]) { const [x, y] = P(u, v); ellipse(g, x, y, 30, 12, rgba('#ffffff', 0.45)); }
      for (const [x, y] of pts) {
        const gr = g.createRadialGradient(x, y, 2, x, y, 54); gr.addColorStop(0, rgba(hex(shade, -60), 0.85)); gr.addColorStop(0.45, rgba(hex(shade, -20), 0.55)); gr.addColorStop(1, rgba(shade, 0));
        g.save(); g.translate(x, y); g.scale(1, 0.5); g.translate(-x, -y); g.fillStyle = gr; g.beginPath(); g.arc(x, y, 54, 0, TAU); g.fill(); g.restore();
        ellipse(g, x, y + 2, 15, 8, hex(btn, -24)); ellipse(g, x, y, 13, 7, btn); ellipse(g, x - 4, y - 2, 5, 2.5, rgba('#ffffff', 0.7));
      }
      ellipse(g, 330, 444, 110, 16, rgba('#ffffff', 0.6));
      line(g, rgba(hex(shade, -20), 0.6), 3, () => { g.moveTo(190, 596); g.quadraticCurveTo(512, 606, 834, 596); });
    });
  },
};
