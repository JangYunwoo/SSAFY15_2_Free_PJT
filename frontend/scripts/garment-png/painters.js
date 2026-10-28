// ============================================================
//  편집샵 그림 PNG 그리기 (브라우저에서 실행 · paint-garment-pngs.mjs 가 public/textures/<file>.png 로 저장)
//  규격: 1024×1024 · 배경 투명 · 펼친 그림 (character.js pngFrame)
//   가로 = 몸 둘레 각도 (가운데 = 정면 · 좌우 끝 = 등 가운데에서 만남) · 세로 = 높이 (몸 관절 기준 칸)
//   T.X(d, y): 정면 가운데에서 겉면 따라 d 칸 · T.XA(a): 둘레 각도 a · T.Y(y): 높이 · T.dx(d, y): 겉면 d 칸의 가로 픽셀
//   셔츠 소매는 아래 띠 (v 0 ~ 0.14 · 왼쪽 절반 = 왼팔 · 오른쪽 절반 = 오른팔 · 아래 절반 = 아래팔 · 위 절반 = 위팔)
// ============================================================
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

export const JOBS = [
  { file: 'top-suspender-shirt-gray', frame: 'shirt', paint: suspenderShirt, opts: { base: '#f3efe4', fold: '#ddd7c8', ribbon: '#2b2b2b', strap: '#8b7f78', clip: '#c9b27a', hemTint: '#6e6a72' } },
  { file: 'top-suspender-shirt-navy', frame: 'shirt', paint: suspenderShirt, opts: { base: '#f3efe4', fold: '#ddd7c8', ribbon: '#2b2b2b', strap: '#8b7f78', clip: '#c9b27a', hemTint: '#1f2a5c' } },
  { file: 'skirt-check-gray', frame: 'pleatLong', paint: tartanSkirt, opts: { base: '#8c8c94', navy: '#2e3550', red: '#9c3a3a', white: '#e8e6e2', waistTop: 2.1, hem: -2.36 } },
  { file: 'shoes-moccasin-camel', paint: moccasin, opts: { base: '#b07a3e', dark: '#6e4620', stitch: '#e8cfa0' } },
  { file: 'cap-newsboy-mustard', paint: newsboyCap, opts: { base: '#c9a23a', seam: '#a8852b' } },
  { file: 'skirt-long-navy', frame: 'maxi', paint: maxiSkirt, opts: { base: '#1f2a5c', light: '#5a6a9a', dark: '#141c40' } },
];
