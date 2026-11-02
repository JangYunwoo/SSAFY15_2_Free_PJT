// 논현 가구 그림 3차 [다이닝·주방 소품]: 당근 케이크 · 핑크 전기밥솥 · 핑크 전기 주전자 · 핑크 전자레인지 · 딸기 타르트 스탠드 · 노란 꽃 가지 화병
//  둥근 것은 똑바른 정면에서 살짝 위 (가로 원 → 납작한 타원) · 3D 모형과 같은 치수(m) 로 그림 · 전자레인지는 2차 그림을 색만 바꿔 씀
import { S, TAU, BASE_Y, hex, rgba, mix, rnd, rrect, vgrad, hgrad, OUTLINE, shine } from './kit.js';
import { microwave } from './kitchen.js';

// 흰 그릇 테두리: 차가운 회색
const COOL = '#76828c';

// 투영 맞춤: 범위 (m) 가 그림 안 (가장 긴 쪽 max px) · 가로 가운데 · 바닥 앞 모서리가 BASE_Y · 뒤로 갈수록 oy 만큼 위로
function fit([x0, x1], [y0, y1], [z0, z1], { oy = 0.4, max = 820 } = {}) {
  const w = x1 - x0, h = y1 - y0 + (z1 - z0) * oy, k = max / Math.max(w, h);
  const cx = S / 2 - (k * (x0 + x1)) / 2;
  const P = (x, y, z) => [cx + k * x, BASE_Y - k * (y - y0 + (z1 - z) * oy)];
  P.k = k; P.oy = oy; return P;
}
// 바깥 테두리: 따로 그린 그림을 둘레로 번지게 찍어 짙은 선 → 위에 원본
function outlined(g, color, w, draw) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const art = mk(), ring = mk(), r = ring.getContext('2d');
  draw(art.getContext('2d'));
  for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; r.drawImage(art, Math.cos(a) * w, Math.sin(a) * w); }
  r.globalCompositeOperation = 'source-in'; r.fillStyle = color; r.fillRect(0, 0, S, S);
  g.drawImage(ring, 0, 0); g.drawImage(art, 0, 0);
}
// 가로 원 (높이 y) 타원 경로
function ell(g, P, x, y, z, r) { const [cx, cy] = P(x, y, z); g.beginPath(); g.ellipse(cx, cy, r * P.k, r * P.k * P.oy, 0, 0, TAU); }
// 돌림 몸체: 윤곽 [[r, y]] (y 오름) 을 얇은 가로 타원으로 아래 → 위 쌓아 칠함 (왼 밝음 → 오른 그늘 · 위로 갈수록 밝게) · 둘레 짙은 선 · 윗면 타원
function solid(g, P, prof, c, { x = 0, z = 0, line = OUTLINE(c), lw = 3, top = hex(c, 22), shade = 1 } = {}) {
  outlined(g, line, lw, (gg) => {
    const y0 = prof[0][1], y1 = prof[prof.length - 1][1], step = 1.2 / P.k;
    const rAt = (y) => { for (let i = 1; i < prof.length; i++) { const [ra, ya] = prof[i - 1], [rb, yb] = prof[i]; if (y <= yb) return yb > ya ? ra + ((rb - ra) * (y - ya)) / (yb - ya) : rb; } return prof[prof.length - 1][0]; };
    for (let y = y0; y <= y1 + 1e-9; y += step) {
      const r = rAt(Math.min(y, y1)); if (r <= 0) continue;
      const [cx, cy] = P(x, y, z), rx = r * P.k, d = Math.round(((y - y0) / Math.max(1e-6, y1 - y0) - 0.5) * 14 * shade), sh = (v) => Math.round(v * shade) + d;
      gg.beginPath(); gg.ellipse(cx, cy, rx, rx * P.oy, 0, 0, TAU);
      gg.fillStyle = hgrad(gg, cx - rx, cx + rx, [[0, hex(c, sh(-12))], [0.3, hex(c, sh(18))], [0.62, hex(c, d)], [1, hex(c, sh(-38))]]); gg.fill();
    }
    const rT = prof[prof.length - 1][0];
    if (top && rT > 0) {
      ell(gg, P, x, y1, z, rT); const [, cy] = P(x, y1, z), ry = rT * P.k * P.oy;
      gg.fillStyle = vgrad(gg, cy - ry, cy + ry, [[0, hex(top, 8)], [1, hex(top, -10)]]); gg.fill();
      gg.strokeStyle = rgba(line, 0.55); gg.lineWidth = 2; gg.stroke();
    }
  });
}
// 앞 반 타원 줄 (띠 · 테)
function band(g, P, x, y, z, r, color, w, line) {
  const [cx, cy] = P(x, y, z), rx = r * P.k, ry = rx * P.oy;
  for (const [c, lw] of line ? [[line, w + 4], [color, w]] : [[color, w]]) { g.strokeStyle = c; g.lineWidth = lw; g.lineCap = 'round'; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0.04, Math.PI - 0.04); g.stroke(); }
}
// 둥근 덩이 (크림 방울 · 꽃잎 · 손잡이 끝): 위 왼쪽이 밝은 동그라미 + 테두리
function blob(g, cx, cy, rx, ry, c, line = OUTLINE(c), lw = 2.5) {
  g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  const gr = g.createRadialGradient(cx - rx * 0.35, cy - ry * 0.4, Math.min(rx, ry) * 0.1, cx, cy, Math.max(rx, ry) * 1.05);
  gr.addColorStop(0, hex(c, 30)); gr.addColorStop(0.6, c); gr.addColorStop(1, hex(c, -26));
  g.fillStyle = gr; g.fill(); if (lw) { g.strokeStyle = line; g.lineWidth = lw; g.stroke(); }
}
// 굵기가 줄어드는 막대 (주둥이 · 가지 · 당근): a 굵기 wa → b 굵기 wb · 짙은 선 · 위 밝은 줄
function taper(g, a, b, wa, wb, c, line = OUTLINE(c), lw = 2.5, hi = 0.35) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const pts = [[a[0] + nx * wa / 2, a[1] + ny * wa / 2], [b[0] + nx * wb / 2, b[1] + ny * wb / 2], [b[0] - nx * wb / 2, b[1] - ny * wb / 2], [a[0] - nx * wa / 2, a[1] - ny * wa / 2]];
  g.beginPath(); g.moveTo(...pts[0]); g.lineTo(...pts[1]); g.arc(b[0], b[1], wb / 2, Math.atan2(ny, nx), Math.atan2(-ny, -nx)); g.lineTo(...pts[3]); g.arc(a[0], a[1], wa / 2, Math.atan2(-ny, -nx), Math.atan2(ny, nx)); g.closePath();
  g.fillStyle = hgrad(g, Math.min(a[0], b[0]) - wa, Math.max(a[0], b[0]) + wa, [[0, hex(c, 16)], [1, hex(c, -18)]]); g.fill();
  if (lw) { g.strokeStyle = line; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); }
  if (hi && wa > 10) shine(g, a[0] + nx * wa * 0.22, a[1] + ny * wa * 0.22, b[0] + nx * wb * 0.22, b[1] + ny * wb * 0.22, Math.max(2, wa * 0.18), hi);
}
// 잎: 가운데 (cx, cy) · 길이 L · 각 a (화면) · 잎맥
function leafAt(g, cx, cy, L, a, c) {
  g.save(); g.translate(cx, cy); g.rotate(a);
  g.beginPath(); g.moveTo(-L / 2, 0); g.quadraticCurveTo(0, -L * 0.42, L / 2, 0); g.quadraticCurveTo(0, L * 0.42, -L / 2, 0); g.closePath();
  g.fillStyle = vgrad(g, -L * 0.25, L * 0.25, [[0, hex(c, 26)], [1, hex(c, -18)]]); g.fill();
  g.strokeStyle = OUTLINE(c); g.lineWidth = 2.5; g.stroke();
  g.strokeStyle = rgba(hex(c, 50), 0.7); g.lineWidth = 2; g.beginPath(); g.moveTo(-L * 0.4, 0); g.lineTo(L * 0.4, 0); g.stroke();
  g.restore();
}
// 둘레에 놓인 것 (각 t · 반지름 R · 높이 y): 뒤 → 앞 순서로 (뒤쪽만 / 앞쪽만 고를 수 있음)
const around = (n, off = 0) => Array.from({ length: n }, (_, i) => (i / n) * TAU + off).sort((a, b) => Math.sin(a) - Math.sin(b));

