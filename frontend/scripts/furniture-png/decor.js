// 논현 가구 그림 [창문 · 러그]: 세이지 · 레드 깅엄 커튼 원목 창문 · 레이스 카페 커튼 원목 창문 · 화이트 프레임 창문 · 크림 커튼 원목 창문 · 크림 크로셰 원형 러그 · 화이트 레이스 러그 · 낙엽 무늬 러그 · 크림 무지 러그 · 스마일 그린 · 베이지 도일리 · 올리브 짜임 원형 러그
//  이 그림은 상점 카드 썸네일이면서 방 안 모형(furnitureModels/decor.js)에 그대로 붙이는 판 그림 — 그래서 음영 · 테두리선 없이 납작하게
//  창문: 정면 (1024px = 2 m · 창턱 아래 끝 y 912 = 바닥에서 1 m · 크림 커튼 창문만 커튼이 길어 1024px = 3 m · 창턱 y 700) · 러그: 위에서 본 모습 (가장 긴 쪽 880px = 러그 크기 — 원형 3 m · 레이스 3 × 2 m · 낙엽 · 크림 무지 4 × 3 m · 스마일 · 도일리 원형 2 m · 올리브 짜임 원형 1 m)
//  색은 참고 사진에서 뽑은 값 그대로 (그림자 · 햇빛은 넣지 않음)
import { TAU, rnd, mix } from './kit.js';

// 원목 창문: 창틀 · 유리 cols × rows 칸 · 위 커튼 봉 · 왼쪽 깅엄 커튼 (tied: 가운데쯤 끈으로 묶음 · 아니면 곧게 늘어뜨림) · 아래 좁은 창턱
//  창문마다 색 C · 유리 칸 · 커튼 모양만 다르고 크기 · 자리는 같음 (방 안 모형 WINDOW 와 맞음)
// 원목 창틀 (깅엄 · 크림 커튼 창문이 같이 씀): 창틀 L..R × T..B · 유리 cols × rows 칸 (반사 띠 두 줄 · 안쪽 턱 음영) · 바깥 테 · 위 몰딩 · 아래 창턱 (B ~ B + 60k)
//  k = 그림 배율 (1 = 1024px 가 2 m · 그림이 3 m 면 2/3 — 창틀 살 · 창턱이 실제 크기 그대로)
const woodFrame = (g, C, { L, R, T, B, cols, rows, k = 1 }) => {
  const bar = 34 * k, mull = 16 * k;
  // 창틀 바깥 · 안쪽 유리 칸
  g.fillStyle = C.frame; g.fillRect(L, T, R - L, B - T);
  const iw = (R - L - bar * 2 - mull * (cols - 1)) / cols, ih = (B - T - bar * 2 - mull * (rows - 1)) / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = L + bar + i * (iw + mull), y = T + bar + j * (ih + mull);
    g.fillStyle = C.glass; g.fillRect(x, y, iw, ih);
    // 유리 반사: 비스듬한 밝은 띠 두 줄
    g.save(); g.beginPath(); g.rect(x, y, iw, ih); g.clip();
    g.fillStyle = C.shine;
    for (const [f, w] of [[0.18, 26 * k], [0.42, 12 * k]]) { g.beginPath(); g.moveTo(x + iw * f, y + ih); g.lineTo(x + iw * f + w, y + ih); g.lineTo(x + iw * f + w + ih * 0.7, y); g.lineTo(x + iw * f + ih * 0.7, y); g.closePath(); g.fill(); }
    g.restore();
    // 창틀 안쪽 턱: 위 · 왼쪽 음영 (깊이)
    g.fillStyle = C.fshade; g.fillRect(x, y, iw, 6 * k); g.fillRect(x, y, 6 * k, ih);
  }
  // 창틀 바깥 테 (음영 선) · 위 몰딩
  g.strokeStyle = C.fshade; g.lineWidth = 4 * k; g.strokeRect(L + 2 * k, T + 2 * k, R - L - 4 * k, B - T - 4 * k);
  g.fillStyle = C.fshade; g.fillRect(L - 14 * k, T - 10 * k, R - L + 28 * k, 10 * k);
  // 창턱: 윗면 · 앞 턱
  g.fillStyle = C.frame; g.fillRect(L - 46 * k, B, R - L + 92 * k, 30 * k);
  g.fillStyle = C.fshade; g.fillRect(L - 46 * k, B + 30 * k, R - L + 92 * k, 30 * k); g.fillRect(L - 46 * k, B, R - L + 92 * k, 4 * k);
};

