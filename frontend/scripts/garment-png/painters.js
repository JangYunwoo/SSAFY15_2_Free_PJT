// ============================================================
//  편집샵 그림 PNG 그리기 (브라우저에서 실행 · paint-garment-pngs.mjs 가 public/textures/<file>.png 로 저장)
//  규격: 1024×1024 · 배경 투명 · 펼친 그림 (character.js pngFrame)
//   가로 = 몸 둘레 각도 (가운데 = 정면 · 좌우 끝 = 등 가운데에서 만남) · 세로 = 높이 (몸 관절 기준 칸)
//   T.X(d, y): 정면 가운데에서 겉면 따라 d 칸 · T.XA(a): 둘레 각도 a · T.Y(y): 높이 · T.dx(d, y): 겉면 d 칸의 가로 픽셀
//   셔츠 소매는 아래 띠 (v 0 ~ 0.14 · 왼쪽 절반 = 왼팔 · 오른쪽 절반 = 오른팔 · 아래 절반 = 아래팔 · 위 절반 = 위팔)
// ============================================================
import { HOOD, HOOD_EDGE, TEDDY_UV as U, FISH, ANIMAL_HOOD, BACKPACK, BANDANA, SPORT_SHADES, sportShadesPath, LEG_PNG } from '../../src/game/character.js';

import { SWIM_TRUNK_JOBS } from './swimTrunks.js';
const TAU = Math.PI * 2;
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
const rgba = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
const rnd = (i, k) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
// 등 쪽 (그림 양 끝에서 만남) 은 두 번 그림: 그대로 · 한 바퀴 옮겨서
const twice = (W, draw) => { draw(0); draw(-W); draw(W); };

// ---------- ① 서스펜더 셔츠: 크림 화이트 · 셔츠 깃 · 검정 끈 리본 · 그레이브라운 서스펜더 (앞 두 줄 · 등은 Y 자) · 금 클립 · 주름 그늘 · 밑단 안쪽 하의 색 그늘 ----------
function suspenderShirt(g, T, { base, fold, ribbon, strap, clip, hemTint }) {
  const { W, H, X, XA, Y, dx } = T, hem = -0.75, top = 6.6;
  g.fillStyle = base; g.fillRect(0, Y(top), W, Y(hem - 0.12) - Y(top));
  // 주름: 가슴 아래부터 밑단까지 부드럽게 흔들리는 세로 그늘 + 옆 밝은 결
  for (let i = 0; i < 15; i++) {
    const a = -Math.PI + (i / 15) * TAU + rnd(i, 1) * 0.18, y0 = 3.6 + rnd(i, 2) * 1.8;
    g.strokeStyle = rgba(fold, 0.32); g.lineWidth = 16 + rnd(i, 3) * 14; g.lineCap = 'round';
    g.beginPath(); g.moveTo(XA(a), Y(y0));
    for (let y = y0; y > hem; y -= 0.25) g.lineTo(XA(a + Math.sin(y * 2.1 + i) * 0.035), Y(y));
    g.stroke();
    g.strokeStyle = rgba('#ffffff', 0.22); g.lineWidth = 8; g.beginPath(); g.moveTo(XA(a + 0.09), Y(y0 - 0.4)); g.lineTo(XA(a + 0.1), Y(hem + 0.3)); g.stroke();
  }
  // 밑단 위 부풂: 가로 그늘 · 밑단 안쪽으로 하의 색이 비치는 그늘
  let gr = g.createLinearGradient(0, Y(0.9), 0, Y(-0.2)); gr.addColorStop(0, rgba(fold, 0)); gr.addColorStop(1, rgba(fold, 0.55));
  g.fillStyle = gr; g.fillRect(0, Y(0.9), W, Y(-0.2) - Y(0.9));
  gr = g.createLinearGradient(0, Y(-0.25), 0, Y(hem - 0.12)); gr.addColorStop(0, rgba(hemTint, 0)); gr.addColorStop(1, rgba(hemTint, 0.55));
  g.fillStyle = gr; g.fillRect(0, Y(-0.25), W, Y(hem - 0.12) - Y(-0.25));
  // 가운데 단추 줄: 은은한 세로 그늘 + 작은 단추
  g.fillStyle = rgba(fold, 0.7); g.fillRect(X(0, 3) - 5, Y(5.7), 10, Y(hem) - Y(5.7));
  g.fillStyle = rgba('#ffffff', 0.5); g.fillRect(X(0, 3) + 5, Y(5.7), 3, Y(hem) - Y(5.7));
  for (let y = 5.2; y > hem + 0.3; y -= 0.95) { g.fillStyle = hex(base, -18); g.beginPath(); g.arc(X(0, y), Y(y), 6, 0, TAU); g.fill(); }
  // 셔츠 깃: 목둘레에서 양쪽으로 젖혀진 뾰족한 깃 (그늘 · 테두리)
  for (const s of [-1, 1]) {
    const pts = [[s * 0.05, 6.5], [s * 0.95, 6.45], [s * 0.85, 5.75], [s * 0.45, 5.0], [s * 0.05, 5.8]];
    const path = (k, dy) => { g.beginPath(); pts.forEach(([d, y], i) => (i ? g.lineTo(X(d * k, y - dy), Y(y - dy)) : g.moveTo(X(d * k, y - dy), Y(y - dy)))); g.closePath(); };
    path(1.06, 0.04); g.fillStyle = rgba(fold, 0.9); g.fill();
    path(1, 0); g.fillStyle = hex(base, 6); g.fill(); g.strokeStyle = hex(fold, -40); g.lineWidth = 3; g.stroke();
  }
  // 서스펜더 (앞): 어깨에서 밑단 위 클립까지 · 가장자리 짙은 선 · 금 클립
  const strapW = 0.16, clipY = 0.15;
  for (const s of [-1, 1]) {
    g.fillStyle = strap; g.beginPath();
    const sd = (y) => 1.15 - 0.22 * ((y - clipY) / (top - clipY)); // 밑단 쪽은 옆구리 앞 · 위로 가며 어깨 쪽으로
    for (let y = top; y >= clipY; y -= 0.1) g.lineTo(X(s * sd(y) - strapW / 2, y), Y(y));
    for (let y = clipY; y <= top; y += 0.1) g.lineTo(X(s * sd(y) + strapW / 2, y), Y(y));
    g.closePath(); g.fill();
    g.strokeStyle = hex(strap, -30); g.lineWidth = 2; g.stroke();
    const cx = X(s * 1.15, clipY), cy = Y(clipY);
    g.fillStyle = clip; g.fillRect(cx - dx(0.1, clipY), cy - 14, dx(0.2, clipY), 28);
    g.fillStyle = hex(clip, -40); g.fillRect(cx - dx(0.06, clipY), cy - 4, dx(0.12, clipY), 8);
  }
  // 서스펜더 (등): 양 어깨에서 등 가운데로 모이는 Y 자 · 아래는 한 줄로 클립까지
  twice(W, (o) => {
    const cx = W + o, mid = 3.9, sw = dx(strapW, 4);
    g.strokeStyle = strap; g.lineWidth = sw; g.lineCap = 'butt';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(XA(Math.PI - s * 0.42) + o, Y(top)); g.lineTo(cx, Y(mid)); g.stroke(); }
    g.beginPath(); g.moveTo(cx, Y(mid)); g.lineTo(cx, Y(clipY)); g.stroke();
    g.fillStyle = hex(strap, -24); g.beginPath(); g.arc(cx, Y(mid), sw * 0.7, 0, TAU); g.fill(); // 모이는 자리 가죽 패치
    g.fillStyle = clip; g.fillRect(cx - sw, Y(clipY) - 14, sw * 2, 28);
  });
  // 검정 끈 리본: 작은 나비매듭 + 길게 늘어진 끈 두 줄 (끝은 작은 매듭)
  g.strokeStyle = ribbon; g.lineWidth = 5; g.lineCap = 'round';
  const ky = 5.7; g.lineWidth = 8;
  for (const s of [-1, 1]) {
    g.beginPath(); g.ellipse(X(s * 0.22, ky + 0.03), Y(ky + 0.03), dx(0.2, ky), 22, s * 0.4, 0, TAU); g.stroke();
    g.beginPath(); g.moveTo(X(s * 0.03, ky), Y(ky)); g.quadraticCurveTo(X(s * 0.08, ky - 0.9), Y(ky - 0.9), X(s * 0.16, ky - 2.0), Y(ky - 2.0)); g.stroke();
    g.fillStyle = ribbon; g.beginPath(); g.arc(X(s * 0.16, ky - 2.0), Y(ky - 2.0), 8, 0, TAU); g.fill();
  }
  g.fillStyle = ribbon; g.beginPath(); g.arc(X(0, ky), Y(ky), 11, 0, TAU); g.fill();
  // 소매 (아래 띠): 크림 바탕 · 비스듬한 주름 · 얇은 소맷단 (아래팔 아래 끝)
  const sv0 = H * (1 - 0.14);
  g.fillStyle = base; g.fillRect(0, sv0, W, H - sv0);
  for (let i = 0; i < 40; i++) {
    const x = (i / 40) * W + rnd(i, 4) * 10, y = sv0 + rnd(i, 5) * (H - sv0) * 0.8;
    g.strokeStyle = rgba(fold, 0.6); g.lineWidth = 5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 18, y + 40); g.stroke();
  }
  g.fillStyle = rgba(fold, 0.55); g.fillRect(0, H * (1 - 0.07) - 3, W, 6); // 팔꿈치 접힘
  g.fillStyle = hex(base, -10); g.fillRect(0, H - 14, W, 14); // 소맷단
  g.fillStyle = hex(fold, -30); g.fillRect(0, H - 15, W, 2);
}

// ---------- ② 체크 플리츠 스커트: 그레이 바탕 타탄 (네이비 굵은 띠 · 가는 레드 · 흰 줄 · 겹친 칸은 진하게) · 주름 그늘 · 허리 띠 ----------
//  세로 줄은 둘레 각도로 같은 간격 (한 바퀴에 정수 번) → 등 가운데 이음새에서 줄이 어긋나지 않음
function tartanSkirt(g, T, { base, navy, red, white, waistTop, hem }) {
  const { W, H, XA, Y } = T, top = waistTop + 0.15, n = 12, step = TAU / n;
  g.fillStyle = base; g.fillRect(0, Y(top), W, Y(hem - 0.3) - Y(top));
  const vband = (a, w, c, alpha) => { g.globalAlpha = alpha; g.fillStyle = c; g.fillRect(XA(a) - w / 2, Y(top), w, Y(hem - 0.3) - Y(top)); };
  const hband = (y, h, c, alpha) => { g.globalAlpha = alpha; g.fillStyle = c; g.fillRect(0, Y(y) - h / 2, W, h); };
  for (let i = 0; i < n; i++) { const a = -Math.PI + i * step; vband(a, 30, navy, 0.55); vband(a + step / 2, 4, red, 0.9); vband(a + step * 0.28, 3, white, 0.8); vband(a - step * 0.28, 3, white, 0.8); }
  for (let y = hem + 0.15; y < top; y += 0.62) { hband(y, 28, navy, 0.5); hband(y + 0.31, 4, red, 0.9); hband(y + 0.17, 3, white, 0.75); hband(y - 0.17, 3, white, 0.75); }
  g.globalAlpha = 1;
  // 주름 그늘: 주름 회전체 (한 바퀴 28 주름) 와 같은 간격 · 접힌 쪽 그늘 + 반대쪽 밝은 결
  const fold = TAU / 28;
  for (let i = 0; i < 28; i++) {
    const a = -Math.PI + i * fold, gr = g.createLinearGradient(XA(a), 0, XA(a + fold), 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.16)'); gr.addColorStop(0.35, 'rgba(0,0,0,0)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0.1)');
    g.fillStyle = gr; g.fillRect(XA(a), Y(1.15), XA(a + fold) - XA(a), Y(hem - 0.3) - Y(1.15));
  }
  // 허리 띠 (위 · 아래 박음질) · 밑단 어두운 테
  g.fillStyle = hex(base, -26); g.fillRect(0, Y(top), W, Y(1.15) - Y(top));
  for (const y of [1.2, top - 0.08]) { g.fillStyle = hex(base, -48); g.fillRect(0, Y(y) - 1.5, W, 3); }
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, Y(hem + 0.12), W, Y(hem - 0.3) - Y(hem + 0.12));
}

// ---------- ③ 네이비 롱스커트: 살짝 바랜 데님 같은 세로 결 · 밑단 쪽으로 퍼지는 주름 그늘 (한 바퀴 14 주름) · 허리 ----------
function maxiSkirt(g, T, { base, light, dark }) {
  const { W, H, XA, Y } = T;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) { // 세로 결: 가늘고 짧은 밝은 · 어두운 줄
    const x = rnd(i, 1) * W, y = rnd(i, 2) * H, h = 20 + rnd(i, 3) * 70;
    g.fillStyle = rgba(rnd(i, 4) > 0.5 ? light : dark, 0.18 + rnd(i, 5) * 0.2); g.fillRect(x, y, 1.5 + rnd(i, 6) * 1.5, h);
  }
  const fold = TAU / 14;
  for (let i = 0; i < 14; i++) {
    const a = -Math.PI + i * fold, gr = g.createLinearGradient(XA(a), 0, XA(a + fold), 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.22)'); gr.addColorStop(0.3, 'rgba(0,0,0,0)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.07)'); gr.addColorStop(1, 'rgba(0,0,0,0.16)');
    g.fillStyle = gr; g.fillRect(XA(a), Y(-0.3), XA(a + fold) - XA(a), H - Y(-0.3));
  }
  const fade = g.createLinearGradient(0, Y(-0.3), 0, Y(0.9)); fade.addColorStop(0, rgba(base, 0)); fade.addColorStop(1, rgba(base, 0.9)); // 허리 쪽은 주름 없이
  g.fillStyle = fade; g.fillRect(0, Y(0.9), W, Y(-0.3) - Y(0.9));
  g.fillStyle = rgba(light, 0.35); g.fillRect(0, Y(-4.35), W, Y(-4.5) - Y(-4.35)); // 밑단 바랜 테
}

// ---------- ④ 뉴스보이 캡 (회전체 uv: 가로 = 둘레 · 가운데 정면 · 세로 = 아랫단 0 → 정수리 1): 8쪽 패널 (정면은 한 조각 가운데) · 패널마다 가운데가 밝게 부푼 결 · 이음선 · 울 펠트 결 · 아랫단 띠 ----------
function newsboyCap(g, T, { base, seam }) {
  const { W, H } = T, n = 8, pw = W / n, off = W / 2 - pw / 2;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = -1; i <= n; i++) { // 패널 부풂: 가운데 밝게 · 이음선 쪽 어둡게
    const x0 = off + i * pw, gr = g.createLinearGradient(x0, 0, x0 + pw, 0);
    gr.addColorStop(0, rgba(seam, 0.55)); gr.addColorStop(0.5, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, rgba(seam, 0.55));
    g.fillStyle = gr; g.fillRect(x0, 0, pw, H);
  }
  const vg = g.createLinearGradient(0, 0, 0, H); vg.addColorStop(0, 'rgba(0,0,0,0.12)'); vg.addColorStop(0.55, 'rgba(255,255,255,0.08)'); vg.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? '#ffffff' : '#000000', 0.06 + rnd(i, 2) * 0.06); g.fillRect(rnd(i, 3) * W, rnd(i, 4) * H, 2, 2); } // 펠트 결
  g.strokeStyle = seam; g.lineWidth = 5;
  for (let i = 0; i <= n; i++) { const x = off + i * pw; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H * 0.86); g.stroke(); }
  g.fillStyle = hex(seam, -10); g.fillRect(0, H * 0.86, W, H * 0.14); // 아랫단 띠
  g.fillStyle = hex(seam, -40); g.fillRect(0, H * 0.86, W, 4);
  for (let x = 0; x < W; x += 18) g.fillRect(x, H * 0.93, 9, 3); // 박음질
}

// ---------- ⑦ 모카신 (반구 uv: 가로 = 둘레 · 가운데 = 앞코 · 세로 = 바닥 테 0 → 발등 꼭대기 1): 탠 스웨이드 결 · 발등 U자 스티치 (덧댄 판) · 앞쪽 끈 매듭 · 옆 바닥 테 박음질 ----------
function moccasin(g, T, { base, dark, stitch }) {
  const { W, H } = T;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 14000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? '#ffffff' : dark, 0.05 + rnd(i, 2) * 0.08); g.fillRect(rnd(i, 3) * W, rnd(i, 4) * H, 3, 3); } // 스웨이드 결
  const gr = g.createLinearGradient(0, H, 0, 0); gr.addColorStop(0, rgba(dark, 0.35)); gr.addColorStop(0.4, rgba(dark, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // 발등 덧댄 판 (U자): 앞코 쪽 (가운데 · 아래) 에서 발등 꼭대기로 · 판은 살짝 밝게 · 가장자리 주름 박음질
  const cx = W / 2, top = H * 0.02, bot = H * 0.62, rx = W * 0.075;
  g.fillStyle = rgba('#ffffff', 0.1); g.beginPath(); g.moveTo(cx - rx, top); g.lineTo(cx - rx, bot - rx); g.quadraticCurveTo(cx - rx, bot + rx * 0.4, cx, bot + rx * 0.4); g.quadraticCurveTo(cx + rx, bot + rx * 0.4, cx + rx, bot - rx); g.lineTo(cx + rx, top); g.fill();
  g.strokeStyle = dark; g.lineWidth = 6; g.stroke();
  g.setLineDash([10, 9]); g.strokeStyle = stitch; g.lineWidth = 4;
  g.beginPath(); g.moveTo(cx - rx - 14, top); g.lineTo(cx - rx - 14, bot - rx); g.quadraticCurveTo(cx - rx - 14, bot + rx * 0.4 + 14, cx, bot + rx * 0.4 + 14); g.quadraticCurveTo(cx + rx + 14, bot + rx * 0.4 + 14, cx + rx + 14, bot - rx); g.lineTo(cx + rx + 14, top); g.stroke();
  g.beginPath(); g.moveTo(0, H * 0.94); g.lineTo(W, H * 0.94); g.stroke(); // 바닥 테 박음질
  g.setLineDash([]);
  // 앞쪽 끈 매듭: 판 위쪽 가로 끈 + 작은 나비매듭 + 짧은 끈 두 줄
  g.strokeStyle = hex(dark, -10); g.lineWidth = 7; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx - rx * 1.6, H * 0.3); g.lineTo(cx + rx * 1.6, H * 0.3); g.stroke();
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 22, H * 0.3, 20, 11, 0, 0, TAU); g.stroke(); g.beginPath(); g.moveTo(cx, H * 0.3); g.lineTo(cx + s * 26, H * 0.4); g.stroke(); }
}

// ---------- 무스탕 칼라 봄버 (아우터 · 앞을 연 껍질): 바탕 · 앞섶 지퍼 테두리 크림 스티치 · 가슴 플랩 포켓 · 허리 비스듬한 포켓 · 검정 골지 밑단 · 위쪽 칼라 자리는 크림 양털 ----------
//  T.gap(y): 그 높이 앞섶이 열린 반각 (몸 쪽 껍질과 같은 값) · T.hem: 밑단 높이 · 소매는 아래 띠 (팔뚝 · 위팔 작은 패치)
function bomber(g, T, { base, rib, wool, stitch }) {
  const { W, H, X, XA, Y, dx, gap, hem } = T;
  g.fillStyle = base; g.fillRect(0, Y(7.4), W, Y(hem - 0.25) - Y(7.4));
  for (let i = 0; i < 18; i++) { // 나일론 구김: 부드러운 세로 · 사선 그늘
    const a = -Math.PI + (i / 18) * TAU + rnd(i, 1) * 0.15;
    g.strokeStyle = rgba(hex(base, -40), 0.28); g.lineWidth = 10 + rnd(i, 2) * 10; g.lineCap = 'round';
    g.beginPath(); g.moveTo(XA(a), Y(4.8 - rnd(i, 3))); g.quadraticCurveTo(XA(a + 0.08), Y(2.6), XA(a - 0.04), Y(hem + 0.7)); g.stroke();
    g.strokeStyle = rgba(hex(base, 40), 0.18); g.lineWidth = 6; g.beginPath(); g.moveTo(XA(a + 0.07), Y(4.5 - rnd(i, 3))); g.lineTo(XA(a + 0.1), Y(hem + 0.8)); g.stroke();
  }
  // 앞섶: 지퍼 테이프 (크림) + 바깥 박음질
  for (const s of [-1, 1]) {
    const edge = (off, w, c, dash) => { g.strokeStyle = c; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath(); for (let y = hem - 0.2; y <= 5.7; y += 0.05) g.lineTo(XA(s * (gap(y) + off)), Y(y)); g.stroke(); g.setLineDash([]); };
    edge(0.02, 12, hex(stitch, -24)); edge(0.06, 4, stitch, [12, 8]);
  }
  // 가슴 플랩 포켓 (박음질 테두리 · 단추) · 허리 비스듬한 입구 포켓
  for (const s of [-1, 1]) {
    const px = X(s * 1.62, 4.15), w = dx(0.8, 4.15), py = Y(4.6), h = Y(3.5) - Y(4.6);
    g.fillStyle = hex(base, -14); g.fillRect(px - w / 2, py, w, h);
    g.fillStyle = hex(base, 8); g.fillRect(px - w / 2 - 4, py - 6, w + 8, h * 0.38);
    g.setLineDash([9, 7]); g.strokeStyle = stitch; g.lineWidth = 3; g.strokeRect(px - w / 2 + 6, py + 4, w - 12, h - 10); g.setLineDash([]);
    g.fillStyle = hex(base, -50); g.beginPath(); g.arc(px, py + h * 0.28, 7, 0, TAU); g.fill();
    g.strokeStyle = hex(base, -55); g.lineWidth = 8; g.beginPath(); g.moveTo(X(s * 1.4, 2.2), Y(2.2)); g.lineTo(X(s * 1.85, 1.2), Y(1.2)); g.stroke();
    g.setLineDash([9, 7]); g.strokeStyle = stitch; g.lineWidth = 3; g.beginPath(); g.moveTo(X(s * 1.33, 2.25), Y(2.25)); g.lineTo(X(s * 1.78, 1.25), Y(1.25)); g.stroke(); g.setLineDash([]);
  }
  // 검정 골지 밑단 (한 바퀴)
  g.fillStyle = rib; g.fillRect(0, Y(hem + 0.55), W, Y(hem - 0.25) - Y(hem + 0.55));
  g.fillStyle = hex(rib, 18); for (let x = 0; x < W; x += 9) g.fillRect(x, Y(hem + 0.55), 3, Y(hem - 0.25) - Y(hem + 0.55));
  // 양털 칼라 자리 (위쪽 한 바퀴 · 아랫선은 복슬복슬한 물결): 크림 바탕에 작은 곱슬 덩어리
  g.fillStyle = wool; g.fillRect(0, 0, W, Y(5.62));
  for (let x = 0; x < W; x += 22) { g.beginPath(); g.arc(x + 11, Y(5.62), 13, 0, TAU); g.fill(); }
  for (let i = 0; i < 2600; i++) {
    const x = rnd(i, 5) * W, y = rnd(i, 6) * Y(5.6), r = 4 + rnd(i, 7) * 6;
    g.fillStyle = rgba(rnd(i, 8) > 0.5 ? '#ffffff' : hex(wool, -40), 0.35); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  // 소매 (아래 띠): 바탕 · 구김 · 위팔 바깥 작은 패치 · 팔뚝 지퍼 포켓
  const sv0 = H * (1 - 0.14);
  g.fillStyle = base; g.fillRect(0, sv0, W, H - sv0);
  for (let i = 0; i < 30; i++) { const x = rnd(i, 9) * W, y = sv0 + rnd(i, 10) * (H - sv0); g.strokeStyle = rgba(hex(base, -40), 0.3); g.lineWidth = 6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 24, y + 18); g.stroke(); }
  for (const u0 of [0, 0.5]) {
    const cx = (u0 + (u0 ? 0.125 : 0.375)) * W; // 소매 바깥쪽 (왼팔은 -x · 오른팔은 +x 쪽)
    g.fillStyle = hex(base, -22); g.fillRect(cx - 34, H * (1 - 0.12), 68, 40); g.strokeStyle = stitch; g.setLineDash([7, 6]); g.lineWidth = 2; g.strokeRect(cx - 30, H * (1 - 0.12) + 4, 60, 32); g.setLineDash([]);
    g.fillStyle = hex(stitch, -30); g.fillRect(cx - 26, H * (1 - 0.045), 52, 5);
  }
}