// ---------- ⑰ 당근 케이크: 흰 접시 · 두 단 (시트 · 크림 층) · 크림 방울 · 맨 위 당근 셋 ----------
function carrotCake(g, [cake, cream, carrot, leafC]) {
  const plate = '#fdfbf7', P = fit([-0.172, 0.172], [0, 0.27], [-0.172, 0.172]), k = P.k;
  const lineC = mix(OUTLINE(cake), '#7a5a3a', 0.3);
  outlined(g, lineC, 6, (gg) => {
    solid(gg, P, [[0.15, 0], [0.172, 0.012], [0.17, 0.017]], plate, { line: COOL, lw: 2.5 });
    const tier = (r, y, hs) => {
      solid(gg, P, [[r, y], [r, y + hs]], cake, { line: lineC, lw: 2.5, top: false });
      solid(gg, P, [[r + 0.003, y + hs], [r + 0.003, y + hs + 0.014]], cream, { line: lineC, lw: 2, top: false });
      solid(gg, P, [[r, y + hs + 0.014], [r, y + hs * 2 + 0.014]], cake, { line: lineC, lw: 2.5, top: false });
      const t = y + hs * 2 + 0.014;
      solid(gg, P, [[r + 0.004, t], [r + 0.004, t + 0.012]], cream, { line: lineC, lw: 2.5, top: hex(cream, 6) });
      // 크림이 옆으로 흘러내린 자국
      for (let i = 0; i < 7; i++) { const a = 0.35 + i * 0.38, [px, py] = P(Math.cos(a) * (r + 0.004), t + 0.004, Math.sin(a) * (r + 0.004)); if (Math.sin(a) < 0.2) continue; const L = (0.012 + rnd(i, r) * 0.016) * k; gg.fillStyle = hex(cream, 2); gg.beginPath(); rrect(gg, px - 0.008 * k, py - 4, 0.016 * k, L, 0.008 * k); gg.fill(); gg.strokeStyle = rgba(lineC, 0.45); gg.lineWidth = 1.5; gg.stroke(); }
      return t + 0.012;
    };
    const dollops = (R, y, n, r, front) => { for (const a of around(n)) if ((Math.sin(a) > 0) === front) { const [px, py] = P(Math.cos(a) * R, y, Math.sin(a) * R); blob(gg, px, py - r * k * 0.3, r * k, r * k * 0.8, cream, lineC, 2); shine(gg, px - r * k * 0.4, py - r * k * 0.7, px - r * k * 0.05, py - r * k * 0.85, 3, 0.8); } };
    const y1 = tier(0.13, 0.017, 0.04);
    dollops(0.112, y1 + 0.004, 10, 0.02, false);
    const y2 = tier(0.085, y1, 0.034);
    dollops(0.112, y1 + 0.004, 10, 0.02, true);
    // 아래 단 당근 부스러기
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.3; if (Math.sin(a) < 0) continue; const [px, py] = P(Math.cos(a) * 0.112, y1 + 0.03, Math.sin(a) * 0.112); gg.fillStyle = carrot; gg.strokeStyle = OUTLINE(carrot); gg.lineWidth = 2; gg.beginPath(); rrect(gg, px - 0.008 * k, py - 0.005 * k, 0.016 * k, 0.01 * k, 4); gg.fill(); gg.stroke(); }
    for (const front of [false, true]) dollops(0.07, y2 + 0.002, 7, 0.016, front);
    // 당근 셋 (뒤 → 앞) · 굵은 끝 잎
    [[0.5, 0], [2.6, 0.004], [4.5, 0.002]].sort((a, b) => Math.sin(a[0]) - Math.sin(b[0])).forEach(([t, dy]) => {
      const c = P(Math.cos(t) * 0.018, y2 + 0.024 + dy, Math.sin(t) * 0.018), tip = P(Math.cos(t) * 0.085, y2 + 0.01 + dy, Math.sin(t) * 0.085);
      for (const s of [-1, 0, 1]) leafAt(gg, c[0] - Math.cos(t) * 0.01 * k + s * 0.012 * k, c[1] - 0.02 * k, 0.04 * k, -Math.PI / 2 + s * 0.5 - Math.cos(t) * 0.3, leafC);
      taper(gg, c, tip, 0.034 * k, 0.006 * k, carrot, OUTLINE(carrot), 2.5, 0.4);
      const dx = tip[0] - c[0], dy2 = tip[1] - c[1];
      gg.strokeStyle = rgba(hex(carrot, -50), 0.6); gg.lineWidth = 2;
      for (const f of [0.35, 0.6]) { const mx = c[0] + dx * f, my = c[1] + dy2 * f, L = Math.hypot(dx, dy2), nx = -dy2 / L, ny = dx / L, w = 0.034 * k * (1 - f * 0.8) * 0.35; gg.beginPath(); gg.moveTo(mx - nx * w, my - ny * w); gg.lineTo(mx + nx * w * 0.2, my + ny * w * 0.2); gg.stroke(); }
    });
  });
}