const ginghamWindow = (C, { cols, rows, tied }) => (g, S) => {
  const L = 230, R = 822, T = 112, B = 852;
  g.clearRect(0, 0, S, S);
  woodFrame(g, C, { L, R, T, B, cols, rows });
  // 커튼 봉 (양끝 둥근 마개)
  g.fillStyle = C.fshade; g.fillRect(L - 70, 72, R - L + 140, 14);
  g.fillStyle = C.frame; g.fillRect(L - 70, 74, R - L + 140, 5);
  for (const x of [L - 74, R + 74]) { g.fillStyle = C.fshade; g.beginPath(); g.arc(x, 79, 15, 0, TAU); g.fill(); g.fillStyle = C.frame; g.beginPath(); g.arc(x - 3, 75, 6, 0, TAU); g.fill(); }
  // 깅엄 커튼 (왼쪽): 묶으면 봉에서 내려와 가운데쯤 끈으로 모이고 아래로 퍼짐 · 아니면 봉에서 곧게 늘어뜨려 아래가 조금 퍼짐
  const tieY = 480;
  g.save();
  g.beginPath();
  if (tied) {
    g.moveTo(L - 66, 84); g.lineTo(L + 168, 84);
    g.bezierCurveTo(L + 150, 260, L + 70, 400, L + 46, tieY);
    g.bezierCurveTo(L + 70, 600, L + 140, 720, L + 128, 830);
    for (let k = 0; k <= 6; k++) g.quadraticCurveTo(L + 128 - (k + 0.5) * 34, 846 + (k % 2 ? -10 : 10), L + 128 - (k + 1) * 34, 830);
    g.bezierCurveTo(L - 92, 700, L - 60, 580, L - 34, tieY);
    g.bezierCurveTo(L - 60, 360, L - 70, 220, L - 66, 84);
  } else {
    g.moveTo(L - 66, 84); g.lineTo(L + 130, 84);
    g.bezierCurveTo(L + 124, 300, L + 132, 600, L + 140, 830);
    for (let k = 0; k <= 6; k++) g.quadraticCurveTo(L + 140 - (k + 0.5) * 31.4, 846 + (k % 2 ? -10 : 10), L + 140 - (k + 1) * 31.4, 830);
    g.bezierCurveTo(L - 84, 600, L - 72, 300, L - 66, 84);
  }
  g.closePath(); g.clip();
  // 깅엄: 짙은 칸(가로 · 세로 줄이 만남) · 중간 칸 · 밝은 칸
  const cell = 24;
  for (let i = 0; i * cell < S; i++) for (let j = 0; j * cell < S; j++) {
    g.fillStyle = i % 2 === 0 && j % 2 === 0 ? C.cshade : i % 2 === 0 || j % 2 === 0 ? C.curtain : C.check;
    g.fillRect(i * cell, j * cell, cell, cell);
  }
  // 주름: 세로로 옅은 그늘 줄 (묶으면 묶인 곳으로 모임 · 아니면 곧게)
  g.globalAlpha = 0.28; g.strokeStyle = C.cshade; g.lineWidth = 10;
  if (tied) for (const [top, bot] of [[L - 30, L - 60], [L + 30, L + 10], [L + 90, L + 70], [L + 140, L + 110]]) {
    g.beginPath(); g.moveTo(top, 84); g.quadraticCurveTo((top + L + 6) / 2, tieY - 40, L + 6, tieY); g.quadraticCurveTo((bot + L + 6) / 2, tieY + 60, bot, 840); g.stroke();
  } else for (const x of [L - 36, L + 4, L + 44, L + 88]) {
    g.beginPath(); g.moveTo(x, 84); g.quadraticCurveTo(x, 450, x + (x - L - 30) * 0.12, 840); g.stroke();
  }
  g.globalAlpha = 1;
  g.restore();
  if (!tied) return;
  // 묶은 끈 · 리본
  g.fillStyle = C.cshade;
  g.beginPath(); g.ellipse(L + 6, tieY, 48, 14, 0.05, 0, TAU); g.fill();
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(L + 6 + s * 30, tieY - 6, 24, 12, s * 0.5, 0, TAU); g.fill(); }
  g.fillStyle = C.curtain; g.beginPath(); g.arc(L + 6, tieY, 10, 0, TAU); g.fill();
  g.strokeStyle = C.cshade; g.lineWidth = 8; g.lineCap = 'round';
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(L + 6, tieY + 6); g.quadraticCurveTo(L + 6 + s * 14, tieY + 40, L + 6 + s * 22, tieY + 70); g.stroke(); }
};
// 세이지: 연한 원목 · 유리 6칸 · 세이지 깅엄 묶은 커튼 / 레드: 짙은 원목 · 유리 4칸 · 빨강 깅엄 늘어뜨린 커튼
const sageGinghamWindow = ginghamWindow({ frame: '#E6D2B0', fshade: '#C9B08A', glass: '#DCE8EC', shine: '#F2F6F8', curtain: '#B8C0AE', check: '#E8ECE2', cshade: '#98A08E' }, { cols: 2, rows: 3, tied: true });
const redGinghamWindow = ginghamWindow({ frame: '#8A5A3A', fshade: '#6A4428', glass: '#A8D0E8', shine: '#E2F0F8', curtain: '#C85A50', check: '#F2D8D0', cshade: '#A8443C' }, { cols: 2, rows: 2, tied: false });

// 크림 커튼 원목 창문: 이 그림만 1024px = 3 m (바닥 0.05 m ~ 3.05 m · 커튼이 바닥 가까이까지 · 창턱 아래 끝 y 700 = 바닥에서 1 m — 방 안 모형 WINDOW_ART)
//  세로로 길고 좁은 원목 창틀 (0.5 × 1.29 m · 유리 위아래 3칸 · 깅엄 창문과 같은 창틀) · 창틀보다 넓은 구리빛 커튼 봉 (1.7 m · 둥근 링 여러 개 · 양끝 둥근 마개)
//  · 양옆으로 길게 늘어진 크림 커튼 두 장 (세로 주름 · 아래 끝은 주름 따라 물결 · 창틀 가장자리를 조금 덮음) — 유리 너머는 밝은 하늘빛 한 색
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function creamCurtainRailWindow(g, S) {
  const C = { frame: '#966A40', fshade: '#7A5230', glass: '#A8C8D8', shine: '#E2F0F4', rail: '#8A5A3A', hi: '#B8784A', curtain: '#F2EADA', fold: '#D8CCB4', light: '#FBF6EC' };
  const k = 2 / 3, L = 427, R = 597, T = 222, B = 660, ry = 150, rL = 222, rR = 802, hem = 1000;
  g.clearRect(0, 0, S, S);
  woodFrame(g, C, { L, R, T, B, cols: 1, rows: 3, k });
  // 커튼 봉 받침 (벽에 붙는 짧은 막대 둘)
  g.fillStyle = C.rail;
  for (const x of [rL + 46, rR - 46]) g.fillRect(x - 5, ry - 16, 10, 16);
  // 커튼 한 장: 위는 링 사이로 살짝 처짐 · 아래로 조금 퍼짐 · 세로 주름 (그늘 · 밝은 줄 번갈아) · 아래 끝은 주름 따라 물결
  const panel = (t0, t1, b0, b1, folds) => {
    const top = ry + 14, xAt = (f, y) => { const u = (y - top) / (hem - top); return (t0 + (t1 - t0) * f) * (1 - u) + (b0 + (b1 - b0) * f) * u; };
    g.save(); g.beginPath(); g.moveTo(t0, top);
    for (let i = 0; i < folds; i++) g.quadraticCurveTo(xAt((i + 0.5) / folds, top), top + 7, xAt((i + 1) / folds, top), top);
    g.bezierCurveTo(t1 + 2, top + 300, b1 - 4, hem - 260, b1, hem);
    for (let i = folds; i > 0; i--) g.quadraticCurveTo(xAt((i - 0.5) / folds, hem), hem + (i % 2 ? 14 : 4), xAt((i - 1) / folds, hem), hem);
    g.bezierCurveTo(b0 + 4, hem - 260, t0 - 2, top + 300, t0, top);
    g.closePath(); g.fillStyle = C.curtain; g.fill(); g.clip();
    // 주름: 천 폭을 따라 cos 로 그늘 → 바탕 → 밝은 줄이 부드럽게 바뀜 (가는 세로선을 촘촘히 · 선은 위에서 아래로 조금 퍼지는 xAt 를 따라)
    const [cr, cg, cb] = hexRgb(C.curtain), [fr, fg, fb] = hexRgb(C.fold), [lr, lg, lb] = hexRgb(C.light), cols = Math.ceil((b1 - b0) * 1.5);
    g.lineWidth = 2.4;
    for (let c = 0; c <= cols; c++) {
      const f = c / cols, v = Math.cos(f * folds * TAU + 0.6), t = Math.abs(v) ** 1.4;
      const [tr, tg, tb] = v < 0 ? [fr, fg, fb] : [lr, lg, lb];
      g.strokeStyle = `rgb(${Math.round(cr + (tr - cr) * t)},${Math.round(cg + (tg - cg) * t)},${Math.round(cb + (tb - cb) * t)})`;
      g.beginPath(); g.moveTo(xAt(f, top - 8), top - 8); g.lineTo(xAt(f, hem + 20), hem + 20); g.stroke();
    }
    g.globalAlpha = 0.6; g.fillStyle = C.fold; g.fillRect(0, top, S, 5); // 링에 걸린 윗단 그늘
    g.globalAlpha = 1; g.restore();
  };
  panel(rL + 18, L + 8, rL + 4, L + 14, 5);
  panel(R - 8, rR - 18, R - 14, rR - 4, 5);
  // 커튼 봉 (밝은 윗줄) · 양끝 둥근 마개
  g.fillStyle = C.rail; g.fillRect(rL, ry - 7, rR - rL, 14);
  g.fillStyle = C.hi; g.fillRect(rL, ry - 5, rR - rL, 4);
  for (const x of [rL - 4, rR + 4]) { g.fillStyle = C.rail; g.beginPath(); g.arc(x, ry, 14, 0, TAU); g.fill(); g.fillStyle = C.hi; g.beginPath(); g.arc(x - 4, ry - 4, 5, 0, TAU); g.fill(); }
  // 링: 봉에 고르게 (링 아래가 커튼 윗단) · 위 왼쪽 밝게
  const n = 15;
  for (let i = 0; i < n; i++) {
    const x = rL + 30 + i * (rR - rL - 60) / (n - 1), y = ry + 4;
    g.lineWidth = 4; g.strokeStyle = C.rail; g.beginPath(); g.arc(x, y, 10, 0, TAU); g.stroke();
    g.strokeStyle = C.hi; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 10, Math.PI * 1.05, Math.PI * 1.6); g.stroke();
  }
}