// ---------- 레드 꽈배기 니트 (상의): 꽈배기 무늬 세로 줄 (어두운 레드 · 꼬인 결 밝게) · 사이 안뜨기 결 · 니트 코 · 골지 밑단 · 소매도 같은 결 + 골지 소맷단 ----------
function cableKnit(g, T, { base, cable }) {
  const { W, H, XA, Y } = T, n = 12, step = TAU / n;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 14) for (let x = (y / 14) % 2 ? 0 : 6; x < W; x += 12) { g.strokeStyle = rgba(hex(base, -30), 0.45); g.lineWidth = 2; g.beginPath(); g.moveTo(x - 4, y); g.lineTo(x, y + 8); g.lineTo(x + 4, y); g.stroke(); }
  const rope = (cx, y0, y1, w) => { // 꼬인 밧줄: 두 가닥이 번갈아 위로 (S 자) · 가닥 위쪽 밝게
    for (let y = y0, i = 0; y < y1; y += 44, i++) {
      for (const side of [i % 2 ? 1 : -1, i % 2 ? -1 : 1]) {
        g.strokeStyle = side > 0 ? cable : hex(cable, -18); g.lineWidth = w * 0.42; g.lineCap = 'round';
        g.beginPath(); g.moveTo(cx - side * w * 0.35, y); g.bezierCurveTo(cx - side * w * 0.35, y + 22, cx + side * w * 0.35, y + 22, cx + side * w * 0.35, y + 44); g.stroke();
      }
      g.strokeStyle = rgba('#ffffff', 0.16); g.lineWidth = 3; g.beginPath(); g.moveTo(cx - w * 0.3, y + 8); g.quadraticCurveTo(cx, y + 18, cx + w * 0.3, y + 30); g.stroke();
    }
  };
  for (let i = 0; i < n; i++) {
    const a = -Math.PI + i * step, cx = XA(a);
    rope(cx, 0, H * 0.86, 34);
    g.fillStyle = hex(cable, -14); g.fillRect(XA(a + step / 2) - 2, 0, 4, H * 0.86); // 안뜨기 줄
    g.fillStyle = rgba(hex(cable, -10), 0.6); g.fillRect(cx - 26, 0, 3, H * 0.86); g.fillRect(cx + 23, 0, 3, H * 0.86);
  }
  // 골지 밑단 (몸통 아랫단) · 소매 아래 띠: 같은 결 + 골지 소맷단
  const rib = (y0, y1) => { g.fillStyle = hex(base, -6); g.fillRect(0, y0, W, y1 - y0); g.fillStyle = hex(base, -36); for (let x = 0; x < W; x += 8) g.fillRect(x, y0, 3, y1 - y0); };
  rib(Y(0.4), Y(-0.3));
  const sv0 = H * (1 - 0.14);
  g.fillStyle = base; g.fillRect(0, sv0, W, H - sv0);
  for (let i = 0; i < 8; i++) rope((i + 0.5) * (W / 8), sv0, H - 30, 26);
  rib(H - 30, H);
}

// ---------- 다리 그림 (character.js LEG_PNG): 가로 = 다리 둘레 (가운데 = 앞 · 0.25 = 바깥쪽 · 0.75 = 안쪽 · 양 끝 = 뒤) · 세로 = 관절 기준 높이 ----------
const legY = (H, [y0, y1], v0 = 0, v1 = 1) => (y) => (1 - (v0 + ((y - y0) / (y1 - y0)) * (v1 - v0))) * H;
const twill = (g, x0, y0, w, h, c, alpha) => { g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip(); g.strokeStyle = rgba(c, alpha); g.lineWidth = 2; for (let x = x0 - h; x < x0 + w; x += 7) { g.beginPath(); g.moveTo(x, y0 + h); g.lineTo(x + h, y0); g.stroke(); } g.restore(); };

// 카고 반바지: 면 트윌 결 · 바깥 큰 카고 주머니 (덮개 · 박음질 · 단추) · 옆 · 안쪽 솔기 · 앞 비스듬한 주머니 입구 · 롤업 밑단
function cargoShorts(g, T, { base, stitch }) {
  const { W, H } = T, Y = legY(H, [-2.75, 0.8]);
  g.fillStyle = base; g.fillRect(0, 0, W, H); twill(g, 0, 0, W, H, hex(base, -30), 0.25);
  for (const x of [0.25 * W, 0.75 * W]) { g.fillStyle = hex(base, -28); g.fillRect(x - 2, 0, 4, H); g.setLineDash([8, 6]); g.strokeStyle = stitch; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 7, 0); g.lineTo(x + 7, H); g.stroke(); g.setLineDash([]); }
  const px = 0.25 * W, pw = 0.2 * W, top = Y(-0.85), bot = Y(-1.95);
  g.fillStyle = hex(base, -12); g.fillRect(px - pw / 2, top, pw, bot - top); // 카고 주머니
  g.setLineDash([8, 6]); g.strokeStyle = stitch; g.lineWidth = 3; g.strokeRect(px - pw / 2 + 6, top + 6, pw - 12, bot - top - 12); g.setLineDash([]);
  g.fillStyle = hex(base, 6); g.fillRect(px - pw / 2 - 6, top - 10, pw + 12, (bot - top) * 0.3); // 덮개
  g.strokeStyle = hex(base, -40); g.lineWidth = 3; g.strokeRect(px - pw / 2 - 6, top - 10, pw + 12, (bot - top) * 0.3);
  g.fillStyle = hex(base, -50); g.beginPath(); g.arc(px, top + (bot - top) * 0.18, 8, 0, TAU); g.fill();
  g.strokeStyle = hex(base, -45); g.lineWidth = 6; g.beginPath(); g.moveTo(0.4 * W, Y(0.6)); g.lineTo(0.32 * W, Y(-0.2)); g.stroke(); // 앞 주머니 입구
  g.fillStyle = hex(base, 10); g.fillRect(0, Y(-2.0), W, Y(-2.75) - Y(-2.0)); // 롤업 밑단
  g.fillStyle = hex(base, -36); g.fillRect(0, Y(-2.0) - 2, W, 4); g.fillRect(0, Y(-2.3) - 1, W, 3);
}

// 디스트로이드 진 (위 절반 = 허벅지 · 아래 절반 = 종아리): 차콜 데님 트윌 · 앞 허벅지 · 무릎 바랜 워싱 · 무릎 · 허벅지 찢어짐 (가로 실밥 + 흰 결) · 옆 솔기 박음질 · 밑단
function rippedJeans(g, T, { base, wash, thread, stitch }) {
  const { W, H } = T, YU = legY(H, [-2.75, 0.85], 0.5, 1), YL = legY(H, [-2.0, 0.5], 0, 0.5);
  g.fillStyle = base; g.fillRect(0, 0, W, H); twill(g, 0, 0, W, H, '#ffffff', 0.07); twill(g, 0, 0, W, H, '#000000', 0.12);
  const fade = (yc, h) => { const gr = g.createRadialGradient(0.5 * W, yc, 4, 0.5 * W, yc, h); gr.addColorStop(0, rgba(wash, 0.5)); gr.addColorStop(1, rgba(wash, 0)); g.fillStyle = gr; g.fillRect(0, yc - h, W, h * 2); };
  fade(YU(-1.2), 200); fade(YL(0.1), 140); // 허벅지 앞 · 무릎 워싱
  for (let i = 0; i < 400; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? wash : '#000000', 0.12); g.fillRect(rnd(i, 2) * W, rnd(i, 3) * H, 2, 14 + rnd(i, 4) * 30); } // 데님 세로 결
  const rip = (cx, cy, w, h) => { // 찢어짐: 짙은 구멍 + 가로 흰 실밥 여러 줄 + 가장자리 해진 결
    g.fillStyle = hex(base, -30); g.beginPath(); g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU); g.fill();
    g.strokeStyle = thread; g.lineCap = 'round';
    for (let k = 0; k < 6; k++) { const y = cy - h / 2 + (h * (k + 0.5)) / 6; g.lineWidth = 3 + (k % 2); g.beginPath(); g.moveTo(cx - w * 0.5, y + (k % 2) * 2); g.lineTo(cx + w * 0.5, y - (k % 2) * 2); g.stroke(); }
    g.strokeStyle = rgba(thread, 0.6); g.lineWidth = 2; for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU; g.beginPath(); g.moveTo(cx + Math.cos(a) * w * 0.5, cy + Math.sin(a) * h * 0.5); g.lineTo(cx + Math.cos(a) * w * 0.62, cy + Math.sin(a) * h * 0.62); g.stroke(); }
  };
  rip(0.5 * W, YL(0.15), 110, 60); rip(0.47 * W, YU(-1.0), 80, 40); rip(0.55 * W, YU(-1.75), 60, 30);
  for (const x of [0.25 * W, 0.75 * W]) { g.fillStyle = hex(base, -18); g.fillRect(x - 2, 0, 4, H); g.setLineDash([8, 6]); g.strokeStyle = stitch; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 6, 0); g.lineTo(x + 6, H); g.stroke(); g.setLineDash([]); }
  g.fillStyle = hex(base, -14); g.fillRect(0, YL(-1.6), W, YL(-2.0) - YL(-1.6)); g.fillStyle = rgba(stitch, 0.8); g.fillRect(0, YL(-1.62) - 1, W, 2); // 밑단 접단
}

// ---------- 브라운 무스탕 재킷 (지퍼를 잠근 봄버 · frame bomberClosed): 가죽 결 · 은은한 광택 · 어깨 · 팔꿈치 주름 · 어깨 · 옆 패널 절개선 ----------
//  앞: 가운데 금색 지퍼 (짙은 테이프) · 뭉게뭉게한 크림 양털 칼라 · 왼쪽 가슴 (입은 사람 왼쪽 = 그림 d > 0) 세로 가죽 스트랩 2줄 · 비스듬한 웰트 포켓 2개
//  허리 아래 짙은 가죽 절개 띠 · 밑단 양옆 가죽 탭 + 은색 사각 버클 · 밑단 양털 · 뒤: 가죽 + 절개 띠 + 밑단 양털 · 소매 (아래 띠): 가죽 + 크림 양털 커프스
const fluff = (g, x0, y0, w, h, { wool, shade, deep }, edgeUp = true, seed = 1) => { // 양털: 바탕 + 동글동글한 털 뭉치 결 · 한쪽 가장자리가 뭉게뭉게
  g.fillStyle = wool; g.fillRect(x0, y0, w, h);
  for (let i = 0; i < (w * h) / 260; i++) { const x = x0 + rnd(i, seed) * w, y = y0 + rnd(i, seed + 1) * h, r = 5 + rnd(i, seed + 2) * 9; g.fillStyle = rgba(rnd(i, seed + 3) > 0.45 ? shade : '#ffffff', 0.35); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.strokeStyle = rgba(deep, 0.25); g.lineWidth = 1.5; g.stroke(); }
  for (let x = x0; x < x0 + w; x += 18 + rnd(x, seed + 4) * 14) { const r = 14 + rnd(x, seed + 5) * 12, y = edgeUp ? y0 : y0 + h; g.fillStyle = wool; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.strokeStyle = rgba(deep, 0.35); g.lineWidth = 2; g.beginPath(); g.arc(x, y, r, edgeUp ? Math.PI : 0, edgeUp ? TAU : Math.PI); g.stroke(); }
};
function mustangJacket(g, T, { base, shade, light, seam, wool, woolShade, woolDeep, strap, strapShade, strapStitch, buckle, buckleShade, zip, zipTape }) {
  const { W, H, X, XA, Y, dx, hem } = T, ky = Y(0) - Y(1), W3 = { wool, shade: woolShade, deep: woolDeep };
  g.fillStyle = base; g.fillRect(0, Y(7.4), W, Y(hem - 0.25) - Y(7.4));
  for (let i = 0; i < 9000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? light : shade, 0.12); g.fillRect(rnd(i, 2) * W, Y(7.4) + rnd(i, 3) * (Y(hem) - Y(7.4)), 3, 2); } // 가죽 결
  // 광택 (가슴 · 등 위쪽 넓게) · 어깨 주름 (비스듬히) · 옆 그늘
  for (const cx of [W * 0.5, 0, W]) { const gr = g.createRadialGradient(cx, Y(4.2), 10, cx, Y(4.2), W * 0.2); gr.addColorStop(0, rgba(light, 0.55)); gr.addColorStop(1, rgba(light, 0)); g.fillStyle = gr; g.fillRect(cx - W * 0.2, Y(6), W * 0.4, Y(2) - Y(6)); }
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const a = s * (Math.PI / 2 - 0.25 + i * 0.12); g.strokeStyle = rgba(shade, 0.55 - i * 0.12); g.lineWidth = 16 - i * 3; g.lineCap = 'round';
    g.beginPath(); g.moveTo(XA(a), Y(5.6)); g.quadraticCurveTo(XA(a - s * 0.12), Y(4.6), XA(a - s * 0.3), Y(3.6 - i * 0.2)); g.stroke();
  }
  // 절개선: 어깨 요크 (가로) · 옆 패널 (세로 · 겨드랑이에서 밑단)
  g.fillStyle = seam; g.fillRect(0, Y(5.45) - 3, W, 6);
  for (const a of [-1.3, 1.3, Math.PI - 0.6, -Math.PI + 0.6]) g.fillRect(XA(a) - 3, Y(5.4), 6, Y(hem) - Y(5.4));
  // 허리 아래 짙은 가죽 절개 띠 (위 · 아래 박음질)
  const by0 = 1.25, by1 = 1.55; g.fillStyle = seam; g.fillRect(0, Y(by1), W, Y(by0) - Y(by1));
  g.setLineDash([10, 7]); g.strokeStyle = rgba(strapStitch, 0.6); g.lineWidth = 2; for (const y of [by0 + 0.05, by1 - 0.05]) { g.beginPath(); g.moveTo(0, Y(y)); g.lineTo(W, Y(y)); g.stroke(); } g.setLineDash([]);
  // 웰트 포켓 (가슴 아래 양쪽 · 비스듬한 입구 + 테두리 박음질)
  const at = (d, y, draw) => { g.save(); g.translate(X(d, y), Y(y)); g.scale(dx(1, y), ky); draw(); g.restore(); };
  for (const s of [-1, 1]) at(s * 1.35, 2.75, () => {
    g.rotate(s * -0.5);
    g.fillStyle = rgba(shade, 0.8); g.beginPath(); g.roundRect(-0.12, -0.55, 0.24, 1.1, 0.08); g.fill();
    g.fillStyle = seam; g.fillRect(-0.04, -0.48, 0.08, 0.96);
    g.setLineDash([0.09, 0.06]); g.strokeStyle = rgba(strapStitch, 0.7); g.lineWidth = 0.03; g.strokeRect(-0.2, -0.62, 0.4, 1.24); g.setLineDash([]);
  });
  // 가죽 스트랩 2줄 (입은 사람 왼쪽 가슴 · 칼라 아래 세로) · 박음질 점선 · 끝 둥글게
  for (const d of [0.62, 0.95]) at(d, 4.25, () => {
    g.fillStyle = rgba(shade, 0.7); g.beginPath(); g.roundRect(-0.1, -0.95, 0.24, 1.95, 0.1); g.fill();
    g.fillStyle = strap; g.beginPath(); g.roundRect(-0.12, -1.0, 0.24, 1.95, 0.1); g.fill();
    g.fillStyle = strapShade; g.fillRect(-0.12, 0.55, 0.24, 0.06);
    g.setLineDash([0.08, 0.06]); g.strokeStyle = strapStitch; g.lineWidth = 0.025; g.strokeRect(-0.08, -0.92, 0.16, 1.8); g.setLineDash([]);
  });
  // 밑단 양옆 가죽 탭 + 은색 사각 버클 (절개 띠 높이)
  for (const s of [-1, 1]) at(s * 1.85, (by0 + by1) / 2, () => {
    g.fillStyle = strap; g.beginPath(); g.roundRect(s > 0 ? -0.55 : -0.25, -0.17, 0.8, 0.34, 0.08); g.fill();
    g.setLineDash([0.07, 0.05]); g.strokeStyle = strapStitch; g.lineWidth = 0.025; g.strokeRect(s > 0 ? -0.5 : -0.2, -0.12, 0.7, 0.24); g.setLineDash([]);
    const bx = s * 0.42; g.fillStyle = buckleShade; g.fillRect(bx - 0.2, -0.26, 0.4, 0.52); g.fillStyle = buckle; g.fillRect(bx - 0.18, -0.24, 0.36, 0.48);
    g.fillStyle = strap; g.fillRect(bx - 0.1, -0.15, 0.2, 0.3); g.fillStyle = buckleShade; g.fillRect(bx - 0.02, -0.15, 0.04, 0.3);
  });
  // 가운데 금색 지퍼 (목 ~ 밑단 · 짙은 테이프 · 이빨 · 위 손잡이)
  g.fillStyle = zipTape; g.fillRect(W / 2 - dx(0.12, 3), Y(5.4), dx(0.24, 3), Y(hem - 0.2) - Y(5.4));
  g.fillStyle = zip; for (let y = Y(5.4); y < Y(hem); y += 7) g.fillRect(W / 2 - 5, y, 10, 3);
  g.fillStyle = hex(zip, -30); g.beginPath(); g.roundRect(W / 2 - 9, Y(5.35), 18, 46, 5); g.fill(); g.fillStyle = zip; g.beginPath(); g.roundRect(W / 2 - 7, Y(5.35) + 2, 14, 40, 4); g.fill();
  // 양털: 칼라 (위 · 아래 가장자리 뭉게뭉게) · 밑단 (위 가장자리 뭉게뭉게)
  fluff(g, 0, Y(7.6), W, Y(5.35) - Y(7.6), W3, false, 11);
  fluff(g, 0, Y(hem + 0.38), W, Y(hem - 0.3) - Y(hem + 0.38), W3, true, 21);
  // 소매 (아래 띠): 가죽 · 팔꿈치 주름 · 아래 크림 양털 커프스
  const sv0 = H * (1 - 0.14);
  g.fillStyle = base; g.fillRect(0, sv0, W, H - sv0);
  for (let i = 0; i < 2500; i++) { g.fillStyle = rgba(rnd(i, 41) > 0.5 ? light : shade, 0.14); g.fillRect(rnd(i, 42) * W, sv0 + rnd(i, 43) * (H - sv0), 3, 2); }
  for (let i = 0; i < 16; i++) { const x = (i / 16) * W + rnd(i, 44) * 20; g.strokeStyle = rgba(shade, 0.6); g.lineWidth = 6; g.beginPath(); g.moveTo(x, H * 0.92); g.quadraticCurveTo(x + 20, H * 0.93, x + 40, H * 0.915); g.stroke(); }
  fluff(g, 0, H - 34, W, 34, W3, true, 31);
}

// ---------- 베이지 체크 7부 바지 (와이드 · 다리 그림: 위 절반 = 허벅지 LEG_PNG.wideUp · 아래 절반 = 종아리 LEG_PNG.wideCrop · 가로 0.5 = 앞 · 0.25 = 바깥 · 0.75 = 안쪽 · 양 끝 = 뒤) ----------
//  체크: 굵은 줄 (가로 · 세로 · 겹치는 곳 더 진함) + 가는 밝은 줄 · 세로 줄은 다리 둘레에 정수 번 (뒤 이음새에서 안 끊김) · 허리밴드 · 벨트 고리 · 앞 주머니 입구 · 뒷주머니 · 앞 주름선 · 무릎 음영 · 밑단 박음질
function checkPants(g, T, { base, shade, band, cross, thin, stitch }) {
  const { W, H } = T, YU = legY(H, LEG_PNG.wideUp, 0.5, 1), YL = legY(H, LEG_PNG.wideCrop, 0, 0.5), n = 5, step = W / n;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 4000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? thin : shade, 0.15); g.fillRect(rnd(i, 2) * W, rnd(i, 3) * H, 2, 6); } // 면 결
  // 체크: 세로 · 가로 굵은 줄을 반투명으로 겹쳐 (교차점이 진해짐) · 교차점은 cross 색으로 한 번 더
  g.globalAlpha = 0.55; g.fillStyle = band;
  for (let i = 0; i < n; i++) g.fillRect(i * step + step * 0.1, 0, step * 0.28, H);
  const rows = [];
  for (const [Yf, [y0, y1]] of [[YU, LEG_PNG.wideUp], [YL, LEG_PNG.wideCrop]]) for (let y = y0 + 0.2; y < y1 - 0.3; y += 0.62) { rows.push(Yf(y)); g.fillRect(0, Yf(y) - 18, W, 36); }
  g.globalAlpha = 0.5; g.fillStyle = cross;
  for (const yy of rows) for (let i = 0; i < n; i++) g.fillRect(i * step + step * 0.1, yy - 18, step * 0.28, 36);
  g.globalAlpha = 0.9; g.fillStyle = thin;
  for (let i = 0; i < n; i++) g.fillRect(i * step + step * 0.68, 0, 4, H);
  for (const yy of rows) g.fillRect(0, yy + 30, W, 3);
  g.globalAlpha = 1;
  // 앞 주름선 (허벅지 · 종아리 앞 가운데) · 무릎 음영 · 옆 · 안쪽 솔기
  for (const [a, b] of [[YU(LEG_PNG.wideUp[1] - 0.6), YU(LEG_PNG.wideUp[0])], [YL(LEG_PNG.wideCrop[1]), YL(LEG_PNG.wideCrop[0])]]) { g.fillStyle = rgba(thin, 0.8); g.fillRect(W / 2 - 2, a, 4, b - a); g.fillStyle = rgba(shade, 0.6); g.fillRect(W / 2 + 2, a, 3, b - a); }
  let gr = g.createRadialGradient(W / 2, YL(LEG_PNG.wideCrop[1] - 0.3), 6, W / 2, YL(LEG_PNG.wideCrop[1] - 0.3), W * 0.25); gr.addColorStop(0, rgba(shade, 0.55)); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(0, H * 0.5, W, H * 0.25);
  for (const x of [0.25 * W, 0.75 * W]) { g.fillStyle = rgba(shade, 0.8); g.fillRect(x - 2, 0, 4, H); }
  // 허리밴드 (허벅지 맨 위) · 벨트 고리 (앞 · 뒤 · 다리마다 2개 = 모두 4개)
  const wTop = YU(LEG_PNG.wideUp[1]), wBot = YU(LEG_PNG.wideUp[1] - 0.55);
  g.fillStyle = hex(base, -10); g.fillRect(0, 0, W, wBot); g.fillStyle = rgba(shade, 0.9); g.fillRect(0, wBot - 3, W, 5);
  g.setLineDash([8, 6]); g.strokeStyle = stitch; g.lineWidth = 2; g.beginPath(); g.moveTo(0, wBot - 10); g.lineTo(W, wBot - 10); g.stroke(); g.setLineDash([]);
  for (const x of [0.62 * W, 0.08 * W]) { g.fillStyle = shade; g.fillRect(x - 13, wTop, 26, wBot - wTop + 26); g.fillStyle = hex(base, -4); g.fillRect(x - 10, wTop, 20, wBot - wTop + 22); }
  // 앞 비스듬한 주머니 입구 (바깥 앞) · 앞 지퍼 덮개 곡선 박음질 (안쪽 앞) · 뒷주머니 (뒤)
  g.strokeStyle = hex(shade, -30); g.lineWidth = 6; g.beginPath(); g.moveTo(0.4 * W, wBot + 10); g.lineTo(0.3 * W, YU(LEG_PNG.wideUp[1] - 1.6)); g.stroke();
  g.setLineDash([8, 6]); g.strokeStyle = stitch; g.lineWidth = 2.5; g.beginPath(); g.moveTo(0.7 * W, wBot + 6); g.lineTo(0.7 * W, YU(LEG_PNG.wideUp[1] - 1.5)); g.quadraticCurveTo(0.7 * W, YU(LEG_PNG.wideUp[1] - 1.85), 0.74 * W, YU(LEG_PNG.wideUp[1] - 1.9)); g.stroke();
  for (const cx of [0.08 * W, 0.92 * W]) g.strokeRect(cx - 0.07 * W, YU(LEG_PNG.wideUp[1] - 0.9), 0.14 * W, YU(LEG_PNG.wideUp[1] - 2.0) - YU(LEG_PNG.wideUp[1] - 0.9)); // 뒷주머니 (뒤 가운데 = 양 끝)
  g.setLineDash([]);
  for (const cx of [0.08 * W, 0.92 * W]) { g.fillStyle = rgba(shade, 0.7); g.fillRect(cx - 0.07 * W, YU(LEG_PNG.wideUp[1] - 0.9), 0.14 * W, 6); }
  // 밑단 박음질 (종아리 맨 아래)
  const hy = YL(LEG_PNG.wideCrop[0] + 0.22); g.setLineDash([8, 6]); g.strokeStyle = stitch; g.lineWidth = 2.5; g.beginPath(); g.moveTo(0, hy); g.lineTo(W, hy); g.stroke(); g.setLineDash([]);
  g.fillStyle = rgba(shade, 0.7); g.fillRect(0, YL(LEG_PNG.wideCrop[0] + 0.06), W, H - YL(LEG_PNG.wideCrop[0] + 0.06));
}