// ---------- ㉒ 핑크 전기밥솥: 둥근 흰 몸 · 분홍 둥근 뚜껑 (손잡이 · 김 꼭지) · 금테 · 앞 단추 · 조작판 ----------
function riceCooker(g, [body, lid]) {
  const deep = '#d99aa0', gold = '#d9b25a', P = fit([-0.17, 0.17], [0, 0.281], [-0.17, 0.17]), k = P.k;
  const lidLine = OUTLINE(lid), bodyLine = mix(COOL, lidLine, 0.35);
  outlined(g, mix(COOL, lidLine, 0.5), 6, (gg) => {
    for (const a of around(4, Math.PI / 4)) { const [px, py] = P(Math.cos(a) * 0.1, 0.006, Math.sin(a) * 0.1); blob(gg, px, py, 0.02 * k, 0.012 * k, deep, OUTLINE(deep), 2); }
    // 옆 손잡이 (몸 뒤로 살짝)
    for (const sx of [-1, 1]) { const [px, py] = P(sx * 0.158, 0.145, 0); gg.fillStyle = vgrad(gg, py - 0.01 * k, py + 0.01 * k, [[0, hex(body, 6)], [1, hex(body, -24)]]); rrect(gg, px - 0.016 * k, py - 0.012 * k, 0.032 * k, 0.026 * k, 6); gg.fill(); gg.strokeStyle = bodyLine; gg.lineWidth = 2.5; gg.stroke(); }
    solid(gg, P, [[0.115, 0.01], [0.14, 0.03], [0.155, 0.07], [0.156, 0.14], [0.15, 0.172]], body, { line: bodyLine, lw: 3, top: false });
    shine(gg, ...P(-0.118, 0.14, 0.09), ...P(-0.118, 0.06, 0.09), 0.012 * k, 0.6);
    solid(gg, P, [[0.152, 0.172], [0.15, 0.195], [0.135, 0.228], [0.095, 0.252], [0.04, 0.262], [0, 0.263]], lid, { line: lidLine, lw: 3, top: false });
    band(gg, P, 0, 0.172, 0, 0.153, gold, 0.012 * k, hex(gold, -70));
    // 뚜껑 반짝 · 손잡이 · 김 꼭지
    { const [hx, hy] = P(-0.06, 0.245, 0.02); gg.save(); gg.translate(hx, hy); gg.rotate(-0.25); gg.fillStyle = 'rgba(255,255,255,0.55)'; gg.beginPath(); gg.ellipse(0, 0, 0.04 * k, 0.012 * k, 0, 0, TAU); gg.fill(); gg.restore(); }
    { const [vx, vy] = P(0.07, 0.258, -0.06); blob(gg, vx, vy, 0.016 * k, 0.009 * k, body, bodyLine, 2); }
    { const [hx, hy] = P(0, 0.27, 0.01), w = 0.09 * k, h = 0.03 * k; gg.fillStyle = vgrad(gg, hy - h / 2, hy + h / 2, [[0, hex(lid, 22)], [1, hex(lid, -16)]]); rrect(gg, hx - w / 2, hy - h / 2, w, h, h / 2); gg.fill(); gg.strokeStyle = lidLine; gg.lineWidth = 3; gg.stroke(); shine(gg, hx - w * 0.3, hy - h * 0.18, hx + w * 0.3, hy - h * 0.18, 3, 0.7); }
    // 앞 뚜껑 여는 단추 (금테 위)
    { const [bx, by] = P(0, 0.168, 0.155), w = 0.05 * k, h = 0.03 * k; gg.fillStyle = vgrad(gg, by - h / 2, by + h / 2, [[0, hex(lid, 18)], [1, hex(lid, -14)]]); rrect(gg, bx - w / 2, by - h / 2, w, h, 6); gg.fill(); gg.strokeStyle = lidLine; gg.lineWidth = 2.5; gg.stroke(); }
    // 조작판: 분홍 판 · 흰 화면 · 금 단추 · 흰 단추
    { const [px, py] = P(0, 0.1, 0.156), w = 0.13 * k, h = 0.062 * k;
      gg.fillStyle = vgrad(gg, py - h / 2, py + h / 2, [[0, hex(lid, 14)], [1, hex(lid, -12)]]); rrect(gg, px - w / 2, py - h / 2, w, h, 10); gg.fill(); gg.strokeStyle = lidLine; gg.lineWidth = 2.5; gg.stroke();
      const [sx, sy] = P(-0.02, 0.108, 0.16); gg.fillStyle = '#fbfbf8'; rrect(gg, sx - 0.03 * k, sy - 0.011 * k, 0.06 * k, 0.022 * k, 5); gg.fill(); gg.strokeStyle = rgba(lidLine, 0.7); gg.lineWidth = 2; gg.stroke();
      for (const [dx, c] of [[0.035, gold], [-0.05, '#fbfbf8']]) { const [bx, by] = P(dx, 0.088, 0.162); blob(gg, bx, by, 0.009 * k, 0.009 * k, c, OUTLINE(c), 2); }
    }
  });
}