// 레이스 카페 커튼 원목 창문: 세로로 긴 원목 창틀 (0.83 × 1.5 m) · 유리 2 × 3 칸 너머 밝은 빛 · 창틀 안 봉에 흰 반투명 커튼 두 장 (위에서 아래까지)
//  · 아래쪽에 레이스 단이 달린 짧은 카페 커튼 · 좁은 원목 창턱 (창턱 아래 끝 y 912 = 바닥에서 1 m)
//  커튼은 창틀 안쪽에만 걸려 유리 위에 반투명으로 겹침 (창살 · 빛이 비쳐 보임) — 창틀 밖은 투명 배경
function laceCafeWindow(g, S) {
  const C = { frame: '#B8784A', fshade: '#96603A', light: '#FFFDF6', curtain: '#FBF8F2', fold: '#E6E0D4', lace: '#F2ECE0', hole: '#DCD4C4' };
  const L = 300, R = 724, T = 80, B = 852, bar = 30, mull = 12, cols = 2, rows = 3;
  const oL = L + bar, oR = R - bar, oT = T + bar, oB = B - bar, mid = (oL + oR) / 2;
  g.clearRect(0, 0, S, S);
  // 창틀 · 유리 칸 (너머는 밝은 빛 한 색)
  g.fillStyle = C.frame; g.fillRect(L, T, R - L, B - T);
  const iw = (oR - oL - mull * (cols - 1)) / cols, ih = (oB - oT - mull * (rows - 1)) / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = oL + i * (iw + mull), y = oT + j * (ih + mull);
    g.fillStyle = C.light; g.fillRect(x, y, iw, ih);
    g.fillStyle = C.fshade; g.fillRect(x, y, iw, 5); g.fillRect(x, y, 5, ih); // 창살 안쪽 턱
  }
  g.strokeStyle = C.fshade; g.lineWidth = 4; g.strokeRect(L + 2, T + 2, R - L - 4, B - T - 4);
  g.fillStyle = C.fshade; g.fillRect(L - 12, T - 10, R - L + 24, 10); // 위 몰딩
  // 창턱: 윗면 · 앞 턱
  g.fillStyle = C.frame; g.fillRect(L - 30, B, R - L + 60, 30);
  g.fillStyle = C.fshade; g.fillRect(L - 30, B + 30, R - L + 60, 30); g.fillRect(L - 30, B, R - L + 60, 4);
  // 반투명 천 한 장: 위는 봉에 주름 잡혀 촘촘 · 아래로 곧게 · 옅은 주름 그늘 (alpha 그대로 유리 위에 겹침)
  const sheer = (x0, x1, y0, y1, alpha, nFold) => {
    g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
    g.globalAlpha = alpha; g.fillStyle = C.curtain; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.globalAlpha = 0.55; g.strokeStyle = C.fold; g.lineCap = 'round';
    for (let k = 0; k < nFold; k++) {
      const fx = x0 + (k + 0.5) * (x1 - x0) / nFold;
      g.lineWidth = k % 2 ? 4 : 7; g.beginPath(); g.moveTo(fx, y0); g.quadraticCurveTo(fx + (k % 2 ? 3 : -3), (y0 + y1) / 2, fx + (k % 2 ? -2 : 2), y1); g.stroke();
    }
    g.restore(); g.globalAlpha = 1;
  };
  // 긴 커튼 두 장 (가운데 조금 벌어짐) · 봉
  const rodY = oT + 6;
  sheer(oL, mid - 4, rodY, oB, 0.72, 6); sheer(mid + 4, oR, rodY, oB, 0.72, 6);
  g.fillStyle = C.fshade; g.fillRect(oL - 4, rodY - 6, oR - oL + 8, 8);
  for (let x = oL + 8; x < oR - 4; x += 22) { g.fillStyle = C.fold; g.beginPath(); g.arc(x, rodY + 4, 4, 0, TAU); g.fill(); } // 커튼 고리
  // 카페 커튼: 아래쪽 가로 한 장 (조금 더 진한 반투명) · 가는 봉 · 맨 아래 레이스 단 (물결 끝 · 작은 구멍 무늬)
  const cTop = oT + (oB - oT) * 0.56, laceTop = oB - 58;
  sheer(oL, oR, cTop, laceTop, 0.86, 10);
  g.fillStyle = C.fshade; g.fillRect(oL - 4, cTop - 5, oR - oL + 8, 6);
  const n = 9, sw = (oR - oL) / n;
  g.save(); g.beginPath(); g.moveTo(oL, laceTop);
  g.lineTo(oR, laceTop); g.lineTo(oR, oB - 12);
  for (let k = n - 1; k >= 0; k--) g.quadraticCurveTo(oL + (k + 0.5) * sw, oB + 8, oL + k * sw, oB - 12);
  g.closePath(); g.globalAlpha = 0.95; g.fillStyle = C.lace; g.fill(); g.clip(); g.globalAlpha = 1;
  // 레이스 구멍: 꽃잎 모양 작은 구멍 줄 · 아래 물결 따라 작은 점
  g.fillStyle = C.hole;
  for (let k = 0; k < n; k++) {
    const cx = oL + (k + 0.5) * sw, cy = laceTop + 22;
    for (let a = 0; a < 6; a++) { g.beginPath(); g.ellipse(cx + Math.cos(a * TAU / 6) * 8, cy + Math.sin(a * TAU / 6) * 8, 4, 2.4, a * TAU / 6, 0, TAU); g.fill(); }
    g.beginPath(); g.arc(cx, cy, 3, 0, TAU); g.fill();
    for (const dx of [-0.3, 0, 0.3]) { g.beginPath(); g.arc(cx + dx * sw, oB - 4 + (dx ? -4 : 0), 2.6, 0, TAU); g.fill(); }
  }
  g.fillRect(oL, laceTop + 4, oR - oL, 2); // 레이스 윗단 실선
  g.restore();
}
// 화이트 프레임 창문: 벽에 깊게 들어간 작은 창 (0.66 × 1.08 m) — 흰 바깥 틀 · 안쪽 깊이(위 · 왼쪽 음영 · 아래 · 오른쪽 밝게) · 흰 창살로 유리 위아래 2칸 · 커튼 없음 · 흰 창턱
function whiteFrameWindow(g, S) {
  const C = { frame: '#F6F4EE', shade: '#D8D6CE', glass: '#E6EEF0', shine: '#F6FAFA' };
  const L = 344, R = 680, T = 300, B = 852, rim = 26, depth = 30;
  g.clearRect(0, 0, S, S);
  // 바깥 틀 (벽에 붙은 흰 테)
  g.fillStyle = C.frame; g.fillRect(L, T, R - L, B - T);
  g.strokeStyle = C.shade; g.lineWidth = 3; g.strokeRect(L + 1.5, T + 1.5, R - L - 3, B - T - 3);
  // 안쪽 깊이: 바깥 구멍 (aL..aR) → 안쪽 창 (bL..bR) 사이 네 면
  const aL = L + rim, aR = R - rim, aT = T + rim, aB = B - rim, bL = aL + depth, bR = aR - depth, bT = aT + depth, bB = aB - depth * 0.6;
  const face = (pts, color) => { g.fillStyle = color; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
  face([[aL, aT], [aR, aT], [bR, bT], [bL, bT]], C.shade); // 위 (그늘)
  face([[aL, aT], [bL, bT], [bL, bB], [aL, aB]], '#E2E0D9'); // 왼쪽
  face([[aR, aT], [aR, aB], [bR, bB], [bR, bT]], '#EAE8E1'); // 오른쪽
  face([[aL, aB], [bL, bB], [bR, bB], [aR, aB]], C.frame); // 아래 (창턱 안쪽 면)
  g.strokeStyle = C.shade; g.lineWidth = 2; g.strokeRect(aL, aT, aR - aL, aB - aT);
  // 창 (흰 창살 · 유리 위아래 2칸 · 반사 띠)
  const sash = 16, gm = (bT + bB) / 2;
  g.fillStyle = C.frame; g.fillRect(bL, bT, bR - bL, bB - bT);
  for (const [y0, y1] of [[bT + sash, gm - sash / 2], [gm + sash / 2, bB - sash]]) {
    const x = bL + sash, w = bR - bL - sash * 2, h = y1 - y0;
    g.fillStyle = C.glass; g.fillRect(x, y0, w, h);
    g.save(); g.beginPath(); g.rect(x, y0, w, h); g.clip(); g.fillStyle = C.shine;
    for (const [k, bw] of [[0.2, 22], [0.48, 10]]) { g.beginPath(); g.moveTo(x + w * k, y0 + h); g.lineTo(x + w * k + bw, y0 + h); g.lineTo(x + w * k + bw + h * 0.6, y0); g.lineTo(x + w * k + h * 0.6, y0); g.closePath(); g.fill(); }
    g.restore();
    g.fillStyle = C.shade; g.fillRect(x, y0, w, 4); g.fillRect(x, y0, 4, h); // 창살 안쪽 턱
  }
  g.strokeStyle = C.shade; g.lineWidth = 2; g.strokeRect(bL, bT, bR - bL, bB - bT);
  // 창턱: 윗면 · 앞 턱
  g.fillStyle = C.frame; g.fillRect(L - 22, B, R - L + 44, 30);
  g.fillStyle = C.shade; g.fillRect(L - 22, B + 30, R - L + 44, 30); g.fillRect(L - 22, B, R - L + 44, 3);
  g.fillStyle = C.frame; g.fillRect(L - 22, B + 33, R - L + 44, 22);
}

// 둥근 물결 테두리 경로 (가운데 cx, cy · 반지름 r · 물결 n 개 · 깊이 amp px)
function wavyCircle(g, cx, cy, r, n, amp) {
  g.beginPath();
  for (let i = 0; i <= 360; i++) {
    const a = i / 360 * TAU, rr = r + amp * Math.cos(n * a);
    i ? g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr) : g.moveTo(cx + rr, cy);
  }
  g.closePath();
}