// ---------- 베이지 페니 로퍼 (반구 uv · 가운데 = 앞코 · 세로 = 밑창 쪽 테 0 → 발등 꼭대기 1): 매끈한 가죽 결 · 앞코 둘레 U자 박음질 (덧댄 판) · 앞 위 하이라이트 · 옆 · 뒤 그늘 · 밑창 쪽 테 ----------
function pennyLoafer(g, T, { base, shade, light, stitch }) {
  const { W, H } = T, cx = W / 2;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 5000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? light : shade, 0.12); g.fillRect(rnd(i, 2) * W, rnd(i, 3) * H, 3, 2); } // 가죽 결
  let gr = g.createRadialGradient(cx, H * 0.45, 10, cx, H * 0.45, W * 0.18); gr.addColorStop(0, rgba(light, 0.9)); gr.addColorStop(1, rgba(light, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  for (const x0 of [0, W]) { gr = g.createLinearGradient(x0, 0, x0 ? x0 - W * 0.3 : W * 0.3, 0); gr.addColorStop(0, rgba(shade, 0.8)); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(x0 ? x0 - W * 0.3 : 0, 0, W * 0.3, H); }
  gr = g.createLinearGradient(0, H * 0.75, 0, H); gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, 0.7)); g.fillStyle = gr; g.fillRect(0, H * 0.75, W, H * 0.25);
  // 덧댄 앞판 (발등 위 U자) 가장자리 그늘 + 박음질 · 앞코 둘레 박음질
  g.strokeStyle = rgba(shade, 0.9); g.lineWidth = 8; g.beginPath(); g.ellipse(cx, H * 0.16, W * 0.12, H * 0.62, 0, 0.05, Math.PI - 0.05); g.stroke();
  g.setLineDash([10, 7]); g.strokeStyle = stitch; g.lineWidth = 3;
  g.beginPath(); g.ellipse(cx, H * 0.16, W * 0.105, H * 0.58, 0, 0.05, Math.PI - 0.05); g.stroke();
  g.beginPath(); g.ellipse(cx, H, W * 0.2, H * 0.3, 0, Math.PI, 0); g.stroke();
  g.setLineDash([]);
  g.fillStyle = rgba(shade, 0.9); g.fillRect(0, H - 16, W, 16); // 밑창 쪽 테
}

// ---------- 화이트 골지 크루 삭스 (다리 그림 · 높이 = 무릎 관절 기준 LEG_PNG.socks): 발목 위 전체 세로 골지 · 발 쪽 매끈 · 윗부분은 주름지며 내려앉은 가로 그늘 ----------
function ribCrewSocks(g, T, { base, rib, shade }) {
  const { W, H } = T, Y = legY(H, LEG_PNG.socks), ankle = -1.75;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 16) { g.fillStyle = rib; g.fillRect(x, 0, 6, Y(ankle)); g.fillStyle = rgba('#ffffff', 0.7); g.fillRect(x + 8, 0, 3, Y(ankle)); } // 세로 골지
  let gr = g.createLinearGradient(0, Y(ankle + 0.15), 0, Y(ankle - 0.1)); gr.addColorStop(0, rgba(base, 0)); gr.addColorStop(1, base); g.fillStyle = gr; g.fillRect(0, Y(ankle + 0.15), W, Y(ankle - 0.1) - Y(ankle + 0.15)); // 골지 → 발 매끈하게
  // 내려앉은 주름: 위쪽에 출렁이는 가로 그늘 두세 줄
  for (const [y, a] of [[-0.55, 0.55], [-0.8, 0.45], [-1.05, 0.3]]) {
    g.strokeStyle = rgba(shade, a); g.lineWidth = 14; g.lineCap = 'round'; g.beginPath();
    for (let x = 0; x <= W; x += 16) g.lineTo(x, Y(y) + Math.sin(x / W * TAU * 3 + y * 7) * 10);
    g.stroke();
  }
  gr = g.createLinearGradient(0, Y(-2.2), 0, Y(-1.9)); gr.addColorStop(0, rgba(shade, 0.5)); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(0, Y(-1.9), W, Y(-2.2) - Y(-1.9)); // 발바닥 쪽 그늘
}

// ---------- 니트 비니 (위 0.3~1 = 몸통 · 아래 0~0.3 = 접어 올린 밴드 · 가로 = 둘레 · 가운데 = 정면): 세로 골지 (굵은 결) · 밴드는 더 촘촘한 골지 + 접힌 윗선 ----------
function knitBeanie(g, T, { base }) {
  const { W, H } = T, bandTop = H * 0.7;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 16) { // 몸통 세로 골지: 골 · 결 밝게
    g.fillStyle = hex(base, -18); g.fillRect(x, 0, 6, bandTop);
    g.fillStyle = hex(base, 16); g.fillRect(x + 9, 0, 3, bandTop);
  }
  for (let y = 0; y < bandTop; y += 10) { g.fillStyle = rgba('#000000', 0.08); g.fillRect(0, y, W, 2); } // 니트 코 가로 결
  for (let x = 0; x < W; x += 12) { g.fillStyle = hex(base, -22); g.fillRect(x, bandTop, 5, H - bandTop); g.fillStyle = hex(base, 14); g.fillRect(x + 7, bandTop, 2, H - bandTop); }
  g.fillStyle = hex(base, -34); g.fillRect(0, bandTop - 3, W, 6); // 접힌 윗선
}

// ---------- 브라운 퍼 귀달이 니트캡 (니트 비니 그림 규격: 위 0.3~1 = 몸통 · 아래 0~0.3 = 접어 올린 밴드 · 가로 = 둘레 · 가운데 = 정면) ----------
//  몸통 세로 골지 (골 · 밝은 결 · 정수리로 모임) · 앞 위 하이라이트 · 밴드 촘촘한 골지 + 접힌 윗선 · 귀덮개 · 양털은 입체 (character.js earflapknit)
function earflapKnit(g, T, { base, shade, rib, light }) {
  const { W, H } = T, bandTop = H * 0.7;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 16) { g.fillStyle = rib; g.fillRect(x, 0, 6, bandTop); g.fillStyle = rgba(light, 0.8); g.fillRect(x + 9, 0, 3, bandTop); }
  for (let y = 0; y < bandTop; y += 10) { g.fillStyle = rgba(shade, 0.25); g.fillRect(0, y, W, 2); } // 니트 코 가로 결
  let gr = g.createRadialGradient(W / 2, bandTop * 0.55, 10, W / 2, bandTop * 0.55, W * 0.22); gr.addColorStop(0, rgba(light, 0.55)); gr.addColorStop(1, rgba(light, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, bandTop);
  for (const x0 of [0, W]) { gr = g.createLinearGradient(x0, 0, x0 ? x0 - W * 0.25 : W * 0.25, 0); gr.addColorStop(0, rgba(shade, 0.6)); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(x0 ? x0 - W * 0.25 : 0, 0, W * 0.25, H); } // 뒤쪽 그늘
  for (let x = 0; x < W; x += 12) { g.fillStyle = rib; g.fillRect(x, bandTop, 5, H - bandTop); g.fillStyle = rgba(light, 0.7); g.fillRect(x + 7, bandTop, 2, H - bandTop); }
  g.fillStyle = shade; g.fillRect(0, bandTop - 3, W, 7); // 접힌 윗선
  g.fillStyle = rgba(shade, 0.6); g.fillRect(0, H - 10, W, 10);
}

// ---------- 크롭 수영복 원피스 공통 (frame cropdress: 위 = 크롭 상의 껍질 CROP_DRESS.hem ~ 목 · 아래 = 벌룬 미니스커트 ~ 허리 CROP_DRESS.waist · 맨 아래 띠 = 퍼프 소매) ----------
//  배경 투명 = 맨살 (그린 곳만 옷) · 스커트 밑단은 물결 (스캘럽) 또는 일자 + 아래로 프릴 · 퍼프 소매는 가운데 볼록한 빛 + 소맷단
const CROP_HEM = 2.25, CROP_WAIST = 0.3, SKIRT_HEM = -2.12;
const lace = (g, T, y0, y1, c, cs) => { // 레이스 띠: 바탕 + 작은 구멍 무늬 + 아래 물결 가장자리
  const { W, Y } = T, h = Y(y0) - Y(y1);
  g.fillStyle = c; g.fillRect(0, Y(y1), W, h);
  for (let x = 0; x < W; x += 22) {
    g.fillStyle = cs; g.beginPath(); g.arc(x + 11, Y(y1) + h * 0.45, h * 0.16, 0, TAU); g.fill();
    g.fillStyle = c; g.beginPath(); g.arc(x + 11, Y(y0), h * 0.28, 0, Math.PI); g.fill();
  }
  g.fillStyle = cs; g.fillRect(0, Y(y1), W, 2);
};
const skirtArea = (g, T, scallop, draw) => { // 스커트 무늬 영역 (허리 ~ 밑단 · scallop 이면 물결 밑단) 안에서만 draw
  const { W, Y } = T, bot = SKIRT_HEM + 0.32;
  g.save(); g.beginPath(); g.moveTo(0, Y(CROP_WAIST + 0.05)); g.lineTo(W, Y(CROP_WAIST + 0.05)); g.lineTo(W, Y(bot));
  if (scallop) for (let x = W; x > 0; x -= W / 32) g.quadraticCurveTo(x - W / 64, Y(bot - 0.42), x - W / 32, Y(bot)); else g.lineTo(0, Y(bot));
  g.closePath(); g.clip(); draw(); g.restore();
};
const frill = (g, T, c, cs) => { // 스커트 아래 프릴 (밑단까지 · 잔주름)
  const { W, Y } = T;
  g.fillStyle = c; g.fillRect(0, Y(SKIRT_HEM + 0.42), W, Y(SKIRT_HEM) - Y(SKIRT_HEM + 0.42));
  for (let x = 0; x < W; x += 14) { g.fillStyle = rgba(cs, 0.8); g.fillRect(x, Y(SKIRT_HEM + 0.3), 4, Y(SKIRT_HEM) - Y(SKIRT_HEM + 0.3)); }
  for (let x = 0; x < W; x += 28) { g.fillStyle = c; g.beginPath(); g.arc(x + 14, Y(SKIRT_HEM), 12, 0, Math.PI); g.fill(); }
};
const skirtShade = (g, T, sh) => { // 스커트 주름 그늘 (세로 결 · 허리 쪽)
  const { W, XA, Y } = T;
  for (let i = 0; i < 16; i++) {
    const a = -Math.PI + (i / 16) * TAU, gr = g.createLinearGradient(XA(a), 0, XA(a + TAU / 16), 0);
    gr.addColorStop(0, rgba(sh, 0.35)); gr.addColorStop(0.4, rgba(sh, 0)); gr.addColorStop(1, rgba(sh, 0.2));
    g.fillStyle = gr; g.fillRect(XA(a), Y(CROP_WAIST + 0.1), XA(a + TAU / 16) - XA(a), Y(SKIRT_HEM) - Y(CROP_WAIST + 0.1));
  }
  const gr = g.createLinearGradient(0, Y(CROP_WAIST + 0.1), 0, Y(-0.6)); gr.addColorStop(0, rgba(sh, 0.5)); gr.addColorStop(1, rgba(sh, 0));
  g.fillStyle = gr; g.fillRect(0, Y(CROP_WAIST + 0.1), W, Y(-0.6) - Y(CROP_WAIST + 0.1));
};
const puffSleeve = (g, T, c, sh, light, cuff, cuffShade) => { // 퍼프 소매 (아래 띠 · 왼쪽 절반 = 왼팔 · 오른쪽 절반 = 오른팔 · 아래 = 소맷단)
  const { W, H } = T, sv0 = H * (1 - 0.14);
  g.fillStyle = c; g.fillRect(0, sv0, W, H - sv0);
  for (const cx of [W * 0.25, W * 0.75]) {
    const gr = g.createRadialGradient(cx, sv0 + (H - sv0) * 0.45, 4, cx, sv0 + (H - sv0) * 0.45, W * 0.2); gr.addColorStop(0, rgba(light, 0.8)); gr.addColorStop(1, rgba(light, 0));
    g.fillStyle = gr; g.fillRect(cx - W * 0.25, sv0, W * 0.5, H - sv0);
  }
  for (let i = 0; i < 20; i++) { const x = (i / 20) * W; g.strokeStyle = rgba(sh, 0.5); g.lineWidth = 5; g.beginPath(); g.moveTo(x, sv0 + 10); g.quadraticCurveTo(x + 12, sv0 + (H - sv0) * 0.5, x, H - 24); g.stroke(); } // 오므린 주름
  g.fillStyle = cuff; g.fillRect(0, H - 22, W, 22); g.fillStyle = cuffShade; g.fillRect(0, H - 22, W, 3);
};
const topShade = (g, T, y0, y1, sh, light) => { // 상의 그늘 · 가슴 빛 · 등 쪽 그늘
  const { W, Y } = T;
  let gr = g.createLinearGradient(0, Y(y1), 0, Y(y0)); gr.addColorStop(0, rgba(light, 0.3)); gr.addColorStop(1, rgba(sh, 0.45));
  g.fillStyle = gr; g.fillRect(0, Y(y1), W, Y(y0) - Y(y1));
  for (const x0 of [0, W]) { gr = g.createLinearGradient(x0, 0, x0 ? x0 - W * 0.2 : W * 0.2, 0); gr.addColorStop(0, rgba(sh, 0.45)); gr.addColorStop(1, rgba(sh, 0)); g.fillStyle = gr; g.fillRect(x0 ? x0 - W * 0.2 : 0, Y(y1), W * 0.2, Y(y0) - Y(y1)); }
};
const bow = (g, T, d, y, c, sh, k = 1) => { // 작은 리본 (칸 단위)
  const { X, Y, dx } = T;
  g.save(); g.translate(X(d, y), Y(y)); g.scale(dx(1, y) * k, (Y(0) - Y(1)) * k);
  for (const s of [-1, 1]) { g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(s * 0.32, -0.22, s * 0.36, 0); g.quadraticCurveTo(s * 0.32, 0.22, 0, 0); g.fill(); g.strokeStyle = sh; g.lineWidth = 0.03; g.stroke(); }
  g.fillStyle = sh; g.beginPath(); g.arc(0, 0, 0.07, 0, TAU); g.fill(); g.restore();
};

// ① 그린 깅엄 꼬리 원피스: 오프숄더 초록 크롭 탑 (가슴 가운데 진초록 리본 · 밑단 흰 레이스 · 등을 가로지르는 가는 끈 2줄) · 진초록 바탕 흰 깅엄 스커트 (물결 밑단 + 레이스 프릴) · 초록 퍼프 소매
function cropGingham(g, T, { top, topShade: ts, topLight, ribbon, lace: lc, laceShade, skirt, check, skirtShade: ss }) {
  const { W, XA, Y } = T, edge = 4.95;
  g.fillStyle = top; g.fillRect(0, Y(edge), W, Y(CROP_HEM) - Y(edge)); topShade(g, T, CROP_HEM, edge, ts, topLight);
  for (let x = 0; x < W; x += 10) { g.fillStyle = rgba(ts, 0.18); g.fillRect(x, Y(edge), 3, Y(CROP_HEM) - Y(edge)); } // 잔골 결
  g.fillStyle = ts; g.fillRect(0, Y(edge) - 2, W, 6); // 윗단 (오프숄더)
  lace(g, T, CROP_HEM, CROP_HEM + 0.32, lc, laceShade);
  bow(g, T, 0, edge - 0.32, ribbon, hex(ribbon, -25), 1.1);
  for (const o of [0, W]) for (const y of [5.55, 5.95]) { // 등 가는 끈 2줄 (등 가운데 = 그림 양 끝)
    const x0 = o ? XA(Math.PI / 2 + 0.55) : XA(-Math.PI), x1 = o ? XA(Math.PI) : XA(-Math.PI / 2 - 0.55);
    g.fillStyle = top; g.fillRect(x0, Y(y) - 7, x1 - x0, 14); g.fillStyle = ts; g.fillRect(x0, Y(y) + 4, x1 - x0, 3);
  }
  skirtArea(g, T, true, () => {
    g.fillStyle = skirt; g.fillRect(0, 0, W, Y(SKIRT_HEM));
    const n = 28, step = W / n;
    g.globalAlpha = 0.5; g.fillStyle = check;
    for (let i = 0; i < n; i++) g.fillRect(i * step, 0, step * 0.5, Y(SKIRT_HEM));
    for (let y = CROP_WAIST; y > SKIRT_HEM; y -= 0.34) g.fillRect(0, Y(y), W, Y(y - 0.17) - Y(y));
    g.globalAlpha = 1; skirtShade(g, T, ss);
  });
  frill(g, T, lc, laceShade);
  puffSleeve(g, T, top, ts, topLight, lc, laceShade);
}

// ② 블랙 도트 토끼꼬리 원피스: 아이보리 퍼프 반팔 크롭 셔츠 (앞을 열어 안에 입은 회갈색 비키니 탑이 보임 · 비키니 가운데 분홍 리본) · 큼직한 흰 네모 도트 차콜 스커트 (아이보리 프릴)
function cropDot(g, T, { shirt, shirtShade, bikini, bikiniShade, ribbon, skirt, dot, skirtShade: ss, frillC }) {
  const { W, X, Y, dx } = T, open = (y) => 0.95 + 0.6 * Math.max(0, (5.0 - y) / 2.75); // 앞 열린 반폭 (칸 · 아래로 갈수록 벌어짐)
  // 셔츠: 앞 가운데 열린 곳을 빼고 칠함 (목 ~ 밑단) · 열린 가장자리 접힌 단 그늘
  g.save(); g.beginPath(); g.rect(0, Y(6.65), W, Y(CROP_HEM) - Y(6.65));
  g.moveTo(X(-open(6.0), 6.0), Y(6.0)); for (let y = 6.0; y >= CROP_HEM; y -= 0.1) g.lineTo(X(-open(y), y), Y(y)); for (let y = CROP_HEM; y <= 6.0; y += 0.1) g.lineTo(X(open(y), y), Y(y)); g.closePath();
  g.clip('evenodd'); g.fillStyle = shirt; g.fillRect(0, 0, W, Y(CROP_HEM)); topShade(g, T, CROP_HEM, 6.6, shirtShade, '#ffffff'); g.restore();
  for (const sgn of [-1, 1]) { g.strokeStyle = shirtShade; g.lineWidth = 8; g.beginPath(); for (let y = 6.0; y >= CROP_HEM; y -= 0.1) g.lineTo(X(sgn * open(y), y), Y(y)); g.stroke(); }
  g.fillStyle = shirtShade; g.fillRect(0, Y(CROP_HEM + 0.12), W, 6); // 셔츠 밑단 접단
  // 비키니 탑 (열린 앞 사이 가슴): 둥근 컵 둘 + 밑띠 + 가운데 분홍 리본
  for (const sgn of [-1, 1]) {
    g.fillStyle = bikiniShade; g.beginPath(); g.ellipse(X(sgn * 0.62, 4.2), Y(4.2), dx(0.78, 4.2), (Y(0) - Y(1)) * 0.62, 0, 0, TAU); g.fill();
    g.fillStyle = bikini; g.beginPath(); g.ellipse(X(sgn * 0.6, 4.23), Y(4.23), dx(0.72, 4.2), (Y(0) - Y(1)) * 0.56, 0, 0, TAU); g.fill();
  }
  g.fillStyle = bikini; g.fillRect(X(-1.4, 3.7), Y(3.82), X(1.4, 3.7) - X(-1.4, 3.7), Y(3.62) - Y(3.82));
  bow(g, T, 0, 4.15, ribbon, hex(ribbon, -30), 1.25);
  skirtArea(g, T, false, () => {
    g.fillStyle = skirt; g.fillRect(0, 0, W, Y(SKIRT_HEM));
    let row = 0;
    for (let y = CROP_WAIST - 0.3; y > SKIRT_HEM + 0.3; y -= 0.55, row++) { const step = dx(1.0, y), sz = dx(0.32, y); for (let x = (row % 2) * step / 2; x < W + step; x += step) { g.fillStyle = dot; g.fillRect(x - sz / 2, Y(y) - sz * 0.75, sz, sz * 1.5); } }
    skirtShade(g, T, ss);
  });
  frill(g, T, frillC, shirtShade);
  puffSleeve(g, T, shirt, shirtShade, '#ffffff', shirt, shirtShade);
}

