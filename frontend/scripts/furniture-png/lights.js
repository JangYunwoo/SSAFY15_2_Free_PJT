// 논현 가구 그림 [조명·장식]: 옐로 · 화이트 초승달 조명 · 보름달 조명 · 별 가랜드 · 드라이플라워 스웨그
//  조명은 뒤에 넓은 빛 번짐(glow) + 가장자리 번짐(그림자 흐림) · 늘 켜진 모습
import { TAU, BASE_Y, hex, rgba, mix, rnd, rrect, poly, vgrad, OUTLINE, shine, ellipse, glow } from './kit.js';

const CX = 512;

// 지금 경로를 세로 그라데이션으로 칠 + 테두리
function fillPath(g, y0, y1, light, shade, o, w = 6) {
  g.fillStyle = vgrad(g, y0, y1, [[0, light], [1, shade]]); g.fill();
  if (o) { g.lineJoin = 'round'; g.strokeStyle = o; g.lineWidth = w; g.stroke(); }
}
// 점 목록을 부드러운 곡선 경로로 (중점 2차 곡선)
function curvePath(g, pts) {
  g.beginPath(); g.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  g.lineTo(...pts[pts.length - 1]);
}
// 테두리 있는 줄 (끈 · 줄기 · 리본 꼬리)
function rope(g, pts, w, c, o = OUTLINE(c), ow = 4) {
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  curvePath(g, pts); g.strokeStyle = o; g.lineWidth = w + ow * 2; g.stroke();
  curvePath(g, pts); g.strokeStyle = c; g.lineWidth = w; g.stroke();
  g.restore();
}
// 통통한 별 경로 (다섯 뿔 · 위 뿔이 rot 만큼 기욺)
function starPath(g, x, y, R, ri, rot = 0) {
  const pts = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + rot + (i * Math.PI) / 5, r = i % 2 ? ri : R; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); }
  poly(g, pts);
}
// 도톰한 별: 옆 두께(아래 그늘) → 앞면 (위 밝음 → 아래 그늘) · 둥근 테두리 · 반짝
function star(g, x, y, R, rot, c, shade, o = OUTLINE(shade), lw = 5) {
  g.save(); g.lineJoin = 'round';
  starPath(g, x + R * 0.05, y + R * 0.1, R, R * 0.52, rot); g.fillStyle = shade; g.fill(); g.strokeStyle = o; g.lineWidth = lw; g.stroke();
  starPath(g, x, y, R, R * 0.52, rot); fillPath(g, y - R, y + R, hex(c, 30), mix(c, shade, 0.45), o, lw);
  starPath(g, x - R * 0.04, y - R * 0.04, R * 0.42, R * 0.24, rot); g.fillStyle = rgba('#ffffff', 0.35); g.fill();
  ellipse(g, x - R * 0.28, y - R * 0.22, R * 0.11, R * 0.07, 'rgba(255,255,255,0.8)', -0.6);
  g.restore();
}
// 천장 받침 · 고리 (x 위치)
function ceilingHook(g, x, c) {
  g.beginPath(); rrect(g, x - 42, 50, 84, 20, 7); fillPath(g, 50, 70, hex(c, 40), c, OUTLINE(c), 5);
  g.beginPath(); rrect(g, x - 12, 66, 24, 30, 8); fillPath(g, 66, 96, hex(c, 30), hex(c, -10), OUTLINE(c), 5);
}

