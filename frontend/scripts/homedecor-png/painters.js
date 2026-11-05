// 논현 홈데코 무늬 그림 (shared/home-decor.json patterns 의 png) — paint.html 이 canvas 에 그림
//  바닥 · 벽지: 512 × 512 반복 무늬 (가장자리가 맞붙게 — 넘친 판 · 타일은 반대편에 같은 색으로 다시 그림)
//  벽판(웨인스코팅): 512 × 480 가로로만 반복 (벽 아래 1.125 m) · 문: 512 × 768 (문틀 1.5 × 2.24 m) · 계단: 512 × 256 (계단 한 단 앞면 — 디딤판 모서리 · 조명 띠 · 빛 번짐)
//  색은 참고 사진에서 뽑은 값 그대로 (글씨 · 그림자 · 사진 조명 번짐은 넣지 않음)

// 같은 그림이 늘 나오게 정해진 난수
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
// 밝기를 조금 바꾼 색 (k: -1 ~ 1 · 0.03 이면 3% 밝게)
const shade = (h, k) => `rgb(${hex(h).map((v) => Math.round(Math.max(0, Math.min(255, k >= 0 ? v + (255 - v) * k : v * (1 + k))))).join(',')})`;
const pickOf = (r, list) => { let x = r(); for (const [w, c] of list) { if ((x -= w) < 0) return c; } return list[0][1]; };

// 반복 무늬: 그림 한 개를 9칸(가운데 + 둘레)에 그려 가장자리를 넘친 부분이 반대편에 이어지게
const wrap = (S, draw) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) draw(dx, dy); };

// ① 라벤더 헤링본 바닥: 판 w × 4w 를 가로 · 세로로 엇갈려 깐 헤링본 (판 64 × 256px · 한 장에 8쌍)
//  판 k: 가로 [k, k+4] × [k, k+1] · 세로 [k+4, k+5] × [k-3, k+1] (w 단위) — 8w 마다 되풀이 → 512px 반복 무늬
//  방에서는 45° 돌려 깔아 V 자가 앞뒤로 이어짐 (Interior.buildShell)
function herringbone(ctx, S) {
  const C = { base: '#D4CCD6', dark: '#C4BAC8', light: '#E2DCE4', joint: '#A89EAE' };
  const w = S / 8, n = 4, gap = 3, r = rng(20261102);
  ctx.fillStyle = C.joint; ctx.fillRect(0, 0, S, S);
  const planks = [];
  for (let k = 0; k < 8; k++) {
    planks.push({ x: k * w, y: k * w, w: n * w, h: w, along: 'x' });
    planks.push({ x: (k + n) * w, y: (k - n + 1) * w, w, h: n * w, along: 'y' });
  }
  // 판마다: 바탕색 · 밝기 조금씩 · 은은한 결 몇 줄 (넘쳐 다시 그릴 때도 같은 값)
  for (const p of planks) {
    p.fill = shade(pickOf(r, [[0.7, C.base], [0.15, C.dark], [0.15, C.light]]), (r() - 0.5) * 0.05);
    p.grain = Array.from({ length: 4 + Math.floor(r() * 3) }, () => ({ at: 0.12 + r() * 0.76, a: 0.10 + r() * 0.10, light: r() < 0.45, wave: r() * 6, len: 0.35 + r() * 0.6, from: r() * 0.4 }));
  }
  for (const p of planks) wrap(S, (dx, dy) => {
    const x = p.x + dx + gap / 2, y = p.y + dy + gap / 2, pw = p.w - gap, ph = p.h - gap;
    if (x > S || y > S || x + pw < 0 || y + ph < 0) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, pw, ph); ctx.clip();
    ctx.fillStyle = p.fill; ctx.fillRect(x, y, pw, ph);
    // 결: 판 긴 쪽을 따라 가는 옅은 줄 (살짝 물결)
    for (const g of p.grain) {
      ctx.globalAlpha = g.a; ctx.strokeStyle = g.light ? C.light : C.dark; ctx.lineWidth = 1.4;
      ctx.beginPath();
      const L = p.along === 'x' ? pw : ph, T = p.along === 'x' ? ph : pw;
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const u = (g.from + t * g.len) * L, v = g.at * T + Math.sin(g.wave + t * 5) * 1.6;
        const [px, py] = p.along === 'x' ? [x + u, y + v] : [x + v, y + u];
        t ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.stroke();
    }
    // 판 모서리: 위 · 왼쪽 살짝 밝게, 아래 · 오른쪽 살짝 어둡게 (판이 한 장씩 보이게)
    ctx.globalAlpha = 0.45; ctx.fillStyle = C.light; ctx.fillRect(x, y, pw, 1.5); ctx.fillRect(x, y, 1.5, ph);
    ctx.globalAlpha = 0.3; ctx.fillStyle = C.joint; ctx.fillRect(x, y + ph - 1.5, pw, 1.5); ctx.fillRect(x + pw - 1.5, y, 1.5, ph);
    ctx.restore();
  });
}

// ② 핑크 타일 벽지: 작은 정사각 타일 8 × 8 칸 (64px · 방에서 0.15 m) · 타일마다 조금 다른 분홍 · 얇은 흰 줄눈
//  줄눈은 칸 가장자리에 반씩 → 이어 붙이면 3px · 걸레받이는 그림이 아니라 벽 아래 띠 색 (home-decor.json baseboard)
function pinkTile(ctx, S) {
  const C = { base: '#F2C4C4', dark: '#E8B0B4', light: '#F8D6D4', joint: '#FBF2F0' };
  const n = 8, t = S / n, gap = 3, r = rng(20261103);
  ctx.fillStyle = C.joint; ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = i * t + gap / 2, y = j * t + gap / 2, w = t - gap;
    ctx.fillStyle = shade(pickOf(r, [[0.72, C.base], [0.14, C.dark], [0.14, C.light]]), (r() - 0.5) * 0.04);
    ctx.fillRect(x, y, w, w);
    // 유약 윤기: 위 · 왼쪽 가장자리 밝게, 아래 · 오른쪽 조금 진하게
    ctx.globalAlpha = 0.55; ctx.fillStyle = C.light; ctx.fillRect(x, y, w, 2); ctx.fillRect(x, y, 2, w);
    ctx.globalAlpha = 0.35; ctx.fillStyle = C.dark; ctx.fillRect(x, y + w - 2, w, 2); ctx.fillRect(x + w - 2, y, 2, w);
    ctx.globalAlpha = 1;
  }
}