// ③ 블루 세일러 오리꼬리 원피스: 흰 퍼프 반팔 크롭 세일러 셔츠 (남색 세일러 칼라 · 흰 줄 · 가슴 흰 스카프 매듭 · 작은 남색 닻 · 등 위쪽 네모 칼라 · 등 한쪽 작은 별) · 흰 바탕 파란 물결 줄무늬 스커트 (흰 프릴)
function cropSailor(g, T, { shirt, shirtShade, navy, stripe, scarf, scarfShade, skirt, wave, waveShade, frillC, star }) {
  const { W, X, XA, Y, dx } = T;
  g.fillStyle = shirt; g.fillRect(0, Y(6.65), W, Y(CROP_HEM) - Y(6.65)); topShade(g, T, CROP_HEM, 6.6, shirtShade, '#ffffff');
  g.fillStyle = shirtShade; g.fillRect(0, Y(CROP_HEM + 0.14), W, 6);
  // 앞 세일러 칼라: 어깨에서 가슴 가운데로 내려오는 V (남색 · 흰 줄 한 줄) · 목 앞 V 안쪽은 셔츠
  const V = (k, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(X(-1.75 * k, 6.3), Y(6.6)); g.lineTo(X(1.75 * k, 6.3), Y(6.6)); g.lineTo(X(0, 4.3 + (1 - k) * 0.6), Y(4.3 + (1 - k) * 0.6)); g.closePath(); g.fill(); };
  V(1, navy); V(0.82, stripe); V(0.74, navy);
  g.fillStyle = shirt; g.beginPath(); g.moveTo(X(-0.95, 6.3), Y(6.6)); g.lineTo(X(0.95, 6.3), Y(6.6)); g.lineTo(X(0, 5.05), Y(5.05)); g.closePath(); g.fill();
  // 흰 스카프 매듭 (가슴 가운데) + 늘어진 끝 · 그 위 작은 남색 닻
  g.save(); g.translate(X(0, 4.45), Y(4.45)); g.scale(dx(1.35, 4.45), (Y(0) - Y(1)) * 1.35);
  g.fillStyle = scarfShade; g.beginPath(); g.ellipse(0.03, 0.04, 0.32, 0.24, 0, 0, TAU); g.fill();
  g.fillStyle = scarf; g.beginPath(); g.ellipse(0, 0, 0.3, 0.22, 0, 0, TAU); g.fill();
  for (const s of [-1, 1]) { g.fillStyle = scarf; g.beginPath(); g.moveTo(s * 0.1, 0.15); g.lineTo(s * 0.42, 0.95); g.lineTo(s * 0.12, 0.85); g.closePath(); g.fill(); g.strokeStyle = hex(scarfShade, -40); g.lineWidth = 0.05; g.stroke(); }
  g.strokeStyle = hex(scarfShade, -40); g.lineWidth = 0.05; g.beginPath(); g.ellipse(0, 0, 0.3, 0.22, 0, 0, TAU); g.stroke();
  g.strokeStyle = navy; g.lineWidth = 0.08; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, -0.95); g.lineTo(0, -0.42); g.moveTo(-0.16, -0.8); g.lineTo(0.16, -0.8); g.moveTo(-0.2, -0.55); g.quadraticCurveTo(0, -0.32, 0.2, -0.55); g.stroke();
  g.beginPath(); g.arc(0, -1.0, 0.06, 0, TAU); g.stroke();
  g.restore();
  // 등 위쪽 네모 세일러 칼라 (남색 · 흰 줄 테두리 · 등 가운데 = 그림 양 끝) · 등 한쪽 작은 노란 별
  for (const o of [0, W]) {
    const x0 = o ? XA(Math.PI - 0.62) : XA(-Math.PI), x1 = o ? XA(Math.PI) : XA(-Math.PI + 0.62);
    g.fillStyle = navy; g.fillRect(x0, Y(6.6), x1 - x0, Y(4.75) - Y(6.6));
    g.fillStyle = stripe; g.fillRect(x0, Y(4.97), x1 - x0, 6); g.fillRect(o ? x0 + 10 : x1 - 16, Y(6.6), 6, Y(4.97) - Y(6.6));
  }
  g.save(); g.translate(XA(Math.PI - 1.0), Y(3.3)); g.fillStyle = star; g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, r = i % 2 ? 7 : 16; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); g.restore();
  skirtArea(g, T, false, () => {
    g.fillStyle = skirt; g.fillRect(0, 0, W, Y(SKIRT_HEM));
    for (let k = 0; k < 5; k++) {
      const y = CROP_WAIST - 0.35 - k * 0.42; g.lineWidth = 14;
      for (const [c, off] of [[waveShade, 3], [wave, 0]]) { g.strokeStyle = c; g.beginPath(); for (let x = 0; x <= W; x += 8) g.lineTo(x, Y(y) + off + Math.sin((x / W) * TAU * 14) * 9); g.stroke(); }
    }
    skirtShade(g, T, waveShade);
  });
  frill(g, T, frillC, shirtShade);
  puffSleeve(g, T, shirt, shirtShade, '#ffffff', shirt, shirtShade);
}

// ---------- 볼캡 (반구 uv: 가로 = 둘레 · 가운데 = 정면 · 세로 = 챙 쪽 테 0 → 꼭대기 1): 6쪽 패널 이음선 (박음질) · 아이렛 · 앞면 레터링 (opts.text · 크림색 · 살짝 둥글게) ----------
function ballCap(g, T, { base, letter, text }) {
  const { W, H } = T, n = 6;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 6000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? '#ffffff' : '#000000', 0.05); g.fillRect(rnd(i, 2) * W, rnd(i, 3) * H, 2, 2); } // 면 결
  for (let i = 0; i < n; i++) { // 패널 이음선 (정면 패널이 가운데) · 양옆 박음질
    const x = W / 2 + (i - 0.5) * (W / n) + W / (2 * n) - W / (2 * n);
    const sx = ((x % W) + W) % W;
    g.fillStyle = hex(base, -30); g.fillRect(sx - 2, 0, 4, H);
    g.setLineDash([6, 5]); g.strokeStyle = hex(base, 26); g.lineWidth = 2; for (const o of [-8, 8]) { g.beginPath(); g.moveTo(sx + o, 0); g.lineTo(sx + o, H); g.stroke(); } g.setLineDash([]);
    g.fillStyle = hex(base, -45); g.beginPath(); g.arc(((x + W / (2 * n)) % W + W) % W, H * 0.2, 7, 0, TAU); g.fill(); // 아이렛
  }
  // 앞면 레터링: 정면 가운데 · 테에서 조금 위 · 글자마다 둘레를 따라 살짝 둥글게
  g.fillStyle = letter; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 96px "Arial Black", "Helvetica Neue", Arial, sans-serif';
  const chars = [...text], spread = 0.05 * W, cy = H * 0.73;
  chars.forEach((ch, i) => {
    const t = i - (chars.length - 1) / 2, x = W / 2 + t * spread;
    g.save(); g.translate(x, cy + Math.abs(t) * t * 0.6 * 0 + t * t * 2.2); g.rotate(t * 0.035); g.scale(0.72, 1.35); g.fillText(ch, 0, 0); g.restore();
  });
}

// ---------- 컬러 라인 크루 양말 (다리 그림 · 높이 = 무릎 관절 기준 LEG_PNG.socks): 회색 골지 · 위쪽에 보라 · 민트 가로 줄 · 발목 쪽 살짝 어둡게 ----------
function lineSocks(g, T, { base, lines }) {
  const { W, H } = T, Y = legY(H, [-2.2, -0.35]);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 10) { g.fillStyle = hex(base, -14); g.fillRect(x, 0, 3, H); }
  lines.forEach(([c, y, h]) => { g.fillStyle = c; g.fillRect(0, Y(y + h / 2), W, Y(y - h / 2) - Y(y + h / 2)); });
  const gr = g.createLinearGradient(0, Y(-1.4), 0, H); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.12)'); g.fillStyle = gr; g.fillRect(0, Y(-1.4), W, H - Y(-1.4));
}

// ---------- 스니커즈 윗부분 (반구 uv · 가운데 = 앞코 · 세로 = 밑창 쪽 0 → 발등 꼭대기 1): 캔버스 결 · 앞코 박음질 · 옆 패널 박음질 · 발등 끈 구멍 두 줄 ----------
function sneaker(g, T, { base, stitch, eyelet }) {
  const { W, H } = T, cx = W / 2;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 6) { g.fillStyle = rgba('#000000', 0.06); g.fillRect(0, y, W, 2); } // 캔버스 가로 결
  for (let x = 0; x < W; x += 6) { g.fillStyle = rgba('#ffffff', 0.05); g.fillRect(x, 0, 2, H); }
  g.setLineDash([10, 7]); g.strokeStyle = stitch; g.lineWidth = 4;
  g.beginPath(); g.ellipse(cx, H, W * 0.16, H * 0.55, 0, Math.PI, 0); g.stroke(); // 앞코 박음질
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * W * 0.22, H); g.quadraticCurveTo(cx + s * W * 0.2, H * 0.4, cx + s * W * 0.06, H * 0.05); g.stroke(); } // 옆 패널
  g.setLineDash([]);
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { g.fillStyle = eyelet; g.beginPath(); g.arc(cx + s * W * 0.045, H * (0.08 + i * 0.07), 6, 0, TAU); g.fill(); }
}

// ---------- 얼굴 꾸밈: 반창고 (얼굴 그림 좌표 · 배경 투명): T.at(x, y) = 머리 위 (x, y) 칸 → PNG 픽셀 · 칸 단위로 그림 (그 안에서 아래가 +) ----------
//  콧등 = 코 자리 (0, -1.8) 위로 살짝 · 볼 = 입은 사람 왼볼 (+x) 비스듬히 · 가운데 거즈 · 양쪽 작은 구멍 점
function bandage(g, T, { c, gauze, x, y, w, h, rot }) {
  const [px, py, sx, sy] = T.at(x, y);
  g.save(); g.translate(px, py); g.scale(sx, sy); g.rotate(rot);
  const r = h / 2, rr = (x0, y0, ww, hh, rad) => { g.beginPath(); g.moveTo(x0 + rad, y0); g.arcTo(x0 + ww, y0, x0 + ww, y0 + hh, rad); g.arcTo(x0 + ww, y0 + hh, x0, y0 + hh, rad); g.arcTo(x0, y0 + hh, x0, y0, rad); g.arcTo(x0, y0, x0 + ww, y0, rad); g.closePath(); };
  rr(-w / 2 + 0.03, -h / 2 + 0.05, w, h, r); g.fillStyle = 'rgba(120,80,60,0.22)'; g.fill(); // 그늘
  rr(-w / 2, -h / 2, w, h, r); g.fillStyle = c; g.fill(); g.strokeStyle = hex(c, -38); g.lineWidth = 0.04; g.stroke();
  rr(-w * 0.17, -h * 0.36, w * 0.34, h * 0.72, 0.06); g.fillStyle = gauze; g.fill(); // 가운데 거즈
  g.fillStyle = 'rgba(255,255,255,0.5)'; for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(-w * 0.12 + (i % 3) * w * 0.12, -h * 0.22 + Math.floor(i / 3) * h * 0.22, 0.03, 0, TAU); g.fill(); }
  g.fillStyle = hex(c, -34); for (const s of [-1, 1]) for (const [dx, dy] of [[0.3, -0.12], [0.3, 0.12], [0.38, 0]]) { g.beginPath(); g.arc(s * w * dx, dy * h * 1.6, 0.035, 0, TAU); g.fill(); } // 구멍 점
  g.restore();
}
const NOSE_BAND = { c: '#f7f4ee', gauze: '#efe3d6', x: 0, y: -1.62, w: 2.0, h: 0.62, rot: -0.05 };
const CHEEK_BAND = { c: '#f2c98a', gauze: '#f6dcae', x: 3.0, y: -2.45, w: 1.9, h: 0.6, rot: -0.55 };
const bandageNose = (g, T) => bandage(g, T, NOSE_BAND), bandageCheek = (g, T) => bandage(g, T, CHEEK_BAND);
const bandageBoth = (g, T) => { bandage(g, T, NOSE_BAND); bandage(g, T, CHEEK_BAND); };

// ---------- 얼굴 꾸밈: 동글 마커 수염 (턱까지 덮는 얼굴 그림 좌표 frame faceLow · 테두리 선만 · 안쪽 투명): 입 (0, -2.8) 을 크게 감싼 고리 ----------
//  위 = 코 밑에서 입꼬리 쪽으로 완만하게 내려가는 콧수염 선 · 옆 = 입꼬리 바깥에서 둥글게 꺾임 · 아래 = 턱 위를 지나는 둥근 U (위보다 굵게)
//  매직 느낌: 굵기가 조금씩 출렁 · 가장자리 거칠고 번짐 · 선 따라 잉크가 덜 묻은 결
//  모든 입 파츠 바깥 (가장 큰 함박 입 = 입꼬리 (±1.2, -2.52) · 아래 -4.4) · 코 아래 · 턱 앞 (-5.25 까지 그릴 수 있음)
const MUSTACHE_RING = [[0, -2.3], [0.7, -2.3], [1.16, -2.29], [1.51, -2.42], [1.55, -2.98], [1.5, -3.55], [1.3, -4.15], [0.78, -4.58], [0, -4.7]];
function markerMustache(g, T, { ink, bleed }) {
  // 가운데 선 (칸 · 닫힌 곡선): 오른쪽 반을 그대로 왼쪽으로 뒤집어 한 바퀴 · Catmull-Rom 으로 부드럽게
  const half = MUSTACHE_RING, ring = [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
  const n = ring.length, pts = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((k) => ring[(i + k + n) % n]);
    for (let s = 0; s < 16; s++) {
      const t = s / 16, t2 = t * t, t3 = t2 * t, c = (a, b, cc, d) => 0.5 * (2 * b + (cc - a) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (3 * b - a - 3 * cc + d) * t3);
      pts.push([c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  // 굵기 (칸): 위 0.15 → 아래 0.24 (높이로 섞음) · 매직처럼 천천히 출렁
  const width = (i, [, y]) => (0.15 + 0.09 * Math.min(1, Math.max(0, (-2.5 - y) / 2.0))) * (1 + 0.14 * Math.sin(i * 0.21) + 0.08 * Math.sin(i * 0.67 + 1.3));
  // 선 양쪽 가장자리 (칸 · 겉면 수직 방향) → 픽셀 다각형
  const band = (k, jitter = 0) => {
    const L = [], R = [];
    pts.forEach((p, i) => {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
      let nx = -(b[1] - a[1]), ny = b[0] - a[0]; const len = Math.hypot(nx, ny) || 1; nx /= len; ny /= len;
      const w = (width(i, p) * k) / 2 + (rnd(i, 7) - 0.5) * jitter;
      L.push(T.at(p[0] + nx * w, p[1] + ny * w)); R.push(T.at(p[0] - nx * w, p[1] - ny * w));
    });
    g.beginPath(); L.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
    R.reverse().forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
  };
  // 번짐: 조금 넓고 흐린 테 (불투명 60%) → 진한 선 (가장자리 거칠게)
  g.save(); g.filter = 'blur(5px)'; band(1.55, 0.02); g.fillStyle = rgba(bleed, 0.6); g.fill('evenodd'); g.restore();
  g.save(); g.filter = 'blur(1.2px)'; band(1, 0.025); g.fillStyle = ink; g.fill('evenodd'); g.restore();
  // 펜 결: 선 따라 살짝 밝은 결 (매직 잉크가 덜 묻은 자리)
  g.save(); g.globalAlpha = 0.18; g.strokeStyle = bleed; g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 0; i < pts.length; i += 7) { const [x0, y0] = T.at(...pts[i]), [x1, y1] = T.at(...pts[(i + 3) % pts.length]); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
  g.restore();
}

// ---------- ⑨ 라벤더 스트라이프 원피스 (frame dress: 몸판 · 허리 주름 · 종 모양 치마 한 장 · 높이 -3.9 ~ 6.6 · 치마 밑단 -2.05 아래 띠 = 긴소매) ----------
//  세로 줄 (둘레 각도로 같은 간격 · 한 바퀴 18 번): 라벤더그레이 줄 (안에 작은 네모 · 꺾쇠가 번갈아) · 크림 · 흰 줄 · 크림
//  밑단 위 가로 띠 한 줄 · 그 아래 흰 스캘럽 레이스 · 치마 주름 (치마 회전체 한 바퀴 16 물결과 같은 자리) 마다 세로 그늘 · 목둘레 라벤더 테
const DRESS_HEM = -2.05, DRESS_WAIST = 2.55;
function alineDress(g, T, { base, stripe, motif, white, band, lace, shade }) {
  const { W, H, XA, Y } = T, n = 18, step = TAU / n, top = 6.6, sv0 = H * (1 - 0.14);
  g.fillStyle = base; g.fillRect(0, 0, W, sv0);
  const colW = (k) => XA(step * k) - XA(0);
  // 라벤더 줄 안 무늬: 높이 따라 0.42 칸마다 속이 빈 네모 · ㄷ 자 꺾쇠 (왼쪽 · 오른쪽으로 번갈아 열림)
  const motifs = (cx, w, y0, y1, dy) => {
    g.strokeStyle = motif; g.lineWidth = 3.5; g.lineCap = 'butt'; g.lineJoin = 'miter';
    for (let y = y1 - dy / 2, i = 0; y > y0; y -= dy, i++) {
      const cy = Y(y), s = w * 0.3, h = Math.min(s * 1.1, 13);
      if (i % 2 === 0) g.strokeRect(cx - s, cy - h, s * 2, h * 2);
      else { const d = i % 4 === 1 ? 1 : -1; g.beginPath(); g.moveTo(cx + d * s, cy - h); g.lineTo(cx - d * s, cy - h); g.lineTo(cx - d * s, cy + h); g.lineTo(cx + d * s, cy + h); g.stroke(); }
    }
  };
  const stripes = (y0, y1, dy) => {
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI + i * step, lw = colW(0.42), ww = colW(0.13);
      g.fillStyle = stripe; g.fillRect(XA(a) - lw / 2, Y(y1), lw, Y(y0) - Y(y1));
      g.fillStyle = white; g.fillRect(XA(a + step / 2) - ww / 2, Y(y1), ww, Y(y0) - Y(y1));
      g.fillStyle = rgba(shade, 0.5); for (const s of [-1, 1]) g.fillRect(XA(a) + (s * lw) / 2 - 1, Y(y1), 2, Y(y0) - Y(y1)); // 줄 가장자리 가는 선
      motifs(XA(a), lw, y0, y1, dy);
    }
  };
  stripes(DRESS_HEM - 0.1, top, 0.42);
  // 치마 주름 그늘: 회전체 겉면이 sin(16a) 로 물결 (들어간 골이 어둡게 · 아래로 갈수록 깊게) · 허리 주름은 얕게 (18 번)
  for (let x = 0; x < W; x += 2) {
    const a = (x / W - 0.5) * TAU, s = Math.sin(16 * a), s2 = Math.sin(18 * a);
    let gr = g.createLinearGradient(0, Y(-0.15), 0, Y(DRESS_HEM));
    gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, Math.max(0, -s) * 0.42));
    g.fillStyle = gr; g.fillRect(x, Y(-0.15), 2, Y(DRESS_HEM) - Y(-0.15));
    if (s > 0.4) { g.fillStyle = rgba('#ffffff', (s - 0.4) * 0.14); g.fillRect(x, Y(-0.4), 2, Y(DRESS_HEM) - Y(-0.4)); }
    gr = g.createLinearGradient(0, Y(DRESS_WAIST), 0, Y(-0.12));
    gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, Math.max(0, -s2) * 0.22));
    g.fillStyle = gr; g.fillRect(x, Y(DRESS_WAIST), 2, Y(-0.12) - Y(DRESS_WAIST));
  }
  // 허리선: 은은한 그늘 한 줄 (허리 주름이 모이는 자리)
  let gr = g.createLinearGradient(0, Y(DRESS_WAIST + 0.12), 0, Y(DRESS_WAIST - 0.2)); gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(0.5, rgba(shade, 0.28)); gr.addColorStop(1, rgba(shade, 0));
  g.fillStyle = gr; g.fillRect(0, Y(DRESS_WAIST + 0.12), W, Y(DRESS_WAIST - 0.2) - Y(DRESS_WAIST + 0.12));
  // 밑단 위 가로 띠 (라벤더 · 위아래 진한 선)
  const by0 = -1.17, by1 = -1.02;
  g.fillStyle = band; g.fillRect(0, Y(by1), W, Y(by0) - Y(by1));
  g.fillStyle = shade; g.fillRect(0, Y(by1) - 1, W, 2); g.fillRect(0, Y(by0) - 1, W, 2);
  // 스캘럽 레이스 (흰 띠 · 아래 가장자리가 둥근 물결 · 물결마다 작은 구멍 셋 · 테두리 그늘)
  const ly1 = -1.3, ly0 = -1.56, sc = step / 2, bump = Y(ly0 - 0.16) - Y(ly0);
  const lacePath = (grow) => {
    g.beginPath(); g.moveTo(0, Y(ly1) - grow);
    g.lineTo(W, Y(ly1) - grow); g.lineTo(W, Y(ly0));
    for (let a = Math.PI; a >= -Math.PI - sc; a -= sc) { const x0 = XA(a), x1 = XA(a - sc); g.quadraticCurveTo((x0 + x1) / 2, Y(ly0) + bump * 2 + grow, x1, Y(ly0)); }
    g.closePath();
  };
  lacePath(3); g.fillStyle = shade; g.fill();
  lacePath(0); g.fillStyle = lace; g.fill();
  g.fillStyle = rgba(shade, 0.55);
  for (let a = -Math.PI; a < Math.PI; a += sc) for (const k of [0.3, 0.5, 0.7]) { g.beginPath(); g.arc(XA(a + sc * k), Y(ly0 - 0.02) + (k === 0.5 ? bump * 0.6 : 0), 3, 0, TAU); g.fill(); }
  g.fillStyle = rgba(shade, 0.35); g.fillRect(0, Y(ly1) + 4, W, 2); // 레이스 윗단 박음질
  // 밑단: 아래로 살짝 어둡게 · 맨 끝 진한 테
  gr = g.createLinearGradient(0, Y(-1.75), 0, Y(DRESS_HEM)); gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, 0.4));
  g.fillStyle = gr; g.fillRect(0, Y(-1.75), W, Y(DRESS_HEM - 0.1) - Y(-1.75));
  // 목둘레 라벤더 테 (목 테두리 아래로 살짝 보임)
  g.fillStyle = stripe; g.fillRect(0, Y(top), W, Y(6.1) - Y(top));
  g.fillStyle = shade; g.fillRect(0, Y(6.1) - 1, W, 2);
  // 소매 (아래 띠 · 반쪽마다 한 팔 둘레): 세로 줄 8 번 · 팔꿈치 접힘 · 라벤더 단색 커프스 (아래팔 끝)
  g.fillStyle = base; g.fillRect(0, sv0, W, H - sv0);
  const sp = W / 2 / 8;
  for (let i = 0; i < 16; i++) {
    const x = i * sp + sp / 2;
    g.fillStyle = stripe; g.fillRect(x - sp * 0.18, sv0, sp * 0.36, H - sv0);
    g.fillStyle = white; g.fillRect(x + sp / 2 - sp * 0.07, sv0, sp * 0.14, H - sv0);
    g.strokeStyle = motif; g.lineWidth = 2.5;
    for (let y = sv0 + 12, k = 0; y < H - 30; y += 22, k++) { if (k % 2) g.strokeRect(x - 5, y - 4, 10, 8); else { g.beginPath(); g.moveTo(x - 6, y + 3); g.lineTo(x, y - 3); g.lineTo(x + 6, y + 3); g.stroke(); } }
  }
  g.fillStyle = rgba(shade, 0.45); g.fillRect(0, H * (1 - 0.07) - 3, W, 6); // 팔꿈치 접힘
  g.fillStyle = stripe; g.fillRect(0, H - 20, W, 20); // 커프스
  g.fillStyle = shade; g.fillRect(0, H - 21, W, 2); g.fillRect(0, H - 4, W, 4);
}