// ---------- ㉓ 핑크 전기 주전자: 진분홍 받침 · 분홍 둥근 몸 · 뚜껑 + 꼭지 · 오른쪽 주둥이 · 위로 넘어가는 손잡이 ----------
function kettle(g, [pot, shade]) {
  const P = fit([-0.105, 0.16], [0, 0.287], [-0.104, 0.104]), k = P.k, line = OUTLINE(shade);
  outlined(g, line, 6, (gg) => {
    // 주둥이 (몸 뒤에서 나옴) · 끝 입구
    const a = P(0.06, 0.085, 0), b = P(0.145, 0.165, 0);
    taper(gg, a, b, 0.05 * k, 0.026 * k, pot, line, 3, 0.4);
    { gg.beginPath(); gg.ellipse(b[0], b[1], 0.013 * k, 0.007 * k, -0.75, 0, TAU); gg.fillStyle = hex(shade, -30); gg.fill(); gg.strokeStyle = line; gg.lineWidth = 2.5; gg.stroke(); }
    solid(gg, P, [[0.098, 0], [0.104, 0.012], [0.1, 0.028]], shade, { line, lw: 3 });
    { const [lx, ly] = P(0, 0.014, 0.102); gg.fillStyle = '#fbf6f2'; rrect(gg, lx - 0.015 * k, ly - 0.004 * k, 0.03 * k, 0.008 * k, 3); gg.fill(); }
    solid(gg, P, [[0.08, 0.028], [0.092, 0.05], [0.094, 0.1], [0.085, 0.15], [0.068, 0.185], [0.055, 0.195]], pot, { line, lw: 3, top: false });
    band(gg, P, 0, 0.06, 0, 0.092, shade, 0.01 * k, line);
    shine(gg, ...P(-0.062, 0.16, 0.06), ...P(-0.07, 0.08, 0.07), 0.014 * k, 0.6);
    // 손잡이: 위로 넘어가는 반 고리 · 양 끝 받침
    { const [cx, cy] = P(-0.005, 0.195, 0), R = 0.068 * k, w = 0.024 * k;
      for (const [c, lw] of [[line, w + 6], [shade, w]]) { gg.strokeStyle = c; gg.lineWidth = lw; gg.lineCap = 'round'; gg.beginPath(); gg.arc(cx, cy, R, Math.PI, TAU); gg.stroke(); }
      gg.strokeStyle = 'rgba(255,255,255,0.45)'; gg.lineWidth = w * 0.25; gg.beginPath(); gg.arc(cx, cy, R + w * 0.15, Math.PI * 1.15, Math.PI * 1.6); gg.stroke();
      for (const sx of [-1, 1]) blob(gg, cx + sx * R, cy, 0.017 * k, 0.012 * k, shade, line, 2.5);
    }
    solid(gg, P, [[0.058, 0.193], [0.052, 0.205], [0.03, 0.214], [0, 0.216]], shade, { line, lw: 2.5, top: false });
    { const [nx, ny] = P(0, 0.222, 0); blob(gg, nx, ny, 0.015 * k, 0.014 * k, pot, line, 2.5); }
  });
}