// ③ 화이트 패널 문: 흰 여닫이 문 · 위아래 사각 패널 홈 2칸 · 둥근 금색 손잡이 · 둘레 흰 문틀 (512 × 768 = 문틀 1.5 × 2.24 m · 1 m ≈ 342px)
//  문틀 옆 0.1 m · 위 0.14 m · 아래는 바닥까지 · 문틀 위 모서리 바깥은 투명 · 손잡이는 바닥에서 1 m · 문 끝에서 9 cm
function whitePanelDoor(ctx, W, H) {
  const C = { door: '#F6F4F2', groove: '#D8D4D0', frame: '#EDEAE6', knob: '#D9B25A' };
  const side = 34, top = 48, L = side, R = W - side;
  ctx.clearRect(0, 0, W, H);
  // 문틀 (위 모서리만 둥글게) + 안쪽 몰딩 선
  ctx.fillStyle = C.frame; ctx.beginPath(); ctx.roundRect(0, 0, W, H, [10, 10, 0, 0]); ctx.fill();
  ctx.strokeStyle = C.door; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(10, H); ctx.lineTo(10, 10); ctx.lineTo(W - 10, 10); ctx.lineTo(W - 10, H); ctx.stroke();
  // 문짝 · 문틀과 맞닿는 그늘
  ctx.fillStyle = C.door; ctx.fillRect(L, top, R - L, H - top);
  ctx.fillStyle = C.groove; ctx.fillRect(L - 3, top - 3, R - L + 6, 3); ctx.fillRect(L - 3, top, 3, H - top); ctx.fillRect(R, top, 3, H - top);
  ctx.globalAlpha = 0.5; ctx.fillRect(R - 3, top, 3, H - top); ctx.globalAlpha = 1;
  // 패널 홈: 위 · 왼쪽 비탈은 음영, 아래 · 오른쪽 비탈은 밝게 (사다리꼴 네 조각) — 안쪽 판은 문과 같은 색
  const panel = (x0, y0, x1, y1, d = 12) => {
    const quad = (pts, fill) => { ctx.fillStyle = fill; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); };
    quad([[x0, y0], [x1, y0], [x1 - d, y0 + d], [x0 + d, y0 + d]], C.groove);
    quad([[x0, y0], [x0 + d, y0 + d], [x0 + d, y1 - d], [x0, y1]], shade(C.groove, 0.25));
    quad([[x0, y1], [x0 + d, y1 - d], [x1 - d, y1 - d], [x1, y1]], '#FFFFFF');
    quad([[x1, y0], [x1, y1], [x1 - d, y1 - d], [x1 - d, y0 + d]], shade(C.door, 0.5));
    ctx.strokeStyle = C.groove; ctx.globalAlpha = 0.7; ctx.lineWidth = 1.5; ctx.strokeRect(x0 + d, y0 + d, x1 - x0 - 2 * d, y1 - y0 - 2 * d); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.globalAlpha = 1;
  };
  panel(L + 62, top + 70, R - 62, top + 340);
  panel(L + 62, top + 400, R - 62, H - 68);
  // 손잡이: 둥근 받침 + 금색 손잡이 (테 · 윤기)
  const kx = R - 31, ky = H - 350;
  ctx.fillStyle = C.frame; ctx.beginPath(); ctx.arc(kx, ky, 24, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = C.groove; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = shade(C.knob, -0.2); ctx.beginPath(); ctx.arc(kx, ky, 18, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = C.knob; ctx.beginPath(); ctx.arc(kx - 1, ky - 1, 15.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#FFFFFF'; ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.ellipse(kx - 6, ky - 7, 6, 4, -0.6, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
}

// ④ 원목 조명 계단: 계단 한 단의 앞면 (512 × 256 = 폭 1.4 m × 단 높이 0.425 m 에 늘려 붙임 — 가로로 이어지는 띠라 늘려도 같음)
//  위: 원목 디딤판 앞 모서리 (결 · 아래 음영) → 그 아래 따뜻한 간접조명 띠 → 빛 번짐이 옆면 색으로 옅어짐
function woodLightStep(ctx, W, H) {
  const C = { tread: '#D8B890', shade: '#B89670', side: '#C9A880', light: '#FFF0C8', glow: '#FFE0A0' };
  const nose = 56, strip = 24, r = rng(20261104);
  // 빛 번짐: 조명 띠 바로 아래가 가장 밝고 아래로 갈수록 옆면 색
  const g = ctx.createLinearGradient(0, nose + strip, 0, H);
  g.addColorStop(0, C.glow); g.addColorStop(0.3, shade(C.glow, -0.1)); g.addColorStop(0.75, C.side); g.addColorStop(1, shade(C.side, -0.08));
  ctx.fillStyle = g; ctx.fillRect(0, nose + strip, W, H - nose - strip);
  // 조명 띠 (가운데 선이 가장 밝게)
  ctx.fillStyle = C.light; ctx.fillRect(0, nose, W, strip);
  ctx.fillStyle = '#FFFFFF'; ctx.globalAlpha = 0.85; ctx.fillRect(0, nose + strip / 2 - 4, W, 8); ctx.globalAlpha = 1;
  // 디딤판 앞 모서리: 원목 · 가로 결 · 위 밝은 선 · 아래 음영
  ctx.fillStyle = C.tread; ctx.fillRect(0, 0, W, nose);
  for (let i = 0; i < 9; i++) {
    const y = 6 + r() * (nose - 16), a = 0.18 + r() * 0.2;
    ctx.globalAlpha = a; ctx.strokeStyle = r() < 0.6 ? C.shade : shade(C.tread, 0.35); ctx.lineWidth = 1 + r() * 1.5;
    ctx.beginPath(); ctx.moveTo(0, y);
    for (let x = 0; x <= W; x += 32) ctx.lineTo(x, y + Math.sin(x / 70 + i) * 1.8);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = shade(C.tread, 0.3); ctx.fillRect(0, 0, W, 3);
  ctx.fillStyle = C.shade; ctx.fillRect(0, nose - 8, W, 8);
}

// ⑤ 세이지 플로럴 벽지: 세이지 바탕 · 은은한 세로 줄무늬 (64px = 15 cm 마다) · 크림 장미 + 잎 송이를 반 칸씩 엇갈려 (한 장에 두 송이 + 사이 작은 가지 둘)
//  송이 가운데 (128, 132) · (384, 388) · 가지 (384, 120) · (128, 376) — 넘친 꽃잎 · 잎은 wrap 으로 반대편에 이어짐
function sageFloral(ctx, S) {
  const C = { base: '#A8B0A0', stripe: '#9EA696', flower: '#E2E4DA', fshade: '#C8CCC0', leaf: '#8E9888' };
  ctx.fillStyle = C.base; ctx.fillRect(0, 0, S, S);
  // 세로 줄무늬: 넓은 띠 하나 + 양옆 가는 선 (칸 경계에 걸치지 않게 칸 안에서만)
  for (let x = 0; x < S; x += 64) {
    ctx.fillStyle = C.stripe; ctx.fillRect(x + 22, 0, 20, S);
    ctx.globalAlpha = 0.6; ctx.fillRect(x + 16, 0, 2, S); ctx.fillRect(x + 46, 0, 2, S); ctx.globalAlpha = 1;
  }
  const leaf = (x, y, len, wid, a) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = C.leaf; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.5, -wid, len, 0); ctx.quadraticCurveTo(len * 0.5, wid, 0, 0); ctx.fill();
    ctx.strokeStyle = shade(C.leaf, 0.25); ctx.globalAlpha = 0.7; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(len * 0.85, 0); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.restore();
  };
  const stem = (pts) => { ctx.strokeStyle = C.leaf; ctx.lineWidth = 2; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); };
  // 장미: 바깥 꽃잎 다섯 장 (둥근 혹) · 안쪽 소용돌이 꽃잎 선 · 음영은 아래쪽 반
  const rose = (x, y, R, turn) => {
    ctx.fillStyle = C.fshade;
    for (let i = 0; i < 5; i++) { const a = turn + i * Math.PI * 2 / 5; ctx.beginPath(); ctx.arc(x + Math.cos(a) * R * 0.55, y + Math.sin(a) * R * 0.55 + 1.5, R * 0.55, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = C.flower;
    for (let i = 0; i < 5; i++) { const a = turn + i * Math.PI * 2 / 5; ctx.beginPath(); ctx.arc(x + Math.cos(a) * R * 0.52, y + Math.sin(a) * R * 0.52, R * 0.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath(); ctx.arc(x, y, R * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.fshade; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) { const r0 = R * (0.18 + k * 0.15); ctx.beginPath(); ctx.arc(x + (k % 2 ? 1 : -1), y - k * 0.6, r0, turn + k * 1.9, turn + k * 1.9 + Math.PI * 1.25); ctx.stroke(); }
    ctx.fillStyle = C.fshade; ctx.beginPath(); ctx.arc(x, y, R * 0.12, 0, Math.PI * 2); ctx.fill();
  };
  const bud = (x, y, r) => { ctx.fillStyle = C.leaf; ctx.beginPath(); ctx.arc(x, y + r * 0.5, r * 0.75, 0, Math.PI); ctx.fill(); ctx.fillStyle = C.flower; ctx.beginPath(); ctx.ellipse(x, y, r * 0.65, r, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = C.fshade; ctx.fillRect(x - 0.8, y - r * 0.6, 1.6, r * 1.1); };
  // 송이 한 개 (가운데 cx, cy): 큰 장미 · 작은 장미 · 봉오리 둘 · 잎 여섯 · 줄기
  const spray = (cx, cy, flip) => {
    const f = flip ? -1 : 1;
    stem([[cx - 46 * f, cy + 58], [cx - 20 * f, cy + 28], [cx, cy]]);
    stem([[cx + 14 * f, cy + 6], [cx + 40 * f, cy - 30], [cx + 52 * f, cy - 52]]);
    stem([[cx - 8 * f, cy - 4], [cx - 34 * f, cy - 36]]);
    leaf(cx - 18 * f, cy + 26, 34, 11, flip ? -0.2 : Math.PI + 0.2);
    leaf(cx - 30 * f, cy + 44, 30, 10, flip ? Math.PI - 0.5 : 0.5);
    leaf(cx + 24 * f, cy + 20, 32, 11, flip ? Math.PI - 0.35 : 0.35);
    leaf(cx + 36 * f, cy - 24, 28, 9, flip ? Math.PI * 0.75 : Math.PI * 0.25);
    leaf(cx - 26 * f, cy - 30, 26, 9, flip ? -Math.PI * 0.2 : -Math.PI * 0.8);
    leaf(cx + 10 * f, cy - 34, 24, 8, -Math.PI / 2 + 0.3 * f);
    rose(cx, cy, 26, flip ? 0.4 : 0);
    rose(cx + 50 * f, cy - 52, 15, 1.1);
    bud(cx - 36 * f, cy - 40, 8);
    bud(cx - 48 * f, cy + 60, 7);
  };
  // 작은 가지 (송이 사이 빈자리): 잎 넷 · 봉오리 둘
  const sprig = (cx, cy, flip) => {
    const f = flip ? -1 : 1;
    stem([[cx - 22 * f, cy + 26], [cx, cy], [cx + 18 * f, cy - 24]]);
    leaf(cx - 4 * f, cy + 6, 24, 8, flip ? Math.PI - 0.6 : 0.6); leaf(cx - 10 * f, cy + 14, 22, 8, flip ? -0.4 : Math.PI + 0.4);
    leaf(cx + 8 * f, cy - 10, 22, 7, flip ? -Math.PI * 0.15 : -Math.PI * 0.85); leaf(cx + 12 * f, cy - 16, 20, 7, flip ? Math.PI + 0.9 : -0.9);
    bud(cx + 18 * f, cy - 28, 7); bud(cx - 24 * f, cy + 30, 6);
  };
  const at = (x, y, k, draw) => { ctx.save(); ctx.translate(x, y); ctx.scale(k, k); draw(); ctx.restore(); };
  wrap(S, (dx, dy) => {
    at(128 + dx, 132 + dy, 1.55, () => spray(0, 0, false)); at(384 + dx, 388 + dy, 1.55, () => spray(0, 0, true));
    at(384 + dx, 120 + dy, 1.3, () => sprig(0, 0, false)); at(128 + dx, 376 + dy, 1.3, () => sprig(0, 0, true));
  });
}

// ⑧ 크림 플로럴 벽지: 따뜻한 크림 베이지 바탕 · 바랜 얼룩 · 작은 분홍 · 크림 꽃 송이와 연둣빛 잎을 흩뿌림 (빈티지 · 은은하게 바랜 느낌)
//  송이 8개 (자리 · 꽃 색 · 크기 SPRAYS) · 사이사이 작은 꽃 하나와 잎 둘 (BITS) — 넘친 꽃잎 · 잎 · 얼룩은 wrap 으로 반대편에 이어짐
function creamFloral(ctx, S) {
  const C = { base: '#EAD8C0', stain: '#E2CEB2', pink: '#E8B8A8', cream: '#F4EAD8', fshade: '#D49C8C', leaf: '#B8C0A0', lshade: '#9EA888' };
  ctx.fillStyle = C.base; ctx.fillRect(0, 0, S, S);
  // 바랜 얼룩: 가장자리가 흐린 큰 타원 (가운데만 얼룩 색)
  const [sr, sg, sb] = hex(C.stain);
  for (const [x, y, rx, ry] of [[90, 160, 110, 70], [360, 80, 90, 60], [300, 300, 120, 80], [80, 430, 100, 64], [450, 420, 80, 90]]) wrap(S, (dx, dy) => {
    ctx.save(); ctx.translate(x + dx, y + dy); ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(${sr},${sg},${sb},0.9)`); g.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  });
  const leaf = (x, y, len, wid, a) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = C.leaf; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.5, -wid, len, 0); ctx.quadraticCurveTo(len * 0.5, wid, 0, 0); ctx.fill();
    ctx.fillStyle = C.lshade; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.5, wid, len, 0); ctx.quadraticCurveTo(len * 0.5, wid * 0.3, 0, 0); ctx.fill();
    ctx.restore();
  };
  // 작은 꽃: 둥근 꽃잎 다섯 장 · 아래쪽 꽃잎 음영 · 가운데 점
  const bloom = (x, y, R, color, turn) => {
    for (let i = 0; i < 5; i++) { const a = turn + i * Math.PI * 2 / 5; ctx.fillStyle = Math.sin(a) > 0.3 ? C.fshade : color; ctx.beginPath(); ctx.arc(x + Math.cos(a) * R * 0.55, y + Math.sin(a) * R * 0.55, R * 0.48, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, R * 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.fshade; ctx.beginPath(); ctx.arc(x, y, R * 0.18, 0, Math.PI * 2); ctx.fill();
  };
  // 송이: 줄기 셋 · 잎 다섯 · 꽃 셋 (가운데 큰 꽃 + 작은 꽃 둘 · 둘째 꽃 색은 다른 색)
  const spray = (main, other, turn) => {
    ctx.strokeStyle = C.lshade; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    for (const [ex, ey] of [[-26, 22], [24, -20], [18, 26]]) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(ex * 0.4, ey * 0.7, ex, ey); ctx.stroke(); }
    leaf(-6, 8, 22, 7, 2.3); leaf(4, -6, 20, 6, -0.9); leaf(-14, 16, 18, 6, 1.4); leaf(10, 12, 20, 6, 0.5); leaf(-4, -8, 16, 5, -2.4);
    bloom(0, 0, 13, main, turn); bloom(24, -20, 8, other, turn + 0.6); bloom(18, 26, 7, main, turn + 1.2);
    ctx.fillStyle = C.leaf; ctx.beginPath(); ctx.arc(-26, 22, 3, 0, Math.PI * 2); ctx.fill();
  };
  const SPRAYS = [[70, 72, 'pink', 1.1, 0.2], [300, 48, 'cream', 0.95, 1.1], [184, 196, 'cream', 1.15, 0.6], [426, 196, 'pink', 1.0, 2.1],
    [58, 330, 'pink', 0.95, 1.6], [306, 334, 'pink', 1.15, 0.9], [190, 452, 'cream', 1.0, 2.6], [440, 452, 'cream', 0.9, 0.3]];
  const BITS = [[185, 62, 'cream', 0.4], [430, 78, 'pink', 1.9], [62, 200, 'cream', 2.8], [312, 190, 'pink', 0.9],
    [182, 330, 'pink', 2.2], [442, 322, 'cream', 1.3], [70, 452, 'cream', 0.1], [312, 462, 'pink', 2.5]];
  ctx.globalAlpha = 0.88; // 은은하게 바랜 느낌
  wrap(S, (dx, dy) => {
    for (const [x, y, c, k, turn] of SPRAYS) {
      ctx.save(); ctx.translate(x + dx, y + dy); ctx.rotate(turn); ctx.scale(k * 1.6, k * 1.6);
      spray(C[c], C[c === 'pink' ? 'cream' : 'pink'], -turn); ctx.restore();
    }
    for (const [x, y, c, turn] of BITS) {
      ctx.save(); ctx.translate(x + dx, y + dy); ctx.rotate(turn);
      leaf(4, 4, 20, 7, 0.6); leaf(-4, 2, 18, 6, 2.6); bloom(0, 0, 11, C[c], -turn); ctx.restore();
    }
  });
  ctx.globalAlpha = 1;
}

// ⑨ 아이보리 로즈 벽지: 아이보리 바탕 · 바랜 얼룩 · 세로로 흐르는 덩굴 두 줄기 (x 128 · 384 · 반 장 엇갈림)를 따라 흰 장미 · 연분홍 꽃 · 작은 빨간 열매 · 세이지 잎
//  덩굴은 sin(2π y / 512) 로 굽어 세로로 이어지고 (위아래 경계에서 같은 자리) · 꽃 · 잎 · 얼룩은 wrap 으로 반대편에 이어짐 · 전체를 옅게 (은은하게 바랜 느낌)
function ivoryRose(ctx, S) {
  const C = { base: '#EEE4D6', stain: '#E4D8C8', rose: '#FAF6EE', rshade: '#DCD4C4', pink: '#E8C4B8', berry: '#C85A4A', leaf: '#A8B49C', lshade: '#8E9A82' };
  ctx.fillStyle = C.base; ctx.fillRect(0, 0, S, S);
  const [sr, sg, sb] = hex(C.stain);
  for (const [x, y, rx, ry] of [[250, 90, 120, 70], [60, 250, 90, 110], [420, 270, 100, 80], [230, 420, 130, 70], [470, 40, 70, 60]]) wrap(S, (dx, dy) => {
    ctx.save(); ctx.translate(x + dx, y + dy); ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(${sr},${sg},${sb},0.9)`); g.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  });
  // 잎: 위 반 잎 색 · 아래 반 음영 · 가운데 잎맥
  const leaf = (x, y, len, wid, a) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = C.leaf; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.5, -wid, len, 0); ctx.quadraticCurveTo(len * 0.5, wid, 0, 0); ctx.fill();
    ctx.fillStyle = C.lshade; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.5, wid, len, 0); ctx.quadraticCurveTo(len * 0.5, wid * 0.25, 0, 0); ctx.fill();
    ctx.restore();
  };
  // 흰 장미: 바깥 꽃잎 여섯 장 (음영이 아래로 조금 비침) · 안쪽 꽃잎 소용돌이 선 · 가운데 봉긋
  const rose = (x, y, R, turn) => {
    ctx.fillStyle = C.rshade;
    for (let i = 0; i < 6; i++) { const a = turn + i * Math.PI / 3; ctx.beginPath(); ctx.arc(x + Math.cos(a) * R * 0.56, y + Math.sin(a) * R * 0.56 + 2, R * 0.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = C.rose;
    for (let i = 0; i < 6; i++) { const a = turn + i * Math.PI / 3; ctx.beginPath(); ctx.arc(x + Math.cos(a) * R * 0.54, y + Math.sin(a) * R * 0.54, R * 0.46, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath(); ctx.arc(x, y, R * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.rshade; ctx.lineWidth = Math.max(1.4, R * 0.07); ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) { const r0 = R * (0.16 + k * 0.15); ctx.beginPath(); ctx.arc(x + (k % 2 ? 1.2 : -1.2), y - k * 0.8, r0, turn + k * 2.1, turn + k * 2.1 + Math.PI * 1.3); ctx.stroke(); }
    ctx.fillStyle = C.rshade; ctx.beginPath(); ctx.arc(x, y, R * 0.1, 0, Math.PI * 2); ctx.fill();
  };
  // 연분홍 꽃: 둥근 꽃잎 다섯 장 · 가운데 진한 점
  const bloom = (x, y, R, turn) => {
    ctx.fillStyle = C.pink;
    for (let i = 0; i < 5; i++) { const a = turn + i * Math.PI * 2 / 5; ctx.beginPath(); ctx.arc(x + Math.cos(a) * R * 0.55, y + Math.sin(a) * R * 0.55, R * 0.47, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = shade(C.pink, -0.12); ctx.beginPath(); ctx.arc(x, y, R * 0.24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.rose; ctx.beginPath(); ctx.arc(x - R * 0.06, y - R * 0.08, R * 0.08, 0, Math.PI * 2); ctx.fill();
  };
  // 열매: 짧은 줄기 끝에 빨간 알 넷 (작은 밝은 점)
  const berries = (x, y, s) => {
    const tips = [[-9, -10], [6, -13], [12, -2], [-2, 2]].map(([a, b]) => [x + a * s, y + b * s]);
    ctx.strokeStyle = C.lshade; ctx.lineWidth = 1.3;
    for (const [tx, ty] of tips) { ctx.beginPath(); ctx.moveTo(x, y + 8 * s); ctx.quadraticCurveTo((x + tx) / 2, ty + 4 * s, tx, ty); ctx.stroke(); }
    for (const [tx, ty] of tips) {
      ctx.fillStyle = C.berry; ctx.beginPath(); ctx.arc(tx, ty, 4.6 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = shade(C.berry, 0.4); ctx.beginPath(); ctx.arc(tx - 1.4 * s, ty - 1.4 * s, 1.3 * s, 0, Math.PI * 2); ctx.fill();
    }
  };
  // 덩굴 줄기 (가운데 x · 굽는 폭 · 위상) — y 0 과 512 에서 같은 자리라 세로로 이어짐
  const vineX = (cx, amp, ph, y) => cx + amp * Math.sin((y / S) * Math.PI * 2 + ph);
  // 덩굴마다 꽃 자리: [y, 종류, 옆(-1 왼 · 1 오른 · 0 줄기 위), 크기]
  const ON_VINE = [[40, 'rose', 0, 36], [146, 'pink', 1, 14], [196, 'berry', -1, 1.1], [290, 'rose', -1, 27], [368, 'pink', 1, 12], [424, 'berry', 1, 1], [470, 'rose', -1, 15]];
  const vine = (cx, amp, ph, flip, dy0, dx, dy) => {
    const vx = (y) => vineX(cx, amp, ph, y - dy0) + dx;
    ctx.strokeStyle = C.lshade; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); for (let y = -8; y <= S + 8; y += 8) (y > -8 ? ctx.lineTo(vx(y + dy0), y + dy0 + dy) : ctx.moveTo(vx(y + dy0), y + dy0 + dy)); ctx.stroke();
    // 줄기를 따라 번갈아 작은 잎
    for (let y = 20, k = 0; y < S; y += 44, k++) {
      const s = (k % 2 ? 1 : -1) * flip, yy = y + dy0;
      leaf(vx(yy), yy + dy, 24 + (k % 3) * 4, 8, s > 0 ? -0.5 : Math.PI + 0.5);
    }
    for (const [y, kind, side, size] of ON_VINE) {
      const yy = y + dy0, s = side * flip, x0 = vx(yy), y0 = yy + dy, x1 = x0 + s * (kind === 'berry' ? 22 : size * 1.2), y1 = y0 - (side ? 10 : 0);
      if (side) { ctx.strokeStyle = C.lshade; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(x0, y0 + 8); ctx.quadraticCurveTo(x0 + s * 6, y1 + 6, x1, y1); ctx.stroke(); }
      if (kind === 'rose') { leaf(x1 - 4, y1 + size * 0.5, size * 1.15, size * 0.38, 2.3); leaf(x1 + 4, y1 + size * 0.45, size * 1.05, size * 0.34, 0.7); leaf(x1 + 2, y1 - size * 0.4, size * 0.9, size * 0.3, -1.1 - s * 0.6); rose(x1, y1, size, y * 0.05); }
      else if (kind === 'pink') { leaf(x1, y1 + 4, size * 1.6, size * 0.5, s > 0 ? 0.3 : Math.PI - 0.3); bloom(x1, y1, size, y * 0.07); }
      else berries(x1, y1, size);
    }
  };
  ctx.globalAlpha = 0.9; // 은은하게 바랜 느낌
  wrap(S, (dx, dy) => {
    vine(128, 22, 0, 1, 0, dx, dy);
    vine(384, 22, Math.PI, -1, 256 - S, dx, dy);
    // 덩굴 사이 빈자리: 작은 분홍 봉오리 · 열매 한 송이
    for (const [x, y, kind] of [[256, 120, 'rose'], [256, 372, 'berry'], [0, 250, 'pink'], [0, 498, 'berry']]) {
      leaf(x + dx - 2, y + dy + 4, 22, 7, 2.5); leaf(x + dx + 2, y + dy + 4, 22, 7, 0.6);
      if (kind === 'rose') rose(x + dx, y + dy, 13, 0.8); else if (kind === 'pink') bloom(x + dx, y + dy, 10, x * 0.01); else berries(x + dx, y + dy - 2, 0.85);
    }
  });
  ctx.globalAlpha = 1;
}

// ⑥ 원목 벽판 (웨인스코팅): 원목 세로 판 8장 (64px = 15 cm) · 판 사이 얇은 홈 · 맨 위 가로 몰딩 (높이 H 가 벽판 높이 — 512px = 1.2 m)
//  가로로만 반복 (홈은 판 가장자리에 반씩) · 맨 아래는 벽 아래 걸레받이 띠(home-decor.json baseboard)가 덮음 · 무늬마다 색 C · 난수 seed
const wainscot = (C, seed) => (ctx, W, H) => {
  const r = rng(seed), mold = 34, n = 8, bw = W / n;
  for (let i = 0; i < n; i++) {
    const x = i * bw;
    ctx.fillStyle = shade(C.board, (r() - 0.5) * 0.05); ctx.fillRect(x, mold, bw, H - mold);
    // 은은한 세로 결
    for (let k = 0; k < 3; k++) {
      const gx = x + 10 + r() * (bw - 20);
      ctx.globalAlpha = 0.12 + r() * 0.1; ctx.strokeStyle = C.groove; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(gx, mold); for (let y = mold; y <= H; y += 24) ctx.lineTo(gx + Math.sin(y / 60 + k + i) * 1.4, y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 홈: 판 왼쪽 끝 · 오른쪽 끝에 반씩 (이어 붙이면 한 줄) · 홈 오른쪽 판 가장자리 살짝 밝게
    ctx.fillStyle = C.groove; ctx.fillRect(x, mold, 2, H - mold); ctx.fillRect(x + bw - 2, mold, 2, H - mold);
    ctx.globalAlpha = 0.5; ctx.fillStyle = C.molding; ctx.fillRect(x + 2, mold, 2, H - mold); ctx.globalAlpha = 1;
  }
  // 가로 몰딩: 위 둥근 턱 (밝은 선) · 몸통 · 아래 그늘 홈
  ctx.fillStyle = C.molding; ctx.fillRect(0, 0, W, mold);
  ctx.fillStyle = '#FFFFFF'; ctx.globalAlpha = 0.6; ctx.fillRect(0, 2, W, 4); ctx.globalAlpha = 1;
  ctx.fillStyle = shade(C.molding, -0.05); ctx.fillRect(0, 14, W, 3);
  ctx.fillStyle = C.groove; ctx.fillRect(0, 0, W, 2); ctx.fillRect(0, mold - 4, W, 4);
};
// 세이지 플로럴 벽판: 연한 원목 (512 × 480 = 1.125 m · 벽 3분의 1) · 크림 플로럴 벽판: 진한 원목 (512 × 363 = 0.85 m · 벽 4분의 1)
const sageWainscot = wainscot({ board: '#E6D2B0', groove: '#C9B08A', molding: '#F2E4C8' }, 20261105);
const creamWainscot = wainscot({ board: '#C98E58', groove: '#A87040', molding: '#D9A06A' }, 20261107);
// 아이보리 로즈 벽판: 크림 플로럴과 같은 구조 · 높이 (512 × 363 = 0.85 m · 벽 4분의 1) · 조금 더 차분한 원목 색
const ivoryWainscot = wainscot({ board: '#B8885A', groove: '#966A40', molding: '#C9966A' }, 20261110);

// ⑦ 원목 판 바닥: 가로로 긴 판 (폭 64px = 0.15 m · 길이 0.4 ~ 0.8 m) 을 줄마다 엇갈려 깔기 · 판마다 밝기 조금씩 · 얇은 줄눈 · 은은한 나뭇결
//  한 줄 = 판 두 장 (cut: 첫 판 길이 · 둘째 판은 512 - cut) · 줄마다 시작점을 달리 (offs) — 한 줄이 512 라 가로로 이어지고, 8줄 = 512px 로 세로도 이어짐 · 방에서는 판이 좌우(x)로
//  무늬마다 색 C · 난수 seed · gloss: 판 위쪽에 옅은 광택 띠 (웜 원목) · rows · offs · cut: 판 줄 수와 줄마다 시작점 · 첫 판 길이 (넓은 판 = 줄 수를 줄임) · tones: 판마다 밝기 (base · dark · light — 판이 적어 난수로 고르면 한 색만 나올 때) · streaks: 판마다 굵은 결 줄 수 (화이트워시 칠이 바랜 밝은 · 어두운 줄)
const plankFloor = (C, seed, { gloss = false, rows = 8, offs = [0, 160, 64, 208, 112, 16, 176, 88], cut = [288, 224, 320, 192, 256, 336, 208, 272], tones = null, streaks = 0 } = {}) => (ctx, S) => {
  const h = S / rows, gap = 3, r = rng(seed);
  ctx.fillStyle = C.joint; ctx.fillRect(0, 0, S, S);
  for (let j = 0; j < rows; j++) for (let k = 0; k < 2; k++) {
    const len = k ? S - cut[j] : cut[j];
    if (len <= gap) continue; // cut = S 면 한 줄에 판 한 장 (1.2 m 긴 판)
    const fill = shade(tones ? C[tones[j * 2 + k]] : pickOf(r, [[0.6, C.base], [0.2, C.dark], [0.2, C.light]]), (r() - 0.5) * 0.05);
    const streak = Array.from({ length: streaks }, (_, i) => ({ at: 0.1 + r() * 0.8, w: 3 + r() * 9, a: 0.3 + r() * 0.3, wave: r() * 6, from: r() * 0.4, len: 0.4 + r() * 0.6, c: i % 2 ? C.dark : C.light }));
    const grain = Array.from({ length: 4 + Math.floor(r() * 3) }, () => ({ at: 0.15 + r() * 0.7, a: 0.12 + r() * 0.12, wave: r() * 6, from: r() * 0.3, len: 0.4 + r() * 0.6, knot: r() < 0.25 ? r() : -1 }));
    for (const dx of [-S, 0]) {
      const x = offs[j] + k * cut[j] + dx + gap / 2, y = j * h + gap / 2, pw = len - gap, ph = h - gap;
      if (x > S || x + pw < 0) continue;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, pw, ph); ctx.clip();
      ctx.fillStyle = fill; ctx.fillRect(x, y, pw, ph);
      ctx.lineCap = 'round';
      for (const t0 of streak) {
        ctx.globalAlpha = t0.a; ctx.strokeStyle = t0.c; ctx.lineWidth = t0.w; ctx.beginPath();
        for (let t = 0; t <= 1.0001; t += 0.04) { const px = x + (t0.from + t * t0.len) * pw, py = y + t0.at * ph + Math.sin(t0.wave + t * 4) * 3; t ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
      ctx.strokeStyle = C.joint; ctx.lineWidth = 1.3;
      for (const g of grain) {
        ctx.globalAlpha = g.a; ctx.beginPath();
        for (let t = 0; t <= 1.0001; t += 0.04) { const px = x + (g.from + t * g.len) * pw, py = y + g.at * ph + Math.sin(g.wave + t * 6) * 1.8; t ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.stroke();
        if (g.knot >= 0) { ctx.beginPath(); ctx.ellipse(x + (0.15 + g.knot * 0.7) * pw, y + g.at * ph, 7, 2.6, 0, 0, Math.PI * 2); ctx.stroke(); }
      }
      // 광택: 판 위쪽 3분의 1 에 옅은 밝은 띠 (끝으로 갈수록 옅게)
      if (gloss) {
        const gl = ctx.createLinearGradient(x, 0, x + pw, 0);
        gl.addColorStop(0, 'rgba(255,255,255,0)'); gl.addColorStop(0.5, 'rgba(255,255,255,0.16)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = 1; ctx.fillStyle = gl; ctx.fillRect(x, y + ph * 0.12, pw, ph * 0.22);
      }
      // 판 모서리: 위 밝게 · 아래 살짝 어둡게
      ctx.globalAlpha = 0.5; ctx.fillStyle = C.light; ctx.fillRect(x, y, pw, 1.5);
      ctx.globalAlpha = 0.25; ctx.fillStyle = C.joint; ctx.fillRect(x, y + ph - 1.5, pw, 1.5);
      ctx.restore();
    }
  }
};
// 내추럴 원목 바닥 (연한 원목) · 웜 원목 바닥 (따뜻한 갈색 · 광택)
const naturalWood = plankFloor({ base: '#D8C4A4', dark: '#CDB696', light: '#E2D0B2', joint: '#B8A07E' }, 20261106);
const warmWood = plankFloor({ base: '#D49A60', dark: '#C48A52', light: '#E0AA70', joint: '#A87444' }, 20261108, { gloss: true });
// 화이트워시 원목 바닥: 하얗게 바랜 회색빛 넓고 긴 판 (3줄 = 판 폭 0.4 m · 내추럴의 2.7 배 · 한 줄에 판 한 장 = 1.2 m · 이음매는 줄마다 엇갈림 · 판마다 밝기 다르게) · 방에서는 angle 90 으로 판이 앞뒤로
const whitewashWood = plankFloor({ base: '#E6E6E2', dark: '#D6D8D4', light: '#F2F2EE', joint: '#BEC2BE' }, 20261109,
  { rows: 3, offs: [0, 296, 136], cut: [512, 512, 512], tones: ['light', null, 'base', null, 'dark', null], streaks: 8 });

// ⑧ 세이지 몰딩 패널 벽지: 세이지 단색 바탕에 얇은 사각 몰딩 액자 (한 장에 하나 · 둘레 여백이 반씩이라 이어 붙이면 간격이 같음)
//  방에서는 rows: 2 — 가로 몰딩 띠(벽판 맨 위)와 천장 사이에 액자 2줄이 딱 맞게 (Interior.wallpaper) · 가로는 1.2 m 마다
//  몰딩: 빛이 왼쪽 위에서 — 바깥 위 · 왼쪽 테와 안쪽 아래 · 오른쪽 테는 밝은 선, 반대쪽은 어두운 선 (도드라진 몰딩)
const moldingFrame = (ctx, x, y, w, h, t, C) => {
  const band = (x0, y0, x1, y1, color) => { ctx.fillStyle = color; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); };
  // 몰딩 몸통 (바탕보다 아주 살짝 밝게)
  ctx.fillStyle = C.body; ctx.fillRect(x, y, w, h); ctx.fillStyle = C.base; ctx.fillRect(x + t, y + t, w - 2 * t, h - 2 * t);
  const e = Math.max(2, Math.round(t / 3));
  // 바깥 테: 위 · 왼쪽 밝게, 아래 · 오른쪽 어둡게
  band(x, y, x + w, y + e, C.light); band(x, y, x + e, y + h, C.light);
  band(x, y + h - e, x + w, y + h, C.dark); band(x + w - e, y, x + w, y + h, C.dark);
  // 안쪽 테: 위 · 왼쪽 어둡게 (액자 안으로 꺼짐), 아래 · 오른쪽 밝게
  band(x + t - e, y + t - e, x + w - t + e, y + t, C.dark); band(x + t - e, y + t - e, x + t, y + h - t + e, C.dark);
  band(x + t - e, y + h - t, x + w - t + e, y + h - t + e, C.light); band(x + w - t, y + t - e, x + w - t + e, y + h - t + e, C.light);
};
function sageMoldingPanel(ctx, S) {
  const C = { base: '#9EB8A4', body: shade('#9EB8A4', 0.05), light: '#B4CCB8', dark: '#86A08C' };
  ctx.fillStyle = C.base; ctx.fillRect(0, 0, S, S);
  const mx = 44, my = 40; // 둘레 여백 (이웃 액자 사이 = 두 배 · 가로 0.2 m)
  moldingFrame(ctx, mx, my, S - 2 * mx, S - 2 * my, 12, C);
}
// ⑨ 세이지 몰딩 패널 벽판: 맨 위 흰 가로 몰딩 띠(의자 높이) · 연한 민트 회색 패널에 사각 몰딩 액자 (가로 0.6 m 마다) · 맨 아래 흰 걸레받이
//  512 × 484 = 1.134 m (벽 3.4 m 의 3분의 1) · 가로로만 반복 (액자 둘레 여백이 반씩) · 걸레받이는 방에서 baseboard 띠(0.25 m)가 그 앞에 그대로
function sageMoldingWainscot(ctx, W, H) {
  const P = { base: '#D6E0DA', body: shade('#D6E0DA', 0.12), light: '#E6EEEA', dark: '#C2CEC6' };
  const rail = { base: '#F2F2EC', shade: '#D8DAD2' }, railH = 34, foot = Math.round(0.25 / 1.2 * W);
  ctx.fillStyle = P.base; ctx.fillRect(0, 0, W, H);
  // 액자: 한 장에 둘 (256px = 0.6 m 마다) · 위 띠 아래 · 걸레받이 위 여백
  const mx = 30, top = railH + 34, bottom = H - foot - 30;
  for (let i = 0; i < 2; i++) moldingFrame(ctx, i * W / 2 + mx, top, W / 2 - 2 * mx, bottom - top, 10, P);
  // 가로 몰딩 띠: 위 둥근 턱 (밝은 선) · 가운데 홈 · 아래 턱 그늘
  ctx.fillStyle = rail.base; ctx.fillRect(0, 0, W, railH);
  ctx.fillStyle = '#FFFFFF'; ctx.globalAlpha = 0.7; ctx.fillRect(0, 3, W, 4); ctx.globalAlpha = 1;
  ctx.fillStyle = rail.shade; ctx.fillRect(0, 0, W, 2); ctx.fillRect(0, 16, W, 3); ctx.fillRect(0, railH - 5, W, 5);
  // 걸레받이: 흰 판 · 위 턱 음영
  ctx.fillStyle = rail.base; ctx.fillRect(0, H - foot, W, foot);
  ctx.fillStyle = rail.shade; ctx.fillRect(0, H - foot, W, 4); ctx.fillRect(0, H - foot + 14, W, 2);
}

export const PAINTERS = {
  'floor-lavender-herringbone': { w: 512, h: 512, paint: herringbone },
  'wall-pink-tile': { w: 512, h: 512, paint: pinkTile },
  'door-white-panel': { w: 512, h: 768, paint: whitePanelDoor },
  'stairs-wood-light': { w: 512, h: 256, paint: woodLightStep },
  'wall-sage-floral': { w: 512, h: 512, paint: sageFloral },
  'wall-sage-floral-wainscot': { w: 512, h: 480, paint: sageWainscot },
  'floor-natural-wood': { w: 512, h: 512, paint: naturalWood },
  'wall-cream-floral': { w: 512, h: 512, paint: creamFloral },
  'wall-cream-floral-wainscot': { w: 512, h: 363, paint: creamWainscot },
  'floor-warm-wood': { w: 512, h: 512, paint: warmWood },
  'floor-whitewash-wood': { w: 512, h: 512, paint: whitewashWood },
  'wall-sage-molding-panel': { w: 512, h: 512, paint: sageMoldingPanel },
  'wall-sage-molding-panel-wainscot': { w: 512, h: 484, paint: sageMoldingWainscot },
  'wall-ivory-rose': { w: 512, h: 512, paint: ivoryRose },
  'wall-ivory-rose-wainscot': { w: 512, h: 363, paint: ivoryWainscot },
};
