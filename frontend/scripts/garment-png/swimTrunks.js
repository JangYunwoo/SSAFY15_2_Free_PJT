// 🩳 남자 수영 반바지 그림 PNG 8종 (paint-garment-pngs.mjs · JOBS): 반바지 껍질 한 장 (u 0.5 = 다리 앞 · 0.25 = 바깥쪽 · 아래 = 밑단)
//  무늬 한 장은 512 기준으로 그리고 (TRUNKS: 무늬만 그린 뒤 [밑단 색, 밑단 높이, 허리 색]) → 반 크기 2 × 2 로 깔고 밑단 · 허리 띠
//  엉덩이 (몸통 아래 허리 둘레) 는 그림 위쪽 0.72 ~ 1 을 씀 (character.js swimtrunks)
const W = 512;
const wrap = (x, fn) => { for (const o of [-W, 0, W]) fn(x + o); };
function hem(g, c, h = 26) { g.fillStyle = c; g.fillRect(0, W - h, W, h); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, W - h - 3, W, 3); }
function waist(g, c) { g.fillStyle = c; g.fillRect(0, 0, W, 18); }
function leaf(g, x, y, a, L, Wd, c) { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(L * 0.5, -Wd, L, 0); g.quadraticCurveTo(L * 0.5, Wd, 0, 0); g.fill(); g.restore(); }
function palm(g, x, y, s, c, vein) {
  for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i - 4) * 0.36; leaf(g, x, y, a, 70 * s, 12 * s, c); }
  g.strokeStyle = vein; g.lineWidth = 2;
  for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i - 4) * 0.36; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 60 * s, y + Math.sin(a) * 60 * s); g.stroke(); }
}
function hibiscus(g, x, y, r, petal, center) {
  for (let i = 0; i < 5; i++) { const a = i * 1.2566; g.fillStyle = petal; g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.55, r * 0.42, a, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = center; g.beginPath(); g.arc(x, y, r * 0.2, 0, Math.PI * 2); g.fill();
  g.strokeStyle = center; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r * 0.5, y - r * 0.4); g.stroke();
}
function duck(g, x, y, s) {
  g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(x, y + 6 * s, 18 * s, 12 * s, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(x + 10 * s, y - 6 * s, 9 * s, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#f08a3a'; g.beginPath(); g.ellipse(x + 20 * s, y - 5 * s, 6 * s, 3 * s, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#2a2a2a'; g.beginPath(); g.arc(x + 12 * s, y - 8 * s, 1.8 * s, 0, Math.PI * 2); g.fill();
}
// 무늬 몸통만 그리고 [밑단 색, 밑단 높이, 허리 색] 을 돌려줌 → paint 가 반 크기로 2 × 2 타일 뒤 밑단 · 허리
const TRUNKS = {
  'swim-trunks-stripe-navy': (g) => {
    g.fillStyle = '#f6f3ea'; g.fillRect(0, 0, W, W); g.fillStyle = '#28406e';
    for (let y = 10; y < W; y += 44) g.fillRect(0, y, W, 22);
    return ['#c8483f', 22, '#28406e'];
  },
  'swim-trunks-palm-teal': (g) => {
    g.fillStyle = '#2f9c9a'; g.fillRect(0, 0, W, W);
    for (const [x, y, s, a] of [[60, 120, 1, 0], [250, 70, 0.9, 1], [400, 220, 1.1, 0], [150, 330, 1, 1], [330, 420, 0.9, 0], [470, 450, 0.8, 1]]) wrap(x, (xx) => palm(g, xx, y, s, a ? '#1f6e5e' : '#7cc49a', 'rgba(255,255,255,0.25)'));
    return ['#f2e6c8', 26, '#1f6e5e'];
  },
  'swim-trunks-hibiscus-coral': (g) => {
    g.fillStyle = '#ef7d6a'; g.fillRect(0, 0, W, W);
    for (const [x, y, a] of [[70, 80, 0.4], [300, 60, 2], [190, 240, 1], [430, 200, 3], [80, 390, 2.5], [330, 400, 0.2]]) wrap(x, (xx) => { leaf(g, xx, y, a, 60, 16, '#3f8a5a'); leaf(g, xx, y, a + 2.4, 50, 14, '#5aa870'); });
    for (const [x, y, r] of [[70, 80, 34], [300, 60, 30], [190, 240, 38], [430, 200, 32], [80, 390, 30], [330, 400, 36], [490, 330, 22]]) wrap(x, (xx) => hibiscus(g, xx, y, r, '#fff4e8', '#f2c14a'));
    return ['#fff4e8', 26, '#c85a4a'];
  },
  'swim-trunks-sideline-red': (g) => {
    g.fillStyle = '#d8423c'; g.fillRect(0, 0, W, W);
    g.fillStyle = '#ffffff'; g.fillRect(W * 0.25 - 26, 0, 16, W); g.fillRect(W * 0.25 + 10, 0, 16, W); // 바깥쪽 흰 두 줄
    return ['#ffffff', 20, '#a82e2a'];
  },
  'swim-trunks-gingham-mint': (g) => {
    g.fillStyle = '#f4fbf6'; g.fillRect(0, 0, W, W);
    g.globalAlpha = 0.5; g.fillStyle = '#7cc9a8'; for (let i = 0; i < W; i += 64) { g.fillRect(i, 0, 32, W); g.fillRect(0, i, W, 32); }
    g.globalAlpha = 0.85; g.fillStyle = '#4fa886'; for (let i = 0; i < W; i += 64) for (let k = 0; k < W; k += 64) g.fillRect(i, k, 32, 32);
    g.globalAlpha = 1; return ['#4fa886', 26, '#4fa886'];
  },
  'swim-trunks-duck-yellow': (g) => {
    g.fillStyle = '#f6d36a'; g.fillRect(0, 0, W, W);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (let y = 0; y < W; y += 64) for (let x = (y / 64) % 2 ? 32 : 0; x < W; x += 64) { g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); }
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) wrap(k * 128 + (r % 2 ? 64 : 0) + 40, (xx) => duck(g, xx, r * 120 + 70, 1.1));
    return ['#5ab0e0', 26, '#5ab0e0'];
  },
  'swim-trunks-wave-blue': (g) => {
    g.fillStyle = '#1f4f8f'; g.fillRect(0, 0, W, W);
    g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.lineCap = 'round';
    for (let y = 40; y < W; y += 64) { g.beginPath(); for (let x = -32; x <= W + 32; x += 64) { g.moveTo(x, y); g.quadraticCurveTo(x + 16, y - 26, x + 32, y); g.quadraticCurveTo(x + 40, y + 6, x + 52, y - 6); } g.stroke(); }
    g.strokeStyle = '#7fb6e6'; g.lineWidth = 3; for (let y = 72; y < W; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    return ['#f6f3ea', 26, '#163a6a'];
  },
  'swim-trunks-sunset': (g) => {
    const gr = g.createLinearGradient(0, 0, 0, W); gr.addColorStop(0, '#f6b04a'); gr.addColorStop(0.55, '#f07a6a'); gr.addColorStop(1, '#9a5aa8'); g.fillStyle = gr; g.fillRect(0, 0, W, W);
    g.fillStyle = 'rgba(255,240,200,0.8)'; g.beginPath(); g.arc(W * 0.5, 150, 60, 0, Math.PI * 2); g.fill();
    for (const [x, h] of [[90, 260], [190, 210], [330, 240], [440, 200]]) wrap(x, (xx) => { g.fillStyle = '#3a2440'; g.fillRect(xx - 5, W - h, 10, h); palm(g, xx, W - h, 0.75, '#3a2440', 'rgba(0,0,0,0)'); });
    return ['#3a2440', 20, '#3a2440'];
  },
};


// PNG 한 장 (T.W × T.H): 512 기준 무늬를 늘려 그림
function paintTrunks(g, T, { key }) {
  const k = T.W / W, c = document.createElement('canvas'); c.width = c.height = T.W;
  const cx = c.getContext('2d'); cx.scale(k, k);
  const [hemC, hemH, waistC] = TRUNKS[key](cx);
  for (const x of [0, T.W / 2]) for (const y of [0, T.H / 2]) g.drawImage(c, x, y, T.W / 2, T.H / 2);
  g.save(); g.scale(k, T.H / W); hem(g, hemC, hemH); waist(g, waistC); g.restore();
}
export const SWIM_TRUNK_JOBS = Object.keys(TRUNKS).map((key) => ({ file: key, paint: paintTrunks, opts: { key } }));
