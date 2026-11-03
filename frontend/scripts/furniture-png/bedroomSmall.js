// 논현 가구 그림 4차 [침실 소품] 5종: 라탄 원형 사이드 테이블 · 그린 버튼 스툴 · 벽등 · 깅엄 방석 탑 · 깅엄 방석
//  정면에서 살짝 위 · 바닥 y ≈ 940 · 라탄 · 나무는 따뜻한 짙은 선 · 황동은 짙은 황동 선 · 크림 갓은 따뜻한 회색 선 · 벽등은 갓 둘레만 은은한 빛
//  두 방석은 같은 drawGinghamCushion 으로 (탑은 셋을 아래부터 쌓아 그림)
import { S, TAU, hex, rgba, mix, rrect, poly, vgrad, hgrad, OUTLINE, ellipse, glow } from './kit.js';

const CX = 512;
// 겉 윤곽: draw 로 따로 그린 조각 묶음을 w px 짙은 선으로 두른 뒤 얹음 (뒤 묶음부터 차례로 부르면 겹친 경계에도 선이 생김)
function outlined(g, col, draw, w = 6) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const L = mk(), T = mk(), t = T.getContext('2d');
  draw(L.getContext('2d'));
  t.drawImage(L, 0, 0); t.globalCompositeOperation = 'source-in'; t.fillStyle = col; t.fillRect(0, 0, S, S);
  for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; g.drawImage(T, Math.cos(a) * w, Math.sin(a) * w); }
  g.drawImage(L, 0, 0);
}
// 선 (둥근 끝) · 점 목록
const line = (g, pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
// 원기둥 가로 음영 (빛은 왼쪽 위)
const cylGrad = (g, x0, x1, c, k = 1) => hgrad(g, x0, x1, [[0, hex(c, Math.round(-22 * k))], [0.3, hex(c, Math.round(24 * k))], [0.62, c], [1, hex(c, Math.round(-46 * k))]]);
// 둥근 모서리 다각형
function rpoly(g, pts, r) {
  const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  g.beginPath(); const m0 = mid(pts[n - 1], pts[0]); g.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; g.arcTo(p[0], p[1], ...mid(p, q), r); }
  g.closePath();
}
const lerp = (a, b, t) => a + (b - a) * t;
// 사다리꼴 윗면 안의 점 (u 왼→오 · v 뒤→앞): 뒤 두 점 · 앞 두 점
const quad = (BL, BR, FL, FR) => (u, v) => {
  const b = [lerp(BL[0], BR[0], u), lerp(BL[1], BR[1], u)], f = [lerp(FL[0], FR[0], u), lerp(FL[1], FR[1], u)];
  return [lerp(b[0], f[0], v), lerp(b[1], f[1], v)];
};
// 칸 (u0~u1 · v0~v1) 을 M 으로 옮긴 다각형 (변마다 n 등분 → 휘는 면도 따라감)
function cell(g, M, u0, u1, v0, v1, n = 3) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(M(lerp(u0, u1, i / n), v0));
  for (let i = 0; i <= n; i++) pts.push(M(u1, lerp(v0, v1, i / n)));
  for (let i = 0; i <= n; i++) pts.push(M(lerp(u1, u0, i / n), v1));
  for (let i = 0; i <= n; i++) pts.push(M(u0, lerp(v1, v0, i / n)));
  poly(g, pts);
}

// ---------- 라탄 짜임 ----------
//  M(u, v) 로 펼친 면에 nu × nv 칸 · 칸마다 세 가닥 (가로 칸 · 세로 칸 번갈아) · 가닥 사이 짙은 틈
function weave(g, M, nu, nv, RT, SH, WV) {
  cell(g, M, 0, 1, 0, 1, 24); g.fillStyle = hex(SH, -22); g.fill();
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const hor = (i + j) % 2 === 0;
    for (let k = 0; k < 3; k++) {
      const a = (k + 0.1) / 3, b = (k + 0.9) / 3, col = k === 1 ? RT : WV;
      if (hor) cell(g, M, (i + 0.03) / nu, (i + 0.97) / nu, (j + a) / nv, (j + b) / nv, 2);
      else cell(g, M, (i + a) / nu, (i + b) / nu, (j + 0.03) / nv, (j + 0.97) / nv, 2);
      g.fillStyle = col; g.fill();
    }
    // 칸 가운데 가닥 위 작은 빛
    const [x, y] = M((i + 0.5) / nu, (j + 0.5) / nv);
    g.fillStyle = rgba('#ffffff', 0.18); g.beginPath(); g.ellipse(x, y, 4, 2.4, 0, 0, TAU); g.fill();
  }
}

