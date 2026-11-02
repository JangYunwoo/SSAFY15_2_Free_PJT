// 논현 가구 [소품] 5종 모형: 원목 악보대 · 흩어진 종이 · 책 더미 · 반려동물 바구니 침대 · 고양이 화장실
//  좌표: 바닥 가운데 원점 · 정면 +z · 1×1 칸 안 (kit.js)
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
// 색 밝기 조절 (#rrggbb, -255..255)
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
// 결정적 난수 (매번 같은 모양)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

// 두 점 사이 막대 (다리 · 손잡이)
function bar(a, b, r, color, parent, seg = 8, r2 = r) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r2, r, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 눕힌 고리 (바구니 감은 줄 · 테)
const ring = (R, t, color, y, parent) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, t, 8, 40), toonMat(color));
  m.rotation.x = Math.PI / 2; m.position.y = y; parent.add(m); return m;
};

// 악보 한 쪽 그림 (오선 넷 · 음표) → 캔버스 무늬 (브라우저 밖이면 null)
function scoreTex(paper, ink, seed) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 128; c.height = 168;
  const x = c.getContext('2d');
  x.fillStyle = paper; x.fillRect(0, 0, 128, 168);
  x.fillStyle = ink; x.strokeStyle = ink;
  for (let s = 0; s < 4; s++) {
    const y0 = 22 + s * 36;
    x.lineWidth = 1.6;
    for (let l = 0; l < 5; l++) { x.beginPath(); x.moveTo(10, y0 + l * 4.5); x.lineTo(118, y0 + l * 4.5); x.stroke(); }
    for (let n = 0; n < 5; n++) {
      const nx = 24 + n * 20 + rnd(seed * 9 + s * 5 + n) * 4, ny = y0 + 2 + Math.floor(rnd(seed * 7 + s * 3 + n, 1) * 4) * 4.5;
      x.beginPath(); x.ellipse(nx, ny, 4, 3, -0.4, 0, Math.PI * 2); x.fill();
      x.lineWidth = 1.6; x.beginPath(); x.moveTo(nx + 3.5, ny); x.lineTo(nx + 3.5, ny - 14); x.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ㊱ 원목 악보대: 세 다리 받침 · 두 단 기둥 (조임 손잡이) · 뒤로 기운 받침판 (테 · 아래 턱) + 펼친 악보 두 쪽 · 높이 ≈1.28
function woodMusicStand(g, item) {
  const [W, SH, P, INK] = item?.colors ?? ['#b86a3a', '#8a4a28', '#faf6ec', '#3a3a3e'];
  // 세 다리 (앞 하나 · 뒤 둘) + 둥근 발
  const hubY = 0.34;
  cylinder(0.045, 0.05, 0.1, SH, 0, hubY, 0, g, 12);
  for (const a of [0, (Math.PI * 2) / 3, (-Math.PI * 2) / 3]) {
    const fx = Math.sin(a) * 0.36, fz = Math.cos(a) * 0.36;
    bar([Math.sin(a) * 0.03, hubY - 0.02, Math.cos(a) * 0.03], [fx, 0.03, fz], 0.022, W, g, 8, 0.026);
    sphere(0.035, SH, fx, 0.028, fz, g, 1, 0.75, 1);
  }
  // 기둥: 굵은 아래 · 조임 고리 + 나비 손잡이 · 가는 위
  cylinder(0.03, 0.034, 0.44, W, 0, 0.6, 0, g, 12);
  cylinder(0.042, 0.042, 0.05, SH, 0, 0.83, 0, g, 12);
  sphere(0.022, SH, 0.055, 0.83, 0, g, 1.2, 0.8, 0.6);
  cylinder(0.022, 0.022, 0.1, W, 0, 0.9, 0, g, 10);
  // 받침판 (뒤로 기움): 판 · 둘레 테 · 아래 턱
  const d = new THREE.Group(); d.position.set(0, 0.9, 0.04); d.rotation.x = -0.3; g.add(d);
  box(0.06, 0.05, 0.05, SH, 0, 0.02, -0.03, d);
  box(0.68, 0.44, 0.03, W, 0, 0.22, 0, d);
  box(0.7, 0.03, 0.05, SH, 0, 0.44, 0.01, d);
  for (const sx of [-1, 1]) box(0.03, 0.44, 0.05, SH, sx * 0.34, 0.22, 0.01, d);
  box(0.72, 0.04, 0.1, W, 0, 0.0, 0.05, d);
  box(0.72, 0.05, 0.02, SH, 0, 0.03, 0.1, d);
  // 악보 두 쪽: 가운데가 살짝 접혀 들어간 펼친 책
  for (const sx of [-1, 1]) {
    const pg = new THREE.Group(); pg.position.set(sx * 0.15, 0.24, 0.024); pg.rotation.y = -sx * 0.08; d.add(pg);
    box(0.29, 0.38, 0.008, P, 0, 0, 0, pg);
    const tex = scoreTex(P, INK, sx > 0 ? 2 : 1);
    if (tex) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.355), toonMat({ map: tex }));
      m.position.z = 0.0045; pg.add(m);
    } else for (let s = 0; s < 4; s++) box(0.24, 0.006, 0.002, INK, 0, 0.13 - s * 0.085, 0.005, pg);
  }
  box(0.012, 0.38, 0.012, hex(P, -30), 0, 0.24, 0.022, d);
}