// ---------- ⑩ 곰돌이 귀 후드 (후드 껍질 uv: 가로 = 둘레 · 가운데 = 정면 · 세로 = 높이각 HOOD.low(0) → 정수리(1)): 보송한 플리스 결 · 아주 옅은 잔결 ----------
//  정수리 넓은 하이라이트 · 얼굴 테 안쪽 (껍질 끝 위) 음영 · 귀 아래 음영 · 목덜미 쪽으로 살짝 어둡게
function bearHood(g, T, { base, shade, light }) {
  const { W, H } = T, vOf = (e) => (e - HOOD.low) / (Math.PI / 2 - HOOD.low), X = (t) => W * (0.5 + t / TAU), Yv = (v) => H * (1 - v);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  let gr = g.createLinearGradient(0, Yv(0.55), 0, 0); gr.addColorStop(0, rgba(light, 0)); gr.addColorStop(0.6, rgba(light, 0.55)); gr.addColorStop(1, rgba(light, 0.85));
  g.fillStyle = gr; g.fillRect(0, 0, W, Yv(0.55)); // 정수리 하이라이트 (넓고 부드럽게)
  gr = g.createRadialGradient(X(0), Yv(0.8), 10, X(0), Yv(0.8), W * 0.22); gr.addColorStop(0, rgba(light, 0.55)); gr.addColorStop(1, rgba(light, 0));
  g.fillStyle = gr; g.fillRect(0, 0, W, H); // 앞 이마 위 둥근 빛
  gr = g.createLinearGradient(0, Yv(0.35), 0, H); gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, 0.55));
  g.fillStyle = gr; g.fillRect(0, Yv(0.35), W, H - Yv(0.35)); // 목덜미 · 아랫단 쪽 그늘
  // 얼굴 테 안쪽 음영: 껍질 끝 바로 위 띠 (앞쪽일수록 진하게)
  for (let x = 0; x < W; x += 2) {
    const t = (x / W - 0.5) * TAU, ve = vOf(HOOD_EDGE(t)), k = 0.35 + 0.4 * Math.max(0, Math.cos(t));
    gr = g.createLinearGradient(0, Yv(ve + 0.16), 0, Yv(ve)); gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, k));
    g.fillStyle = gr; g.fillRect(x, Yv(ve + 0.16), 2, Yv(ve) - Yv(ve + 0.16) + 2);
  }
  // 귀 아래 음영 (귀 밑동 둘레 · 아래쪽으로 번짐)
  for (const s of [-1, 1]) {
    g.save(); g.translate(X(s * 1.45), Yv(vOf(0.55))); g.scale(1, 0.55);
    gr = g.createRadialGradient(0, 0, 4, 0, 0, W * 0.07); gr.addColorStop(0, rgba(shade, 0.6)); gr.addColorStop(1, rgba(shade, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, W * 0.07, 0, TAU); g.fill(); g.restore();
  }
  // 플리스 결: 작고 부드러운 점 (밝은 · 어두운) + 아주 옅은 짧은 곡선 잔결
  for (let i = 0; i < 16000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? '#ffffff' : shade, 0.025 + rnd(i, 2) * 0.035); g.beginPath(); g.arc(rnd(i, 3) * W, rnd(i, 4) * H, 1 + rnd(i, 5) * 1.5, 0, TAU); g.fill(); }
  g.lineWidth = 1.5; g.lineCap = 'round';
  for (let i = 0; i < 2600; i++) {
    const x = rnd(i, 6) * W, y = rnd(i, 7) * H, a = rnd(i, 8) * TAU, l = 5 + rnd(i, 9) * 7;
    g.strokeStyle = rgba(rnd(i, 10) > 0.5 ? '#ffffff' : shade, 0.08); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.4, x + Math.cos(a + 0.6) * l * 1.6, y + Math.sin(a + 0.6) * l); g.stroke();
  }
}

// ---------- 파랑 물고기 탈 (character.js FISH 달걀형 껍질: 가로 = 둘레 각도 (가운데 = 정면 · + = 보는 사람 오른쪽 · 양 끝 = 뒤) · 세로 = 높이 (아래 목 FISH.y0 → 꼭대기)) ----------
//  앞 위 넓게 밝은 하이라이트 · 아래 · 얼굴 구멍 둘레 그늘 · 두 눈 사이 위 갈색 곡선 무늬 · 오른쪽 위 짙은 점무늬 · 뒤 가운데 등지느러미로 이어지는 짙은 줄 · 천 결 (눈 · 입술 · 지느러미는 입체)
function fishHood(g, T, { base, shade, light, brow, spot }) {
  const { W, H } = T, [, cy] = FISH.c, [rx, ry] = FISH.r, top = cy + ry, X = (phi) => W * (0.5 + phi / TAU), Y = (y) => H * (1 - (y - FISH.y0) / (top - FISH.y0));
  const R = (y) => rx * Math.sqrt(Math.max(0.05, 1 - ((y - cy) / ry) ** 2));
  const at = (phi, y, draw) => { g.save(); g.translate(X(phi), Y(y)); g.scale(W / (TAU * R(y)), H / (top - FISH.y0)); draw(); g.restore(); }; // 칸 단위 (아래가 +)
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  let gr = g.createRadialGradient(X(0), Y(5.6), 10, X(0), Y(5.6), W * 0.3); gr.addColorStop(0, rgba(light, 0.75)); gr.addColorStop(1, rgba(light, 0));
  g.fillStyle = gr; g.fillRect(0, 0, W, H); // 앞 위 넓은 빛
  gr = g.createLinearGradient(0, Y(top), 0, Y(top - 2)); gr.addColorStop(0, rgba(light, 0.6)); gr.addColorStop(1, rgba(light, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, Y(top - 2)); // 정수리
  gr = g.createLinearGradient(0, Y(-1.5), 0, H); gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, 0.7)); g.fillStyle = gr; g.fillRect(0, Y(-1.5), W, H - Y(-1.5)); // 아래 · 목 쪽 그늘
  for (const x0 of [0, W]) { gr = g.createLinearGradient(x0, 0, x0 ? x0 - W * 0.25 : W * 0.25, 0); gr.addColorStop(0, rgba(shade, 0.55)); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(x0 ? x0 - W * 0.25 : 0, 0, W * 0.25, H); } // 뒤쪽
  // 얼굴 구멍 둘레 그늘 (구멍 바깥 앞면 · 입술 테 뒤로 살짝 패인 느낌)
  const { cy: hy, rx: hx, ry: hh } = FISH.hole;
  at(0, hy, () => { const k = hh / hx; g.scale(1, k); const rg = g.createRadialGradient(0, 0, hx * 0.9, 0, 0, hx * 1.35); rg.addColorStop(0, rgba(shade, 0.65)); rg.addColorStop(1, rgba(shade, 0)); g.fillStyle = rg; g.beginPath(); g.arc(0, 0, hx * 1.35, 0, TAU); g.fill(); });
  for (const o of [0, W]) { g.fillStyle = rgba(shade, 0.75); g.fillRect(o - 12, 0, 24, Y(1.5)); } // 뒤 가운데 줄
  // 두 눈 사이 위 갈색 곡선 무늬 (눈썹처럼 살짝 휨 · 가운데 굵게)
  at(0, 7.25, () => { g.strokeStyle = brow; g.lineCap = 'round'; g.lineWidth = 0.42; g.beginPath(); g.moveTo(-1.7, 0.35); g.quadraticCurveTo(0, -0.35, 1.7, 0.25); g.stroke(); });
  // 오른쪽 위 짙은 점무늬 (오른쪽 눈 바깥 위)
  for (const [phi, y, r] of [[0.8, 6.3, 0.3], [0.92, 5.3, 0.24], [0.78, 4.4, 0.2], [1.0, 6.6, 0.17], [1.02, 4.3, 0.15]]) at(phi, y, () => { g.fillStyle = spot; g.beginPath(); g.ellipse(0, 0, r * 1.25, r, 0.4, 0, TAU); g.fill(); });
  for (let i = 0; i < 9000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? '#ffffff' : shade, 0.04); g.beginPath(); g.arc(rnd(i, 3) * W, rnd(i, 4) * H, 1 + rnd(i, 5) * 1.5, 0, TAU); g.fill(); } // 천 결
}

// ---------- 동물 털 후드 (character.js ANIMAL_HOOD 둥근 껍질: 가로 = 둘레 각도 (가운데 = 정면 · + = 보는 사람 오른쪽 · 양 끝 = 뒤) · 세로 = 높이 (아래 목 y0 → 꼭대기)) ----------
//  ram: 촘촘하게 겹친 작은 곱슬 동그라미 양털 (밝은 앞 위 · 뒤 · 아래 음영) · 얼굴 구멍 둘레 그늘 · 뿔 밑동 둘레 그늘
//  bear: 짧고 보송한 털결 (잔잔한 짧은 털 획) · 정수리 빛 · 얼굴 구멍 둘레 짙은 그늘 · 귀 밑동 그늘 (무늬 · 점 없음)
function animalHood(g, T, { key, base, shade, deep, light }) {
  const S = ANIMAL_HOOD[key], { W, H } = T, [, cy] = S.c, [rx, ry] = S.r, top = cy + ry, X = (phi) => W * (0.5 + phi / TAU), Y = (y) => H * (1 - (y - S.y0) / (top - S.y0));
  const R = (y) => rx * Math.sqrt(Math.max(0.05, 1 - ((y - cy) / ry) ** 2));
  const at = (phi, y, draw) => { g.save(); g.translate(X(phi), Y(y)); g.scale(W / (TAU * R(y)), H / (top - S.y0)); draw(); g.restore(); }; // 칸 단위 (아래가 +)
  const twiceX = (x, draw) => { draw(x); draw(x - W); draw(x + W); };
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  let gr = g.createRadialGradient(X(0), Y(4.2), 10, X(0), Y(4.2), W * 0.32); gr.addColorStop(0, rgba(light, 0.55)); gr.addColorStop(1, rgba(light, 0));
  g.fillStyle = gr; g.fillRect(0, 0, W, H); // 앞 위 넓은 빛
  gr = g.createLinearGradient(0, Y(-1.0), 0, H); gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, 0.75)); g.fillStyle = gr; g.fillRect(0, Y(-1.0), W, H - Y(-1.0)); // 아래 · 목덜미 그늘
  for (const x0 of [0, W]) { gr = g.createLinearGradient(x0, 0, x0 ? x0 - W * 0.3 : W * 0.3, 0); gr.addColorStop(0, rgba(shade, 0.5)); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(x0 ? x0 - W * 0.3 : 0, 0, W * 0.3, H); } // 뒤쪽
  // 얼굴 구멍 둘레 그늘 (테두리 뒤로 살짝 패인 느낌)
  const { cy: hy, rx: hx, ry: hh } = S.hole;
  at(0, hy, () => { g.scale(1, hh / hx); const rg = g.createRadialGradient(0, 0, hx * 0.95, 0, 0, hx * 1.4); rg.addColorStop(0, rgba(deep, key === 'ramhood' ? 0.45 : 0.7)); rg.addColorStop(1, rgba(deep, 0)); g.fillStyle = rg; g.beginPath(); g.arc(0, 0, hx * 1.4, 0, TAU); g.fill(); });
  if (key === 'ramhood') {
    // 뿔 밑동 그늘 (머리 양옆 위)
    for (const s of [-1, 1]) at(s * 1.33, 4.4, () => { const rg = g.createRadialGradient(0, 0, 0.4, 0, 0, 2.6); rg.addColorStop(0, rgba(deep, 0.55)); rg.addColorStop(1, rgba(deep, 0)); g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 2.6, 0, TAU); g.fill(); });
    // 곱슬 양털: 작은 동그라미 (속은 밝게 · 가장자리 음영 고리 · 아래쪽 반달 그늘) 를 촘촘히 겹침 · 큰 뭉치 → 작은 뭉치 순
    for (const [n, r0, r1, seed] of [[1500, 15, 22, 1], [3400, 9, 14, 11], [2600, 5, 8, 21]]) for (let i = 0; i < n; i++) {
      const x = rnd(i, seed) * W, y = rnd(i, seed + 1) * H, r = r0 + rnd(i, seed + 2) * (r1 - r0), lit = rnd(i, seed + 3);
      twiceX(x, (px) => {
        g.fillStyle = lit > 0.6 ? rgba('#ffffff', 0.32) : rgba(shade, 0.22); g.beginPath(); g.arc(px, y, r, 0, TAU); g.fill();
        g.strokeStyle = rgba(deep, 0.32); g.lineWidth = 1.4; g.beginPath(); g.arc(px, y, r * 0.92, 0.15 * Math.PI, 0.95 * Math.PI); g.stroke(); // 아래쪽 그늘 고리
        g.strokeStyle = rgba('#ffffff', 0.35); g.lineWidth = 1.2; g.beginPath(); g.arc(px - r * 0.15, y - r * 0.15, r * 0.5, 1.1 * Math.PI, 1.75 * Math.PI); g.stroke(); // 안쪽 작은 곱슬
      });
    }
  } else {
    gr = g.createLinearGradient(0, 0, 0, Y(top - 2.2)); gr.addColorStop(0, rgba(light, 0.5)); gr.addColorStop(1, rgba(light, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, Y(top - 2.2)); // 정수리 빛
    for (const s of [-1, 1]) at(s * 0.82, 6.2, () => { g.scale(1, 0.6); const rg = g.createRadialGradient(0, 0, 0.3, 0, 0, 2.6); rg.addColorStop(0, rgba(deep, 0.55)); rg.addColorStop(1, rgba(deep, 0)); g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 2.6, 0, TAU); g.fill(); }); // 귀 밑동 그늘
    // 보송한 털결: 잔점 + 짧은 털 획 (아래로 살짝 휘며 결이 정수리 → 목 방향)
    for (let i = 0; i < 20000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? light : deep, 0.05 + rnd(i, 2) * 0.05); g.beginPath(); g.arc(rnd(i, 3) * W, rnd(i, 4) * H, 1 + rnd(i, 5) * 1.6, 0, TAU); g.fill(); }
    g.lineCap = 'round';
    for (let i = 0; i < 9000; i++) {
      const x = rnd(i, 6) * W, y = rnd(i, 7) * H, l = 6 + rnd(i, 8) * 8, a = Math.PI / 2 + (rnd(i, 9) - 0.5) * 0.9;
      g.strokeStyle = rgba(rnd(i, 10) > 0.55 ? light : deep, 0.16); g.lineWidth = 1.6;
      twiceX(x, (px) => { g.beginPath(); g.moveTo(px, y); g.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + 2, y + Math.sin(a) * l * 0.5, px + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); });
    }
  }
}

// ---------- ⑪ 앵클부츠 윗부분 (반구 uv · 가운데 = 앞코 · 세로 = 밑창 쪽 0 → 발등 꼭대기 1): 부드러운 스웨이드 결 · 앞코 박음질 · 옆 이음선 · 끈 없음 ----------
function bootie(g, T, { base, dark, stitch }) {
  const { W, H } = T, cx = W / 2;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 12000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? '#ffffff' : dark, 0.04 + rnd(i, 2) * 0.06); g.fillRect(rnd(i, 3) * W, rnd(i, 4) * H, 3, 3); } // 스웨이드 결
  let gr = g.createLinearGradient(0, H, 0, 0); gr.addColorStop(0, rgba(dark, 0.3)); gr.addColorStop(0.35, rgba(dark, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, H); // 밑창 쪽 그늘
  gr = g.createRadialGradient(cx, H * 0.55, 10, cx, H * 0.55, W * 0.14); gr.addColorStop(0, rgba('#ffffff', 0.18)); gr.addColorStop(1, rgba('#ffffff', 0)); g.fillStyle = gr; g.fillRect(0, 0, W, H); // 앞코 빛
  g.setLineDash([10, 8]); g.strokeStyle = stitch; g.lineWidth = 4;
  g.beginPath(); g.ellipse(cx, H, W * 0.15, H * 0.62, 0, Math.PI, 0); g.stroke(); // 앞코 박음질
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * W * 0.25, H); g.quadraticCurveTo(cx + s * W * 0.23, H * 0.35, cx + s * W * 0.2, 0); g.stroke(); } // 옆 이음선
  g.setLineDash([]);
  g.strokeStyle = rgba(dark, 0.55); g.lineWidth = 3;
  g.beginPath(); g.ellipse(cx, H, W * 0.15 - 9, H * 0.62 - 9, 0, Math.PI, 0); g.stroke();
}

// ---------- ⑫ 크리스탈 펜던트 (6면 물방울 회전체 uv: 가로 = 둘레 · 가운데 = 정면 모서리 · 세로 = 아래 끝 0 → 위 끝 1): 깎인 면 · 흰 결 · 위 반짝임 · 아래 하늘 · 보라빛 반사 ----------
const CRYSTAL_GIRDLE = 0.6; // 가장 넓은 둘레 (그림 세로)
function crystal(g, T, { base, shade, violet, spark }) {
  const { W, H } = T, n = 6, fw = W / n, Yv = (v) => H * (1 - v);
  for (let i = 0; i < n; i++) { // 면마다 밝기를 다르게 (정면 왼쪽 면 밝게 · 옆 · 뒤 어둡게)
    const x0 = W / 2 + (i - 3) * fw, k = [0.15, 0.55, 0.3, 0, 0.75, 0.45][i];
    const gr = g.createLinearGradient(x0, 0, x0 + fw, 0); gr.addColorStop(0, hex(base, 8)); gr.addColorStop(1, base);
    g.fillStyle = gr; g.fillRect(x0, 0, fw, H);
    g.fillStyle = rgba(shade, k); g.fillRect(x0, 0, fw, H);
  }
  // 아래쪽 하늘 · 보라빛 반사 (아래 끝으로 갈수록 진하게) · 위쪽은 밝게
  let gr = g.createLinearGradient(0, Yv(CRYSTAL_GIRDLE), 0, H); gr.addColorStop(0, rgba(violet, 0)); gr.addColorStop(0.55, rgba(violet, 0.7)); gr.addColorStop(1, rgba(shade, 0.6));
  g.fillStyle = gr; g.fillRect(0, Yv(CRYSTAL_GIRDLE), W, H - Yv(CRYSTAL_GIRDLE));
  for (const x of [W * 0.3, W * 0.62]) { gr = g.createRadialGradient(x, Yv(0.3), 4, x, Yv(0.3), W * 0.09); gr.addColorStop(0, rgba('#cfe0f4', 0.8)); gr.addColorStop(1, rgba('#cfe0f4', 0)); g.fillStyle = gr; g.fillRect(0, 0, W, H); } // 하늘빛 반사
  gr = g.createLinearGradient(0, 0, 0, Yv(CRYSTAL_GIRDLE)); gr.addColorStop(0, rgba(spark, 0.55)); gr.addColorStop(1, rgba(spark, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, Yv(CRYSTAL_GIRDLE));
  // 깎인 결: 면 모서리 (세로) · 가장 넓은 둘레 · 아래쪽 면을 나누는 비스듬한 결
  g.strokeStyle = rgba(spark, 0.85); g.lineWidth = 6;
  for (let i = 0; i <= n; i++) { const x = W / 2 + (i - 3) * fw; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  g.beginPath(); g.moveTo(0, Yv(CRYSTAL_GIRDLE)); g.lineTo(W, Yv(CRYSTAL_GIRDLE)); g.stroke();
  g.strokeStyle = rgba(spark, 0.6); g.lineWidth = 4;
  for (let i = 0; i < n; i++) { const x = W / 2 + (i - 3) * fw; g.beginPath(); g.moveTo(x, Yv(CRYSTAL_GIRDLE)); g.lineTo(x + fw / 2, Yv(0.18)); g.lineTo(x + fw, Yv(CRYSTAL_GIRDLE)); g.stroke(); }
  g.strokeStyle = rgba(shade, 0.7); g.lineWidth = 3; g.beginPath(); g.moveTo(0, Yv(0.85)); g.lineTo(W, Yv(0.85)); g.stroke(); // 위 면 (테이블) 테
  // 위쪽 반짝임: 정면 왼쪽 면에 큰 흰 점 + 십자 빛 · 옆에 작은 점
  g.fillStyle = spark;
  const star = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.fillRect(x - r * 3, y - r * 0.25, r * 6, r * 0.5); g.fillRect(x - r * 0.25, y - r * 3, r * 0.5, r * 6); };
  star(W / 2 - fw * 0.45, Yv(0.74), 22); star(W / 2 + fw * 0.6, Yv(0.68), 10); star(W / 2 - fw * 1.6, Yv(0.7), 8);
}

// ---------- ⑬ 테디베어 인형 (한 장을 세로 칸 TEDDY_UV 로 나눔 · 칸마다 가로 = 둘레 · 가운데 = 정면 · 세로 = 조각 아래 끝 → 위 끝) ----------
//  보송한 털결 (짧은 곡선 · 점) · 머리: 작고 까만 단추 눈 (흰 반짝임) · 주둥이: 밝은 크림 · 작은 코 · 입 · 귀: 안쪽 크림 · 팔다리: 끝 패드 · 몸: 아래로 그늘
function teddy(g, T, { base, shade, cream, pad, eye }) {
  const { W, H } = T, X = (u) => W * u, band = ([v0, v1]) => { const y0 = H * (1 - v1), y1 = H * (1 - v0); return { y0, h: y1 - y0, Y: (v) => y1 - v * (y1 - y0) }; };
  const fur = ({ y0, h }, seed) => {
    for (let i = 0; i < h * 9; i++) { g.fillStyle = rgba(rnd(i, seed) > 0.5 ? '#ffffff' : shade, 0.05 + rnd(i, seed + 1) * 0.06); g.beginPath(); g.arc(rnd(i, seed + 2) * W, y0 + rnd(i, seed + 3) * h, 1 + rnd(i, seed + 4) * 1.6, 0, TAU); g.fill(); }
    g.lineWidth = 1.6; g.lineCap = 'round';
    for (let i = 0; i < h * 2.2; i++) {
      const x = rnd(i, seed + 5) * W, y = y0 + rnd(i, seed + 6) * h, a = rnd(i, seed + 7) * TAU, l = 4 + rnd(i, seed + 8) * 6;
      g.strokeStyle = rgba(rnd(i, seed + 9) > 0.5 ? '#ffffff' : shade, 0.14); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.5, x + Math.cos(a + 0.7) * l * 1.5, y + Math.sin(a + 0.7) * l);
      g.stroke();
    }
  };
  const shadeDown = ({ y0, h }, k) => { const gr = g.createLinearGradient(0, y0, 0, y0 + h); gr.addColorStop(0, rgba('#ffffff', 0.12)); gr.addColorStop(0.5, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, k)); g.fillStyle = gr; g.fillRect(0, y0, W, h); };
  const back = (b) => { for (const x0 of [0, X(0.75)]) { const gr = g.createLinearGradient(x0, 0, x0 + X(0.25), 0); gr.addColorStop(x0 ? 0 : 1, rgba(shade, 0)); gr.addColorStop(x0 ? 1 : 0, rgba(shade, 0.3)); g.fillStyle = gr; g.fillRect(x0, b.y0, X(0.25), b.h); } }; // 등 쪽 살짝 어둡게
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  // 팔다리: 끝 패드 (아래쪽 · 가장자리 부드럽게)
  const limb = band(U.limb);
  let gr = g.createLinearGradient(0, limb.Y(0.34), 0, limb.Y(0.2)); gr.addColorStop(0, rgba(pad, 0)); gr.addColorStop(1, pad);
  g.fillStyle = gr; g.fillRect(0, limb.Y(0.34), W, limb.Y(0.2) - limb.Y(0.34)); g.fillStyle = pad; g.fillRect(0, limb.Y(0.2), W, limb.Y(0) - limb.Y(0.2));
  fur(limb, 11);
  // 귀: 앞쪽 가운데 크림 안쪽 (테두리 살짝 그늘)
  const ear = band(U.ear); fur(ear, 21); back(ear);
  g.fillStyle = rgba(shade, 0.45); g.beginPath(); g.ellipse(X(0.5), ear.Y(0.5), X(0.15), ear.h * 0.36, 0, 0, TAU); g.fill();
  g.fillStyle = cream; g.beginPath(); g.ellipse(X(0.5), ear.Y(0.5), X(0.13), ear.h * 0.31, 0, 0, TAU); g.fill();
  // 주둥이: 앞쪽 반 크림 · 위쪽 작은 코 (반짝임) · 코에서 내려오는 입 선 · 양쪽으로 웃는 입
  const mz = band(U.muzzle); fur(mz, 31);
  gr = g.createRadialGradient(X(0.5), mz.Y(0.55), 4, X(0.5), mz.Y(0.55), X(0.24)); gr.addColorStop(0, cream); gr.addColorStop(0.75, cream); gr.addColorStop(1, rgba(cream, 0));
  g.fillStyle = gr; g.fillRect(X(0.24), mz.y0, X(0.52), mz.h);
  g.fillStyle = eye; g.beginPath(); g.ellipse(X(0.5), mz.Y(0.74), X(0.05), mz.h * 0.11, 0, 0, TAU); g.fill();
  g.fillStyle = rgba('#ffffff', 0.7); g.beginPath(); g.ellipse(X(0.49), mz.Y(0.79), X(0.014), mz.h * 0.03, 0, 0, TAU); g.fill();
  g.strokeStyle = eye; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(X(0.5), mz.Y(0.64)); g.lineTo(X(0.5), mz.Y(0.5)); g.stroke();
  g.beginPath(); g.moveTo(X(0.46), mz.Y(0.47)); g.quadraticCurveTo(X(0.48), mz.Y(0.4), X(0.5), mz.Y(0.5)); g.quadraticCurveTo(X(0.52), mz.Y(0.4), X(0.54), mz.Y(0.47)); g.stroke();
  // 몸: 털결 · 아래로 그늘 · 등 쪽 어둡게
  const body = band(U.body); fur(body, 41); shadeDown(body, 0.45); back(body);
  // 머리: 털결 · 정수리 빛 · 아래 그늘 · 작고 까만 단추 눈 (흰 반짝임 · 아래 옅은 그늘)
  const head = band(U.head); fur(head, 51); shadeDown(head, 0.35); back(head);
  for (const s of [-1, 1]) {
    const ex = X(0.5 + s * 0.06), ey = head.Y(0.56);
    g.fillStyle = rgba(shade, 0.5); g.beginPath(); g.ellipse(ex, ey + 4, X(0.017), head.h * 0.03, 0, 0, TAU); g.fill();
    g.fillStyle = eye; g.beginPath(); g.ellipse(ex, ey, X(0.015), head.h * 0.026, 0, 0, TAU); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(ex - X(0.004), ey - head.h * 0.009, 3, 0, TAU); g.fill();
  }
}