// ---------- ㉔ 핑크 전자레인지: 2차 전자레인지 그림 · 분홍 몸 · 짙은 유리문 · 흰 조작판 + 분홍 단추 · 금 다이얼 ----------
function pinkMicrowave(g, [body, door]) {
  microwave(g, { body, doorC: door, ctrl: '#fbf6f2', line: OUTLINE(body), ctrlLine: mix(COOL, OUTLINE(body), 0.4), bl: hex(door, -50), win: [hex(door, -14), hex(door, -34)], winLine: hex(door, -70), button: [hex(body, 14), hex(body, -16)], dial: '#d9b25a', screen: ['#6a5a60', '#4e4046'], clock: false });
}

// ---------- ㉗ 딸기 타르트 스탠드: 흰 케이크 스탠드 · 위 타르트 (물결 테 · 크림) · 딸기 아홉 · 민트 잎 ----------
// 딸기 한 알 (끝이 위): 둥근 아래 → 뾰족한 위 · 씨 점 · 반짝
function berry(g, cx, cy, R, c, i) {
  g.beginPath(); g.moveTo(cx, cy - 1.2 * R);
  g.bezierCurveTo(cx + 0.6 * R, cy - 1.15 * R, cx + 1.05 * R, cy - 0.45 * R, cx + 0.95 * R, cy + 0.15 * R);
  g.bezierCurveTo(cx + 0.85 * R, cy + 0.85 * R, cx - 0.85 * R, cy + 0.85 * R, cx - 0.95 * R, cy + 0.15 * R);
  g.bezierCurveTo(cx - 1.05 * R, cy - 0.45 * R, cx - 0.6 * R, cy - 1.15 * R, cx, cy - 1.2 * R); g.closePath();
  const gr = g.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.2);
  gr.addColorStop(0, hex(c, 40)); gr.addColorStop(0.55, c); gr.addColorStop(1, hex(c, -45));
  g.fillStyle = gr; g.fill(); g.strokeStyle = OUTLINE(c); g.lineWidth = 2.5; g.stroke();
  g.fillStyle = 'rgba(255,236,170,0.85)';
  for (let j = 0; j < 7; j++) { const a = rnd(i, j) * TAU, d = 0.25 + rnd(j, i) * 0.45; g.beginPath(); g.ellipse(cx + Math.cos(a) * d * R * 0.8, cy + Math.sin(a) * d * R * 0.7 - R * 0.1, 1.6, 2.4, 0, 0, TAU); g.fill(); }
  shine(g, cx - R * 0.5, cy - R * 0.45, cx - R * 0.3, cy - R * 0.75, Math.max(3, R * 0.18), 0.7);
}
function tartStand(g, [stand, tart, berryC]) {
  const cream = '#fbf6ee', mint = '#6e9a4a', P = fit([-0.172, 0.172], [0, 0.3], [-0.172, 0.172]), k = P.k;
  const tartLine = OUTLINE(tart);
  outlined(g, mix(COOL, tartLine, 0.4), 6, (gg) => {
    solid(gg, P, [[0.085, 0], [0.087, 0.012], [0.06, 0.024], [0.03, 0.04], [0.02, 0.05]], stand, { line: COOL, lw: 3, top: false });
    solid(gg, P, [[0.02, 0.05], [0.019, 0.082], [0.03, 0.094], [0.03, 0.106], [0.019, 0.118], [0.018, 0.17]], stand, { line: COOL, lw: 3, top: false });
    solid(gg, P, [[0.035, 0.165], [0.15, 0.178], [0.168, 0.186], [0.168, 0.193]], stand, { line: COOL, lw: 3, top: hex(stand, 4) });
    // 타르트 테 → 뒤 물결 → 크림 → 딸기 (뒤 → 앞) → 앞 물결
    const ty = 0.193;
    solid(gg, P, [[0.118, ty], [0.13, ty + 0.012], [0.13, ty + 0.032]], tart, { line: tartLine, lw: 2.5, top: hex(tart, 12) });
    const scallop = (front) => { for (const a of around(18)) if ((Math.sin(a) > 0) === front) { const [px, py] = P(Math.cos(a) * 0.122, ty + 0.032, Math.sin(a) * 0.122); blob(gg, px, py, 0.015 * k, 0.012 * k, tart, tartLine, 2); } };
    scallop(false);
    ell(gg, P, 0, ty + 0.042, 0, 0.11); { const [, cy] = P(0, ty + 0.042, 0); gg.fillStyle = vgrad(gg, cy - 0.04 * k, cy + 0.04 * k, [[0, '#fffdf8'], [1, hex(cream, -12)]]); gg.fill(); gg.strokeStyle = rgba(tartLine, 0.5); gg.lineWidth = 2; gg.stroke(); }
    const by = ty + 0.04, pts = [[0, 0, 0, 1.2]];
    for (let i = 0; i < 8; i++) { const t = (i / 8) * TAU + 0.2; pts.push([Math.cos(t) * 0.075, Math.sin(t) * 0.075, i + 1, 1]); }
    pts.sort((a, b) => a[1] - b[1]).forEach(([x, z, i, s]) => { const [px, py] = P(x, by + 0.02 * s, z); berry(gg, px, py, 0.026 * s * k, berryC, i); });
    scallop(true);
    // 가운데 딸기 위 민트 잎 둘
    { const [mx, my] = P(0, by + 0.062, 0.006); for (const s of [-1, 1]) leafAt(gg, mx + s * 0.014 * k, my, 0.032 * k, s * -0.5, mint); }
  });
}