// 크림 크로셰 원형 러그 (지름 880px = 3 m): 물결 가장자리 · 둥글게 짠 코 무늬 · 바깥 둘레 갈색 점 한 줄
function creamCrochetRug(g, S) {
  const C = { base: '#F2ECE0', knit: '#E2DACA', dot: '#B89A78' }, cx = S / 2, cy = S / 2, R = 426;
  g.clearRect(0, 0, S, S);
  g.fillStyle = C.base; wavyCircle(g, cx, cy, R, 30, 14); g.fill();
  // 가장자리 안쪽 물결 선 (짠 테두리)
  g.strokeStyle = C.knit; g.lineWidth = 5; wavyCircle(g, cx, cy, R - 26, 30, 9); g.stroke();
  // 둥글게 짠 코: 고리마다 작은 V 자 코를 둘레 따라 (안쪽일수록 촘촘한 수)
  g.lineWidth = 3.5; g.lineCap = 'round';
  for (let r = 40, k = 0; r < R - 60; r += 26, k++) {
    if (r > 300 && r < 350) continue; // 점무늬 띠 자리는 비움
    const n = Math.round(TAU * r / 22);
    for (let i = 0; i < n; i++) {
      const a = (i + (k % 2) * 0.5) / n * TAU, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, t = a + Math.PI / 2;
      const ux = Math.cos(t) * 5, uy = Math.sin(t) * 5, ox = Math.cos(a) * 8, oy = Math.sin(a) * 8;
      g.beginPath(); g.moveTo(x - ux + ox, y - uy + oy); g.lineTo(x - ox * 0.6, y - oy * 0.6); g.lineTo(x + ux + ox, y + uy + oy); g.strokeStyle = C.knit; g.stroke();
    }
  }
  // 고리 경계 선 몇 줄 (짠 단이 보이게)
  g.lineWidth = 2.5;
  for (const r of [92, 196, 300, 352]) { g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke(); }
  // 갈색 점무늬: 바깥 둘레를 따라 한 줄
  g.fillStyle = C.dot;
  const n = 34;
  for (let i = 0; i < n; i++) { const a = i / n * TAU; g.beginPath(); g.ellipse(cx + Math.cos(a) * 326, cy + Math.sin(a) * 326, 15, 12, a, 0, TAU); g.fill(); }
  // 가운데 꽃 (짠 무늬 색)
  g.fillStyle = C.knit;
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; g.beginPath(); g.ellipse(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20, 14, 8, a, 0, TAU); g.fill(); }
  g.fillStyle = C.base; g.beginPath(); g.arc(cx, cy, 8, 0, TAU); g.fill();
}