// ---------- 체리 반팔 티 (오버핏 티 껍질 · frame tee): 연노랑 몸판 · 가슴 가운데 체리 두 알 (진한 테두리 · 왼쪽 위 하이라이트) · V자 꼭지 + 잎 하나 ----------
//  핑크 골지 트림 (밑단 · 목둘레 · 소맷단) · 겨드랑이 아래 · 밑단 위 은은한 주름 그늘 · 뒤판은 단색 · 소매 (아래 띠) 는 단색 + 소맷단 트림
function cherryTee(g, T, { base, fold, trim, trimShade, fruit, light, dark, rim, stem, stemShade }) {
  const { W, H, X, XA, Y, dx } = T, hem = -0.12, top = 6.6, ky = Y(0) - Y(1);
  g.fillStyle = base; g.fillRect(0, Y(top), W, Y(hem - 0.35) - Y(top));
  // 겨드랑이 아래 주름: 옆구리 (±90°) 에서 비스듬히 내려오는 부드러운 그늘
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const a = s * (Math.PI / 2 - 0.12 + i * 0.1);
    g.strokeStyle = rgba(fold, 0.45 - i * 0.1); g.lineWidth = 18 - i * 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(XA(a), Y(5.0 - i * 0.15)); g.quadraticCurveTo(XA(a - s * 0.12), Y(4.2), XA(a - s * (0.22 + i * 0.05)), Y(3.4 - i * 0.2)); g.stroke();
  }
  // 밑단 위 주름: 가로로 깔리는 그늘 + 짧은 세로 결
  let gr = g.createLinearGradient(0, Y(1.0), 0, Y(hem + 0.3)); gr.addColorStop(0, rgba(fold, 0)); gr.addColorStop(1, rgba(fold, 0.6));
  g.fillStyle = gr; g.fillRect(0, Y(1.0), W, Y(hem + 0.3) - Y(1.0));
  for (let i = 0; i < 22; i++) {
    const a = -Math.PI + (i / 22) * TAU + rnd(i, 7) * 0.15;
    g.strokeStyle = rgba(fold, 0.5); g.lineWidth = 7 + rnd(i, 8) * 6;
    g.beginPath(); g.moveTo(XA(a), Y(0.95 - rnd(i, 9) * 0.3)); g.quadraticCurveTo(XA(a + 0.04), Y(0.5), XA(a + 0.02), Y(hem + 0.3)); g.stroke();
  }
  // 골지 트림 띠 (세로 결 · 아래 · 위 가장자리 그늘)
  const rib = (y0, y1, x0 = 0, x1 = W) => {
    g.fillStyle = trim; g.fillRect(x0, Y(y1), x1 - x0, Y(y0) - Y(y1));
    for (let x = x0; x < x1; x += 9) { g.fillStyle = rgba(trimShade, 0.55); g.fillRect(x, Y(y1), 3, Y(y0) - Y(y1)); }
    g.fillStyle = rgba(trimShade, 0.8); g.fillRect(x0, Y(y1), x1 - x0, 3); g.fillRect(x0, Y(y0) - 3, x1 - x0, 3);
  };
  rib(hem - 0.35, hem + 0.3); // 밑단 (아래로 넉넉히 · 껍질 아랫단까지)
  rib(6.12, top); // 목둘레 (입체 목 테두리 아래로 이어짐)
  // 체리 (칸 단위로 그림: 가로는 겉면 칸 → 픽셀 · 세로는 높이 칸 → 픽셀)
  const cy = 2.5, at = (d, y, draw) => { g.save(); g.translate(X(d, y), Y(y)); g.scale(dx(1, y), ky); draw(); g.restore(); };
  const cherries = [[-0.9, cy, 0.95], [0.84, cy - 0.12, 0.97]];
  // 꼭지: 두 열매 윗부분에서 올라와 위에서 만나는 V자 (굵은 초록 선 · 아래쪽 그늘) · 위에 잎 하나
  const knot = [0.15, cy + 2.1];
  at(0, cy, () => {
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [w, c] of [[0.2, stemShade], [0.13, stem]]) {
      g.strokeStyle = c; g.lineWidth = w;
      for (const [x, y, r] of cherries) { g.beginPath(); g.moveTo(x + 0.05, cy - y - r * 0.82); g.quadraticCurveTo(x * 0.55 + 0.05, cy - y - r - 0.7, knot[0], cy - knot[1]); g.stroke(); }
    }
    // 잎: 꼭지 만나는 곳에서 오른쪽 위로 · 가운데 잎맥
    g.save(); g.translate(knot[0], cy - knot[1]); g.rotate(-0.5);
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(0.42, 0.42, 1.0, 0.05); g.quadraticCurveTo(0.45, -0.38, 0, 0); g.closePath();
    g.fillStyle = stem; g.fill(); g.strokeStyle = stemShade; g.lineWidth = 0.07; g.stroke();
    g.beginPath(); g.moveTo(0.05, 0.01); g.lineTo(0.85, 0.05); g.lineWidth = 0.05; g.stroke();
    g.restore();
    g.fillStyle = stemShade; g.beginPath(); g.arc(knot[0], cy - knot[1], 0.1, 0, TAU); g.fill();
  });
  // 열매: 음영 그라데이션 · 진한 테두리 · 왼쪽 위 하이라이트 · 꼭지 자리 오목한 그늘
  for (const [x, y, r] of cherries) at(0, cy, () => {
    const yy = cy - y; // 캔버스는 아래가 + → 높이 칸을 뒤집음
    let fg = g.createRadialGradient(x - r * 0.3, yy - r * 0.35, r * 0.1, x, yy, r);
    fg.addColorStop(0, light); fg.addColorStop(0.35, fruit); fg.addColorStop(1, dark);
    g.beginPath(); g.arc(x, yy, r, 0, TAU); g.fillStyle = fg; g.fill();
    g.strokeStyle = rim; g.lineWidth = 0.11; g.stroke();
    g.fillStyle = rgba(dark, 0.6); g.beginPath(); g.ellipse(x + 0.05, yy - r * 0.8, r * 0.22, r * 0.1, 0, 0, TAU); g.fill();
    g.fillStyle = rgba('#ffffff', 0.85); g.beginPath(); g.ellipse(x - r * 0.42, yy - r * 0.4, r * 0.2, r * 0.12, -0.7, 0, TAU); g.fill();
    g.fillStyle = rgba(light, 0.9); g.beginPath(); g.arc(x - r * 0.15, yy - r * 0.55, r * 0.07, 0, TAU); g.fill();
  });
  // 소매 (아래 띠): 단색 · 겨드랑이 쪽 (위) 살짝 그늘 · 소맷단 트림
  const sv0 = H * (1 - 0.14);
  g.fillStyle = base; g.fillRect(0, sv0, W, H - sv0);
  gr = g.createLinearGradient(0, sv0, 0, sv0 + (H - sv0) * 0.4); gr.addColorStop(0, rgba(fold, 0.5)); gr.addColorStop(1, rgba(fold, 0));
  g.fillStyle = gr; g.fillRect(0, sv0, W, (H - sv0) * 0.4);
  const cuff = H - 26; g.fillStyle = trim; g.fillRect(0, cuff, W, H - cuff);
  for (let x = 0; x < W; x += 9) { g.fillStyle = rgba(trimShade, 0.55); g.fillRect(x, cuff, 3, H - cuff); }
  g.fillStyle = trimShade; g.fillRect(0, cuff, W, 3);
}

// ---------- 데님 미니스커트 (허리 낮은 미니 · frame pleatLow): 데님 바탕 · 잔잔한 밝은 점 · 사선 능직 결 · 세로 부드러운 주름 그늘 ----------
//  허리 밴드 (위 · 아래 박음질 · 상의 밑단 아래로 조금 보임) · 밑단 위 스티치 한 줄 · 앞뒤 같은 무늬 (포켓 없음)
function denimMini(g, T, { base, shade, dot, stitch, waistTop, hem }) {
  const { W, XA, Y } = T, top = waistTop + 0.1;
  g.fillStyle = base; g.fillRect(0, Y(top), W, Y(hem - 0.3) - Y(top));
  for (let y = Y(top); y < Y(hem - 0.3); y += 7) { g.strokeStyle = rgba(dot, 0.16); g.lineWidth = 2; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + 28); g.stroke(); } // 사선 능직 결
  for (let i = 0; i < 2600; i++) { // 잔잔한 밝은 점 · 짧은 결
    const x = rnd(i, 1) * W, y = Y(top) + rnd(i, 2) * (Y(hem - 0.3) - Y(top));
    g.fillStyle = rgba(rnd(i, 3) > 0.25 ? dot : '#ffffff', 0.25 + rnd(i, 4) * 0.3); g.fillRect(x, y, 2 + rnd(i, 5) * 3, 2);
  }
  // 세로 주름 그늘 (주름 회전체 10결 · 아래로 갈수록 진하게) + 옆 밝은 결
  const n = 10, fold = TAU / n;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI + i * fold + fold * 0.25;
    const gr = g.createLinearGradient(0, Y(-0.3), 0, Y(hem));
    gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, 0.55));
    g.fillStyle = gr; g.beginPath();
    g.moveTo(XA(a), Y(-0.3)); g.quadraticCurveTo(XA(a - 0.05), Y(hem + 0.6), XA(a - 0.13), Y(hem - 0.3)); g.lineTo(XA(a + 0.13), Y(hem - 0.3)); g.quadraticCurveTo(XA(a + 0.05), Y(hem + 0.6), XA(a), Y(-0.3)); g.fill();
    g.strokeStyle = rgba(dot, 0.35); g.lineWidth = 5; g.beginPath(); g.moveTo(XA(a + 0.22), Y(-0.4)); g.quadraticCurveTo(XA(a + 0.24), Y(hem + 0.6), XA(a + 0.3), Y(hem)); g.stroke();
  }
  // 허리 밴드: 조금 진한 띠 · 위 · 아래 박음질 (점선)
  const band = waistTop - 0.62;
  g.fillStyle = shade; g.fillRect(0, Y(top), W, Y(band) - Y(top));
  g.fillStyle = rgba(dot, 0.35); for (let i = 0; i < 500; i++) g.fillRect(rnd(i, 11) * W, Y(top) + rnd(i, 12) * (Y(band) - Y(top)), 3, 2);
  g.setLineDash([12, 8]); g.strokeStyle = stitch; g.lineWidth = 3;
  for (const y of [band + 0.1, waistTop - 0.12]) { g.beginPath(); g.moveTo(0, Y(y)); g.lineTo(W, Y(y)); g.stroke(); }
  // 밑단 스티치 한 줄 · 밑단 테 살짝 어둡게
  g.beginPath(); g.moveTo(0, Y(hem + 0.28)); g.lineTo(W, Y(hem + 0.28)); g.stroke(); g.setLineDash([]);
  g.fillStyle = rgba(shade, 0.7); g.fillRect(0, Y(hem + 0.1), W, Y(hem - 0.3) - Y(hem + 0.1));
}

// ---------- 블랙 캔버스 스니커즈 (반구 uv · 가운데 = 앞코 · 세로 = 밑창 쪽 0 → 발등 꼭대기 1): 검은 캔버스 결 · 흰 고무 앞코 · 둘레 흰 고무 띠 (밑창 위) ----------
//  발등 흰 끈 X 자 교차 (끈 구멍 두 줄 · 그 위 입체 가로 끈 3줄) · 박음질 · 밑창 경계선 (입체 밑창은 colors[1] 흰색)
function canvasSneaker(g, T, { base, shade, rubber, line }) {
  const { W, H } = T, cx = W / 2;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 5) { g.fillStyle = rgba('#000000', 0.18); g.fillRect(0, y, W, 2); } // 캔버스 가로 · 세로 결
  for (let x = 0; x < W; x += 5) { g.fillStyle = rgba('#ffffff', 0.05); g.fillRect(x, 0, 2, H); }
  let gr = g.createLinearGradient(0, H * 0.55, 0, H); gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(1, rgba(shade, 0.7)); // 아래쪽 그늘
  g.fillStyle = gr; g.fillRect(0, H * 0.55, W, H * 0.45);
  // 둘레 흰 고무 띠 (밑창 위 · 위아래 경계선) · 흰 고무 앞코 (반원)
  const band = H * 0.86;
  g.fillStyle = rubber; g.fillRect(0, band, W, H - band);
  g.fillStyle = line; g.fillRect(0, band, W, 4); g.fillRect(0, band + (H - band) * 0.55, W, 3);
  g.fillStyle = rubber; g.beginPath(); g.ellipse(cx, H, W * 0.11, H * 0.34, 0, Math.PI, 0); g.fill();
  g.strokeStyle = line; g.lineWidth = 4; g.beginPath(); g.ellipse(cx, H, W * 0.11, H * 0.34, 0, Math.PI, 0); g.stroke();
  for (let i = 1; i < 4; i++) { g.strokeStyle = rgba(line, 0.6); g.lineWidth = 2; g.beginPath(); g.ellipse(cx, H, W * (0.11 - i * 0.02), H * (0.34 - i * 0.06), 0, Math.PI, 0); g.stroke(); } // 앞코 고무 결
  // 옆 패널 박음질 (회색 점선)
  g.setLineDash([9, 7]); g.strokeStyle = rgba(line, 0.55); g.lineWidth = 3;
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * W * 0.2, band); g.quadraticCurveTo(cx + s * W * 0.18, H * 0.4, cx + s * W * 0.07, H * 0.06); g.stroke(); }
  g.setLineDash([]);
  // 발등 끈: 끈 구멍 두 줄 (은색 테) · 흰 끈 X 자 교차 (가늘게 · 입체 가로 끈과 겹쳐 보이게)
  const ys = [0.1, 0.2, 0.3, 0.4].map((k) => H * k), ex = W * 0.05;
  for (const y of ys) for (const s of [-1, 1]) { g.fillStyle = line; g.beginPath(); g.arc(cx + s * ex, y, 9, 0, TAU); g.fill(); g.fillStyle = '#16161a'; g.beginPath(); g.arc(cx + s * ex, y, 5, 0, TAU); g.fill(); }
  g.lineCap = 'round';
  for (let i = 0; i < ys.length - 1; i++) for (const s of [-1, 1]) {
    g.strokeStyle = line; g.lineWidth = 10; g.beginPath(); g.moveTo(cx + s * ex, ys[i]); g.lineTo(cx - s * ex, ys[i + 1]); g.stroke();
    g.strokeStyle = rubber; g.lineWidth = 7; g.beginPath(); g.moveTo(cx + s * ex, ys[i]); g.lineTo(cx - s * ex, ys[i + 1]); g.stroke();
  }
}

// ---------- 차콜 백팩 (본체 평면 uv · character.js BACKPACK: 뒤에서 본 모습 · 가운데 = 본체 가운데 · 가로 = 폭 · 세로 = 높이): 나일론 결 · 가장자리 그늘 ----------
//  위쪽 둥근 덮개 + 덮개 아래 곡선 지퍼 (이빨 · 손잡이 탭) · 가운데 아래 작은 앞주머니 (입체 조각과 같은 자리 · 위 지퍼) · 둘레 박음질
function backpack(g, T, { base, shade, zip }) {
  const { W, H } = T, b = BACKPACK.bevel, PW = BACKPACK.W + 2 * b, PH = BACKPACK.H + 2 * b;
  const px = (x) => (0.5 + x / PW) * W, py = (y) => (0.5 - y / PH) * H, sx = W / PW, sy = H / PH; // 칸 → 픽셀 (위가 + 높이)
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 3000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? '#ffffff' : shade, 0.08 + rnd(i, 2) * 0.08); g.fillRect(rnd(i, 3) * W, rnd(i, 4) * H, 3, 2); } // 나일론 결
  // 가장자리 (옆면 · 둥근 모서리로 넘어가는 곳) 그늘
  const hw = BACKPACK.W / 2, hh = BACKPACK.H / 2;
  for (const [x0, y0, x1, y1] of [[px(-hw - b), 0, px(-hw + 0.35), 0], [px(hw + b), 0, px(hw - 0.35), 0]]) { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, shade); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), H); }
  for (const [y0, y1] of [[py(-hh - b), py(-hh + 0.35)], [py(hh + b), py(hh - 0.4)]]) { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, shade); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); }
  // 둥근 사각 둘레 박음질
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(px(x + r), py(y)); g.lineTo(px(x + w - r), py(y)); g.quadraticCurveTo(px(x + w), py(y), px(x + w), py(y - r)); g.lineTo(px(x + w), py(y - h + r)); g.quadraticCurveTo(px(x + w), py(y - h), px(x + w - r), py(y - h)); g.lineTo(px(x + r), py(y - h)); g.quadraticCurveTo(px(x), py(y - h), px(x), py(y - h + r)); g.lineTo(px(x), py(y - r)); g.quadraticCurveTo(px(x), py(y), px(x + r), py(y)); g.closePath(); };
  g.setLineDash([12, 9]); g.strokeStyle = zip; g.lineWidth = 3; rr(-hw + 0.2, hh - 0.2, BACKPACK.W - 0.4, BACKPACK.H - 0.4, 1.1); g.stroke(); g.setLineDash([]);
  // 위쪽 둥근 덮개: 위 모서리에서 아래로 둥글게 내려오는 곡선 (덮개 아래 그늘 · 덮개 살짝 밝게)
  const flap = (k = 1) => { g.beginPath(); g.moveTo(px(-hw - b), py(0.95)); g.bezierCurveTo(px(-hw * 0.7), py(0.95 - 0.85 * k), px(hw * 0.7), py(0.95 - 0.85 * k), px(hw + b), py(0.95)); g.lineTo(px(hw + b), 0); g.lineTo(px(-hw - b), 0); g.closePath(); };
  g.save(); flap(1.08); g.fillStyle = rgba(shade, 0.9); g.fill(); g.restore();
  flap(); g.fillStyle = hex(base, 8); g.fill();
  g.save(); flap(); g.clip(); for (let i = 0; i < 1200; i++) { g.fillStyle = rgba('#ffffff', 0.06); g.fillRect(rnd(i, 5) * W, rnd(i, 6) * py(0.2), 3, 2); } g.restore();
  // 덮개 아래 곡선 지퍼: 테이프 + 이빨 + 손잡이 탭
  const zc = (t, k = 1) => { const u = 1 - t, X = [-hw - b, -hw * 0.7, hw * 0.7, hw + b], Y = [0.95, 0.95 - 0.85 * k, 0.95 - 0.85 * k, 0.95]; return [u ** 3 * X[0] + 3 * u * u * t * X[1] + 3 * u * t * t * X[2] + t ** 3 * X[3], u ** 3 * Y[0] + 3 * u * u * t * Y[1] + 3 * u * t * t * Y[2] + t ** 3 * Y[3]]; };
  g.strokeStyle = shade; g.lineWidth = 14; g.beginPath(); for (let t = 0; t <= 1.001; t += 0.02) { const [x, y] = zc(t, 1.04); t ? g.lineTo(px(x), py(y)) : g.moveTo(px(x), py(y)); } g.stroke();
  g.strokeStyle = zip; g.lineWidth = 4;
  for (let t = 0.03; t < 0.98; t += 0.012) { const [x, y] = zc(t, 1.04); g.beginPath(); g.moveTo(px(x), py(y) - 5); g.lineTo(px(x), py(y) + 5); g.stroke(); }
  const [tx, ty] = zc(0.68, 1.04); g.fillStyle = zip; g.beginPath(); g.roundRect(px(tx) - 9, py(ty), 18, 46, 6); g.fill(); g.fillStyle = shade; g.fillRect(px(tx) - 3, py(ty) + 26, 6, 12);
  // 앞주머니 (입체 조각 자리: 가운데 (0, -1.05) · 2.3 × 1.5): 옆면 그늘 테 · 위 지퍼 · 둘레 박음질
  const pw = 2.3, ph = 1.5, pcy = -1.05;
  rr(-pw / 2 - 0.3, pcy + ph / 2 + 0.3, pw + 0.6, ph + 0.6, 0.7); g.fillStyle = hex(base, -14); g.fill();
  rr(-pw / 2, pcy + ph / 2, pw, ph, 0.42); g.fillStyle = hex(base, 4); g.fill();
  g.setLineDash([10, 8]); g.strokeStyle = zip; g.lineWidth = 3; rr(-pw / 2 + 0.12, pcy + ph / 2 - 0.12, pw - 0.24, ph - 0.24, 0.32); g.stroke(); g.setLineDash([]);
  const zy = py(pcy + ph / 2 - 0.3);
  g.fillStyle = shade; g.fillRect(px(-pw / 2 + 0.3), zy - 6, (pw - 0.6) * sx, 12);
  g.strokeStyle = zip; g.lineWidth = 3; for (let x = px(-pw / 2 + 0.32); x < px(pw / 2 - 0.3); x += 7) { g.beginPath(); g.moveTo(x, zy - 4); g.lineTo(x, zy + 4); g.stroke(); }
  g.fillStyle = zip; g.beginPath(); g.roundRect(px(pw / 2 - 0.55) - 8, zy, 16, 0.38 * sy, 5); g.fill();
  // 아래 바닥 쪽 살짝 진한 띠 (바닥 덧댐)
  g.fillStyle = rgba(shade, 0.6); g.fillRect(0, py(-hh + 0.35), W, H - py(-hh + 0.35));
}