// 초승달 윤곽: 중심 (cx, cy) 반지름 R 원에서 ang 쪽으로 d 비킨 반지름 r 원을 뺌 · 바깥 호 · 안쪽 호 · 가운데 줄 · 두 뿔끝
function crescentPts(cx, cy, R, r, d, ang, n = 64) {
  const ox = d * Math.cos(ang), oy = d * Math.sin(ang), a = (d * d + R * R - r * r) / (2 * d), al = Math.acos(a / R);
  const inner = (p) => { const dot = Math.cos(p) * ox + Math.sin(p) * oy; return dot + Math.sqrt(dot * dot - d * d + r * r); };
  const P = (p, rr) => [cx + Math.cos(p) * rr, cy + Math.sin(p) * rr];
  const outer = [], innerA = [], mid = [];
  for (let i = 0; i <= n; i++) {
    const p = ang + al + ((Math.PI * 2 - al * 2) * i) / n, s = inner(p);
    outer.push(P(p, R)); innerA.push(P(p, s)); mid.push(P(p, (R + s) / 2));
  }
  return { outer, inner: innerA, mid, tips: [outer[0], outer[n]] };
}
const pathOf = (g, c, dx = 0, dy = 0) => poly(g, [...c.outer, ...c.inner.slice().reverse()].map(([x, y]) => [x + dx, y + dy]));
const line = (g, pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };

// ①② 초승달 조명: 천장 받침 → 가는 줄 → 위 뿔끝 · 통통한 초승달 (위왼쪽이 파임 · 오른쪽 옆 두께) · 뿔끝에 매단 작은 별 · 빛 번짐
function crescentLamp(g, [MOON, SHADE, STAR, CORD], cool) {
  const R = 300, C = crescentPts(CX - 4, 628, R, R * 0.82, R * 0.5, (-Math.PI * 3) / 4), [top] = C.tips;
  const O = cool ? '#9a9eae' : mix(OUTLINE(SHADE), SHADE, 0.15), G = cool ? '#dfe6ff' : '#ffe98a', HI = mix(MOON, '#ffffff', 0.65);
  // 빛 번짐 (뒤)
  glow(g, CX + 50, 680, 470, G, cool ? 0.6 : 0.55);
  // 줄 · 천장 받침
  ceilingHook(g, top[0], CORD);
  line(g, [[top[0], 96], [top[0], top[1] + 6]], 9, OUTLINE(CORD)); line(g, [[top[0], 96], [top[0], top[1] + 6]], 4, hex(CORD, 30));
  // 옆 두께: 뒤로 쓸어 낸 띠 (오른쪽 위로) · 바깥 테두리 먼저 → 칠
  const SW = [[0, 0], [7, -4], [14, -8], [21, -12], [28, -16]];
  g.save(); g.lineJoin = 'round';
  g.shadowColor = rgba(G, 0.9); g.shadowBlur = 50;
  for (const [dx, dy] of SW) { pathOf(g, C, dx, dy); g.strokeStyle = O; g.lineWidth = 12; g.stroke(); }
  g.shadowBlur = 0;
  for (const [dx, dy] of SW) { pathOf(g, C, dx, dy); g.fillStyle = mix(SHADE, MOON, 0.25); g.fill(); }
  g.restore();
  // 앞면: 바탕 → 바깥 가장자리 그늘 → 가운데 줄 따라 볼록한 빛 → 안쪽 가장자리 밝은 띠
  pathOf(g, C); g.fillStyle = MOON; g.fill();
  g.save(); pathOf(g, C); g.clip();
  line(g, C.outer, 120, rgba(SHADE, 0.55)); line(g, C.outer, 60, rgba(hex(SHADE, -12), 0.5));
  line(g, C.inner, 40, rgba(SHADE, 0.35));
  const midIn = C.mid.map(([x, y], i) => [x * 0.75 + C.inner[i][0] * 0.25, y * 0.75 + C.inner[i][1] * 0.25]);
  for (const [w, a] of [[110, 0.25], [70, 0.35], [36, 0.45]]) line(g, midIn.slice(4, -4), w, rgba(HI, a));
  line(g, C.inner.slice(6, -6).map(([x, y]) => [x + 6, y + 6]), 10, rgba('#ffffff', 0.45));
  g.restore();
  pathOf(g, C); g.lineJoin = 'round'; g.strokeStyle = O; g.lineWidth = 7; g.stroke();
  // 반짝 (왼아래 볼록한 곳)
  const sp = midIn.slice(14, 24);
  line(g, sp, 14, 'rgba(255,255,255,0.55)');
  ellipse(g, midIn[28][0], midIn[28][1], 9, 7, 'rgba(255,255,255,0.75)');
  // 뿔끝 매듭 · 매단 별 (파인 곳 안쪽)
  const sy = top[1] + 150;
  line(g, [[top[0], top[1]], [top[0], sy - 40]], 7, OUTLINE(CORD)); line(g, [[top[0], top[1]], [top[0], sy - 40]], 3, hex(CORD, 30));
  g.beginPath(); g.arc(top[0], top[1] + 4, 13, 0, TAU); fillPath(g, top[1] - 9, top[1] + 17, hex(SHADE, 20), hex(SHADE, -20), O, 5);
  glow(g, top[0], sy, 110, G, 0.5);
  star(g, top[0], sy, 50, 0.15, STAR, cool ? hex(STAR, -40) : hex(STAR, -45), cool ? '#7e8494' : OUTLINE(hex(STAR, -20)));
  // 앞에 살짝 덮는 가장자리 빛
  g.save(); g.globalCompositeOperation = 'lighter'; glow(g, CX + 70, 700, 330, G, 0.12); g.restore();
}