// 화이트 레이스 러그 (880 × 587px = 3 × 2 m): 둥근 물결(스캘럽) 가장자리 · 테두리를 따라 작은 구멍 레이스 · 안쪽 옅은 레이스 테
function whiteLaceRug(g, S) {
  const C = { base: '#FBF8F2', lace: '#E8E2D6' }, W = 840, H = 548, x0 = (S - W) / 2, y0 = (S - H) / 2, sc = 21;
  g.clearRect(0, 0, S, S);
  // 바탕 + 스캘럽: 네 변을 따라 반원 (모서리는 1/4 원 하나 더)
  g.fillStyle = C.base;
  g.fillRect(x0, y0, W, H);
  const along = (len) => Math.round(len / (sc * 2));
  const bumps = [];
  for (let i = 0, n = along(W); i <= n; i++) { const x = x0 + i * W / n; bumps.push([x, y0], [x, y0 + H]); }
  for (let i = 1, n = along(H); i < n; i++) { const y = y0 + i * H / n; bumps.push([x0, y], [x0 + W, y]); }
  for (const [x, y] of bumps) { g.beginPath(); g.arc(x, y, sc, 0, TAU); g.fill(); }
  // 스캘럽 안 작은 구멍 (가장자리 레이스) — 구멍은 비워 바닥이 보이게
  const hole = (x, y, r) => { g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.restore(); g.strokeStyle = C.lace; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r + 2.5, 0, TAU); g.stroke(); };
  for (const [x, y] of bumps) hole(x, y, 5);
  // 테두리 띠: 안쪽 두 줄 사이에 작은 구멍 한 줄 · 꽃잎 모양 고리
  const band = (inset) => { g.strokeStyle = C.lace; g.lineWidth = 4; g.strokeRect(x0 + inset, y0 + inset, W - inset * 2, H - inset * 2); };
  band(30); band(78);
  const ring = (inset, step, fn) => {
    const xs = x0 + inset, ys = y0 + inset, w = W - inset * 2, h = H - inset * 2;
    for (let i = 0, n = Math.round(w / step); i <= n; i++) { fn(xs + i * w / n, ys); fn(xs + i * w / n, ys + h); }
    for (let i = 1, n = Math.round(h / step); i < n; i++) { fn(xs, ys + i * h / n); fn(xs + w, ys + i * h / n); }
  };
  ring(54, 30, (x, y) => hole(x, y, 6));
  ring(54, 30, (x, y) => { g.fillStyle = C.lace; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; g.beginPath(); g.arc(x + Math.cos(a) * 12, y + Math.sin(a) * 12, 2.6, 0, TAU); g.fill(); } });
  // 안쪽 레이스 테 (물결 선) · 네 모서리 꽃 무늬
  g.strokeStyle = C.lace; g.lineWidth = 3;
  const ix = x0 + 104, iy = y0 + 104, iw = W - 208, ih = H - 208;
  g.beginPath();
  for (let t = 0; t <= 1; t += 0.005) { const x = ix + t * iw; const y = iy + Math.sin(t * iw / 18) * 5; t ? g.lineTo(x, y) : g.moveTo(x, y); }
  for (let t = 0; t <= 1; t += 0.005) { const y = iy + t * ih; g.lineTo(ix + iw + Math.sin(t * ih / 18) * 5, y); }
  for (let t = 0; t <= 1; t += 0.005) { const x = ix + iw - t * iw; g.lineTo(x, iy + ih + Math.sin(t * iw / 18) * 5); }
  for (let t = 0; t <= 1; t += 0.005) { const y = iy + ih - t * ih; g.lineTo(ix + Math.sin(t * ih / 18) * 5, y); }
  g.stroke();
  for (const [x, y] of [[ix, iy], [ix + iw, iy], [ix, iy + ih], [ix + iw, iy + ih], [x0 + W / 2, y0 + H / 2]]) {
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; g.beginPath(); g.ellipse(x + Math.cos(a) * 18, y + Math.sin(a) * 18, 11, 5, a, 0, TAU); g.stroke(); }
    hole(x, y, 6);
  }
}