// ---------- 흘려도 티 안나는 티 (드롭숄더 오버핏 반팔 · frame tee · 기장 len -0.85): 흰 몸판 · 가슴 가운데 큼직한 두 줄 문구 (opts.text · 줄은 \n · 굵은 고딕 · 정방향) ----------
//  문구 아래 가슴 ~ 배에 주황 소스 방울 · 점 (크기 제각각) · 보는 사람 기준 왼쪽 아래 배 (입은 사람 오른쪽 · 그림 d < 0) 에 큰 얼룩 하나
//  겨드랑이 아래 · 배 세로 · 밑단 위 주름 그늘 · 목둘레 립 밴드 · 밑단 박음질 · 뒤판 · 옆구리 단색 · 소매 (아래 띠) 단색 + 소맷단 박음질
function sauceTee(g, T, { base, fold, deep, ink, sauce, sauceDark, stitch, text, hem }) {
  const { W, H, X, XA, Y, dx } = T, top = 6.6, ky = Y(0) - Y(1);
  g.fillStyle = base; g.fillRect(0, Y(top), W, Y(hem - 0.35) - Y(top));
  // 겨드랑이 아래: 옆구리에서 비스듬히 내려오는 그늘 (드롭숄더라 넉넉하게)
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const a = s * (Math.PI / 2 - 0.2 + i * 0.09);
    g.strokeStyle = rgba(i ? fold : deep, 0.45 - i * 0.08); g.lineWidth = 20 - i * 3; g.lineCap = 'round';
    g.beginPath(); g.moveTo(XA(a), Y(5.2 - i * 0.12)); g.quadraticCurveTo(XA(a - s * 0.14), Y(4.2), XA(a - s * (0.3 + i * 0.06)), Y(3.0 - i * 0.25)); g.stroke();
  }
  // 배 쪽 세로 주름 (앞판 · 등) · 밑단 위 그늘
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI + (i / 12) * TAU + rnd(i, 21) * 0.2, y0 = 2.2 + rnd(i, 22) * 1.0;
    g.strokeStyle = rgba(fold, 0.2); g.lineWidth = 14 + rnd(i, 23) * 10;
    g.beginPath(); g.moveTo(XA(a), Y(y0)); g.quadraticCurveTo(XA(a + 0.05), Y((y0 + hem) / 2), XA(a + 0.02), Y(hem + 0.3)); g.stroke();
    g.strokeStyle = rgba('#ffffff', 0.35); g.lineWidth = 4; g.beginPath(); g.moveTo(XA(a + 0.07), Y(y0 - 0.3)); g.lineTo(XA(a + 0.09), Y(hem + 0.5)); g.stroke();
  }
  let gr = g.createLinearGradient(0, Y(0.6), 0, Y(hem - 0.35)); gr.addColorStop(0, rgba(fold, 0)); gr.addColorStop(0.7, rgba(fold, 0.55)); gr.addColorStop(1, rgba(deep, 0.6));
  g.fillStyle = gr; g.fillRect(0, Y(0.6), W, Y(hem - 0.35) - Y(0.6));
  g.fillStyle = stitch; g.fillRect(0, Y(hem + 0.24) - 2, W, 3); // 밑단 박음질
  // 목둘레 립 밴드 (세로 결 · 아래 가장자리 그늘)
  g.fillStyle = hex(base, -6); g.fillRect(0, Y(top), W, Y(6.1) - Y(top));
  for (let x = 0; x < W; x += 8) { g.fillStyle = rgba(fold, 0.7); g.fillRect(x, Y(top), 3, Y(6.1) - Y(top)); }
  g.fillStyle = rgba(deep, 0.8); g.fillRect(0, Y(6.1) - 3, W, 3);
  // 문구: 가슴 가운데 두 줄 (에겐남 티처럼 크게 · 멀리서도 읽히게) · 굵은 고딕 · 가로는 겉면 칸 → 픽셀로 눌러 그림 (입었을 때 글자 비율이 맞게)
  const lines = text.split('\n'), ty = 4.6, gap = 1.15, kx = dx(1, ty) / ky, size = 0.95 * ky;
  g.save(); g.translate(X(0, ty), Y(ty)); g.scale(kx, 1);
  g.font = `700 ${size}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const fit = (3.8 * ky) / Math.max(...lines.map((l) => g.measureText(l).width)); if (fit < 1) g.scale(fit, 1); // 가슴 폭 (겉면 3.8 칸) 안에 (가로만 줄임)
  g.fillStyle = ink; lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * gap * ky));
  g.restore();
  // 소스 자국 (칸 단위: d = 정면에서 겉면 거리 · 보는 사람 기준 오른쪽이 + · y = 높이): 방울 + 옆으로 튄 작은 점 + 흘러내린 꼬리
  const blob = (d, y, r, seed) => {
    g.save(); g.translate(X(d, y), Y(y)); g.scale(dx(1, y), ky);
    g.beginPath();
    for (let i = 0; i <= 18; i++) { const a = (i / 18) * TAU, rr = r * (0.82 + 0.3 * rnd(seed, i)); g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.9); }
    const fg = g.createRadialGradient(-r * 0.2, -r * 0.2, r * 0.1, 0, 0, r * 1.1); fg.addColorStop(0, sauce); fg.addColorStop(0.7, sauce); fg.addColorStop(1, sauceDark);
    g.fillStyle = fg; g.fill();
    if (r > 0.08) { g.beginPath(); g.ellipse(r * 0.1, r * 0.9, r * 0.28, r * 0.75, 0.15, 0, TAU); g.fillStyle = rgba(sauceDark, 0.85); g.fill(); } // 아래로 흐른 꼬리
    for (let k = 0; k < 3; k++) { const a = rnd(seed, 30 + k) * TAU, l = r * (1.5 + rnd(seed, 40 + k)); g.beginPath(); g.arc(Math.cos(a) * l, Math.sin(a) * l, r * (0.12 + rnd(seed, 50 + k) * 0.12), 0, TAU); g.fillStyle = sauce; g.fill(); }
    g.restore();
  };
  const drops = [[-0.55, 3.25, 0.1], [0.75, 3.15, 0.07], [-1.3, 2.8, 0.13], [0.2, 2.7, 0.08], [1.25, 2.4, 0.11], [-0.35, 2.1, 0.07], [0.8, 1.7, 0.14], [-0.85, 1.5, 0.08], [0.3, 1.05, 0.07], [1.5, 0.95, 0.06]]; // 문구 아래 (두 줄 밑)
  drops.forEach(([d, y, r], i) => blob(d, y, r, i + 1));
  blob(-1.15, 0.7, 0.32, 99); // 보는 사람 기준 왼쪽 아래 배: 조금 큰 얼룩
  // 소매 (아래 띠): 단색 · 겨드랑이 쪽 (위) 그늘 · 소맷단 박음질 한 줄
  const sv0 = H * (1 - 0.14);
  g.fillStyle = base; g.fillRect(0, sv0, W, H - sv0);
  gr = g.createLinearGradient(0, sv0, 0, sv0 + (H - sv0) * 0.45); gr.addColorStop(0, rgba(deep, 0.45)); gr.addColorStop(1, rgba(fold, 0));
  g.fillStyle = gr; g.fillRect(0, sv0, W, (H - sv0) * 0.45);
  for (let i = 0; i < 30; i++) { const x = (i / 30) * W + rnd(i, 61) * 12; g.strokeStyle = rgba(fold, 0.5); g.lineWidth = 5; g.beginPath(); g.moveTo(x, sv0 + 20 + rnd(i, 62) * 40); g.lineTo(x + 14, sv0 + 70 + rnd(i, 63) * 30); g.stroke(); }
  g.fillStyle = stitch; g.fillRect(0, H - 18, W, 3);
  g.fillStyle = rgba(fold, 0.6); g.fillRect(0, H - 8, W, 8);
}

// ---------- 차콜 두건 (character.js BANDANA: 가로 = 둘레 · 가운데 = 정면 · 양 끝 = 뒤 · 세로 = 높이 / top · 아랫선 edge(둘레 각도)): 얇은 면 결 · 무늬 없음 ----------
//  정수리 쪽 큰 주름 3개 (안쪽 그늘 · 옆 밝은 결) · 정수리 곡선 하이라이트 · 살짝 접힌 앞 테두리 · 뒤 아래 매듭으로 모이는 잔주름 · 매듭 아래 그늘
function bandana(g, T, { base, shade, light }) {
  const { W, H } = T, X = (phi) => W * (0.5 + phi / TAU), Y = (y) => H * (1 - y / BANDANA.top);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 5000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? light : shade, 0.12 + rnd(i, 2) * 0.12); g.fillRect(rnd(i, 3) * W, rnd(i, 4) * H, 2 + rnd(i, 5) * 3, 1.5); } // 면 결
  for (let y = 0; y < H; y += 6) { g.fillStyle = rgba(shade, 0.06); g.fillRect(0, y, W, 2); }
  // 정수리 곡선 하이라이트 (위쪽 넓게 밝음)
  let gr = g.createLinearGradient(0, Y(7.9), 0, Y(5.2)); gr.addColorStop(0, rgba(light, 0.85)); gr.addColorStop(0.5, rgba(light, 0.45)); gr.addColorStop(1, rgba(light, 0));
  g.fillStyle = gr; g.fillRect(0, Y(7.9), W, Y(5.2) - Y(7.9));
  // 큰 주름 3개: 정수리에서 옆 · 뒤로 휘어 내려오는 부드러운 골 (안쪽 그늘 + 옆 밝은 결)
  for (const [a0, a1, w] of [[-0.35, -1.25, 46], [0.55, 1.45, 40], [2.6, 2.2, 36]]) {
    g.lineCap = 'round';
    g.strokeStyle = rgba(shade, 0.55); g.lineWidth = w; g.beginPath(); g.moveTo(X(a0), Y(7.2)); g.quadraticCurveTo(X((a0 + a1) / 2 + 0.15), Y(5.4), X(a1), Y(3.6)); g.stroke();
    g.strokeStyle = rgba(light, 0.5); g.lineWidth = w * 0.35; g.beginPath(); g.moveTo(X(a0 + 0.14), Y(7.0)); g.quadraticCurveTo(X((a0 + a1) / 2 + 0.3), Y(5.3), X(a1 + 0.14), Y(3.7)); g.stroke();
  }
  // 뒤 아래: 매듭 (뒤 가운데 = 그림 양 끝) 으로 모이는 잔주름 + 매듭 아래 그늘
  for (const o of [0, W]) {
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 0.13, x0 = o + X(Math.PI) - W + X(a * 4) - X(0);
      g.strokeStyle = rgba(shade, 0.5); g.lineWidth = 10; g.beginPath(); g.moveTo(o, Y(BANDANA.edge(Math.PI) + 0.3)); g.quadraticCurveTo((o + x0) / 2, Y(1.6), x0, Y(2.9)); g.stroke();
    }
    gr = g.createRadialGradient(o, Y(0.3), 4, o, Y(0.3), W * 0.12); gr.addColorStop(0, rgba(shade, 0.95)); gr.addColorStop(1, rgba(shade, 0));
    g.fillStyle = gr; g.fillRect(o - W * 0.12, Y(1.6), W * 0.24, Y(0) - Y(1.6));
  }
  // 앞 테두리 접힌 단: 아랫선 위 얇은 밝은 띠 + 그 위 그늘 선
  for (let x = 0; x <= W; x += 4) {
    const phi = (x / W - 0.5) * TAU, e = BANDANA.edge(phi);
    g.fillStyle = rgba(light, 0.55); g.fillRect(x, Y(e + 0.42), 4, Y(e) - Y(e + 0.42));
    g.fillStyle = rgba(shade, 0.8); g.fillRect(x, Y(e + 0.5), 4, 5);
  }
}

// ---------- 오렌지 미러 스포츠 선글라스 (character.js SPORT_SHADES: 앞에서 본 평면 · 가운데 = 코다리 · 가로 w 칸 · 세로 h 칸): 오렌지 레드 테 (위 두껍게 · 아래 얇게) ----------
//  렌즈: 불투명 미러 · 아래 안쪽 진한 주황 → 가운데 → 위 밝은 노랑 · 위쪽 흰 반사광 한 줄 · 바깥 끝은 뾰족 · 코받침 연결부는 가늘게
function sportShades(g, T, { frame, frameShade, dark, mid, bright, glint }) {
  const { W, H } = T, { w, h, rim, lens } = SPORT_SHADES, px = (x) => (0.5 + x / w) * W, py = (y) => (0.5 - y / h) * H;
  const path = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(px(x), py(y)) : g.moveTo(px(x), py(y)))); g.closePath(); };
  g.fillStyle = frame; g.fillRect(0, 0, W, H); // 옆면 · 바깥 테 (모양 밖은 쓰이지 않음)
  const full = sportShadesPath(rim, true);
  path(full); let gr = g.createLinearGradient(0, py(1.05), 0, py(-0.9)); gr.addColorStop(0, hex(frame, 18)); gr.addColorStop(0.5, frame); gr.addColorStop(1, frameShade); g.fillStyle = gr; g.fill();
  g.strokeStyle = frameShade; g.lineWidth = 6; g.stroke();
  for (const s of [-1, 1]) {
    const pts = sportShadesPath(lens.map(([x, y]) => [s * x, y]));
    // 렌즈 바탕: 아래 · 안쪽 진하게 → 위 밝게 (세로) + 안쪽 (코 쪽) 진한 그늘 (가로)
    path(pts); gr = g.createLinearGradient(0, py(0.68), 0, py(-0.76)); gr.addColorStop(0, bright); gr.addColorStop(0.45, mid); gr.addColorStop(1, dark); g.fillStyle = gr; g.fill();
    g.save(); path(pts); g.clip();
    gr = g.createLinearGradient(px(s * 0.7), 0, px(s * 2.6), 0); gr.addColorStop(0, rgba(dark, 0.7)); gr.addColorStop(1, rgba(dark, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // 미러 반사: 위쪽 흰 반사광 한 줄 (렌즈 따라 살짝 휨) · 그 아래 옅은 띠 · 아래 바깥쪽 은은한 밝은 결
    g.strokeStyle = glint; g.lineCap = 'round'; g.lineWidth = 0.1 * (H / h);
    g.beginPath(); g.moveTo(px(s * 1.0), py(0.42)); g.quadraticCurveTo(px(s * 2.4), py(0.52), px(s * 3.7), py(0.36)); g.stroke();
    g.strokeStyle = rgba(glint, 0.45); g.lineWidth = 0.05 * (H / h); g.beginPath(); g.moveTo(px(s * 1.3), py(0.22)); g.quadraticCurveTo(px(s * 2.5), py(0.3), px(s * 3.4), py(0.18)); g.stroke();
    gr = g.createRadialGradient(px(s * 3.1), py(-0.25), 2, px(s * 3.1), py(-0.25), (H / h) * 0.6); gr.addColorStop(0, rgba(bright, 0.55)); gr.addColorStop(1, rgba(bright, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.restore();
    path(pts); g.strokeStyle = frameShade; g.lineWidth = 5; g.stroke();
  }
  // 위 테 두꺼운 단의 밝은 결 · 코받침 연결부 (가늘게 어두운 선)
  g.strokeStyle = rgba('#ffffff', 0.35); g.lineWidth = 0.06 * (H / h); g.beginPath(); g.moveTo(px(-3.6), py(0.9)); g.quadraticCurveTo(px(0), py(1.02), px(3.6), py(0.9)); g.stroke();
  g.fillStyle = frameShade; g.beginPath(); g.ellipse(px(0), py(0.3), 0.18 * (W / w), 0.12 * (H / h), 0, 0, TAU); g.fill();
}

// ---------- 침착 패치 캡 (볼캡 반구 uv · 높은 크라운 crown 1.3: 가로 = 둘레 · 가운데 = 정면 · 양 끝 = 뒤 · 세로 = 챙 쪽 테 0 → 꼭대기 1) ----------
//  6쪽 패널 봉제선 (정면 패널 가운데 · 위에서 내려옴) · 앞 위 하이라이트 · 옆 부드러운 주름 그늘 · 앞 가운데 모서리 둥근 흰 패치 + 붓글씨 느낌 손글씨 (opts.text)
//  뒤 가운데 아래 사이즈 조절 구멍 + 밴드 (스냅 구멍) · 글자는 가로를 눌러 그림 (반구 둘레가 넓어 입었을 때 비율이 맞게)
function patchCap(g, T, { base, shade, light, seam, patch, patchShade, ink, text }) {
  const { W, H } = T, n = 6, pw = W / n;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 6000; i++) { g.fillStyle = rgba(rnd(i, 1) > 0.5 ? light : shade, 0.12); g.fillRect(rnd(i, 2) * W, rnd(i, 3) * H, 2, 2); } // 면 결
  // 앞 위 하이라이트 · 옆 주름 그늘 (아래쪽으로 갈수록) · 뒤쪽 살짝 어둡게
  let gr = g.createRadialGradient(W / 2, H * 0.3, 10, W / 2, H * 0.3, W * 0.22); gr.addColorStop(0, rgba(light, 0.85)); gr.addColorStop(1, rgba(light, 0));
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  for (const [x, w] of [[W * 0.3, 70], [W * 0.7, 70], [W * 0.36, 34], [W * 0.64, 34]]) {
    gr = g.createLinearGradient(x - w, 0, x + w, 0); gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(0.5, rgba(shade, 0.55)); gr.addColorStop(1, rgba(shade, 0));
    g.fillStyle = gr; g.beginPath(); g.moveTo(x - w * 0.4, H * 0.35); g.quadraticCurveTo(x + w * 0.6, H * 0.7, x - w, H); g.lineTo(x + w, H); g.quadraticCurveTo(x + w * 0.9, H * 0.65, x + w * 0.4, H * 0.35); g.fill();
  }
  for (const x0 of [0, W]) { gr = g.createLinearGradient(x0, 0, x0 ? x0 - W * 0.22 : W * 0.22, 0); gr.addColorStop(0, rgba(shade, 0.6)); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(x0 ? x0 - W * 0.22 : 0, 0, W * 0.22, H); }
  // 봉제선: 패널 경계 (정면 패널은 가운데) · 양옆 박음질 점선 · 아래 테 박음질
  for (let i = 0; i < n; i++) {
    const x = (((W / 2 - pw / 2 + i * pw) % W) + W) % W;
    g.fillStyle = seam; g.fillRect(x - 2.5, 0, 5, H);
    g.setLineDash([7, 6]); g.strokeStyle = rgba(light, 0.9); g.lineWidth = 2; for (const o of [-9, 9]) { g.beginPath(); g.moveTo(x + o, H * 0.04); g.lineTo(x + o, H); g.stroke(); } g.setLineDash([]);
  }
  g.fillStyle = seam; g.fillRect(0, H - 34, W, 4);
  // 앞 패치: 모서리 둥근 흰 직사각형 (아래 · 오른쪽 그늘 · 둘레 박음질) · 가로는 눌러서 (입으면 가로로 넓게 펴짐)
  const cx = W / 2, cy = H * 0.62, ph = H * 0.4, kx = 0.36, pW = ph * 1.62 * kx;
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  rr(cx - pW / 2 + 4, cy - ph / 2 + 8, pW, ph, 22); g.fillStyle = rgba(shade, 0.6); g.fill();
  rr(cx - pW / 2, cy - ph / 2, pW, ph, 22); gr = g.createLinearGradient(0, cy - ph / 2, 0, cy + ph / 2); gr.addColorStop(0, patch); gr.addColorStop(0.75, patch); gr.addColorStop(1, patchShade); g.fillStyle = gr; g.fill();
  g.setLineDash([8, 6]); g.strokeStyle = patchShade; g.lineWidth = 3; rr(cx - pW / 2 + 9, cy - ph / 2 + 12, pW - 18, ph - 24, 16); g.stroke(); g.setLineDash([]);
  // 붓글씨 느낌 손글씨: 글자마다 살짝 기울고 높이가 다름 · 여러 번 겹쳐 찍어 가장자리가 거칠게 (붓 자국)
  const chars = [...text], fs = ph * 0.6;
  g.save(); g.translate(cx, cy); g.scale(kx, 1);
  g.font = `900 ${fs}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const span = (pW / kx) * 0.86, step = span / chars.length;
  chars.forEach((ch, i) => {
    const x = -span / 2 + step * (i + 0.5), y = (i % 2 ? 1 : -1) * fs * 0.06, rot = (i % 2 ? 1 : -1) * 0.07 + (rnd(i, 7) - 0.5) * 0.06;
    for (let k = 0; k < 9; k++) {
      g.save(); g.translate(x + (rnd(i * 9 + k, 3) - 0.5) * fs * 0.05, y + (rnd(i * 9 + k, 4) - 0.5) * fs * 0.04); g.rotate(rot + (rnd(i * 9 + k, 5) - 0.5) * 0.03);
      g.scale(step / fs * 1.02, 1.05);
      g.fillStyle = rgba(ink, k ? 0.35 : 1); g.fillText(ch, 0, 0); g.restore();
    }
  });
  g.restore();
  // 뒤 (그림 양 끝 = 뒤 가운데): 사이즈 조절 구멍 (아래가 열린 반원 · 어두운 속) + 가로 밴드 (스냅 구멍)
  for (const o of [0, W]) {
    g.fillStyle = hex(shade, -30); g.beginPath(); g.ellipse(o, H, W * 0.055, H * 0.22, 0, Math.PI, 0); g.fill();
    g.strokeStyle = seam; g.lineWidth = 6; g.beginPath(); g.ellipse(o, H, W * 0.058, H * 0.225, 0, Math.PI, 0); g.stroke();
    g.fillStyle = shade; g.fillRect(o - W * 0.07, H * 0.86, W * 0.14, H * 0.07);
    g.fillStyle = hex(shade, 12); g.fillRect(o - W * 0.07, H * 0.86, W * 0.14, 4);
    for (let i = -3; i <= 3; i++) { g.fillStyle = hex(shade, -40); g.beginPath(); g.arc(o + i * W * 0.017, H * 0.895, 5, 0, TAU); g.fill(); }
  }
}