// ---------- ⑤ 라탄 원형 사이드 테이블 ----------
//  투영: 바닥 가운데 (512, O) · 1 m = K px · 앞(+z) 은 아래로 P 배
const K = 900, PZ = 0.3, O = 872;
const pj = (x, y, z) => [CX + x * K, O - y * K + z * K * PZ];
function rattanRoundSideTable(g, item) {
  const [RT, SH, WV] = item.colors, RO = OUTLINE(SH);
  const legPts = (a) => [pj(Math.cos(a) * 0.27, 0.49, Math.sin(a) * 0.27), pj(Math.cos(a) * 0.31, 0.02, Math.sin(a) * 0.31)];
  // 다리 하나: 굵은 라탄 줄기 (아래로 살짝 가늘어짐) · 감은 마디 둘 · 둥근 발
  const leg = (a) => {
    const [[x0, y0], [x1, y1]] = legPts(a), w0 = 26, w1 = 21;
    poly(g, [[x0 - w0, y0], [x0 + w0, y0], [x1 + w1, y1], [x1 - w1, y1]]);
    g.fillStyle = cylGrad(g, Math.min(x0, x1) - w0, Math.max(x0, x1) + w0, RT, 0.9); g.fill();
    for (const k of [0.18, 0.62]) {
      const x = lerp(x0, x1, k), y = lerp(y0, y1, k), w = lerp(w0, w1, k) + 3;
      for (let s = -1; s <= 1; s++) { g.beginPath(); g.ellipse(x, y + s * 9, w, 6, 0, 0, Math.PI); g.strokeStyle = s ? hex(SH, -18) : hex(SH, 6); g.lineWidth = 6; g.stroke(); }
    }
    g.beginPath(); g.ellipse(x1, y1 + 2, w1 + 6, 14, 0, 0, TAU); g.fillStyle = vgrad(g, y1 - 12, y1 + 16, [[0, hex(SH, 16)], [1, hex(SH, -20)]]); g.fill();
  };
  // 둥근 버팀 (∩): 반지름 0.205 자리 · 선반 바로 위 (0.17) 에서 0.35 까지
  const brace = (zSign) => {
    const pts = []; for (let i = 0; i <= 20; i++) { const t = Math.PI * (i / 20); pts.push(pj(-Math.cos(t) * 0.19, 0.17 + Math.sin(t) * 0.18, zSign * 0.205)); }
    line(g, pts, 26, RO); line(g, pts, 16, WV); line(g, pts.map(([x, y]) => [x, y - 4]), 4, rgba('#ffffff', 0.35));
  };
  // 뒤: 뒤 다리 둘 · 뒤 버팀
  outlined(g, RO, (g) => { leg(Math.PI * 1.25); leg(Math.PI * 1.75); });
  brace(-1);
  // 아래 선반 (윗면 0.15 · 반지름 0.3 + 테)
  outlined(g, RO, (g) => {
    const [cx, cy] = pj(0, 0.15, 0), rx = 0.32 * K, ry = rx * PZ;
    g.beginPath(); g.ellipse(cx, cy + 16, rx, ry, 0, 0, Math.PI); g.lineTo(cx - rx, cy); g.ellipse(cx, cy, rx, ry, 0, Math.PI, 0, true); g.closePath();
    g.fillStyle = cylGrad(g, cx - rx, cx + rx, RT, 0.8); g.fill();
    g.save(); g.beginPath(); g.ellipse(cx, cy, rx - 16, ry - 6, 0, 0, TAU); g.clip();
    weave(g, (u, v) => [cx + (u - 0.5) * 2 * rx, cy + (v - 0.5) * 2 * ry], 11, 6, RT, SH, WV);
    g.fillStyle = vgrad(g, cy - ry, cy + ry, [[0, 'rgba(60,40,10,0.3)'], [0.5, 'rgba(60,40,10,0.08)'], [1, 'rgba(255,255,255,0.05)']]); g.fillRect(0, 0, S, S);
    g.restore();
    g.beginPath(); g.ellipse(cx, cy, rx - 8, ry - 3, 0, 0, TAU); g.strokeStyle = RT; g.lineWidth = 16; g.stroke();
    g.beginPath(); g.ellipse(cx, cy - 4, rx - 8, ry - 3, 0, Math.PI * 1.1, Math.PI * 1.6); g.strokeStyle = rgba('#ffffff', 0.4); g.lineWidth = 4; g.stroke();
  });
  // 앞: 앞 다리 둘 · 앞 버팀
  outlined(g, RO, (g) => { leg(Math.PI * 0.75); leg(Math.PI * 0.25); });
  brace(1);
  // 둘레 띠 (짠 무늬 · 0.425~0.51) · 아래 테
  outlined(g, RO, (g) => {
    const r = 0.35, rx = r * K, ry = rx * PZ, [cx, yT] = pj(0, 0.51, 0), [, yB] = pj(0, 0.4, 0);
    const M = (u, v) => { const t = Math.PI * (1 - u); return [cx + Math.cos(t) * rx, lerp(yT, yB, v) + Math.sin(t) * ry]; };
    g.save(); cell(g, M, 0, 1, 0, 1, 30); g.clip();
    weave(g, M, 22, 2, RT, SH, WV);
    g.fillStyle = hgrad(g, cx - rx, cx + rx, [[0, 'rgba(60,40,10,0.32)'], [0.3, 'rgba(255,255,255,0.08)'], [0.65, 'rgba(0,0,0,0)'], [1, 'rgba(60,40,10,0.42)']]); g.fillRect(0, 0, S, S);
    g.fillStyle = vgrad(g, yT, yT + 40, [[0, 'rgba(60,40,10,0.35)'], [1, 'rgba(60,40,10,0)']]); g.fillRect(0, 0, S, S);
    g.restore();
    const bot = []; for (let i = 0; i <= 30; i++) bot.push(M(0.025 + 0.95 * i / 30, 1));
    line(g, bot, 20, hex(RT, -8)); line(g, bot.map(([x, y]) => [x, y - 5]), 5, rgba('#ffffff', 0.3));
  });
  // 상판: 옆 두께 (감은 테) · 위 테 · 짠 원판 (윗면 0.55)
  outlined(g, RO, (g) => {
    const [cx, cy] = pj(0, 0.55, 0), rx = 0.41 * K, ry = rx * PZ, th = 44;
    g.beginPath(); g.ellipse(cx, cy + th, rx - 2, ry, 0, 0, Math.PI); g.lineTo(cx - rx, cy); g.ellipse(cx, cy, rx, ry, 0, Math.PI, 0, true); g.closePath();
    g.fillStyle = cylGrad(g, cx - rx, cx + rx, RT, 0.9); g.fill();
    // 감은 테: 비스듬한 감김 줄
    g.save(); g.clip(); g.strokeStyle = rgba(hex(SH, -30), 0.55); g.lineWidth = 3.5;
    for (let a = 0.04; a < Math.PI; a += 0.045) { const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry; g.beginPath(); g.moveTo(x - 9, y - 6); g.lineTo(x + 9, y + th + 4); g.stroke(); }
    g.restore();
    g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.fillStyle = vgrad(g, cy - ry, cy + ry, [[0, hex(RT, 14)], [1, hex(RT, -6)]]); g.fill();
    // 짠 원판 (테 안)
    const ix = rx - 36, iy = ix * PZ;
    g.save(); g.beginPath(); g.ellipse(cx, cy + 2, ix, iy, 0, 0, TAU); g.clip();
    weave(g, (u, v) => [cx + (u - 0.5) * 2 * ix, cy + 2 + (v - 0.5) * 2 * iy], 15, 8, RT, SH, WV);
    const rg = g.createRadialGradient(cx - ix * 0.35, cy - iy * 0.5, 10, cx, cy, ix);
    rg.addColorStop(0, 'rgba(255,255,255,0.22)'); rg.addColorStop(0.6, 'rgba(255,255,255,0)'); rg.addColorStop(1, 'rgba(60,40,10,0.2)');
    g.fillStyle = rg; g.fillRect(0, 0, S, S);
    g.fillStyle = vgrad(g, cy - iy, cy - iy + 30, [[0, 'rgba(60,40,10,0.32)'], [1, 'rgba(60,40,10,0)']]); g.fillRect(0, 0, S, S);
    g.restore();
    // 테 위 감김 줄 · 빛
    g.strokeStyle = rgba(hex(SH, -24), 0.5); g.lineWidth = 3;
    for (let a = 0; a < TAU; a += 0.06) { const c = Math.cos(a), s = Math.sin(a); g.beginPath(); g.moveTo(cx + c * (ix + 4), cy + s * (iy + 2)); g.lineTo(cx + c * (rx - 4) + 6, cy + s * (ry - 2)); g.stroke(); }
    g.beginPath(); g.ellipse(cx, cy + 2, ix, iy, 0, 0, TAU); g.strokeStyle = rgba(hex(SH, -40), 0.6); g.lineWidth = 4; g.stroke();
    g.beginPath(); g.ellipse(cx, cy - 3, rx - 16, ry - 5, 0, Math.PI * 1.08, Math.PI * 1.55); g.strokeStyle = rgba('#ffffff', 0.55); g.lineWidth = 6; g.lineCap = 'round'; g.stroke();
  });
}