// 낙엽 무늬 러그 (880 × 660px = 4 × 3 m · 양쪽 짧은 변 술 20px 포함): 크림 바탕 · 가운데 초록 · 연두 · 노랑 · 주황 낙엽과 잎 · 테두리 고사리 덩굴 · 짧은 술
function autumnLeafRug(g, S) {
  const C = { base: '#F6F0E2', shade: '#E6DCC8', leaves: ['#8EA878', '#A8B898', '#E8D07A', '#E8A060'], vein: '#6E8A5E', vine: '#7E9A6A', fringe: '#EDE4D0' };
  const W = 840, H = 630, x0 = (S - W) / 2, y0 = (S - H) / 2;
  g.clearRect(0, 0, S, S);
  // 술: 짧은 변(왼쪽 · 오른쪽)을 따라 짧은 실 가닥
  g.strokeStyle = C.fringe; g.lineWidth = 4; g.lineCap = 'round';
  for (let y = y0 + 10; y <= y0 + H - 10; y += 9) for (const [x, d] of [[x0, -1], [x0 + W, 1]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + d * (16 + rnd(y, d) * 6), y + (rnd(y, 3) - 0.5) * 4); g.stroke(); }
  // 바탕 · 가장자리 음영 테 · 안쪽 테 선
  g.fillStyle = C.base; g.beginPath(); g.roundRect(x0, y0, W, H, 10); g.fill();
  g.strokeStyle = C.shade; g.lineWidth = 10; g.beginPath(); g.roundRect(x0 + 5, y0 + 5, W - 10, H - 10, 8); g.stroke();
  g.lineWidth = 3; g.strokeRect(x0 + 28, y0 + 28, W - 56, H - 56); g.strokeRect(x0 + 80, y0 + 80, W - 160, H - 160);
  // 잎 한 장 (가운데 x, y · 길이 len · 폭 wid · 방향 a): 잎몸 · 가운데 잎맥 · 옆 잎맥
  const leaf = (x, y, len, wid, a, color, veins = 3) => {
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = color; g.beginPath(); g.moveTo(-len / 2, 0); g.quadraticCurveTo(0, -wid, len / 2, 0); g.quadraticCurveTo(0, wid, -len / 2, 0); g.fill();
    g.strokeStyle = C.vein; g.lineWidth = 2; g.globalAlpha = 0.75;
    g.beginPath(); g.moveTo(-len / 2 - 6, 0); g.lineTo(len / 2 - 4, 0); g.stroke();
    for (let i = 1; i <= veins; i++) { const t = -len / 2 + len * i / (veins + 1); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(t, 0); g.lineTo(t + len * 0.12, s * wid * 0.45); g.stroke(); } }
    g.globalAlpha = 1; g.restore();
  };
  // 손바닥 모양 큰 잎 (잎 다섯 장이 한 점에서 펼쳐짐)
  const palm = (x, y, r, a, color) => { for (let i = 0; i < 5; i++) { const t = a + (i - 2) * 0.62; leaf(x + Math.cos(t) * r / 2, y + Math.sin(t) * r / 2, r, r * 0.32, t, color, 2); } };
  // 테두리 고사리 덩굴: 안쪽 테 사이(inset 54) 를 따라 물결 줄기 · 양쪽으로 작은 잎
  const vine = (ax, ay, bx, by) => {
    const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len, n = Math.floor(len / 18);
    g.strokeStyle = C.vine; g.lineWidth = 3; g.beginPath();
    for (let i = 0; i <= n; i++) { const t = i / n * len, w = Math.sin(i * 0.7) * 4; const px = ax + ux * t - uy * w, py = ay + uy * t + ux * w; i ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.stroke();
    g.fillStyle = C.vine;
    for (let i = 1; i < n; i++) {
      const t = i / n * len, px = ax + ux * t, py = ay + uy * t, s = i % 2 ? 1 : -1, a = Math.atan2(uy, ux) + s * 0.9;
      g.beginPath(); g.ellipse(px + Math.cos(a) * 8, py + Math.sin(a) * 8, 9, 3.5, a, 0, TAU); g.fill();
    }
  };
  const I = 54;
  vine(x0 + I, y0 + I, x0 + W - I, y0 + I); vine(x0 + W - I, y0 + I, x0 + W - I, y0 + H - I);
  vine(x0 + W - I, y0 + H - I, x0 + I, y0 + H - I); vine(x0 + I, y0 + H - I, x0 + I, y0 + I);
  // 가운데: 7 × 5 칸에 하나씩 (칸 안에서 조금씩 흔들림 · 이웃과 살짝 겹침) — 손바닥 잎 · 둥근 잎 · 긴 잎을 섞음
  const fx = x0 + 100, fy = y0 + 100, cw = (W - 200) / 7, ch = (H - 200) / 5;
  for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) {
    const k = i * 5 + j, x = fx + (i + 0.5) * cw + (rnd(k, 1) - 0.5) * cw * 0.35, y = fy + (j + 0.5) * ch + (rnd(k, 2) - 0.5) * ch * 0.35, a = rnd(k, 3) * TAU;
    const color = C.leaves[Math.floor(rnd(k, 4) * 4)];
    if (k % 4 === 0) palm(x, y, 62, a, C.leaves[k % 8 ? 0 : 1]);
    else if (k % 3 === 0) leaf(x, y, 88, 24, a, color, 5);
    else leaf(x, y, 66, 36, a, color, 4);
  }
}