// ---------- 노란 우비 (아우터 · 앞을 닫은 A라인 긴 껍질 · frame raincoat: 높이 -4.6 ~ 6.6 · 아래 띠 소매): 비닐 · 고무 느낌 광택 ----------
//  앞: 가운데 여밈선 + 흰 똑딱단추 5개 · 허리 아래 양쪽 덮개 주머니 · 어깨 · 가슴 · 주머니 덮개 위 길쭉한 하이라이트 · 겨드랑이 · 허리 · 밑단 위 주름
//  뒤: 단색 · 어깨 아래 가로 절개선 (후드는 입체로 등 위에 접힘) · 밑단 박음질 · 소매: 단색 + 위팔 광택 + 소맷단 박음질
function raincoat(g, T, { base, shade, deep, light, gloss, stitch, snap, snapShade, hem }) {
  const { W, H, X, XA, Y, dx } = T, top = 6.6, ky = Y(0) - Y(1);
  const at = (d, y, draw) => { g.save(); g.translate(X(d, y), Y(y)); g.scale(dx(1, y), ky); draw(); g.restore(); }; // 칸 단위 (아래가 +)
  const streak = (d, y, len, w, c, alpha, tilt = 0) => at(d, y, () => { g.rotate(tilt); const gr = g.createLinearGradient(0, -len / 2, 0, len / 2); gr.addColorStop(0, rgba(c, 0)); gr.addColorStop(0.5, rgba(c, alpha)); gr.addColorStop(1, rgba(c, 0)); g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, w, len / 2, 0, 0, TAU); g.fill(); });
  g.fillStyle = base; g.fillRect(0, Y(top), W, Y(hem - 0.35) - Y(top));
  // 주름: 겨드랑이 아래 비스듬히 · 허리 옆 가로 · A라인 아래로 퍼지는 세로 주름 · 밑단 위 그늘
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const a = s * (Math.PI / 2 - 0.15 + i * 0.1); g.strokeStyle = rgba(i ? shade : deep, 0.5 - i * 0.12); g.lineWidth = 20 - i * 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(XA(a), Y(5.1 - i * 0.1)); g.quadraticCurveTo(XA(a - s * 0.12), Y(4.1), XA(a - s * (0.28 + i * 0.05)), Y(2.9 - i * 0.2)); g.stroke();
  }
  for (const s of [-1, 1]) { const gr = g.createRadialGradient(XA(s * Math.PI / 2), Y(1.2), 4, XA(s * Math.PI / 2), Y(1.2), W * 0.12); gr.addColorStop(0, rgba(shade, 0.6)); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(0, Y(2.4), W, Y(0) - Y(2.4)); }
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI + (i / 10) * TAU + rnd(i, 31) * 0.25;
    g.strokeStyle = rgba(shade, 0.24); g.lineWidth = 18 + rnd(i, 32) * 14;
    g.beginPath(); g.moveTo(XA(a), Y(0.2)); g.quadraticCurveTo(XA(a + 0.03), Y(hem / 2), XA(a + 0.07), Y(hem + 0.25)); g.stroke();
    g.strokeStyle = rgba(light, 0.35); g.lineWidth = 6; g.beginPath(); g.moveTo(XA(a + 0.1), Y(-0.1)); g.quadraticCurveTo(XA(a + 0.13), Y(hem / 2), XA(a + 0.17), Y(hem + 0.35)); g.stroke();
  }
  let gr = g.createLinearGradient(0, Y(hem + 0.9), 0, Y(hem - 0.35)); gr.addColorStop(0, rgba(deep, 0)); gr.addColorStop(1, rgba(deep, 0.6));
  g.fillStyle = gr; g.fillRect(0, Y(hem + 0.9), W, Y(hem - 0.35) - Y(hem + 0.9));
  // 밑단 박음질 · 뒤 어깨 아래 가로 절개선 (박음질 두 줄) · 앞 여밈선 (겹친 단 그늘 + 박음질)
  const dash = (x0, y0, x1, y1, w = 3) => { g.setLineDash([12, 8]); g.strokeStyle = stitch; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]); };
  dash(0, Y(hem + 0.28), W, Y(hem + 0.28));
  for (const o of [0, W]) { const x0 = o ? XA(Math.PI / 2 + 0.35) : XA(-Math.PI), x1 = o ? XA(Math.PI) : XA(-Math.PI / 2 - 0.35); g.fillStyle = rgba(deep, 0.7); g.fillRect(x0, Y(5.0) - 3, x1 - x0, 6); dash(x0, Y(5.0) - 9, x1, Y(5.0) - 9, 2.5); dash(x0, Y(5.0) + 9, x1, Y(5.0) + 9, 2.5); }
  g.fillStyle = rgba(deep, 0.75); g.fillRect(X(0.18, 3) - 4, Y(6.3), 8, Y(hem) - Y(6.3)); // 겹친 단 가장자리 그늘
  dash(X(-0.12, 3), Y(6.2), X(-0.12, 3), Y(hem + 0.3), 2.5); dash(X(0.4, 3), Y(6.2), X(0.4, 3), Y(hem + 0.3), 2.5);
  // 덮개 주머니 (허리 아래 양쪽): 몸판보다 살짝 진한 판 · 덮개 (아래 그늘 · 박음질 · 광택)
  for (const s of [-1, 1]) {
    const d = s * 1.85, py = -0.35;
    at(d, py, () => {
      g.fillStyle = rgba(deep, 0.5); g.fillRect(-1.04, 0.06, 2.12, 1.78); // 주머니 둘레 그늘
      g.fillStyle = hex(base, -6); g.fillRect(-1.0, 0, 2.0, 1.75);
      g.setLineDash([0.1, 0.07]); g.strokeStyle = stitch; g.lineWidth = 0.035; g.strokeRect(-0.9, 0.08, 1.8, 1.58);
      g.fillStyle = rgba(deep, 0.75); g.beginPath(); g.roundRect(-1.06, 0.1, 2.12, 0.66, 0.12); g.fill();
      g.fillStyle = base; g.beginPath(); g.roundRect(-1.08, -0.08, 2.16, 0.68, 0.12); g.fill();
      g.strokeStyle = stitch; g.beginPath(); g.moveTo(-0.96, 0.48); g.lineTo(0.96, 0.48); g.stroke(); g.setLineDash([]);
      g.fillStyle = snapShade; g.beginPath(); g.arc(0.02, 0.32, 0.13, 0, TAU); g.fill(); g.fillStyle = snap; g.beginPath(); g.arc(0, 0.3, 0.12, 0, TAU); g.fill();
    });
    streak(d - s * 0.25, py + 0.12, 1.5, 0.08, gloss, 0.95, Math.PI / 2 - 0.06); // 덮개 위 광택
  }
  // 비닐 광택: 어깨 (비스듬히) · 가슴 (세로로 길쭉) · 옆 · 아래 자락 (약하게)
  for (const s of [-1, 1]) {
    streak(s * 1.25, 5.7, 1.4, 0.16, light, 0.9, s * 0.9); streak(s * 1.25, 5.72, 1.0, 0.06, gloss, 1, s * 0.9);
    streak(s * 0.95, 4.2, 2.2, 0.14, light, 0.75); streak(s * 0.9, 4.35, 1.6, 0.05, gloss, 1);
    streak(s * 2.4, 2.4, 2.6, 0.12, light, 0.5); streak(s * 1.0, -1.8, 1.4, 0.1, light, 0.45);
  }
  // 똑딱단추 5개: 여밈선 위 (흰 원 · 음영 테 · 가운데 오목)
  for (const y of [5.6, 4.35, 3.1, 1.85, 0.6]) at(0.15, y, () => {
    g.fillStyle = rgba(deep, 0.45); g.beginPath(); g.arc(0.03, 0.04, 0.2, 0, TAU); g.fill();
    g.fillStyle = snap; g.beginPath(); g.arc(0, 0, 0.18, 0, TAU); g.fill();
    g.strokeStyle = snapShade; g.lineWidth = 0.04; g.stroke();
    g.fillStyle = snapShade; g.beginPath(); g.arc(0.02, 0.02, 0.07, 0, TAU); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(-0.06, -0.07, 0.04, 0, TAU); g.fill();
  });
  // 목둘레 (후드가 붙는 자리) 박음질
  dash(0, Y(6.25), W, Y(6.25), 2.5);
  // 소매 (아래 띠 · 위 반 = 위팔 · 아래 반 = 아래팔): 단색 · 바깥쪽 길쭉한 광택 · 팔꿈치 접힘 · 소맷단 박음질
  const sv0 = H * (1 - 0.14);
  g.fillStyle = base; g.fillRect(0, sv0, W, H - sv0);
  for (const cx of [W * 0.25, W * 0.75]) {
    gr = g.createLinearGradient(cx - W * 0.06, 0, cx + W * 0.06, 0); gr.addColorStop(0, rgba(light, 0)); gr.addColorStop(0.5, rgba(gloss, 0.8)); gr.addColorStop(1, rgba(light, 0));
    g.fillStyle = gr; g.fillRect(cx - W * 0.06, sv0 + 8, W * 0.12, H - sv0 - 30);
    for (const ex of [cx + W * 0.25, cx - W * 0.25]) { gr = g.createLinearGradient(ex - W * 0.08, 0, ex + W * 0.08, 0); gr.addColorStop(0, rgba(shade, 0)); gr.addColorStop(0.5, rgba(shade, 0.6)); gr.addColorStop(1, rgba(shade, 0)); g.fillStyle = gr; g.fillRect(ex - W * 0.08, sv0, W * 0.16, H - sv0); }
  }
  g.fillStyle = rgba(deep, 0.5); g.fillRect(0, H * (1 - 0.07) - 4, W, 8); // 팔꿈치 접힘
  dash(0, H - 16, W, H - 16, 3);
}

// ---------- 노란 장우산 천 (character.js UMBRELLA 회전체: 가로 = 둘레 · 가운데 = 정면 · 살대 = 8 등분 경계 · 세로 = 가장자리 0 → 꼭대기 1) ----------
//  천 조각마다 밝기 번갈아 · 조각 가운데 볼록한 결 · 살대 선 · 가장자리 라인 · 꼭대기 쪽 하이라이트 · 가장자리 쪽 그늘
function umbrella(g, T, { cloth, alt, shade, light, rib }) {
  const { W, H } = T, n = 8, gw = W / n;
  for (let i = 0; i < n; i++) {
    const x0 = i * gw;
    g.fillStyle = i % 2 ? alt : cloth; g.fillRect(x0, 0, gw, H);
    let gr = g.createLinearGradient(x0, 0, x0 + gw, 0); gr.addColorStop(0, rgba(shade, 0.45)); gr.addColorStop(0.45, rgba(light, 0.35)); gr.addColorStop(0.55, rgba(light, 0.35)); gr.addColorStop(1, rgba(shade, 0.45));
    g.fillStyle = gr; g.fillRect(x0, 0, gw, H); // 살대 사이로 볼록하게
  }
  let gr = g.createLinearGradient(0, H, 0, 0); gr.addColorStop(0, rgba(shade, 0.7)); gr.addColorStop(0.35, rgba(shade, 0)); gr.addColorStop(0.75, rgba(light, 0.25)); gr.addColorStop(1, rgba(light, 0.5));
  g.fillStyle = gr; g.fillRect(0, 0, W, H); // 가장자리 쪽 그늘 · 꼭대기 쪽 밝게
  for (const cx of [W * 0.44, W * 0.94]) { gr = g.createRadialGradient(cx, H * 0.35, 6, cx, H * 0.35, W * 0.12); gr.addColorStop(0, rgba(light, 0.85)); gr.addColorStop(1, rgba(light, 0)); g.fillStyle = gr; g.fillRect(cx - W * 0.13, 0, W * 0.26, H * 0.8); } // 하이라이트 (앞 · 뒤 위쪽)
  for (let i = 0; i <= n; i++) { g.fillStyle = rib; g.fillRect(i * gw - 3, 0, 6, H); g.fillStyle = rgba(light, 0.5); g.fillRect(i * gw + 3, 0, 2, H); } // 살대
  g.fillStyle = rib; g.fillRect(0, H - 14, W, 6); // 가장자리 라인
  g.fillStyle = hex(rib, -20); g.fillRect(0, 0, W, 10); // 꼭대기 가운데 테
}

export const JOBS = [
  { file: 'top-suspender-shirt-gray', frame: 'shirt', paint: suspenderShirt, opts: { base: '#f3efe4', fold: '#ddd7c8', ribbon: '#2b2b2b', strap: '#8b7f78', clip: '#c9b27a', hemTint: '#6e6a72' } },
  { file: 'top-suspender-shirt-navy', frame: 'shirt', paint: suspenderShirt, opts: { base: '#f3efe4', fold: '#ddd7c8', ribbon: '#2b2b2b', strap: '#8b7f78', clip: '#c9b27a', hemTint: '#1f2a5c' } },
  { file: 'skirt-check-gray', frame: 'pleatLong', paint: tartanSkirt, opts: { base: '#8c8c94', navy: '#2e3550', red: '#9c3a3a', white: '#e8e6e2', waistTop: 2.1, hem: -2.36 } },
  { file: 'shoes-moccasin-camel', paint: moccasin, opts: { base: '#b07a3e', dark: '#6e4620', stitch: '#e8cfa0' } },
  { file: 'shoes-penny-loafer-beige', paint: pennyLoafer, opts: { base: '#e2cfa6', shade: '#c9b285', light: '#f0e2c2', stitch: '#b89a6a' } },
  { file: 'cap-newsboy-mustard', paint: newsboyCap, opts: { base: '#c9a23a', seam: '#a8852b' } },
  { file: 'outer-bomber-khaki', frame: 'bomber', paint: bomber, opts: { base: '#6b6045', rib: '#2a2a2a', wool: '#e8dcc4', stitch: '#d9cfb5' } },
  { file: 'outer-bomber-green', frame: 'bomber', paint: bomber, opts: { base: '#3f6b3b', rib: '#2a2a2a', wool: '#e8dcc4', stitch: '#d9cfb5' } },
  { file: 'outer-mustang-brown', frame: 'bomberClosed', paint: mustangJacket, opts: { base: '#5c4532', shade: '#42311f', light: '#75593f', seam: '#3a2a1c', wool: '#ede3c8', woolShade: '#d6c9a6', woolDeep: '#c2b288', strap: '#9a5a32', strapShade: '#7a4424', strapStitch: '#c8945e', buckle: '#c8ccd2', buckleShade: '#9a9ea6', zip: '#c9b27a', zipTape: '#2e2218' } },
  { file: 'outer-raincoat-yellow', frame: 'raincoat', paint: raincoat, opts: { base: '#f5c518', shade: '#d9a80e', deep: '#b88a08', light: '#ffe36a', gloss: '#fff6c2', stitch: '#c9970a', snap: '#ffffff', snapShade: '#dadada', hem: -2.3 } },
  { file: 'acc-umbrella-yellow', paint: umbrella, opts: { cloth: '#f5c518', alt: '#ebb912', shade: '#d9a80e', light: '#ffe36a', rib: '#c9970a' } },
  { file: 'top-knit-cable-red', frame: 'knit', paint: cableKnit, opts: { base: '#a3283a', cable: '#7e1d2c' } },
  { file: 'shorts-cargo-brown', paint: cargoShorts, opts: { base: '#8a6a4a', stitch: '#d9c7a4' } },
  { file: 'jeans-ripped-charcoal', paint: rippedJeans, opts: { base: '#3e4048', wash: '#8a8f9c', thread: '#e6e3dc', stitch: '#b49b74' } },
  { file: 'pants-wide-check-beige', paint: checkPants, opts: { base: '#cdb896', shade: '#b5a07c', band: '#a8916c', cross: '#8e7a58', thin: '#e2d2b0', stitch: '#8e7a58' } },
  { file: 'hat-beanie-black', paint: knitBeanie, opts: { base: '#2b2b2e' } },
  { file: 'hat-earflap-knit-brown', paint: earflapKnit, opts: { base: '#5e4a3a', shade: '#45362a', rib: '#4a3a2c', light: '#76604c' } },
  // 볼캡 앞면 문구: text 를 바꾸고 이 스크립트를 다시 돌리면 그림만 새로 그려짐
  { file: 'hat-cap-green', paint: ballCap, opts: { base: '#3f6b3b', letter: '#ede6d2', text: 'SEOUL' } },
  // 침착 패치 캡 패치 문구: text 를 바꾸고 이 스크립트를 다시 돌리면 그림만 새로 그려짐
  { file: 'hat-cap-chimchak-burgundy', paint: patchCap, opts: { base: '#8e2018', shade: '#6a160f', light: '#a83428', seam: '#5a100a', patch: '#ffffff', patchShade: '#e6e6e6', ink: '#1a1a1a', text: '침착' } },
  { file: 'socks-line-color', paint: lineSocks, opts: { base: '#a8a8ac', lines: [['#8a6fc4', -0.75, 0.12], ['#6fd1bd', -0.95, 0.1], ['#8a6fc4', -1.12, 0.08]] } },
  { file: 'socks-rib-crew-white', paint: ribCrewSocks, opts: { base: '#f4f4f2', rib: '#d8dadc', shade: '#c4c8cc' } },
  { file: 'shoes-hightop-khaki', paint: sneaker, opts: { base: '#8c8676', stitch: '#d8d2c2', eyelet: '#5a554a' } },
  { file: 'shoes-low-gray', paint: sneaker, opts: { base: '#bdbdbd', stitch: '#f2f2f2', eyelet: '#7a7a7a' } },
  { file: 'face-bandage-nose', frame: 'face', paint: bandageNose, opts: {} },
  { file: 'face-bandage-cheek', frame: 'face', paint: bandageCheek, opts: {} },
  { file: 'face-bandage-both', frame: 'face', paint: bandageBoth, opts: {} },
  { file: 'face-mustache-marker', frame: 'faceLow', paint: markerMustache, opts: { ink: '#2a2a2e', bleed: '#4a4a50' } },
  { file: 'dress-stripe-lavender', frame: 'dress', paint: alineDress, opts: { base: '#ede6e1', stripe: '#b8adb8', motif: '#8f8490', white: '#f7f4f3', band: '#c4b8c2', lace: '#faf8f7', shade: '#9c919d' } },
  { file: 'dress-gingham-tail-green', frame: 'cropdress', paint: cropGingham, opts: { top: '#3e8a3e', topShade: '#2c6a2e', topLight: '#5aa858', ribbon: '#2c6a2e', lace: '#fbf6e8', laceShade: '#e2dcc8', skirt: '#2e5a34', check: '#f2f0e2', skirtShade: '#1e4224' } },
  { file: 'dress-dot-bunny-tail-black', frame: 'cropdress', paint: cropDot, opts: { shirt: '#fbf4e8', shirtShade: '#e2d6c4', bikini: '#3a3436', bikiniShade: '#262224', ribbon: '#f2a0b4', skirt: '#3e3a3e', dot: '#f6f2ea', skirtShade: '#2a262a', frillC: '#f6f0e4' } },
  { file: 'dress-sailor-duck-tail-blue', frame: 'cropdress', paint: cropSailor, opts: { shirt: '#fbf8f2', shirtShade: '#dcd8d0', navy: '#2e4a8a', stripe: '#fbf8f2', scarf: '#fbf8f2', scarfShade: '#dcd8d0', skirt: '#f6f6f2', wave: '#2e5aa8', waveShade: '#1e3e7e', frillC: '#f6f6f2', star: '#f2d45a' } },
  { file: 'hat-hood-bear-gray', paint: bearHood, opts: { base: '#aaa6c6', shade: '#8985a8', light: '#cfcde4' } },
  { file: 'hat-hood-fish-blue', paint: fishHood, opts: { base: '#4e7398', shade: '#3a5878', light: '#6a8cb0', brow: '#7a4a2e', spot: '#34506e' } },
  { file: 'hat-white-ram-hood', paint: animalHood, opts: { key: 'ramhood', base: '#f6f2e6', shade: '#ded6c2', deep: '#c8bea8', light: '#ffffff' } },
  { file: 'hat-brown-bear-hood', paint: animalHood, opts: { key: 'bearfurhood', base: '#8a4a2a', shade: '#6a3418', deep: '#5a2c14', light: '#a8643e' } },
  { file: 'shoes-bootie-beige', paint: bootie, opts: { base: '#c4b48f', dark: '#8a7a58', stitch: '#e8dfc8' } },
  { file: 'acc-teddy-bear-beige', paint: teddy, opts: { base: '#d8c1ad', shade: '#bba08b', cream: '#f0e5da', pad: '#c6a797', eye: '#3a3036' } },
  { file: 'acc-crystal-pendant', paint: crystal, opts: { base: '#e6ecf4', shade: '#b7c3d6', violet: '#d7cde5', spark: '#ffffff' } },
  { file: 'skirt-long-navy', frame: 'maxi', paint: maxiSkirt, opts: { base: '#1f2a5c', light: '#5a6a9a', dark: '#141c40' } },
  { file: 'skirt-denim-mini-navy', frame: 'pleatLow', paint: denimMini, opts: { base: '#3e4558', shade: '#2c3242', dot: '#5a6278', stitch: '#8a90a0', waistTop: 0.3, hem: -1.72 } },
  { file: 'shoes-canvas-black', paint: canvasSneaker, opts: { base: '#24242a', shade: '#16161a', rubber: '#f2f2f2', line: '#bdbdc4' } },
  { file: 'bag-backpack-charcoal', paint: backpack, opts: { base: '#3a3a44', shade: '#26262e', zip: '#5c5c68' } },
  { file: 'top-tee-cherry-yellow', frame: 'tee', paint: cherryTee, opts: { base: '#eef0a8', fold: '#d6d88c', trim: '#e89aae', trimShade: '#c97a90', fruit: '#c8344a', light: '#f07a88', dark: '#8e1f33', rim: '#9a2236', stem: '#6fa86a', stemShade: '#4e8a4e' } },
  // 티 문구: text 를 바꾸고 이 스크립트를 다시 돌리면 그림만 새로 그려짐
  { file: 'top-tee-heullyeodo-white', frame: 'tee', paint: sauceTee, opts: { base: '#f7f7f5', fold: '#dedede', deep: '#c8c8ca', ink: '#17171a', sauce: '#e8742a', sauceDark: '#c4521a', stitch: '#d2d2d4', text: '흘려도 티\n안나는 티', hem: -0.85 } },
  { file: 'hat-bandana-charcoal', paint: bandana, opts: { base: '#5e5e62', shade: '#45454a', light: '#78787c' } },
  { file: 'glasses-sport-orange-mirror', paint: sportShades, opts: { frame: '#e8452a', frameShade: '#b8301c', dark: '#d9601e', mid: '#ff8a2a', bright: '#ffc24a', glint: '#ffe6a8' } },
  // 남자 수영 반바지 8종 (swimTrunks.js)
  ...SWIM_TRUNK_JOBS,
];