// ㊲ 흩어진 종이: 바닥에 이리저리 놓인 종이 다섯 장 · 회색 글줄 · 높이 0.03 (밟고 지나감)
function scatteredPapers(g, item) {
  const [P, L] = item?.colors ?? ['#f6f6f2', '#8a8e96'];
  const sheets = [
    [-0.18, -0.12, 0.35], [0.14, -0.18, -0.5], [0.02, 0.1, 0.12], [-0.24, 0.2, -0.95], [0.26, 0.18, 0.8],
  ];
  sheets.forEach(([x, z, a], i) => {
    const s = new THREE.Group(); s.position.set(x, 0.004 + i * 0.004, z); s.rotation.y = a; g.add(s);
    box(0.24, 0.004, 0.32, P, 0, 0, 0, s);
    // 글줄: 첫 줄은 제목처럼 짧고 굵게
    box(0.11, 0.002, 0.018, L, -0.05, 0.003, -0.115, s);
    for (let l = 0; l < 6; l++) {
      const w = l === 5 ? 0.09 : 0.17 - rnd(i * 7 + l) * 0.03;
      box(w, 0.002, 0.009, L, -0.085 + w / 2, 0.003, -0.07 + l * 0.032, s);
    }
    // 가운데 종이는 귀퉁이 접힘
    if (i === 2) { const f = box(0.06, 0.003, 0.06, hex(P, -18), 0.09, 0.004, 0.13, s); f.rotation.y = Math.PI / 4; }
  });
}

// 책 한 권 (눕힌 꼴): 가로 w · 두께 h · 깊이 d · 바닥 가운데 원점 · 등은 s 쪽 (앞 1 / 뒤 -1) · 반대쪽은 책장
//  책 더미 · 원목 책 벽선반 (세워 꽂음) 이 같이 씀 → 위치 · 돌림은 돌려받은 묶음에 줌
export function book(parent, w, h, d, col, PG, band, s = 1) {
  const b = new THREE.Group(); parent.add(b);
  const ct = 0.016, st = 0.022;
  // 앞뒤 표지 · 등 · 책장 (표지보다 조금 안쪽)
  box(w, ct, d, col, 0, ct / 2, 0, b);
  box(w, ct, d, col, 0, h - ct / 2, 0, b);
  box(w, h, st, col, 0, h / 2, s * (d / 2 - st / 2), b);
  box(w - 0.03, h - ct * 2 + 0.002, d - st - 0.014, PG, 0, h / 2, s * (0.014 - st) / 2, b);
  // 등 띠 두 줄
  for (const bx of [-w * 0.3, w * 0.3]) box(0.018, h * 0.8, 0.006, band, bx, h / 2, s * (d / 2 + 0.002), b);
  return b;
}

// ㊳ 책 더미: 크기 · 색이 다른 책 여덟 권을 삐뚤게 쌓음 (등은 앞 · 뒤 번갈아 · 반대쪽은 책장) · 높이 ≈0.66
function bookPile(g, item) {
  const c = item?.colors ?? ['#b83a3a', '#4e7a5a', '#2f4a6e', '#8a5a3a', '#e8c88a', '#f6f2e6'];
  const PG = c[5];
  // [가로, 두께, 깊이, 색, 등 앞(1)/뒤(-1), 돌림, x, z]
  const books = [
    [0.6, 0.09, 0.42, 2, 1, 0.06, 0, 0],
    [0.54, 0.075, 0.38, 0, 1, -0.12, 0.02, 0.01],
    [0.5, 0.085, 0.36, 4, -1, 0.1, -0.02, -0.01],
    [0.52, 0.07, 0.34, 1, 1, -0.05, 0.03, 0.02],
    [0.46, 0.09, 0.36, 3, 1, 0.18, -0.03, 0],
    [0.48, 0.065, 0.32, 0, -1, -0.15, 0.01, 0.02],
    [0.42, 0.08, 0.3, 2, 1, 0.08, -0.02, -0.01],
    [0.38, 0.07, 0.28, 4, 1, -0.22, 0.03, 0.01],
  ];
  let y = 0;
  for (const [w, h, d, ci, s, a, x, z] of books) {
    // 등 띠: 밝은 금빛 · 크림 책은 갈색
    const b = book(g, w, h, d, c[ci], PG, ci === 4 ? c[3] : '#e8d49a', s);
    b.position.set(x, y, z); b.rotation.y = a;
    y += h;
  }
}