// ---------- ㉘ 노란 꽃 가지 화병: 둥근 흰 화병 · 갈색 가지 넷 (곁가지) · 노란 꽃 · 초록 잎 ----------
function flowerVase(g, [flower, branch, leafC, vase]) {
  const eye = '#c88a2a', P = fit([-0.22, 0.22], [0, 0.585], [-0.08, 0.08], { max: 840 }), k = P.k;
  const B = [
    [[-0.01, 0.15, 0], [-0.09, 0.34, 0.02], [-0.17, 0.5, 0.04]],
    [[0.005, 0.15, 0.005], [0.03, 0.36, -0.03], [0.02, 0.56, -0.02]],
    [[0.01, 0.15, 0], [0.1, 0.31, 0.03], [0.19, 0.44, 0.06]],
    [[0, 0.15, 0.008], [-0.03, 0.3, 0.08], [-0.07, 0.42, 0.13]],
  ];
  const lerp = (a, b, t) => a.map((v, j) => v + (b[j] - v) * t);
  // 꽃 다섯 잎 · 가운데 점
  const bloom = (gg, p, r) => {
    const [cx, cy] = P(...p), R = r * k * 1.15;
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU - Math.PI / 2; blob(gg, cx + Math.cos(a) * R * 0.52, cy + Math.sin(a) * R * 0.45, R * 0.5, R * 0.44, flower, rgba(OUTLINE(flower), 0.35), 1.5); }
    blob(gg, cx, cy, R * 0.26, R * 0.24, eye, OUTLINE(eye), 1.5);
  };
  const blooms = [], leaves = [];
  B.forEach(([a, b, c], kk) => {
    const mid = lerp(b, c, 0.4), side = [mid[0] + (kk % 2 ? 0.06 : -0.06), mid[1] + 0.07, mid[2] + 0.03];
    for (let i = 0; i < 6; i++) { const p = lerp(b, c, 0.15 + i * 0.17), off = (i % 2 ? 1 : -1) * 0.018; blooms.push([[p[0] + off, p[1] + 0.006, p[2] + (rnd(kk * 9 + i) - 0.3) * 0.03], 0.017 + rnd(kk, i) * 0.006]); }
    blooms.push([c, 0.02], [side, 0.018]);
    for (let i = 0; i < 2; i++) { const p = lerp(a, b, 0.3 + i * 0.35), s = i % 2 ? 1 : -1; leaves.push([[p[0] + s * 0.02, p[1], p[2] + 0.01], 0.05, s]); }
    leaves.push([[mid[0] - 0.015, mid[1] - 0.01, mid[2] + 0.015], 0.04, -1]);
  });
  outlined(g, OUTLINE(branch), 5, (gg) => {
    // 가지 (뒤 → 앞)
    [...B.keys()].sort((i, j) => B[i][2][2] - B[j][2][2]).forEach((kk) => {
      const [a, b, c] = B[kk], mid = lerp(b, c, 0.4), side = [mid[0] + (kk % 2 ? 0.06 : -0.06), mid[1] + 0.07, mid[2] + 0.03];
      taper(gg, P(...a), P(...b), 0.016 * k, 0.012 * k, branch, OUTLINE(branch), 2, 0);
      taper(gg, P(...b), P(...c), 0.012 * k, 0.006 * k, branch, OUTLINE(branch), 2, 0);
      taper(gg, P(...mid), P(...side), 0.008 * k, 0.005 * k, branch, OUTLINE(branch), 2, 0);
    });
    for (const [p, L, s] of leaves) { const [lx, ly] = P(...p); leafAt(gg, lx, ly, L * k * 1.3, s > 0 ? -0.75 : -2.4, leafC); }
  });
  outlined(g, hex(OUTLINE(flower), 30), 3, (gg) => {
    blooms.sort((a, b) => a[0][2] - b[0][2]).forEach(([p, r]) => bloom(gg, p, r));
  });
  outlined(g, COOL, 5, (gg) => {
    solid(gg, P, [[0.05, 0], [0.066, 0.025], [0.072, 0.065], [0.062, 0.105], [0.036, 0.135], [0.028, 0.15], [0.034, 0.168], [0.04, 0.175]], vase, { line: COOL, lw: 3, top: false });
    ell(gg, P, 0, 0.175, 0, 0.038); gg.fillStyle = hex(vase, 6); gg.fill(); gg.strokeStyle = COOL; gg.lineWidth = 2.5; gg.stroke();
    ell(gg, P, 0, 0.175, 0, 0.027); gg.fillStyle = '#8a7a6a'; gg.fill();
    shine(gg, ...P(-0.045, 0.1, 0.05), ...P(-0.045, 0.045, 0.05), 0.01 * k, 0.6);
  });
}

export const KITCHEN_SMALL_PAINTERS = {
  carrot_cake: (g, S, item) => carrotCake(g, item.colors),
  pink_rice_cooker: (g, S, item) => riceCooker(g, item.colors),
  pink_electric_kettle: (g, S, item) => kettle(g, item.colors),
  pink_microwave: (g, S, item) => pinkMicrowave(g, item.colors),
  strawberry_tart_stand: (g, S, item) => tartStand(g, item.colors),
  yellow_flower_branch_vase: (g, S, item) => flowerVase(g, item.colors),
};
