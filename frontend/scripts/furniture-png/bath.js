// 논현 가구 그림 [욕실·세탁]: 드럼 세탁기 · 샤워 부스 · 벽걸이 샤워기 · 수건걸이
//  정면에서 살짝 위 · 오른쪽에서 본 비스듬한 투영 (윗면 띠 + 오른쪽 옆면) · 3D 모형과 같은 치수(m)로 그림
import { S, TAU, BASE_Y, hex, rgba, mix, poly, vgrad, hgrad, shine } from './kit.js';

const OX = 0.2, OY = 0.46;
// 투영: 뒤(-z)로 갈수록 위 · 오른쪽 · k = 1m 의 픽셀 · (zf 앞면 · yb 높이) 가 BASE_Y · dx 가로 맞춤 (px)
//  ox · oy: 비스듬한 정도 (샤워 부스처럼 깊은 물건은 덜 기울여 안이 보이게)
const proj = (k, zf, yb = 0, dx = 0, ox = OX, oy = OY) => Object.assign((x, y, z) => [S / 2 + dx + k * (x + (zf - z) * ox), BASE_Y - k * (y - yb + (zf - z) * oy)], { ox });
// 흰 · 금속 물건 짙은 선 (차가운 회색)
const COOL = (c) => mix(hex(c, -120), '#1e2632', 0.3);
// 면 색: 앞 (위 밝음 → 아래 그늘) · 윗면 (가장 밝음) · 옆 (어두움)
const tone = (c, line, d = 1) => ({ front: [hex(c, 14 * d), hex(c, -14 * d)], top: [hex(c, 30 * d), hex(c, 14 * d)], side: [hex(c, -22 * d), hex(c, -40 * d)], line });
const fillOf = (g, f, y0, y1) => (Array.isArray(f) ? vgrad(g, y0, y1, [[0, f[0]], [1, f[1]]]) : f);
function facePath(g, pts, fill, line, lw = 2.5) {
  poly(g, pts);
  const ys = pts.map((p) => p[1]);
  g.fillStyle = fillOf(g, fill, Math.min(...ys), Math.max(...ys)); g.fill();
  if (line) { g.lineJoin = 'round'; g.strokeStyle = line; g.lineWidth = lw; g.stroke(); }
}
// 상자 하나: 오른쪽 옆면 → 윗면 → 앞면
function cube(g, P, [x0, x1], [y0, y1], [z0, z1], c, { side = true, top = true, front = true, lw } = {}) {
  if (side) facePath(g, [P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)], c.side, c.line, lw);
  if (top) facePath(g, [P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)], c.top, c.line, lw);
  if (front) facePath(g, [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], c.front, c.line, lw);
}
const frontRect = (P, x0, x1, y0, y1, z) => [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)];
const sideRect = (P, x, y0, y1, z0, z1) => [P(x, y0, z1), P(x, y0, z0), P(x, y1, z0), P(x, y1, z1)];
// 바깥 테두리: 따로 그린 그림을 둘레로 번지게 찍어 짙은 선 → 위에 원본
function outlined(g, color, w, draw) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const art = mk(), ring = mk(), r = ring.getContext('2d');
  draw(art.getContext('2d'));
  for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; r.drawImage(art, Math.cos(a) * w, Math.sin(a) * w); }
  r.globalCompositeOperation = 'source-in'; r.fillStyle = color; r.fillRect(0, 0, S, S);
  g.drawImage(ring, 0, 0); g.drawImage(art, 0, 0);
}
// 둥근 단추 · 꼭지 (왼쪽 위 반짝)
function knob(g, x, y, r, c, line = COOL(c)) {
  g.beginPath(); g.arc(x, y, r, 0, TAU);
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gr.addColorStop(0, hex(c, 60)); gr.addColorStop(0.6, c); gr.addColorStop(1, hex(c, -45));
  g.fillStyle = gr; g.fill(); g.strokeStyle = line; g.lineWidth = 3; g.stroke();
}
// 굵은 관 (짙은 선 → 색 → 위 반짝 줄): 점 목록 또는 베지어
function pipe(g, pts, c, w, { line = COOL(c), hi = 0.45, curve = false, smooth = false } = {}) {
  const path = () => {
    g.beginPath(); g.moveTo(...pts[0]);
    // smooth: 점 사이 가운데를 지나는 부드러운 곡선
    if (smooth) { for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2); g.lineTo(...pts[pts.length - 1]); }
    else if (curve) for (let i = 1; i + 2 < pts.length + 1; i += 3) g.bezierCurveTo(...pts[i], ...pts[i + 1], ...pts[i + 2]);
    else pts.slice(1).forEach((p) => g.lineTo(...p));
  };
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [col, lw] of [[line, w + 6], [c, w]]) { g.strokeStyle = col; g.lineWidth = lw; path(); g.stroke(); }
  if (hi) { g.save(); g.translate(-w * 0.18, -w * 0.18); g.strokeStyle = rgba('#ffffff', hi); g.lineWidth = Math.max(2, w * 0.22); path(); g.stroke(); g.restore(); }
}
// 세운 원기둥 (x · z 자리 · y0 → y1 · 반지름 r m): 둥근 막대 + 가로 음영
function rod(g, P, x, y0, y1, z, r, c, k) {
  const [ax, ay] = P(x, y1, z), [, by] = P(x, y0, z), R = r * k;
  g.beginPath(); g.roundRect(ax - R, ay - R * 0.4, R * 2, by - ay + R * 0.8, R);
  g.fillStyle = hgrad(g, ax - R, ax + R, [[0, hex(c, -30)], [0.3, hex(c, 40)], [0.6, c], [1, hex(c, -50)]]); g.fill();
  g.strokeStyle = COOL(c); g.lineWidth = 3; g.stroke();
}
// 누운 원기둥 (x 방향 · y · z · 반지름 r m)
function bar(g, P, x0, x1, y, z, r, c, k) {
  const [ax, ay] = P(x0, y, z), [bx] = P(x1, y, z), R = r * k;
  g.beginPath(); g.roundRect(ax - R * 0.4, ay - R, bx - ax + R * 0.8, R * 2, R);
  g.fillStyle = vgrad(g, ay - R, ay + R, [[0, hex(c, 40)], [0.35, hex(c, 14)], [1, hex(c, -45)]]); g.fill();
  g.strokeStyle = COOL(c); g.lineWidth = 3; g.stroke();
}
// 바닥과 나란한 둥근 판 (x · z 가운데 · 아래 y0 → 위 y1 · 반지름 r): 옆 띠 + 윗면
function disc(g, P, cx, y0, y1, cz, r, c, { topFill, line = COOL(c) } = {}) {
  const at = (a, y) => P(cx + r * Math.cos(a), y, cz + r * Math.sin(a)), a1 = Math.atan2(-P.ox, 1), N = 40, pts = [];
  for (let i = 0; i <= N; i++) pts.push(at(a1 + (i / N) * Math.PI, y0));
  for (let i = 0; i <= N; i++) pts.push(at(a1 + Math.PI + (i / N) * Math.PI, y1));
  facePath(g, pts, [hex(c, -10), hex(c, -50)], line, 3);
  const top = Array.from({ length: N }, (_, i) => at((i / N) * TAU, y1));
  facePath(g, top, topFill ?? [hex(c, 40), hex(c, 8)], line, 3);
  return top;
}
// 두루마리 (z 방향으로 누운 원기둥 · 앞면 z1 · 뒷면 z0): 뒤 원 → 몸통 → 앞 원
function rollZ(g, P, x, y, z0, z1, r, c, k, line) {
  const [fx, fy] = P(x, y, z1), [bx, by] = P(x, y, z0), R = r * k;
  const ax = bx - fx, ay = by - fy, L = Math.hypot(ax, ay), nx = -ay / L * R, ny = ax / L * R;
  const gr = g.createLinearGradient(fx - nx, fy - ny, fx + nx, fy + ny);
  gr.addColorStop(0, hex(c, 6)); gr.addColorStop(0.35, '#ffffff'); gr.addColorStop(1, hex(c, -46));
  g.beginPath(); g.arc(bx, by, R, 0, TAU); g.fillStyle = gr; g.fill(); g.strokeStyle = line; g.lineWidth = 3; g.stroke();
  poly(g, [[fx + nx, fy + ny], [bx + nx, by + ny], [bx - nx, by - ny], [fx - nx, fy - ny]]);
  g.fillStyle = gr; g.fill();
  g.strokeStyle = line; g.lineWidth = 3;
  g.beginPath(); g.moveTo(fx + nx, fy + ny); g.lineTo(bx + nx, by + ny); g.moveTo(fx - nx, fy - ny); g.lineTo(bx - nx, by - ny); g.stroke();
  return [fx, fy, R];
}

