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

export const JOBS = [
  { file: 'top-suspender-shirt-gray', frame: 'shirt', paint: suspenderShirt, opts: { base: '#f3efe4', fold: '#ddd7c8', ribbon: '#2b2b2b', strap: '#8b7f78', clip: '#c9b27a', hemTint: '#6e6a72' } },
  { file: 'top-suspender-shirt-navy', frame: 'shirt', paint: suspenderShirt, opts: { base: '#f3efe4', fold: '#ddd7c8', ribbon: '#2b2b2b', strap: '#8b7f78', clip: '#c9b27a', hemTint: '#1f2a5c' } },
  { file: 'skirt-check-gray', frame: 'pleatLong', paint: tartanSkirt, opts: { base: '#8c8c94', navy: '#2e3550', red: '#9c3a3a', white: '#e8e6e2', waistTop: 2.1, hem: -2.36 } },
  { file: 'shoes-moccasin-camel', paint: moccasin, opts: { base: '#b07a3e', dark: '#6e4620', stitch: '#e8cfa0' } },
  { file: 'cap-newsboy-mustard', paint: newsboyCap, opts: { base: '#c9a23a', seam: '#a8852b' } },
  { file: 'outer-bomber-khaki', frame: 'bomber', paint: bomber, opts: { base: '#6b6045', rib: '#2a2a2a', wool: '#e8dcc4', stitch: '#d9cfb5' } },
  { file: 'outer-bomber-green', frame: 'bomber', paint: bomber, opts: { base: '#3f6b3b', rib: '#2a2a2a', wool: '#e8dcc4', stitch: '#d9cfb5' } },
  { file: 'top-knit-cable-red', frame: 'knit', paint: cableKnit, opts: { base: '#a3283a', cable: '#7e1d2c' } },
  { file: 'shorts-cargo-brown', paint: cargoShorts, opts: { base: '#8a6a4a', stitch: '#d9c7a4' } },
  { file: 'jeans-ripped-charcoal', paint: rippedJeans, opts: { base: '#3e4048', wash: '#8a8f9c', thread: '#e6e3dc', stitch: '#b49b74' } },
  { file: 'hat-beanie-black', paint: knitBeanie, opts: { base: '#2b2b2e' } },
  // 볼캡 앞면 문구: text 를 바꾸고 이 스크립트를 다시 돌리면 그림만 새로 그려짐
  { file: 'hat-cap-green', paint: ballCap, opts: { base: '#3f6b3b', letter: '#ede6d2', text: 'SEOUL' } },
  { file: 'socks-line-color', paint: lineSocks, opts: { base: '#a8a8ac', lines: [['#8a6fc4', -0.75, 0.12], ['#6fd1bd', -0.95, 0.1], ['#8a6fc4', -1.12, 0.08]] } },
  { file: 'shoes-hightop-khaki', paint: sneaker, opts: { base: '#8c8676', stitch: '#d8d2c2', eyelet: '#5a554a' } },
  { file: 'shoes-low-gray', paint: sneaker, opts: { base: '#bdbdbd', stitch: '#f2f2f2', eyelet: '#7a7a7a' } },
  { file: 'face-bandage-nose', frame: 'face', paint: bandageNose, opts: {} },
  { file: 'face-bandage-cheek', frame: 'face', paint: bandageCheek, opts: {} },
  { file: 'face-bandage-both', frame: 'face', paint: bandageBoth, opts: {} },
  { file: 'face-mustache-marker', frame: 'faceLow', paint: markerMustache, opts: { ink: '#2a2a2e', bleed: '#4a4a50' } },
  { file: 'skirt-long-navy', frame: 'maxi', paint: maxiSkirt, opts: { base: '#1f2a5c', light: '#5a6a9a', dark: '#141c40' } },
];
