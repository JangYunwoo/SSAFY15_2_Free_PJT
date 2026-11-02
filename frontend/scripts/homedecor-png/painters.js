// 논현 홈데코 무늬 그림 (shared/home-decor.json patterns 의 png) — paint.html 이 canvas 에 그림
//  바닥 · 벽지: 512 × 512 반복 무늬 (가장자리가 맞붙게 — 넘친 판 · 타일은 반대편에 같은 색으로 다시 그림)
//  문: 512 × 768 (문틀 1.5 × 2.24 m) · 계단: 512 × 256 (계단 한 단 앞면 — 디딤판 모서리 · 조명 띠 · 빛 번짐)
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

export const PAINTERS = {
  'floor-lavender-herringbone': { w: 512, h: 512, paint: herringbone },
  'wall-pink-tile': { w: 512, h: 512, paint: pinkTile },
  'door-white-panel': { w: 512, h: 768, paint: whitePanelDoor },
  'stairs-wood-light': { w: 512, h: 256, paint: woodLightStep },
};