export const BATH_PAINTERS = {
  // ⑩ 드럼 세탁기: 흰 네모 몸통 · 위 앞 조작부 (세제 서랍 · 다이얼 · 표시창 · 단추) · 둥근 유리문 · 아래 필터 덮개
  drum_washer: (g, S_, item) => {
    const [body, shade, rim, gl, panel] = item?.colors ?? ['#f6f6f4', '#dcdcd8', '#b8bcc2', '#3a3e48', '#8a8e96'];
    const k = 700, zf = 0.32, P = proj(k, zf, 0, -k * 0.64 * OX / 2);
    const LN = '#a2a6ae', T = tone(body, LN), SH = tone(shade, LN);
    outlined(g, COOL(body), 6, (g) => {
      cube(g, P, [-0.32, 0.32], [0, 0.06], [-0.29, 0.29], SH);
      cube(g, P, [-0.35, 0.35], [0.06, 0.85], [-0.32, 0.32], T);
      cube(g, P, [-0.35, 0.35], [0.85, 0.885], [-0.32, 0.32], { ...T, top: [hex(body, 10), hex(shade, 4)] });
      shine(g, ...P(-0.3, 0.885, 0.3), ...P(0.18, 0.885, 0.3), 5, 0.6);
      // 조작부 띠 · 세제 서랍 · 다이얼 · 표시창 · 단추
      facePath(g, frontRect(P, -0.33, 0.33, 0.715, 0.835, zf), [hex(shade, 10), hex(shade, -14)], LN);
      facePath(g, frontRect(P, -0.3, -0.1, 0.735, 0.815, zf), T.front, LN);
      facePath(g, frontRect(P, -0.25, -0.15, 0.785, 0.798, zf), hex(panel, 10));
      knob(g, ...P(-0.01, 0.775, zf), 0.046 * k, panel);
      g.beginPath(); g.arc(...P(-0.01, 0.775, zf), 0.026 * k, 0, TAU); g.strokeStyle = rgba('#ffffff', 0.4); g.lineWidth = 3; g.stroke();
      facePath(g, frontRect(P, 0.065, 0.195, 0.75, 0.81, zf), ['#3a3e48', '#22262e'], '#1a1d22');
      for (const [x0, x1] of [[0.085, 0.115], [0.125, 0.155]]) facePath(g, frontRect(P, x0, x1, 0.768, 0.792, zf), '#8ad0e8');
      for (const x of [0.24, 0.29]) knob(g, ...P(x, 0.775, zf), 0.017 * k, panel);
      // 둥근 문: 그늘 → 바깥 테 → 안 테 → 짙은 유리 → 안쪽 통 고리 · 구멍 · 반짝 · 손잡이
      const [cx, cy] = P(0, 0.42, zf), R = 0.255 * k;
      g.beginPath(); g.arc(cx + 3, cy + 7, R + 2, 0, TAU); g.fillStyle = rgba('#5a5e66', 0.18); g.fill();
      g.beginPath(); g.arc(cx, cy, R, 0, TAU);
      g.fillStyle = vgrad(g, cy - R, cy + R, [[0, hex(rim, 40)], [0.5, rim], [1, hex(rim, -36)]]); g.fill(); g.strokeStyle = COOL(rim); g.lineWidth = 4; g.stroke();
      g.beginPath(); g.arc(cx, cy, R * 0.92, 0, TAU); g.strokeStyle = rgba('#ffffff', 0.5); g.lineWidth = 3; g.stroke();
      g.beginPath(); g.arc(cx, cy, 0.235 * k, 0, TAU);
      g.fillStyle = vgrad(g, cy - R, cy + R, [[0, hex(rim, -24)], [1, hex(rim, 30)]]); g.fill();
      g.beginPath(); g.arc(cx, cy, 0.195 * k, 0, TAU);
      const gg = g.createRadialGradient(cx - R * 0.25, cy - R * 0.3, R * 0.05, cx, cy, 0.2 * k);
      gg.addColorStop(0, hex(gl, 50)); gg.addColorStop(0.55, hex(gl, 10)); gg.addColorStop(1, hex(gl, -20));
      g.fillStyle = gg; g.fill(); g.strokeStyle = hex(gl, -26); g.lineWidth = 4; g.stroke();
      g.beginPath(); g.arc(cx, cy, 0.12 * k, 0, TAU); g.strokeStyle = rgba(hex(gl, 70), 0.6); g.lineWidth = 4; g.stroke();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU + 0.3; g.beginPath(); g.arc(cx + Math.cos(a) * 0.155 * k, cy + Math.sin(a) * 0.155 * k, 4, 0, TAU); g.fillStyle = rgba(hex(gl, 60), 0.55); g.fill(); }
      g.save(); g.strokeStyle = rgba('#ffffff', 0.7); g.lineCap = 'round'; g.lineWidth = 10;
      g.beginPath(); g.arc(cx, cy, 0.155 * k, Math.PI * 1.08, Math.PI * 1.38); g.stroke();
      g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, 0.155 * k, Math.PI * 1.46, Math.PI * 1.56); g.stroke(); g.restore();
      const [hx, hy] = P(0.215, 0.42, zf + 0.03);
      g.beginPath(); g.roundRect(hx - 0.02 * k, hy - 0.055 * k, 0.04 * k, 0.11 * k, 9);
      g.fillStyle = hgrad(g, hx - 14, hx + 14, [[0, hex(rim, 30)], [1, hex(rim, -30)]]); g.fill(); g.strokeStyle = COOL(rim); g.lineWidth = 3; g.stroke();
      // 아래 필터 덮개
      facePath(g, frontRect(P, -0.28, 0.28, 0.085, 0.155, zf), [hex(shade, 12), hex(shade, -4)], LN);
      knob(g, ...P(0.235, 0.12, zf), 0.018 * k, rim);
      // 옆면 세로 반짝
      shine(g, ...P(0.35, 0.8, 0.0), ...P(0.35, 0.3, 0.0), 6, 0.2);
    });
  },

  // ⑪ 샤워 부스: 흰 받침 · 뒤 흰 벽 (은색 샤워 기둥 · 해바라기 머리 · 손 샤워기 · 수전 · 선반) · 오른쪽 + 앞 반투명 유리 · 흰 기둥 · 지붕 · 손잡이
  shower_booth: (g, S_, item) => {
    const [frame, gc, metal] = item?.colors ?? ['#e8e8ea', '#dde6ea', '#b8bcc2'];
    const k = 370, h = 0.45, zf = h, P = proj(k, zf, 0, -k * 0.9 * 0.18 / 2, 0.18, 0.3), top = 1.94;
    const LN = '#9ea3ac', F = tone(frame, LN), wall = mix(frame, '#ffffff', 0.4), ML = COOL(metal);
    // ① 뒤: 받침 · 바닥 · 뒤 벽 · 뒤 기둥 · 샤워 기구
    outlined(g, COOL(frame), 6, (g) => {
      cube(g, P, [-h, h], [0, 0.1], [-h, h], F);
      facePath(g, [P(-0.4, 0.1, 0.4), P(0.4, 0.1, 0.4), P(0.4, 0.1, -0.4), P(-0.4, 0.1, -0.4)], [mix(frame, '#9aa0a8', 0.3), mix(frame, '#9aa0a8', 0.15)], LN, 2);
      g.beginPath(); g.ellipse(...P(0, 0.1, 0.05), 0.04 * k, 0.04 * k * OY, 0, 0, TAU); g.fillStyle = hex(metal, -30); g.fill();
      cube(g, P, [0.4, h], [0.1, top], [-h, -0.4], F);
      facePath(g, frontRect(P, -0.43, 0.43, 0.1, top, -0.42), [wall, hex(frame, -16)], LN);
      for (const y of [0.55, 1.0, 1.45]) { g.beginPath(); g.moveTo(...P(-0.41, y, -0.42)); g.lineTo(...P(0.41, y, -0.42)); g.strokeStyle = rgba('#a8acb4', 0.6); g.lineWidth = 2.5; g.stroke(); }
      for (const x of [-0.15, 0.15]) { g.beginPath(); g.moveTo(...P(x, 0.12, -0.42)); g.lineTo(...P(x, top - 0.02, -0.42)); g.strokeStyle = rgba('#a8acb4', 0.35); g.lineWidth = 2; g.stroke(); }
      // 선반 · 병 둘
      cube(g, P, [-0.37, -0.15], [1.14, 1.16], [-0.42, -0.32], tone(metal, ML));
      for (const [x, c, hh] of [[-0.3, '#bfe0e6', 0.12], [-0.22, '#f0c8d0', 0.09]]) {
        const [bx, by] = P(x, 1.16, -0.37), [, ty] = P(x, 1.16 + hh, -0.37), w = 0.03 * k;
        g.beginPath(); g.roundRect(bx - w, ty, w * 2, by - ty, 5); g.fillStyle = hgrad(g, bx - w, bx + w, [[0, hex(c, 20)], [1, hex(c, -30)]]); g.fill(); g.strokeStyle = COOL(c); g.lineWidth = 2.5; g.stroke();
        g.beginPath(); g.roundRect(bx - w * 0.5, ty - 8, w, 10, 3); g.fillStyle = '#ffffff'; g.fill(); g.stroke();
      }
      // 샤워 기둥 · 수전 · 호스 · 손 샤워기 · 팔 · 해바라기 머리
      const sx = 0.14, pz = -0.38;
      rod(g, P, sx, 0.95, 1.6, pz, 0.016, metal, k);
      const [mx, my] = P(sx, 0.95, pz + 0.01);
      g.beginPath(); g.roundRect(mx - 0.09 * k, my - 0.03 * k, 0.18 * k, 0.06 * k, 8);
      g.fillStyle = vgrad(g, my - 12, my + 12, [[0, hex(metal, 34)], [1, hex(metal, -36)]]); g.fill(); g.strokeStyle = ML; g.lineWidth = 3; g.stroke();
      for (const s of [-1, 1]) knob(g, mx + s * 0.1 * k, my, 0.028 * k, metal);
      pipe(g, [P(sx, 1.2, pz + 0.03), P(sx - 0.08, 1.05, pz + 0.06), P(sx - 0.06, 0.9, pz + 0.08), P(sx + 0.04, 0.93, pz + 0.04)], hex(metal, -40), 5, { curve: true, hi: 0.3 });
      pipe(g, [P(sx, 1.21, pz + 0.04), P(sx, 1.38, pz + 0.08)], metal, 0.035 * k);
      g.beginPath(); g.ellipse(...P(sx, 1.41, pz + 0.09), 0.042 * k, 0.03 * k, 0, 0, TAU); g.fillStyle = hex(metal, 10); g.fill(); g.strokeStyle = ML; g.lineWidth = 3; g.stroke();
      pipe(g, [P(sx, 1.6, pz), P(sx, 1.6, pz + 0.17)], metal, 0.026 * k, { hi: 0.35 });
      disc(g, P, sx, 1.57, 1.595, pz + 0.18, 0.11, metal);
    });
    // ② 유리: 오른쪽 옆 · 앞 (반투명 · 가장자리 짙고 가운데 옅음 · 흰 반짝 줄)
    const glassFace = (pts, x0, x1) => {
      poly(g, pts);
      g.fillStyle = hgrad(g, x0, x1, [[0, rgba(hex(gc, -30), 0.42)], [0.15, rgba(gc, 0.3)], [0.5, rgba(gc, 0.25)], [0.85, rgba(gc, 0.3)], [1, rgba(hex(gc, -40), 0.42)]]); g.fill();
      g.strokeStyle = rgba(COOL(gc), 0.6); g.lineWidth = 3; g.stroke();
    };
    const sidePts = sideRect(P, 0.435, 0.1, top, -0.43, 0.43);
    glassFace(sidePts, P(0.435, 0, 0.43)[0], P(0.435, 0, -0.43)[0]);
    const fr = frontRect(P, -0.43, 0.43, 0.1, top, 0.44);
    glassFace(fr, fr[0][0], fr[1][0]);
    // 반투명 띠 (살짝 뿌연 가운데 줄)
    poly(g, frontRect(P, -0.43, 0.43, 0.95, 1.35, 0.44)); g.fillStyle = rgba('#ffffff', 0.16); g.fill();
    for (const [x0, y0, x1, y1, w, a] of [[-0.36, 1.75, -0.12, 1.25, 18, 0.5], [-0.3, 1.82, -0.2, 1.62, 7, 0.55], [0.12, 0.8, 0.3, 0.42, 14, 0.4], [-0.38, 0.6, -0.28, 0.4, 7, 0.4]]) shine(g, ...P(x0, y0, 0.44), ...P(x1, y1, 0.44), w, a);
    shine(g, ...P(0.435, 1.7, 0.25), ...P(0.435, 1.2, -0.05), 12, 0.4);
    // ③ 앞: 기둥 · 앞 위아래 테 · 가운데 세로 테 · 손잡이 · 지붕
    outlined(g, COOL(frame), 6, (g) => {
      for (const x of [-h, 0.4]) cube(g, P, [x, x + 0.05], [0.1, top], [0.4, h], F);
      cube(g, P, [-0.4, 0.4], [0.1, 0.14], [0.405, 0.445], F);
      cube(g, P, [-0.4, 0.4], [top - 0.04, top], [0.405, 0.445], F);
      cube(g, P, [-0.035, -0.005], [0.14, top - 0.04], [0.41, 0.445], F);
      const [ax, ay] = P(0.07, 1.23, h + 0.02), [, by] = P(0.07, 0.87, h + 0.02);
      for (const y of [ay + 6, by - 6]) { g.beginPath(); g.roundRect(ax - 16, y - 5, 18, 10, 4); g.fillStyle = hex(metal, -20); g.fill(); }
      pipe(g, [[ax, ay], [ax, by]], metal, 0.03 * k, { hi: 0.55, line: hex(metal, -50) });
      cube(g, P, [-0.46, 0.46], [top, 2.0], [-0.46, 0.46], { ...F, top: [mix(frame, '#ffffff', 0.5), frame] });
      shine(g, ...P(-0.42, 2.0, 0.42), ...P(0.2, 2.0, 0.42), 4, 0.6);
      shine(g, ...P(-0.43, 1.8, h), ...P(-0.43, 0.3, h), 3, 0.5);
    });
  },

  // ⑫ 벽걸이 샤워기: 벽 받침판 · 세운 회색 봉 · 앞으로 꺾인 팔 끝 해바라기 머리 · 봉에 걸린 손 샤워기 · 아래 가로 수전 · 늘어진 호스
  wall_shower: (g, S_, item) => {
    const [metal, shade] = item?.colors ?? ['#6a6e76', '#4a4e56'];
    const k = 740, rz = -0.43, z0 = -0.5, P = proj(k, -0.2, 0.97, -17), ML = COOL(metal);
    outlined(g, mix(hex(shade, -50), '#1e2632', 0.3), 6, (g) => {
      // 벽 받침판 (둥근 판)
      for (const [x, y] of [[-0.1, 1.0], [0.1, 1.0], [0, 1.5], [0, 2.0]]) {
        const [px, py] = P(x, y, z0 + 0.01);
        g.beginPath(); g.arc(px, py, 0.045 * k, 0, TAU);
        g.fillStyle = vgrad(g, py - 34, py + 34, [[0, hex(shade, 30)], [1, hex(shade, -20)]]); g.fill(); g.strokeStyle = COOL(shade); g.lineWidth = 3; g.stroke();
      }
      // 고정쇠 (벽 → 봉)
      for (const y of [1.5, 2.0]) pipe(g, [P(0, y, z0 + 0.01), P(0, y, rz)], shade, 0.022 * k, { hi: 0.2 });
      for (const x of [-0.1, 0.1]) pipe(g, [P(x, 1.0, z0 + 0.01), P(x, 1.0, rz)], metal, 0.034 * k, { hi: 0.3 });
      // 세운 봉
      rod(g, P, 0, 1.0, 2.0, rz, 0.021, metal, k);
      // 가로 수전 · 양 끝 손잡이 · 아래 꼭지
      bar(g, P, -0.15, 0.15, 1.0, rz, 0.036, metal, k);
      cube(g, P, [0.045, 0.075], [0.92, 0.97], [rz - 0.015, rz + 0.015], tone(metal, ML));
      for (const s of [-1, 1]) {
        const [px, py] = P(s * 0.17, 1.0, rz);
        g.beginPath(); g.roundRect(px - 0.022 * k, py - 0.046 * k, 0.044 * k, 0.092 * k, 10);
        g.fillStyle = hgrad(g, px - 16, px + 16, [[0, hex(shade, 30)], [1, hex(shade, -24)]]); g.fill(); g.strokeStyle = COOL(shade); g.lineWidth = 3; g.stroke();
        pipe(g, [[px, py - 0.03 * k], [px, py - 0.085 * k]], metal, 0.022 * k, { hi: 0.4 });
      }
      // 호스 (봉 앞으로 늘어진 고리)
      pipe(g, [P(0, 1.48, rz + 0.03), P(0.02, 1.3, rz + 0.09), P(0.16, 1.0, rz + 0.13), P(0.12, 0.88, rz + 0.07), P(0.09, 0.85, rz + 0.04), P(0.07, 0.9, rz + 0.01), P(0.06, 0.93, rz)], shade, 0.022 * k, { hi: 0.3, smooth: true });
      // 손 샤워기: 봉에 낀 고정쇠 · 비스듬한 손잡이 · 앞을 보는 머리
      cube(g, P, [-0.028, 0.028], [1.585, 1.655], [rz - 0.02, rz + 0.035], tone(shade, COOL(shade)));
      pipe(g, [P(0, 1.47, rz + 0.03), P(0, 1.7, rz + 0.1)], metal, 0.04 * k, { hi: 0.45 });
      const [hx, hy] = P(0, 1.735, rz + 0.11);
      g.beginPath(); g.ellipse(hx, hy, 0.058 * k, 0.05 * k, 0, 0, TAU);
      g.fillStyle = vgrad(g, hy - 40, hy + 40, [[0, hex(metal, 40)], [1, hex(metal, -30)]]); g.fill(); g.strokeStyle = ML; g.lineWidth = 3; g.stroke();
      g.beginPath(); g.ellipse(hx, hy + 6, 0.042 * k, 0.034 * k, 0, 0, TAU); g.fillStyle = hex(shade, -10); g.fill();
      for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; g.beginPath(); g.arc(hx + Math.cos(a) * 15, hy + 6 + Math.sin(a) * 12, 2.6, 0, TAU); g.fillStyle = rgba('#ffffff', 0.45); g.fill(); }
      // 위: 꺾임 · 앞으로 뻗은 팔 · 해바라기 머리
      knob(g, ...P(0, 2.0, rz), 0.03 * k, metal, ML);
      pipe(g, [P(0, 2.0, rz), P(0, 2.0, rz + 0.22)], metal, 0.034 * k, { hi: 0.45 });
      knob(g, ...P(0, 2.0, rz + 0.22), 0.026 * k, metal, ML);
      pipe(g, [P(0, 2.0, rz + 0.22), P(0, 1.96, rz + 0.22)], metal, 0.03 * k, { hi: 0.3 });
      disc(g, P, 0, 1.922, 1.957, rz + 0.22, 0.13, metal, { topFill: [hex(metal, 46), hex(metal, 10)] });
      const [tx, ty] = P(-0.05, 1.957, rz + 0.2);
      g.beginPath(); g.ellipse(tx, ty, 0.06 * k, 0.018 * k, -0.1, 0, TAU); g.fillStyle = rgba('#ffffff', 0.4); g.fill();
    });
  },

  // ⑬ 수건걸이: 벽에 붙은 회색 철 선반 위 돌돌 만 흰 수건 둘 · 아래 가로봉에 걸린 하늘빛 수건
  towel_rack: (g, S_, item) => {
    const [metal, towel, hang] = item?.colors ?? ['#6a6e76', '#f6f6f4', '#dce4ea'];
    const k = 860, z0 = -0.5, zf = -0.22, Y = 1.5, by = Y - 0.38, bz = z0 + 0.13;
    const P = proj(k, -0.2, 0.828, -k * 0.03), ML = COOL(metal), M = tone(metal, ML), TL = mix(hex(towel, -100), '#3a4250', 0.3);
    outlined(g, mix(hex(metal, -60), '#1e2632', 0.3), 6, (g) => {
      // 벽 띠 · 양옆 세로 띠
      facePath(g, frontRect(P, -0.4, 0.4, Y - 0.025, Y + 0.025, z0 + 0.02), M.front, ML);
      for (const s of [-1, 1]) facePath(g, frontRect(P, s * 0.37 - 0.015, s * 0.37 + 0.015, Y - 0.42, Y + 0.02, z0 + 0.02), M.front, ML);
      // 걸린 수건 뒷자락 · 봉 팔 · 가로봉
      facePath(g, frontRect(P, -0.17, 0.17, by - 0.26, by, bz - 0.032), [mix(hang, '#8a96a4', 0.3), mix(hang, '#8a96a4', 0.45)], COOL(hang));
      for (const s of [-1, 1]) cube(g, P, [s * 0.37 - 0.011, s * 0.37 + 0.011], [by - 0.011, by + 0.011], [z0 + 0.02, bz], M);
      bar(g, P, -0.36, 0.36, by, bz, 0.015, metal, k);
      for (const s of [-1, 1]) knob(g, ...P(s * 0.37, by, bz + 0.005), 0.02 * k, metal, ML);
      // 걸린 수건: 봉 위로 접힌 둥근 머리 · 앞자락 (아래 살짝 물결) · 줄무늬 두 줄 · 결
      const hl = COOL(hang), [lx, ly] = P(-0.17, by - 0.36, bz + 0.033), [rx] = P(0.17, by, bz + 0.033), [, ty] = P(0, by + 0.005, bz + 0.033);
      g.beginPath(); g.moveTo(lx, ty); g.lineTo(rx, ty); g.lineTo(rx, ly);
      const st = (lx - rx) / 6;
      for (let i = 1; i <= 6; i++) { const x = rx + st * i; g.quadraticCurveTo(x - st / 2, ly + (i % 2 ? 8 : -2), x, ly); }
      g.closePath();
      g.fillStyle = vgrad(g, ty, ly, [[0, hex(hang, 12)], [1, hex(hang, -26)]]); g.fill(); g.strokeStyle = hl; g.lineWidth = 3; g.stroke();
      for (const y of [by - 0.3, by - 0.325]) facePath(g, frontRect(P, -0.17, 0.17, y - 0.007, y + 0.007, bz + 0.034), mix(hang, '#7a8ea4', 0.45));
      g.save(); poly(g, frontRect(P, -0.17, 0.17, by - 0.28, by, bz + 0.034)); g.clip();
      for (let i = 0; i < 7; i++) { const x = -0.15 + i * 0.05; g.beginPath(); g.moveTo(...P(x, by - 0.02, bz + 0.034)); g.lineTo(...P(x + 0.005, by - 0.28, bz + 0.034)); g.strokeStyle = rgba(hex(hang, -50), 0.18); g.lineWidth = 3; g.stroke(); }
      g.restore();
      const [fx, fy] = P(0, by + 0.005, bz), R = 0.03 * k;
      g.beginPath(); g.roundRect(lx - 2, fy - R, rx - lx + 4, R * 2, R);
      g.fillStyle = vgrad(g, fy - R, fy + R, [[0, hex(hang, 26)], [1, hex(hang, -12)]]); g.fill(); g.strokeStyle = hl; g.lineWidth = 3; g.stroke();
      shine(g, lx + 20, fy - R * 0.4, rx - 60, fy - R * 0.4, 5, 0.6);
      // 선반: 왼쪽 옆 판 → 살 (뒤 → 앞) → 오른쪽 옆 판
      cube(g, P, [-0.3975, -0.3725], [Y - 0.018, Y + 0.018], [z0 + 0.02, zf], M, { side: false });
      for (let i = 0; i < 5; i++) bar(g, P, -0.38, 0.38, Y + 0.005, z0 + 0.04 + i * 0.055, 0.011, metal, k);
      cube(g, P, [0.3725, 0.3975], [Y - 0.018, Y + 0.018], [z0 + 0.02, zf], M);
      // 돌돌 만 수건 둘: 몸통 → 앞면 둥근 감김 줄 · 끝자락
      for (const x of [-0.13, 0.07]) {
        const r = 0.085, cy = Y + 0.016 + r, cz = (z0 + zf) / 2 + 0.01;
        const [fx2, fy2, R2] = rollZ(g, P, x, cy, cz - 0.03, cz + 0.12, r, towel, k, TL);
        g.beginPath(); g.arc(fx2, fy2, R2, 0, TAU);
        const rg = g.createRadialGradient(fx2 - R2 * 0.3, fy2 - R2 * 0.35, R2 * 0.1, fx2, fy2, R2);
        rg.addColorStop(0, '#ffffff'); rg.addColorStop(1, hex(towel, -22)); g.fillStyle = rg; g.fill(); g.strokeStyle = TL; g.lineWidth = 3.5; g.stroke();
        g.beginPath();
        for (let i = 0; i <= 80; i++) { const t = i / 80, a = t * TAU * 2.6, rr = R2 * (0.12 + t * 0.78); const px = fx2 + Math.cos(a) * rr, py = fy2 + Math.sin(a) * rr; i ? g.lineTo(px, py) : g.moveTo(px, py); }
        g.strokeStyle = rgba(hex(towel, -80), 0.55); g.lineWidth = 3.5; g.stroke();
        shine(g, fx2 - R2 * 0.15, fy2 - R2 * 0.98, fx2 + 0.15 * k * OX - R2 * 0.15, fy2 - R2 * 0.98 - 0.15 * k * OY, 5, 0.7);
      }
      // 앞 살 (조금 굵고 높게) · 앞 기둥 끝
      bar(g, P, -0.38, 0.38, Y + 0.035, zf, 0.016, metal, k);
      for (const s of [-1, 1]) knob(g, ...P(s * 0.385, Y + 0.035, zf), 0.02 * k, metal, ML);
    });
  },
};