// ---------- ⑥ 그린 버튼 스툴 ----------
//  1차 화이트 버튼 벤치 그림과 같은 단추 누빔 (오목 자국 방사 음영 + 단추 · 단추 사이 주름 · 볼록한 곳 빛)
//  투영: 1 m = 1150 px · 앞(+z) 은 아래로 0.3 배 · 뒤는 살짝 좁게
const SK = 1150, SO = 862;
const sp = (x, y, z) => [CX + x * SK * (1 + z * 0.14), SO - y * SK + z * SK * 0.3];
function greenButtonStool(g, item) {
  const [CU, SH, BT, LG] = item.colors, WO = OUTLINE(LG), GO = mix(OUTLINE(SH), '#2e3428', 0.25);
  const legW = (x, z, y0, k = 1) => {
    const [x0, y0p] = sp(x, y0, z), [x1, y1] = sp(x * 1.04, 0, z * 1.04), w0 = 26 * k, w1 = 20 * k;
    poly(g, [[x0 - w0, y0p], [x0 + w0, y0p], [x1 + w1, y1], [x1 - w1, y1]]);
    g.fillStyle = cylGrad(g, x0 - w0, x0 + w0, LG, 0.8); g.fill();
    g.beginPath(); g.ellipse(x1, y1, w1, 7, 0, 0, Math.PI); g.fillStyle = hex(LG, -40); g.fill();
  };
  // 뒤 다리 · 버팀 (양옆 · 가운데)
  outlined(g, WO, (g) => { legW(-0.24, -0.21, 0.2, 0.9); legW(0.24, -0.21, 0.2, 0.9); });
  outlined(g, WO, (g) => {
    const rail = (a, b) => { line(g, [a, b], 22, hex(LG, -30)); line(g, [a, b].map(([x, y]) => [x, y - 5]), 6, rgba('#ffffff', 0.3)); };
    rail(sp(-0.245, 0.08, 0), sp(0.245, 0.08, 0));
    for (const x of [-0.245, 0.245]) rail(sp(x, 0.08, -0.2), sp(x, 0.08, 0.2));
  }, 5);
  // 앞 다리 · 나무 틀 (0.19~0.26)
  outlined(g, WO, (g) => {
    legW(-0.24, 0.21, 0.2); legW(0.24, 0.21, 0.2);
    const [l, t] = sp(-0.28, 0.26, 0.26), [r, b] = sp(0.28, 0.19, 0.26);
    rrect(g, l, t, r - l, b - t, 14); g.fillStyle = vgrad(g, t, b, [[0, hex(LG, 10)], [1, hex(LG, -26)]]); g.fill();
    g.fillStyle = rgba('#ffffff', 0.35); g.fillRect(l + 14, t + 6, r - l - 28, 5);
  });
  // 쿠션: 앞면 (0.27~0.40 · 아래 음영 띠) · 윗면 (단추 넷 · 주름 · 볼록한 빛)
  outlined(g, GO, (g) => {
    const [fl, ft] = sp(-0.3, 0.4, 0.28), [fr] = sp(0.3, 0.4, 0.28), [, fb] = sp(0, 0.27, 0.28);
    const P = quad(sp(-0.29, 0.4, -0.28), sp(0.29, 0.4, -0.28), sp(-0.3, 0.4, 0.28), sp(0.3, 0.4, 0.28));
    // 한 덩어리 윤곽 (윗면 뒤 → 앞 모서리 → 앞면 아래) · 앞면 그라데이션
    rpoly(g, [P(0, 0), P(1, 0), [fr + 4, ft + 8], [fr, fb], [fl, fb], [fl - 4, ft + 8]], 44);
    g.fillStyle = vgrad(g, ft, fb, [[0, hex(CU, 4)], [0.5, hex(CU, -8)], [1, hex(SH, -6)]]); g.fill();
    // 이음선 (아래 음영 띠)
    g.beginPath(); g.moveTo(fl + 24, fb - 22); g.quadraticCurveTo(CX, fb - 12, fr - 24, fb - 22); g.strokeStyle = hex(SH, -6); g.lineWidth = 8; g.lineCap = 'round'; g.stroke();
    // 윗면 (둥근 앞 모서리는 앞면으로 이어짐)
    rpoly(g, [P(0, 0), P(1, 0), P(1, 1), P(0, 1)], 44);
    g.fillStyle = vgrad(g, P(0, 0)[1], P(0, 1)[1] + 10, [[0, hex(SH, 12)], [0.3, CU], [1, hex(CU, 10)]]); g.fill();
    const pts = []; for (const v of [0.27, 0.73]) for (const u of [0.27, 0.73]) pts.push(P(u, v));
    // 단추끼리 옅은 주름 (네모)
    g.strokeStyle = rgba(hex(SH, -14), 0.4); g.lineWidth = 3; g.lineCap = 'round';
    for (const [a, b] of [[0, 1], [2, 3], [0, 2], [1, 3]]) { g.beginPath(); g.moveTo(...pts[a]); g.lineTo(...pts[b]); g.stroke(); }
    // 단추 사이 볼록한 곳 (옅은 빛)
    ellipse(g, ...P(0.5, 0.5), 60, 15, rgba('#ffffff', 0.28));
    for (const [u, v] of [[0.5, 0.1], [0.12, 0.5], [0.88, 0.5]]) { const [x, y] = P(u, v); ellipse(g, x, y, 40, 9, rgba('#ffffff', 0.22)); }
    for (const [x, y] of pts) {
      const gr = g.createRadialGradient(x, y, 2, x, y, 58); gr.addColorStop(0, rgba(hex(SH, -55), 0.85)); gr.addColorStop(0.45, rgba(hex(SH, -15), 0.55)); gr.addColorStop(1, rgba(SH, 0));
      g.save(); g.translate(x, y); g.scale(1, 0.5); g.translate(-x, -y); g.fillStyle = gr; g.beginPath(); g.arc(x, y, 58, 0, TAU); g.fill(); g.restore();
      ellipse(g, x, y + 2, 16, 8.5, hex(BT, -26)); ellipse(g, x, y, 14, 7.5, BT); ellipse(g, x - 4, y - 2, 5, 2.5, rgba('#ffffff', 0.6));
    }
    ellipse(g, ...P(0.24, 0.07), 90, 12, rgba('#ffffff', 0.45));
    line(g, [[fl + 28, ft + 6], [fr - 28, ft + 6]], 4, rgba('#ffffff', 0.35));
  });
}