// 크림 무지 러그 (880 × 660px = 4 × 3 m): 무늬 없는 크림 · 부드러운 털 질감 (짧은 털 결) · 가장자리 음영 · 모서리 살짝 둥글게
function creamPlainRug(g, S) {
  const C = { base: '#F2EADA', pile: '#E6DCC8', edge: '#D8CCB4' }, W = 880, H = 660, x0 = (S - W) / 2, y0 = (S - H) / 2, R = 36;
  g.clearRect(0, 0, S, S);
  g.save(); g.beginPath(); g.roundRect(x0, y0, W, H, R); g.clip();
  g.fillStyle = C.base; g.fillRect(x0, y0, W, H);
  // 털 결: 짧고 흐린 털 줄을 촘촘히 (방향은 조금씩 흔들림)
  g.lineCap = 'round';
  for (let i = 0; i < 5200; i++) {
    const x = x0 + rnd(i, 1) * W, y = y0 + rnd(i, 2) * H, a = -0.9 + (rnd(i, 3) - 0.5) * 0.8, l = 5 + rnd(i, 4) * 7;
    g.strokeStyle = rnd(i, 5) < 0.7 ? C.pile : '#FFFFFF'; g.globalAlpha = 0.35 + rnd(i, 6) * 0.35; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  g.globalAlpha = 1;
  // 가장자리 음영: 안쪽으로 갈수록 옅어지는 테 여러 겹
  for (let k = 0; k < 8; k++) { g.strokeStyle = C.edge; g.globalAlpha = 0.5 * (1 - k / 8); g.lineWidth = 4; g.beginPath(); g.roundRect(x0 + 2 + k * 3, y0 + 2 + k * 3, W - 4 - k * 6, H - 4 - k * 6, R - k * 2); g.stroke(); }
  g.globalAlpha = 1; g.restore();
}

// 구멍 (바닥이 보이게 비움 · 러그 판은 alphaTest 0.5 라 완전히 투명해야 구멍이 됨) · 둘레에 얇은 테
function laceHole(g, x, y, r, rim, lw = 3) {
  g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.restore();
  g.strokeStyle = rim; g.lineWidth = lw; g.beginPath(); g.arc(x, y, r + lw / 2, 0, TAU); g.stroke();
}

// 스마일 그린 원형 러그 (지름 880px = 2 m): 연한 세이지 바탕 · 짙은 초록 테두리 · 중간 초록 웃는 얼굴 (동그란 눈 둘 · 웃는 입) · 둥글게 감아 짠 결
//  그림 위쪽 = 방 안쪽(-z) — 눈이 위 · 입이 아래
function smileGreenRoundRug(g, S) {
  const C = { base: '#C8CCA8', pattern: '#8EA87A', border: '#4E5E44', weave: '#B8BC98' }, cx = S / 2, cy = S / 2, R = 440, B = 24;
  g.clearRect(0, 0, S, S);
  // 테두리 · 바탕
  g.fillStyle = C.border; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
  g.fillStyle = C.base; g.beginPath(); g.arc(cx, cy, R - B, 0, TAU); g.fill();
  // 감아 짠 결: 고리마다 비스듬한 짧은 코 · 고리마다 기울기 반대 (지금 잘라 둔 영역 안에만)
  const weave = (color) => {
    g.strokeStyle = color; g.lineWidth = 3.2; g.lineCap = 'round';
    for (let r = 14, k = 0; r < R - B; r += 17, k++) {
      const n = Math.round(TAU * r / 19), tilt = k % 2 ? 0.55 : -0.55;
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const a = (i + (k % 2) * 0.5) / n * TAU, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, t = a + Math.PI / 2 + tilt;
        const dx = Math.cos(t) * 6.5, dy = Math.sin(t) * 6.5;
        g.moveTo(x - dx, y - dy); g.lineTo(x + dx, y + dy);
      }
      g.stroke();
    }
  };
  // 무늬 모양 (안쪽 고리 · 눈 둘 · 웃는 입) 을 지금 경로로 — 입 · 고리는 굵은 선을 면으로 바꿔 채움
  const pattern = () => {
    g.beginPath();
    g.arc(cx, cy, R - B - 34, 0, TAU); g.arc(cx, cy, R - B - 50, TAU, 0, true);
    for (const s of [-1, 1]) { g.moveTo(cx + s * 148 + 58, cy - 96); g.arc(cx + s * 148, cy - 96, 58, 0, TAU); }
    const a0 = 0.22 * Math.PI, a1 = 0.78 * Math.PI, mr = 222, mw = 23, my = cy - 30;
    g.moveTo(cx + Math.cos(a0) * (mr + mw), my + Math.sin(a0) * (mr + mw));
    g.arc(cx, my, mr + mw, a0, a1);
    g.arc(cx + Math.cos(a1) * mr, my + Math.sin(a1) * mr, mw, a1, a1 + Math.PI);
    g.arc(cx, my, mr - mw, a1, a0, true);
    g.arc(cx + Math.cos(a0) * mr, my + Math.sin(a0) * mr, mw, a0 + Math.PI, a0 + TAU);
    g.closePath();
  };
  // 바탕 결 → 무늬 → 무늬 위 결 (무늬보다 조금 짙게)
  g.save(); g.beginPath(); g.arc(cx, cy, R - B, 0, TAU); g.clip(); weave(C.weave); g.restore();
  g.fillStyle = C.pattern; pattern(); g.fill();
  g.save(); pattern(); g.clip(); weave(mix(C.pattern, C.border, 0.28)); g.restore();
  // 테두리 짠 결: 비스듬한 밝은 코 한 줄
  g.strokeStyle = mix(C.border, C.pattern, 0.4); g.lineWidth = 3.5;
  for (let i = 0, n = 150; i < n; i++) {
    const a = i / n * TAU, r = R - B / 2, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, t = a + 0.9;
    g.beginPath(); g.moveTo(x - Math.cos(t) * 7, y - Math.sin(t) * 7); g.lineTo(x + Math.cos(t) * 7, y + Math.sin(t) * 7); g.stroke();
  }
}