export const LIGHT_PAINTERS = {
  yellow_crescent_lamp: (g, S, item) => crescentLamp(g, item.colors, false),
  white_crescent_lamp: (g, S, item) => crescentLamp(g, item.colors, true),

  // ③ 보름달 조명: 낮은 둥근 받침 위 큰 공 · 옅은 분화구 얼룩 · 둘레 빛 번짐
  full_moon_lamp: (g, S, item) => {
    const [MOON, CRATER, LIGHT] = item.colors, BASE = '#c9a96a', R = 375, cy = BASE_Y - 48 - R + 14, O = mix(OUTLINE(CRATER), CRATER, 0.3);
    glow(g, CX, cy, 505, LIGHT, 0.75);
    glow(g, CX, cy, 440, '#ffe9a8', 0.35);
    // 받침: 둥근 판 (윗면 타원 · 옆) · 오목한 컵
    const by = BASE_Y - 34;
    g.beginPath(); g.ellipse(CX, by + 14, 205, 40, 0, 0, Math.PI); g.lineTo(CX - 205, by); g.ellipse(CX, by, 205, 40, 0, Math.PI, 0, true); g.closePath();
    fillPath(g, by - 40, by + 54, hex(BASE, 10), hex(BASE, -40), OUTLINE(BASE), 6);
    g.beginPath(); g.ellipse(CX, by, 205, 40, 0, 0, TAU); fillPath(g, by - 40, by + 40, hex(BASE, 40), hex(BASE, 10), OUTLINE(BASE), 6);
    g.beginPath(); g.ellipse(CX, by - 10, 150, 28, 0, 0, TAU); fillPath(g, by - 38, by + 18, hex(BASE, 20), hex(BASE, -20), OUTLINE(BASE), 5);
    // 공: 가장자리 빛 번짐 → 둥근 음영
    g.save(); g.shadowColor = rgba(LIGHT, 1); g.shadowBlur = 70;
    g.beginPath(); g.arc(CX, cy, R, 0, TAU); g.fillStyle = MOON; g.fill(); g.restore();
    const rg = g.createRadialGradient(CX - 110, cy - 130, 30, CX, cy, R);
    rg.addColorStop(0, mix(LIGHT, '#ffffff', 0.4)); rg.addColorStop(0.45, mix(MOON, LIGHT, 0.5)); rg.addColorStop(0.85, MOON); rg.addColorStop(1, mix(MOON, CRATER, 0.7));
    g.beginPath(); g.arc(CX, cy, R, 0, TAU); g.fillStyle = rg; g.fill();
    // 분화구 · 바다 얼룩: 부드러운 가장자리 (공 안으로 잘라 그림)
    g.save(); g.beginPath(); g.arc(CX, cy, R - 2, 0, TAU); g.clip();
    const blot = (x, y, rx, ry, a, rot = 0) => {
      g.save(); g.translate(x, y); g.rotate(rot); g.scale(1, ry / rx);
      const cc = mix(CRATER, '#d89a58', 0.25), gr = g.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx); gr.addColorStop(0, rgba(cc, a)); gr.addColorStop(0.6, rgba(cc, a * 0.7)); gr.addColorStop(1, rgba(cc, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, TAU); g.fill(); g.restore();
    };
    // 큰 얼룩 (바다)
    [[-120, -60, 150, 95, 0.6, 0.5], [60, 110, 170, 90, 0.55, -0.3], [150, -150, 90, 70, 0.5, 0.2], [-210, 170, 110, 70, 0.5, 0.8], [-40, -230, 100, 50, 0.4, 0], [230, 60, 70, 110, 0.45, 0.3], [-60, 250, 90, 50, 0.4, 0.1]].forEach(([x, y, rx, ry, a, rot]) => blot(CX + x, cy + y, rx, ry, a, rot));
    // 작은 분화구: 얼룩 + 아래 밝은 테 · 위 짙은 테
    for (let i = 0; i < 12; i++) {
      const ang = rnd(i, 1) * TAU, dist = Math.sqrt(rnd(i, 2)) * (R - 50), x = CX + Math.cos(ang) * dist, y = cy + Math.sin(ang) * dist, r = 14 + rnd(i, 3) * 30;
      blot(x, y, r, r * 0.85, 0.5);
      g.save(); g.lineCap = 'round';
      g.strokeStyle = rgba(hex(CRATER, -25), 0.2); g.lineWidth = 3; g.beginPath(); g.arc(x, y, r * 0.6, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
      g.strokeStyle = rgba('#ffffff', 0.3); g.lineWidth = 3; g.beginPath(); g.arc(x, y, r * 0.6, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
      g.restore();
    }
    // 가장자리 안쪽 은은한 그늘 고리 · 위왼쪽 빛
    g.strokeStyle = rgba(CRATER, 0.45); g.lineWidth = 34; g.beginPath(); g.arc(CX, cy, R - 6, 0, TAU); g.stroke();
    g.restore();
    g.beginPath(); g.arc(CX, cy, R, 0, TAU); g.strokeStyle = O; g.lineWidth = 6; g.stroke();
    g.save(); g.lineCap = 'round'; g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 16; g.beginPath(); g.arc(CX, cy, R - 46, Math.PI * 1.08, Math.PI * 1.32); g.stroke(); g.restore();
    ellipse(g, CX - 178, cy - 248, 12, 9, 'rgba(255,255,255,0.8)');
    // 앞에 살짝 덮는 빛
    g.save(); g.globalCompositeOperation = 'lighter'; glow(g, CX - 40, cy - 40, 360, LIGHT, 0.15); g.restore();
  },

  // ④ 별 가랜드: 양 끝 압정 · 가운데로 살짝 처진 줄 · 노란 별 다섯 (짧은 고리로 대롱 · 살짝씩 기욺)
  star_garland: (g, S, item) => {
    const [CORD, STAR, SHADE] = item.colors, X0 = 86, X1 = 938, Y = 410, SAG = 70;
    const yAt = (x) => Y + SAG * (1 - ((x - CX) / ((X1 - X0) / 2)) ** 2);
    const pts = Array.from({ length: 21 }, (_, i) => { const x = X0 + ((X1 - X0) * i) / 20; return [x, yAt(x)]; });
    rope(g, pts, 7, hex(CORD, 20), OUTLINE(CORD), 3);
    // 압정
    for (const x of [X0, X1]) {
      g.beginPath(); g.arc(x, Y, 22, 0, TAU); fillPath(g, Y - 22, Y + 22, '#9a9aa2', '#5a5a62', '#3a3a40', 5);
      ellipse(g, x - 7, Y - 7, 7, 5, 'rgba(255,255,255,0.7)');
    }
    // 별: 고리 → 위 뿔끝
    for (let i = 0; i < 5; i++) {
      const x = CX + (i - 2) * 170, y = yAt(x), R = 76, rot = (rnd(i, 1) - 0.5) * 0.35, cy = y + 24 + R;
      g.save(); g.lineWidth = 5; g.strokeStyle = OUTLINE(CORD); g.beginPath(); g.ellipse(x, y + 10, 8, 14, 0, 0, TAU); g.stroke(); g.restore();
      star(g, x + Math.sin(rot) * R, cy + (1 - Math.cos(rot)) * R, R, rot, STAR, SHADE, OUTLINE(SHADE), 6);
    }
  },

  // ⑤ 드라이플라워 스웨그: 못 · 끈 고리 · 위로 솟은 줄기 (끝에 잎) · 파란 리본 매듭 · 아래로 둥근 꽃송이 (보라 · 연보라 · 흰) · 은빛 잎
  dried_flower_swag: (g, S, item) => {
    const [F1, F2, F3, LEAF, RIB] = item.colors, STEM = '#7a9668', TIE = 330, BOT = 932;
    // 못 · 끈 고리 (줄기 뒤)
    g.beginPath(); g.arc(CX, 196, 15, 0, TAU); fillPath(g, 181, 211, '#a2a2aa', '#5a5a62', '#3a3a40', 5);
    for (const s of [-1, 1]) rope(g, [[CX, 200], [CX + s * 22, 260], [CX + s * 26, TIE]], 5, RIB, OUTLINE(RIB), 3);
    // 줄기: 묶은 곳에서 위로 부채 · 끝 잎
    const leafAt = (x, y, ang, len, wid, c) => {
      g.save(); g.translate(x, y); g.rotate(ang);
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.3, -wid, len * 0.75, -wid * 0.8, len, 0); g.bezierCurveTo(len * 0.75, wid * 0.8, len * 0.3, wid, 0, 0); g.closePath();
      fillPath(g, -wid, wid, hex(c, 26), hex(c, -24), OUTLINE(c), 4);
      g.strokeStyle = rgba(hex(c, -40), 0.5); g.lineWidth = 2.5; g.beginPath(); g.moveTo(len * 0.1, 0); g.lineTo(len * 0.85, 0); g.stroke();
      g.restore();
    };
    for (let i = 0; i < 7; i++) {
      const t = (i - 3) / 3, tx = CX + t * 105, ty = 92 + Math.abs(t) * 50 + rnd(i) * 18;
      rope(g, [[CX + t * 18, TIE + 10], [CX + t * 50, (TIE + ty) / 2 + 10], [tx, ty]], 9, STEM, OUTLINE(STEM), 3);
      if (i % 2 === 0) for (const s of [-1, 1]) leafAt(tx, ty + 18, -Math.PI / 2 + s * 0.55 + t * 0.3, 62, 13, i % 4 ? LEAF : '#a6bca0');
      else leafAt(tx, ty + 6, -Math.PI / 2 + t * 0.25, 52, 12, LEAF);
    }
    // 꽃송이 속 (물방울 모양 · 짙은 초록)
    const shape = (k = 1) => {
      g.beginPath(); g.moveTo(CX - 30 * k, TIE + 20);
      g.bezierCurveTo(CX - 120 * k, 470, CX - 225 * k, 600, CX - 220 * k, 730);
      g.bezierCurveTo(CX - 215 * k, 860, CX - 110 * k, BOT, CX, BOT);
      g.bezierCurveTo(CX + 110 * k, BOT, CX + 215 * k, 860, CX + 220 * k, 730);
      g.bezierCurveTo(CX + 225 * k, 600, CX + 120 * k, 470, CX + 30 * k, TIE + 20); g.closePath();
    };
    shape(); fillPath(g, TIE, BOT, '#7e9a6c', '#4e6640', OUTLINE('#5e7a50'), 6);
    // 은빛 잎: 송이 둘레 밖으로 삐죽 (꽃 뒤)
    for (let i = 0; i < 16; i++) {
      const t = i / 15, y = 430 + t * 440, half = 40 + Math.sin(Math.PI * Math.min(1, (y - TIE) / (BOT - 60 - TIE))) * 180, s = i % 2 ? 1 : -1;
      leafAt(CX + s * (half - 20), y, s > 0 ? 0.6 + rnd(i, 2) * 0.6 : Math.PI - 0.6 - rnd(i, 2) * 0.6, 72 + rnd(i, 3) * 26, 15, i % 3 ? '#a6bca0' : LEAF);
    }
    shape(0.97); fillPath(g, TIE, BOT, '#7e9a6c', '#4e6640');
    // 꽃: 둥근 송이 (겹꽃잎 호) · 뒤 → 앞 순서
    const flowers = [], wAt = (y) => 30 + Math.sin(Math.PI * Math.min(1, (y - TIE) / (BOT - 40 - TIE))) * 175;
    for (let row = 0, y = 405; y < 905; row++, y += 40) {
      const w = wAt(y) - 22, n = Math.max(1, Math.round((w * 2) / 62));
      for (let k = 0; k < n; k++) {
        const i = row * 20 + k, x = CX + (n === 1 ? 0 : -w + (2 * w * k) / (n - 1)) + (rnd(i, 2) - 0.5) * 22;
        flowers.push([x, y + (rnd(i, 1) - 0.5) * 20, 34 + rnd(i, 3) * 14 - (900 - y) * 0.02, [F1, F2, F3][Math.floor(rnd(i, 5) * 2.999)], 1 - Math.abs(x - CX) / (w + 30)]);
      }
    }
    flowers.sort((a, b) => a[4] - b[4]).forEach(([x, y, r, c]) => {
      const sh = c === F3 ? '#c8c6d4' : hex(c, -40), o = c === F3 ? '#8a8a9a' : OUTLINE(c);
      g.beginPath(); g.arc(x, y, r, 0, TAU); fillPath(g, y - r, y + r, hex(c, 22), sh, o, 4);
      g.save(); g.lineCap = 'round'; g.strokeStyle = rgba(hex(sh, -20), 0.55); g.lineWidth = 3;
      for (const [k, a0] of [[0.72, 0.3], [0.48, 2.2], [0.26, 4.1]]) { g.beginPath(); g.arc(x + r * 0.05, y + r * 0.08, r * k, a0, a0 + 3.4); g.stroke(); }
      g.restore();
      ellipse(g, x + r * 0.05, y + r * 0.08, r * 0.14, r * 0.12, c === F3 ? '#c8bc96' : hex(c, -70));
      ellipse(g, x - r * 0.38, y - r * 0.42, r * 0.16, r * 0.1, 'rgba(255,255,255,0.6)', -0.6);
    });
    // 리본: 감은 띠 · 고리 둘 · 꼬리 둘 · 매듭
    const RO = OUTLINE(RIB);
    for (const s of [-1, 1]) rope(g, [[CX + s * 10, TIE + 12], [CX + s * 40, TIE + 60], [CX + s * 34, TIE + 110]], 22, hex(RIB, -10), RO, 4);
    g.beginPath(); rrect(g, CX - 44, TIE - 18, 88, 40, 14); fillPath(g, TIE - 18, TIE + 22, hex(RIB, 30), hex(RIB, -20), RO, 5);
    for (const s of [-1, 1]) {
      g.save(); g.translate(CX + s * 52, TIE - 8); g.rotate(s * -0.3);
      g.beginPath(); g.ellipse(0, 0, 52, 30, 0, 0, TAU); fillPath(g, -30, 30, hex(RIB, 40), hex(RIB, -15), RO, 5);
      g.beginPath(); g.ellipse(s * 4, 4, 26, 11, 0, 0, TAU); g.fillStyle = hex(RIB, -45); g.fill();
      g.restore();
    }
    g.beginPath(); g.arc(CX, TIE - 4, 22, 0, TAU); fillPath(g, TIE - 26, TIE + 18, hex(RIB, 45), hex(RIB, -10), RO, 5);
    shine(g, CX - 8, TIE - 14, CX + 4, TIE - 18, 6, 0.6);
  },
};