// ---------- ⑦ 벽등 ----------
//  둥근 황동 판 (왼쪽) · 앞으로 나와 위로 휘었다 고개 숙인 팔 · 아래로 벌어진 주름 튤립 크림 갓 (빛 번짐은 갓 둘레만)
function wallSconceFrill(g, item) {
  const [BR, BS, SD, LT] = item.colors, BO = mix(OUTLINE(BS), '#2a1e10', 0.2), SO_ = mix(OUTLINE(SD), '#5a524a', 0.45);
  g.save(); g.translate(-8, 150); // 전체를 아래로 (바닥 쪽 940 근처까지)
  const px = 250, py = 380, cx = 660, top = 312, bot = 640, R = 205, ry = 46;
  // 갓 뒤로 깔리는 빛 번짐
  glow(g, cx, bot - 130, 280, LT, 0.42);
  glow(g, cx, bot + 4, 220, LT, 0.45);
  // 벽 판 · 가운데 받침
  outlined(g, BO, (g) => {
    g.beginPath(); g.ellipse(px + 8, py + 6, 112, 118, 0, 0, TAU); g.fillStyle = hex(BS, -12); g.fill();
    g.beginPath(); g.ellipse(px, py, 110, 116, 0, 0, TAU); g.fillStyle = vgrad(g, py - 116, py + 116, [[0, hex(BR, 26)], [0.5, BR], [1, BS]]); g.fill();
    g.beginPath(); g.ellipse(px, py, 84, 90, 0, 0, TAU); g.strokeStyle = rgba(hex(BS, -20), 0.6); g.lineWidth = 5; g.stroke();
    g.beginPath(); g.ellipse(px, py, 88, 94, 0, Math.PI * 1.05, Math.PI * 1.55); g.strokeStyle = rgba('#ffffff', 0.5); g.lineWidth = 6; g.lineCap = 'round'; g.stroke();
    g.beginPath(); g.ellipse(px + 4, py + 4, 40, 40, 0, 0, TAU); g.fillStyle = hex(BS, -6); g.fill();
    g.beginPath(); g.ellipse(px, py, 36, 36, 0, 0, TAU); g.fillStyle = vgrad(g, py - 36, py + 36, [[0, hex(BR, 30)], [1, BS]]); g.fill();
    ellipse(g, px - 12, py - 14, 12, 7, rgba('#ffffff', 0.6), -0.5);
  });
  // 팔: 판 가운데에서 오른쪽으로 나와 위로 휘고 끝이 갓 꼭지 위로 숙임
  const arm = [];
  const B = (t, p0, p1, p2, p3) => { const u = 1 - t; return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]); };
  for (let i = 0; i <= 24; i++) arm.push(B(i / 24, [px + 20, py + 6], [440, 420], [520, 360], [560, 250]));
  for (let i = 1; i <= 24; i++) arm.push(B(i / 24, [560, 250], [590, 160], [cx + 10, 150], [cx, top - 34]));
  outlined(g, BO, (g) => {
    line(g, arm, 30, BS); line(g, arm, 22, BR); line(g, arm.map(([x, y]) => [x - 3, y - 4]), 6, rgba('#ffffff', 0.45));
    // 팔 마디 · 갓 꼭지 (황동 컵) · 끝 구슬
    const [mx, my] = arm[24]; g.beginPath(); g.ellipse(mx, my, 22, 22, 0, 0, TAU); g.fillStyle = vgrad(g, my - 22, my + 22, [[0, hex(BR, 24)], [1, BS]]); g.fill();
    poly(g, [[cx - 30, top - 36], [cx + 30, top - 36], [cx + 42, top + 4], [cx - 42, top + 4]]); g.fillStyle = cylGrad(g, cx - 42, cx + 42, BR); g.fill();
    g.beginPath(); g.ellipse(cx, top - 36, 30, 9, 0, 0, TAU); g.fillStyle = hex(BR, 20); g.fill();
    g.beginPath(); g.ellipse(cx, top - 46, 17, 15, 0, 0, TAU); g.fillStyle = vgrad(g, top - 60, top - 30, [[0, hex(BR, 30)], [1, BS]]); g.fill();
  });
  // 주름 튤립 갓: 9 주름 (아래 끝이 들쭉날쭉 · 바깥으로 살짝 말림)
  const N = 9, rim = (t) => { // t 0 (왼쪽) → 1 (오른쪽) 앞 반 바퀴
    const th = Math.PI * (1 - t), w = Math.sin(th * N);
    return [cx + Math.cos(th) * R * (1 + 0.06 * w), bot + Math.sin(th) * ry + w * 16];
  };
  const side = (t, s) => { // 옆 윤곽: 위 (t 0) 에서 아래 (t 1) 로 · s -1 왼 · 1 오른
    const r = 38 + (R - 38) * (1 - (1 - t) ** 1.7);
    return [cx + s * r, lerp(top, bot, t)];
  };
  outlined(g, SO_, (g) => {
    const pts = []; for (let i = 0; i <= 20; i++) pts.push(side(i / 20, -1));
    for (let i = 0; i <= 90; i++) pts.push(rim(i / 90));
    for (let i = 20; i >= 0; i--) pts.push(side(i / 20, 1));
    poly(g, pts);
    g.fillStyle = vgrad(g, top, bot + ry, [[0, hex(SD, -6)], [0.45, SD], [0.85, mix(SD, LT, 0.6)], [1, LT]]); g.fill();
    // 주름 결: 꼭지에서 아래 주름 골 · 마루로 내려오는 옅은 띠 (골은 그늘 · 마루는 빛)
    g.save(); poly(g, pts); g.clip();
    for (let i = 0; i < N * 2; i++) {
      const t0 = i / (N * 2), t1 = (i + 1) / (N * 2), dark = i % 2 === 0;
      const a = rim(t0), b = rim(t1), ta = lerp(-0.42, 0.42, t0), tb = lerp(-0.42, 0.42, t1);
      poly(g, [[cx + ta * 70, top + 6], [cx + tb * 70, top + 6], [b[0], b[1] + 30], [a[0], a[1] + 30]]);
      g.fillStyle = dark ? rgba(hex(SD, -40), 0.12) : rgba('#ffffff', 0.18); g.fill();
    }
    g.fillStyle = hgrad(g, cx - R, cx + R, [[0, 'rgba(255,255,255,0.18)'], [0.4, 'rgba(255,255,255,0)'], [1, rgba(hex(SD, -50), 0.22)]]); g.fillRect(0, 0, S, S);
    g.restore();
    // 아래 끝 빛 (안에서 새는 빛) · 가장자리 말림 선
    const edge = []; for (let i = 0; i <= 90; i++) edge.push(rim(i / 90));
    line(g, edge.map(([x, y]) => [x, y - 6]), 8, rgba(LT, 0.9));
    line(g, edge.map(([x, y]) => [x, y - 12]), 3, rgba(hex(SD, -30), 0.35));
    ellipse(g, cx - 70, top + 110, 22, 80, rgba('#ffffff', 0.35), 0.35);
  });
  // 갓 위로 살짝 덮는 빛 (가장자리만)
  glow(g, cx, bot + 6, 150, LT, 0.16);
  g.restore();
}