// ㊴ 반려동물 바구니 침대: 낮고 넓은 둥근 라탄 바구니 (층마다 색 번갈아 감은 줄 · 굵은 테) · 흰 방석 · 세 빛깔 공 · 높이 ≈0.37
function petBasketBed(g, item) {
  const [RT, RT2, CU, B1, B2, B3] = item?.colors ?? ['#c9a26a', '#a8834e', '#f6f2ea', '#e85a5a', '#5aa8e8', '#f2d45a'];
  const bk = new THREE.Group(); bk.scale.z = 0.92; g.add(bk); // 앞뒤로 살짝 짧은 둥근 꼴
  // 안쪽 몸 (바닥 + 벽 · 양면)
  const prof = [[0, 0.01], [0.34, 0.01], [0.37, 0.05], [0.41, 0.24], [0.39, 0.24], [0.35, 0.06], [0, 0.04]];
  bk.add(new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 36), dbl(RT2)));
  // 감아 올린 줄 다섯 층 · 위 굵은 테 (두 가닥 꼬임처럼 겹침)
  for (let i = 0; i < 5; i++) { const yy = 0.04 + i * 0.045; ring(0.355 + (yy - 0.04) / 0.2 * 0.045, 0.03, i % 2 ? RT2 : RT, yy, bk); }
  ring(0.41, 0.045, RT, 0.255, bk);
  ring(0.41, 0.022, RT2, 0.285, bk);
  // 테 위 엮음 눈: 비스듬한 짧은 마디
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2, m = box(0.042, 0.012, 0.014, RT2, Math.sin(a) * 0.41, 0.296, Math.cos(a) * 0.41, bk);
    m.rotation.set(0, a + Math.PI / 2, 0.6);
  }
  // 방석: 납작하고 볼록한 가운데 + 둥근 가장자리
  sphere(0.34, CU, 0, 0.13, 0, bk, 1, 0.26, 1);
  ring(0.29, 0.06, CU, 0.17, bk);
  sphere(0.06, hex(CU, -16), 0, 0.2, 0, bk, 1, 0.3, 1);
  // 공: 세 빛깔 조각 (꼭대기에서 나눔) · 방석 위 오른쪽 앞
  const ball = new THREE.Group(); ball.position.set(0.12, 0.29, 0.08); ball.rotation.set(0.5, 0.3, 0.4); g.add(ball);
  [B1, B2, B3].forEach((col, i) => {
    ball.add(new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 10, (i * Math.PI * 2) / 3, (Math.PI * 2) / 3), toonMat(col)));
  });
}

// ㊵ 고양이 화장실: 흰 네모 통 (둥근 덧테 · 뒤 가림판) · 하늘빛 모래 + 덩이 · 뒤 오른쪽에 꽂힌 주황 삽 · 높이 ≈0.3
function catLitterBox(g, item) {
  const [W, SD, SC] = item?.colors ?? ['#f2f2f0', '#9fc8e0', '#e8a040'];
  const WS = hex(W, -22);
  // 통: 바닥 · 네 벽
  box(0.66, 0.05, 0.46, WS, 0, 0.025, 0, g);
  box(0.68, 0.19, 0.05, W, 0, 0.115, 0.22, g);
  box(0.68, 0.19, 0.05, W, 0, 0.115, -0.22, g);
  for (const sx of [-1, 1]) box(0.05, 0.19, 0.48, W, sx * 0.315, 0.115, 0, g);
  // 모래 (위 살짝 볼록 · 덩이 몇 개)
  box(0.6, 0.12, 0.42, SD, 0, 0.13, 0, g);
  for (let i = 0; i < 7; i++) sphere(0.03 + rnd(i) * 0.015, hex(SD, i % 2 ? -26 : -40), -0.24 + rnd(i, 1) * 0.42, 0.19, -0.15 + rnd(i, 2) * 0.3, g, 1, 0.45, 1);
  // 덧테: 둥근 모서리 테두리 네 조각 (조금 넓게) · 뒤 가림판
  box(0.78, 0.05, 0.07, W, 0, 0.225, 0.255, g);
  box(0.78, 0.05, 0.07, W, 0, 0.225, -0.255, g);
  for (const sx of [-1, 1]) box(0.07, 0.05, 0.58, W, sx * 0.355, 0.225, 0, g);
  box(0.66, 0.06, 0.04, WS, 0, 0.28, -0.27, g);
  box(0.6, 0.012, 0.012, WS, 0, 0.2, 0.291, g);
  // 삽: 모래에 비스듬히 꽂힌 날 (구멍 줄) + 뒤로 올라간 손잡이
  const sp = new THREE.Group(); sp.position.set(0.18, 0.2, -0.06); sp.rotation.set(0.7, -0.35, 0); g.add(sp);
  box(0.15, 0.014, 0.16, SC, 0, 0, 0, sp);
  for (const sx of [-1, 1]) box(0.012, 0.035, 0.16, SC, sx * 0.075, 0.015, 0, sp);
  for (let i = 0; i < 3; i++) box(0.09, 0.016, 0.012, hex(SC, -60), 0, 0.001, -0.04 + i * 0.04, sp);
  bar([0, 0.01, -0.08], [0, 0.02, -0.25], 0.018, SC, sp, 10);
  sphere(0.024, hex(SC, -20), 0, 0.02, -0.26, sp);
}

export const CURIO_MODELS = {
  wood_music_stand: woodMusicStand,
  scattered_papers: scatteredPapers,
  book_pile: bookPile,
  pet_basket_bed: petBasketBed,
  cat_litter_box: catLitterBox,
};