// 베이지 도일리 러그 (지름 880px = 2 m): 꽃잎처럼 물결진 가장자리 · 안쪽은 동심원 레이스 (작은 구멍 줄 · 부채 · 조개 무늬) · 가운데 꽃
function beigeDoilyRug(g, S) {
  const C = { base: '#E2D2B4', lace: '#CDBA96', shade: '#B8A47E' }, cx = S / 2, cy = S / 2;
  const P = 26, pr = 40, pR = 400; // 꽃잎 수 · 꽃잎 반지름 · 꽃잎 가운데 거리 (바깥 끝 440)
  const at = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  g.clearRect(0, 0, S, S);
  // 바탕 + 꽃잎 가장자리
  g.fillStyle = C.base; g.beginPath(); g.arc(cx, cy, pR, 0, TAU); g.fill();
  for (let i = 0; i < P; i++) { const [x, y] = at(i / P * TAU, pR); g.beginPath(); g.arc(x, y, pr, 0, TAU); g.fill(); }
  // 꽃잎 안: 부채살 · 테 · 구멍 하나
  g.lineCap = 'round';
  for (let i = 0; i < P; i++) {
    const a = i / P * TAU, [x, y] = at(a, pR);
    g.strokeStyle = C.lace; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, pr - 9, a - 1.25, a + 1.25); g.stroke();
    for (let k = -2; k <= 2; k++) { const t = a + k * 0.42, [x0, y0] = at(a, pR - 30); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x + Math.cos(t) * (pr - 14), y + Math.sin(t) * (pr - 14)); g.stroke(); }
    laceHole(g, ...at(a + Math.PI / P, pR - 18), 7, C.shade);
  }
  // 동심원 테 (그늘 색)
  const ring = (r, w = 4, c = C.shade) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke(); };
  ring(362, 5); ring(316, 4); ring(214, 5); ring(178, 4); ring(96, 4);
  // 구멍 줄 둘 (362 ~ 316 사이 · 214 ~ 178 사이)
  for (let i = 0, n = 52; i < n; i++) laceHole(g, ...at((i + 0.5) / n * TAU, 339), 9, C.lace);
  for (let i = 0, n = 30; i < n; i++) laceHole(g, ...at(i / n * TAU, 196), 8, C.lace);
  // 조개 무늬 띠 (316 ~ 214): 바깥으로 펼친 부채 + 부채 사이 구멍
  const F = 18;
  for (let i = 0; i < F; i++) {
    const a = i / F * TAU, [bx, by] = at(a, 226);
    g.strokeStyle = C.lace; g.lineWidth = 3.5;
    for (let k = -3; k <= 3; k++) { const t = a + k * 0.13; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(t) * 78, by + Math.sin(t) * 78); g.stroke(); }
    g.strokeStyle = C.shade; g.lineWidth = 4;
    g.beginPath(); g.arc(bx, by, 82, a - 0.44, a + 0.44); g.stroke();
    g.beginPath(); g.arc(bx, by, 54, a - 0.4, a + 0.4); g.stroke();
    laceHole(g, ...at(a + Math.PI / F, 290), 11, C.lace);
    laceHole(g, ...at(a + Math.PI / F, 250), 6, C.lace);
  }
  // 안쪽 띠 (178 ~ 96): 작은 고리 꽃잎 둘레
  const Q = 14;
  for (let i = 0; i < Q; i++) {
    const a = i / Q * TAU, [x, y] = at(a, 138);
    g.strokeStyle = C.lace; g.lineWidth = 4; g.beginPath(); g.ellipse(x, y, 32, 15, a, 0, TAU); g.stroke();
    laceHole(g, x, y, 6, C.shade);
    laceHole(g, ...at(a + Math.PI / Q, 156), 5, C.lace);
  }
  // 가운데 꽃: 꽃잎 여덟 장 · 가운데 구멍
  g.fillStyle = C.lace;
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; g.beginPath(); g.ellipse(...at(a, 48), 30, 14, a, 0, TAU); g.fill(); }
  g.strokeStyle = C.shade; g.lineWidth = 3;
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; g.beginPath(); g.ellipse(...at(a, 48), 30, 14, a, 0, TAU); g.stroke(); }
  laceHole(g, cx, cy, 13, C.shade, 4);
}

// 올리브 짜임 원형 러그 (지름 880px = 1 m): 굵은 실을 고리로 감아 엮은 땋은 짜임 · 고리마다 비스듬한 굵은 코 (고리마다 기울기 반대) · 가장자리 코가 살짝 물결
function oliveKnitRoundRug(g, S) {
  const C = { base: '#8E9A5E', weave: '#7A8650', hi: '#A8B07A' }, cx = S / 2, cy = S / 2, R = 440, bw = 48;
  g.clearRect(0, 0, S, S);
  // 바깥 모양: 맨 바깥 고리의 코가 만든 물결
  const n0 = Math.round(TAU * (R - bw / 2) / 40);
  g.fillStyle = C.weave; wavyCircle(g, cx, cy, R - 6, n0, 6); g.fill();
  g.fillStyle = C.base; g.beginPath(); g.arc(cx, cy, R - 12, 0, TAU); g.fill();
  // 고리마다: 사이 홈(짙게) · 비스듬한 통통한 코 (밝은 면 + 짙은 아래 그늘)
  for (let r = R - bw / 2 - 4, k = 0; r > 20; r -= bw, k++) {
    g.strokeStyle = C.weave; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, r - bw / 2, 0, TAU); g.stroke();
    const n = Math.max(6, Math.round(TAU * r / 40)), tilt = k % 2 ? 0.75 : -0.75, len = Math.min(26, r * 0.7);
    for (let i = 0; i < n; i++) {
      const a = (i + (k % 2) * 0.5) / n * TAU, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, t = a + Math.PI / 2 + tilt;
      g.fillStyle = C.weave; g.beginPath(); g.ellipse(x + 3, y + 3, len, 12, t, 0, TAU); g.fill();
      g.fillStyle = C.hi; g.beginPath(); g.ellipse(x, y, len - 3, 10, t, 0, TAU); g.fill();
      g.fillStyle = C.base; g.beginPath(); g.ellipse(x + 2, y + 2, len - 10, 4, t, 0, TAU); g.fill();
    }
  }
  // 가운데 매듭
  g.fillStyle = C.weave; g.beginPath(); g.arc(cx, cy, 18, 0, TAU); g.fill();
  g.fillStyle = C.hi; g.beginPath(); g.arc(cx - 3, cy - 3, 11, 0, TAU); g.fill();
}

export const DECOR_PAINTERS = {
  sage_gingham_window: sageGinghamWindow,
  red_gingham_window: redGinghamWindow,
  lace_cafe_window: laceCafeWindow,
  white_frame_window: whiteFrameWindow,
  cream_curtain_rail_window: creamCurtainRailWindow,
  cream_crochet_rug: creamCrochetRug,
  white_lace_rug: whiteLaceRug,
  autumn_leaf_rug: autumnLeafRug,
  cream_plain_rug: creamPlainRug,
  smile_green_round_rug: smileGreenRoundRug,
  beige_doily_rug: beigeDoilyRug,
  olive_knit_round_rug: oliveKnitRoundRug,
};