// ---------- ⑬ 깅엄 방석 탑 · ⑲ 깅엄 방석 ----------
//  방석 하나: 바닥 앞 가운데 (cx, yb) · 너비 W · 두께 T · 윗면 깊이 D · 뒤 치우침 sk (살짝 돌린 모습)
//  통통한 베개 모양: 네 모서리는 눌려 뾰족 (술) · 가장자리는 볼록 · 가운데 이음선 (앞 · 옆) 위는 윗면 · 아래는 앞면
//  깅엄: 밝은 칸 · 줄 하나 (중간) · 두 줄 겹친 칸 (짙음) · 윗면은 사다리꼴 따라 · 앞면은 세로 줄이 이어짐
export function drawGinghamCushion(g, cols, cx, yb, W, T, D, sk = 0) {
  const [G, L, SH] = cols, CO = OUTLINE(SH), k = W / 640, ys = yb - T * 0.48;
  const N = Math.round(W / 92), NV = Math.max(3, Math.round(D / ((W / N) * 0.45))); // 가로 칸 · 윗면 세로 칸 (살짝 덜 눌러 체크가 또렷하게)
  const EL = [cx - W / 2, ys], ER = [cx + W / 2, ys], BL = [cx - W * 0.44 + sk, ys - D], BR_ = [cx + W * 0.44 + sk, ys - D];
  const fringe = mix(G, SH, 0.35);
  // 몸 윤곽: 뒤 위 가장자리 (볼록) → 오른쪽 옆 → 앞 아래 (볼록) → 왼쪽 옆
  const body = (g) => {
    g.beginPath(); g.moveTo(...BL);
    g.bezierCurveTo(BL[0] + W * 0.12, ys - D - T * 0.42, BR_[0] - W * 0.12, ys - D - T * 0.42, ...BR_);
    g.quadraticCurveTo(BR_[0] + W * 0.075, ys - D * 0.5, ...ER);
    g.bezierCurveTo(ER[0] - 4 * k, yb - T * 0.1, ER[0] - W * 0.14, yb + 4 * k, cx, yb + 4 * k);
    g.bezierCurveTo(EL[0] + W * 0.14, yb + 4 * k, EL[0] + 4 * k, yb - T * 0.1, ...EL);
    g.quadraticCurveTo(BL[0] - W * 0.075, ys - D * 0.5, ...BL); g.closePath();
  };
  // 앞 이음선 (왼 모서리 → 가운데 살짝 처짐 → 오른 모서리)
  const seamY = (t) => ys + Math.sin(Math.PI * t) * T * 0.08;
  const seamPts = []; for (let i = 0; i <= 24; i++) { const t = i / 24; seamPts.push([lerp(EL[0], ER[0], t), seamY(t)]); }
  // 술 하나: 매듭 (x, y) · 아래로 퍼진 술 (s = 바깥쪽)
  const tassel = (g, x, y, s, len = 54) => {
    const L2 = len * k, dx = s * 12 * k;
    g.beginPath(); g.moveTo(x - 7 * k, y); g.quadraticCurveTo(x + dx - 18 * k, y + L2 * 0.6, x + dx - 15 * k, y + L2);
    g.lineTo(x + dx + 15 * k, y + L2); g.quadraticCurveTo(x + dx + 18 * k, y + L2 * 0.6, x + 7 * k, y); g.closePath();
    g.fillStyle = vgrad(g, y, y + L2, [[0, hex(fringe, 14)], [1, hex(fringe, -16)]]); g.fill();
    g.strokeStyle = rgba(hex(SH, -45), 0.45); g.lineWidth = 2.2 * k;
    for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(x + i * 2 * k, y + 10 * k); g.lineTo(x + dx + i * 6 * k, y + L2 - 3 * k); g.stroke(); }
    g.beginPath(); g.ellipse(x, y + L2 * 0.32, 10 * k, 4 * k, 0, 0, TAU); g.fillStyle = hex(SH, -6); g.fill();
    g.beginPath(); g.ellipse(x, y, 14 * k, 12 * k, 0, 0, TAU); g.fillStyle = vgrad(g, y - 12 * k, y + 12 * k, [[0, hex(SH, 26)], [1, hex(SH, -14)]]); g.fill();
    ellipse(g, x - 4 * k, y - 4 * k, 4 * k, 3 * k, rgba('#ffffff', 0.5));
  };
  // 뒤 모서리 술 (몸 뒤에 깔림)
  outlined(g, CO, (g) => { tassel(g, BL[0] - 6 * k, BL[1] + 4 * k, -1, 40); tassel(g, BR_[0] + 6 * k, BR_[1] + 4 * k, 1, 40); }, 5);
  outlined(g, CO, (g) => {
    body(g); g.fillStyle = L; g.fill();
    g.save(); body(g); g.clip();
    const band = rgba(G, 0.8);
    g.fillStyle = band;
    // 윗면 (이음선 위): 사다리꼴 BL · BR · EL · ER 따라 세로 · 가로 띠 (뒤 볼록한 곳까지 이어짐)
    const P = quad(BL, BR_, EL, ER);
    g.save(); g.beginPath(); g.moveTo(0, 0); g.lineTo(S, 0); g.lineTo(S, ys); seamPts.slice().reverse().forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(0, ys); g.closePath(); g.clip();
    for (let i = 0; i < N; i += 2) { cell(g, P, i / N, (i + 1) / N, -0.6, 1.2, 1); g.fill(); }
    for (let j = -1; j < NV; j += 2) { cell(g, P, -0.2, 1.2, j / NV, (j + 1) / NV, 1); g.fill(); }
    g.restore();
    // 앞면 (이음선 아래): 세로 띠는 앞 모서리 칸에서 이어지고 · 가로 띠 하나
    const F = (u, v) => [lerp(lerp(EL[0], ER[0], u), lerp(EL[0] + W * 0.05, ER[0] - W * 0.05, u), v), lerp(seamY(u), yb + 6 * k, v)];
    for (let i = 0; i < N; i += 2) { cell(g, F, i / N, (i + 1) / N, 0, 1, 4); g.fill(); }
    cell(g, F, -0.1, 1.1, 0.45, 1.2, 8); g.fill();
    // 음영: 윗면 왼쪽 위 밝게 · 앞면 아래로 그늘 · 양옆 둥근 가장자리 그늘
    const rg = g.createRadialGradient(cx - W * 0.16 + sk, ys - D * 0.62, 10 * k, cx + sk * 0.5, ys - D * 0.45, W * 0.62);
    rg.addColorStop(0, 'rgba(255,255,255,0.4)'); rg.addColorStop(0.7, 'rgba(255,255,255,0.05)'); rg.addColorStop(1, rgba(SH, 0.18)); g.fillStyle = rg; g.fillRect(0, 0, S, ys + 4);
    g.fillStyle = vgrad(g, ys - 18 * k, yb + 4 * k, [[0, rgba(SH, 0)], [0.3, rgba(hex(SH, -6), 0.18)], [1, rgba(hex(SH, -34), 0.42)]]); g.fillRect(0, ys - 18 * k, S, yb - ys + 40 * k);
    g.fillStyle = hgrad(g, cx - W / 2, cx + W / 2, [[0, rgba(hex(SH, -24), 0.3)], [0.16, 'rgba(0,0,0,0)'], [0.84, 'rgba(0,0,0,0)'], [1, rgba(hex(SH, -34), 0.38)]]); g.fillRect(0, 0, S, S);
    g.fillStyle = vgrad(g, ys - D - T * 0.5, ys - D + 20 * k, [[0, rgba(hex(SH, -20), 0.28)], [1, rgba(SH, 0)]]); g.fillRect(0, 0, S, ys - D + 20 * k);
    g.restore();
    // 이음선 (굵은 줄 · 위 빛) · 윗면 빛
    line(g, seamPts, 9 * k, hex(SH, -8)); line(g, seamPts.map(([x, y]) => [x, y - 3 * k]), 3 * k, rgba('#ffffff', 0.4));
    ellipse(g, cx - W * 0.17 + sk * 0.6, ys - D * 0.7, W * 0.15, 11 * k, rgba('#ffffff', 0.38), -0.04);
  });
  // 앞 모서리 술
  outlined(g, CO, (g) => { tassel(g, EL[0] - 4 * k, EL[1] + 2 * k, -1); tassel(g, ER[0] + 4 * k, ER[1] + 2 * k, 1); }, 5);
}

export const BEDROOM_SMALL_PAINTERS = {
  rattan_round_side_table: (g, S_, item) => rattanRoundSideTable(g, item),
  green_button_stool: (g, S_, item) => greenButtonStool(g, item),
  wall_sconce_frill: (g, S_, item) => wallSconceFrill(g, item),
  // ⑬ 깅엄 방석 탑: 방석 셋 (아래부터 쌓음 · 엇갈리게 살짝 돌림)
  gingham_cushion_stack: (g, S_, item) => {
    const W = 640, T = 136, D = 150;
    drawGinghamCushion(g, item.colors, CX + 4, 930, W, T, D, 12);
    drawGinghamCushion(g, item.colors, CX + 18, 930 - T, W, T, D, -24);
    drawGinghamCushion(g, item.colors, CX - 10, 930 - T * 2, W, T, D, 18);
  },
  // ⑲ 깅엄 방석: 같은 방석 하나 (크게)
  gingham_cushion: (g, S_, item) => drawGinghamCushion(g, item.colors, CX, 928, 780, 190, 165, 14),
};
