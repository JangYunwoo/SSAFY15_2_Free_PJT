// 홍대 거리 가게 둘 (마포구): 인형뽑기 · 코인노래방
//  두 가게는 같은 크기 · 부지 5×4칸 (seoulMap LANDMARKS) · 건물 바닥 SHOP_W × SHOP_D · 벽 높이 SHOP_WALL · 가장 높은 곳 SHOP_TOP
//  (인형뽑기는 아치 지붕 · 집게 엠블럼 꼭대기, 코노는 지붕 위 간판 꼭대기) · 입구는 정면(남쪽) 가운데
//  모양은 부지 가운데 기준 칸 (배율 전) · 서울섬 그림체 (둥근 상자 · 단색 파스텔 · 사진 텍스처 없음)
//  밤: 간판 전구 · 네온 · LED 는 낮엔 옅은 색 · 노을이 지면 같은 자리의 빛 껍질(조명 영향 없는 재질)이 켜짐
import * as THREE from 'three';
import { basic, U } from './toon.js';
import { Merger } from './city.js';
import { letterTexture } from './textures.js';

export const SHOP_W = 3.1, SHOP_D = 2.2, SHOP_WALL = 2.0, SHOP_TOP = 3.2;
const HALF = SHOP_W / 2, BACK = -1.25, FRONT = BACK + SHOP_D, MID = (BACK + FRONT) / 2;
const RECESS = FRONT - 0.4; // 진열창 · 입구 안쪽 벽 (앞면에서 0.4 들어감)
const PAVE = 1.32;          // 입구 앞 바닥 끝 (부지 앞 끝 1.33 안)

// 밤 빛 껍질: 낮 모양과 같은 자리에 조금 크게 · 노을이 지면 불투명도가 올라감
function lightLayer(add) {
  const m = new Merger();
  const mat = basic({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false });
  mat.defines = { NO_GRADE: '' };
  return { m, mat, mesh: null, build() { if (m.empty) return; this.mesh = add(m.build(mat)); this.mesh.visible = false; } };
}
const show = (layer, op) => { if (!layer.mesh) return; layer.mesh.visible = op > 0.01; layer.mat.opacity = op; };
const onNight = (world, fn) => (world.landmarkTicks ||= []).push((dt, t) => fn(THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9), t));
const glowAt = ({ world, l, s }, x, y, z, size, color) => world.glowSpots?.push([l.x + x * s, y * s, l.z + z * s, size, color, [l.x + x * s, l.z + z * s]]);

// 간판 글씨 판 (바탕 투명) · 진열창 유리
function letters(add, text, w, h, x, y, z, opt) {
  if (typeof document === 'undefined') return;
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), basic({ map: letterTexture(text, opt), transparent: true, depthWrite: false }));
  p.position.set(x, y, z); add(p);
}
function glass(add, w, h, x, y) {
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), basic({ color: '#e6f6ff', transparent: true, opacity: 0.2, depthWrite: false }));
  p.position.set(x, y, FRONT - 0.03); add(p);
}
// 정면 벽 조각 (앞면 FRONT 에서 RECESS 까지 두께) — 진열창 · 입구 자리를 비우고 둘레만 채움
const front = (M, color, x0, x1, y0, y1) => M.box(x1 - x0, y1 - y0, FRONT - RECESS, color, (x0 + x1) / 2, (y0 + y1) / 2, (FRONT + RECESS) / 2);
// 진열창 안쪽 벽 (밤에 따뜻하게) · 창틀 · 유리
function showWindow({ M, add }, L, x, y, w, h, trim, back) {
  M.box(w, h, 0.02, back, x, y, RECESS + 0.01, 0, 0, 0, true);
  L.m.box(w - 0.02, h - 0.02, 0.01, '#ffdca0', x, y, RECESS + 0.03, 0, 0, 0, true);
  M.box(w + 0.08, 0.06, FRONT - RECESS + 0.06, trim, x, y - h / 2 - 0.03, (FRONT + RECESS) / 2 + 0.03); // 창턱
  M.box(w + 0.08, 0.05, 0.05, trim, x, y + h / 2, FRONT);
  for (const sx of [-1, 1]) M.box(0.05, h, 0.05, trim, x + sx * w / 2, y, FRONT);
  glass(add, w, h, x, y);
}
// 줄무늬 차양: 앞으로 기울어진 천 · 앞 끝에 둥근 물결 자락
function stripeAwning(M, x0, x1, n, y, depth, a, b) {
  const w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const x = x0 + w * (i + 0.5), c = i % 2 ? b : a;
    M.box(w, 0.05, depth, c, x, y, FRONT + depth / 2 - 0.02, 0, 0.35);
    M.box(w, 0.1, 0.025, c, x, y - 0.11, FRONT + depth - 0.04);
    M.sphere(w / 2, c, x, y - 0.16, FRONT + depth - 0.04, 1, 0.5, 0.12);
  }
}
// 동그란 인형 (곰 · 토끼) · 작은 인형뽑기 기계
const PRIZE = ['#ffd23f', '#ff8fb8', '#7fd6ff', '#9be37a', '#c3a6ff', '#f7b27a'];
function plush(M, x, y, z, c, bunny) {
  M.sphere(0.065, c, x, y + 0.065, z, 1, 0.9, 0.9); M.sphere(0.058, c, x, y + 0.17, z);
  if (bunny) for (const sx of [-1, 1]) M.sphere(0.02, c, x + sx * 0.025, y + 0.25, z, 1, 2.4, 1);
  else for (const sx of [-1, 1]) M.sphere(0.022, c, x + sx * 0.045, y + 0.215, z);
  for (const sx of [-1, 1]) M.sphere(0.009, '#3a2a2a', x + sx * 0.02, y + 0.18, z + 0.052);
}
function clawMachine(M, x, y, z, c) {
  M.box(0.32, 0.28, 0.24, c, x, y + 0.14, z);
  M.box(0.3, 0.34, 0.22, '#eaf8ff', x, y + 0.45, z, 0, 0, 0, true);
  for (let k = 0; k < 4; k++) M.sphere(0.04, PRIZE[k], x - 0.08 + (k % 3) * 0.08, y + 0.32 + (k > 2 ? 0.06 : 0), z + ((k % 2) - 0.5) * 0.08);
  M.box(0.015, 0.1, 0.015, '#9aa0a8', x, y + 0.57, z); M.box(0.06, 0.025, 0.06, '#c9cdd2', x, y + 0.52, z);
  M.box(0.34, 0.07, 0.26, '#ffe14f', x, y + 0.655, z);
}

// 아치 모양 (아래 평평 · 위가 둥글게 솟음) · 둘레를 따라 일정 간격 점
function archOutline(w, h, rise, n = 20) {
  const pts = [[-w / 2, 0], [w / 2, 0]];
  for (let i = 0; i <= n; i++) { const u = 1 - (2 * i) / n; pts.push([(u * w) / 2, h - rise + rise * Math.cos((u * Math.PI) / 2)]); }
  return pts;
}
const archShape = (w, h, rise) => new THREE.Shape(archOutline(w, h, rise).map(([x, y]) => new THREE.Vector2(x, y)));
function alongOutline(pts, step) {
  const ring = [...pts, pts[0]], out = [];
  let carry = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[i + 1], len = Math.hypot(bx - ax, by - ay);
    for (let d = carry; d < len; d += step) out.push([ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len]);
    carry = (carry - len) % step; if (carry < 0) carry += step;
  }
  return out;
}

// 모양 (한 번만 만듦)
let G = null;
function shapes() {
  if (G) return G;
  // 반원통 지붕: 축이 좌우(x) · 위 반쪽만
  const roof = new THREE.CylinderGeometry(1, 1, SHOP_W + 0.04, 28, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
  const rib = new THREE.TorusGeometry(1, 0.035, 5, 28, Math.PI), rim = new THREE.TorusGeometry(1, 0.07, 6, 28, Math.PI);
  // 사탕 기둥 줄무늬 (기둥을 감는 나선)
  const helix = [];
  for (let i = 0; i <= 80; i++) { const a = (i / 80) * Math.PI * 2 * 3.5; helix.push(new THREE.Vector3(Math.cos(a) * 0.125, (i / 80) * 1.9, Math.sin(a) * 0.125)); }
  const candy = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix), 120, 0.032, 5, false);
  const sign = { w: 2.7, h: 0.92, rise: 0.28 };
  const signFace = new THREE.ExtrudeGeometry(archShape(sign.w, sign.h, sign.rise), { depth: 0.08, bevelEnabled: false });
  const signRim = new THREE.ExtrudeGeometry(archShape(sign.w + 0.14, sign.h + 0.14, sign.rise), { depth: 0.06, bevelEnabled: false });
  const disc = new THREE.CylinderGeometry(1, 1, 1, 24);
  // 빨간 별 (얇게 돌출)
  const st = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.028 : 0.068, a = Math.PI / 2 + (i * Math.PI) / 5; i ? st.lineTo(Math.cos(a) * r, Math.sin(a) * r) : st.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const star = new THREE.ExtrudeGeometry(st, { depth: 0.02, bevelEnabled: false });
  G = { roof, rib, rim, candy, sign, signFace, signRim, disc, star };
  return G;
}

// 입구 앞 판석 (running bond)
function pavers(M, a, b, w, d) {
  M.box(SHOP_W, 0.02, PAVE - FRONT, a, 0, 0.01, (FRONT + PAVE) / 2);
  const rows = Math.round((PAVE - FRONT) / d);
  for (let r = 0; r < rows; r++) {
    const z = FRONT + d * (r + 0.5), off = r % 2 ? w / 2 : 0;
    for (let x = -HALF + w / 2 - off; x < HALF; x += w) {
      const x0 = Math.max(-HALF, x - w / 2 + 0.015), x1 = Math.min(HALF, x + w / 2 - 0.015);
      if (x1 - x0 > 0.05) M.box(x1 - x0, 0.03, d - 0.03, (r + Math.round(x / w)) % 2 ? a : b, (x0 + x1) / 2, 0.025, z);
    }
  }
}

// ── 인형뽑기 ── 연분홍 아치 지붕(세로 골 · 노란 테두리) · 보라 아치 간판(금색 전구 · '인형뽑기') · 금색 집게 엠블럼
//  분홍/흰 줄무늬 차양 · 진열창 둘(인형 · 인형뽑기 기계) · 가운데 빨간 문 · 사탕 기둥 · 풍선 다발 · 연분홍 판석
const PINK = '#ffc8de', RIB = '#f4a5c6', WALL = '#ffe2ee', YEL = '#ffd84a', GOLD = '#f2c14e', PURPLE = '#8e4fd6', RED = '#e2483f', HOT = '#ff7eb6';

export function buildClawShop(ctx) {
  const { M, col, colC, marker, mini, add, world } = ctx;
  const g = shapes(), L = lightLayer(add);
  // 몸체 (앞면은 진열창 · 문 자리만큼 안쪽) · 노란 처마 띠
  M.box(SHOP_W, SHOP_WALL, RECESS - BACK, WALL, 0, SHOP_WALL / 2, (BACK + RECESS) / 2);
  M.box(SHOP_W + 0.14, 0.18, SHOP_D + 0.14, YEL, 0, SHOP_WALL + 0.02, MID);
  // 정면: 아래 노란 받침 · 창 사이 기둥 · 창 위 벽 (진열창 x ±0.45..±1.4 · y 0.3..1.42 · 문 x ±0.36)
  for (const sx of [-1, 1]) { front(M, YEL, sx < 0 ? -HALF : 0.36, sx < 0 ? -0.36 : HALF, 0, 0.3); front(M, WALL, sx < 0 ? -HALF : 1.4, sx < 0 ? -1.4 : HALF, 0.3, 1.42); front(M, WALL, sx < 0 ? -0.45 : 0.36, sx < 0 ? -0.36 : 0.45, 0.3, 1.42); }
  front(M, WALL, -HALF, HALF, 1.42, SHOP_WALL - 0.07);
  // 진열창 둘: 왼쪽 = 인형뽑기 기계 + 인형 더미 · 오른쪽 = 선반 위 인형 + 기계
  for (const sx of [-1, 1]) showWindow(ctx, L, sx * 0.925, 0.86, 0.95, 1.12, YEL, '#fff0f6');
  const z = RECESS + 0.17;
  clawMachine(M, -1.15, 0.3, z, HOT);
  [[-0.82, 0.3, 0], [-0.64, 0.3, 1], [-0.73, 0.43, 2]].forEach(([x, y, k]) => plush(M, x, y, z + 0.05, PRIZE[k + 1], k === 1));
  clawMachine(M, 1.15, 0.3, z, '#8fc8ff');
  for (const y of [0.62, 0.98]) M.box(0.5, 0.03, 0.26, '#fff6dc', 0.72, y, z);
  [[0.58, 0.3, 4], [0.8, 0.3, 0], [0.62, 0.635, 3], [0.82, 0.635, 5], [0.6, 0.995, 1], [0.84, 0.995, 2]].forEach(([x, y, k], i) => plush(M, x, y, z, PRIZE[k], i % 2 === 1));
  // 빨간 문 (둥근 창 · 금색 손잡이 · 금색 문틀)
  M.box(0.62, 1.32, 0.06, RED, 0, 0.66, FRONT - 0.12);
  M.geom(g.disc, '#bfe6fa', 0, 1.0, FRONT - 0.08, 0, 0.13, 0.02, 0.13, Math.PI / 2);
  M.sphere(0.035, GOLD, 0.2, 0.66, FRONT - 0.07);
  for (const sx of [-1, 1]) M.box(0.06, 1.42, 0.1, GOLD, sx * 0.33, 0.71, FRONT - 0.08);
  M.box(0.72, 0.06, 0.1, GOLD, 0, 1.39, FRONT - 0.08);
  // 아치 지붕: 연분홍 반원통 · 세로 골(앞에서 뒤로 넘어가는 띠) · 양 끝 노란 테두리
  M.geom(g.roof, PINK, 0, SHOP_WALL + 0.1, MID, 0, 1, SHOP_TOP - SHOP_WALL - 0.1, SHOP_D / 2 + 0.02);
  for (let i = -3; i <= 3; i++) M.geom(g.rib, RIB, i * 0.4, SHOP_WALL + 0.1, MID, Math.PI / 2, SHOP_D / 2 + 0.02, SHOP_TOP - SHOP_WALL - 0.13, 1);
  for (const sx of [-1, 1]) M.geom(g.rim, YEL, sx * (HALF + 0.02), SHOP_WALL + 0.1, MID, Math.PI / 2, SHOP_D / 2 - 0.02, SHOP_TOP - SHOP_WALL - 0.17, 1);
  // 보라 아치 간판 (금색 테두리 · 둘레 금색 전구 · 노란 '인형뽑기')
  const sy = 1.98, sz = FRONT + 0.12; // 간판 아래 끝 높이 · 앞면
  M.geom(g.signRim, GOLD, 0, sy - 0.07, sz - 0.14);
  M.geom(g.signFace, PURPLE, 0, sy, sz - 0.08);
  for (const [x, y] of alongOutline(archOutline(g.sign.w - 0.14, g.sign.h - 0.14, g.sign.rise * 0.95), 0.13)) {
    M.sphere(0.034, '#f3dc9a', x, sy + 0.07 + y, sz + 0.01);
    L.m.sphere(0.042, '#fff0a0', x, sy + 0.07 + y, sz + 0.012);
  }
  letters(add, '인형뽑기', 2.1, 0.52, 0, sy + 0.43, sz + 0.004, { w: 168, h: 42, size: 34, fg: '#ffe14f', stroke: '#4a1f78', line: 7 });
  // 간판 위 가운데: 금색 집게 엠블럼 (금색 원판 · 보라 속 · 금색 집게)
  const ey = SHOP_TOP - 0.17, ez = sz - 0.06;
  M.geom(g.disc, GOLD, 0, ey, ez, 0, 0.17, 0.05, 0.17, Math.PI / 2);
  M.geom(g.disc, PURPLE, 0, ey, ez + 0.02, 0, 0.13, 0.03, 0.13, Math.PI / 2);
  M.box(0.024, 0.08, 0.02, GOLD, 0, ey + 0.08, ez + 0.05); M.sphere(0.034, GOLD, 0, ey + 0.035, ez + 0.05);
  for (const sx of [-1, 1]) { M.box(0.022, 0.09, 0.02, GOLD, sx * 0.04, ey - 0.02, ez + 0.05, 0, 0, sx * -0.5); M.box(0.022, 0.05, 0.02, GOLD, sx * 0.055, ey - 0.075, ez + 0.05, 0, 0, sx * 0.6); }
  M.box(0.022, 0.08, 0.02, GOLD, 0, ey - 0.03, ez + 0.05);
  // 간판 아래 분홍/흰 줄무늬 차양
  stripeAwning(M, -1.2, 1.2, 6, 1.66, 0.4, HOT, '#ffffff');
  // 양쪽 모서리 사탕 기둥 (분홍 + 노란 나선 · 노란 받침 · 노란 구슬 머리)
  for (const sx of [-1, 1]) {
    const x = sx * (HALF - 0.06), zf = FRONT;
    M.cyl(0.12, 0.12, 1.9, '#ff9cc4', x, 0.95, zf, 12); M.geom(g.candy, YEL, x, 0.02, zf);
    M.cyl(0.15, 0.16, 0.12, YEL, x, 0.06, zf, 12); M.sphere(0.13, YEL, x, 2.0, zf);
    colC(x, zf, 0.15);
  }
  // 왼쪽 앞 모서리 파스텔 풍선 다발 (바닥 추 · 줄)
  const bx = -HALF + 0.12, bz = FRONT + 0.25;
  M.box(0.08, 0.06, 0.08, '#b9a0d8', bx, 0.03, bz); M.cyl(0.006, 0.006, 1.38, '#ffffff', bx, 0.72, bz, 4);
  [[0, 1.55, 0, '#ffb3cf'], [0.11, 1.72, 0.04, '#fff09a'], [-0.1, 1.75, -0.03, '#b7f0d4'], [0.02, 1.92, 0.02, '#cdb8ff'], [-0.04, 1.6, 0.1, '#ffd0a8']].forEach(([dx, y, dz, c]) => {
    M.cyl(0.005, 0.005, y - 1.4, '#ffffff', bx + dx / 2, (y + 1.4) / 2 - 0.05, bz + dz / 2, 4);
    M.sphere(0.1, c, bx + dx, y, bz + dz, 1, 1.15, 1); M.sphere(0.018, c, bx + dx, y - 0.12, bz + dz);
  });
  colC(bx, bz, 0.12);
  // 입구 앞 연분홍 판석
  pavers(M, '#ffd6e5', '#ffc6da', 0.36, 0.185);
  col(-HALF, HALF, BACK, FRONT);
  // 밤: 간판 전구 · 진열창 불빛 + 빛 고임
  L.build();
  onNight(world, (k) => show(L, k));
  glowAt(ctx, 0, 2.4, FRONT + 0.4, 2.6, '#ffd36b');
  for (const sx of [-1, 1]) glowAt(ctx, sx * 0.925, 0.9, FRONT + 0.2, 1.6, '#ffc98a');
  marker(0, SHOP_TOP + 0.45, 1.0);
  mini('claw', '홍대 인형뽑기', 0, 1.6, 0, 2.3, 1.6);
}

// ── 코인노래방 ── 넓고 낮은 단층 · 지붕 가장자리 파랑/분홍 LED 패널 줄 · 하늘색 띠 + 빨간 별 · 지붕 위 간판(마이크 · 음표 네온 · '코인노래방')
//  간판 비추는 작은 조명 둘 · 케이크 크림 물결 차양 · 파란 테두리 유리 양문 · 문 옆 유리 안 네모 조명 · 양옆 진열창(파랑/흰 차양 · 노래방 부스)
//  아래 외벽 연주황 나무 판자 · 밝은 베이지 타일 보도
const SIDING = '#d3d7ee', PLANK = '#f6b98e', PLANK_LN = '#e29e72', BAND = '#a9dcf6', STAR = '#ef4f5b', TRIM = '#f0988a', BLUE = '#7f9ee8', CREAM = '#fff3e6', CAKE = '#f7a9bb';
const KTOP = 1.8; // 하늘색 띠 아래 끝 (벽 · 진열창 위)

export function buildKaraoke(ctx) {
  const { M, col, sign, marker, mini, add, world } = ctx;
  const g = shapes(), L = lightLayer(add), LA = lightLayer(add), LB = lightLayer(add);
  // 몸체 (윗벽 연보라 판자 · 아래 연주황 나무 판자)
  M.box(SHOP_W, KTOP, RECESS - BACK, SIDING, 0, KTOP / 2, (BACK + RECESS) / 2);
  M.box(SHOP_W + 0.02, 0.6, RECESS - BACK + 0.02, PLANK, 0, 0.3, (BACK + RECESS) / 2);
  // 하늘색 띠 + 빨간 별 (정면 · 양옆) · 지붕판
  M.box(SHOP_W + 0.1, 0.26, SHOP_D + 0.1, BAND, 0, KTOP + 0.13, MID);
  for (const y of [KTOP + 0.015, KTOP + 0.245]) M.box(SHOP_W + 0.12, 0.03, 0.02, '#ffffff', 0, y, FRONT + 0.06);
  for (let i = 0; i < 15; i++) M.geom(g.star, STAR, -1.4 + i * 0.2, KTOP + 0.13, FRONT + 0.05);
  for (const sx of [-1, 1]) for (let i = 0; i < 8; i++) M.geom(g.star, STAR, sx * (HALF + 0.05), KTOP + 0.13, BACK + 0.15 + i * 0.27, sx * Math.PI / 2);
  M.box(SHOP_W + 0.1, 0.08, SHOP_D + 0.1, '#ece6f2', 0, KTOP + 0.3, MID);
  // 지붕 가장자리 LED 패널 줄 (앞 10 · 양옆 7) · 낮엔 옅은 하늘/분홍 · 밤엔 파랑과 분홍이 번갈아 빛남
  const ly = KTOP + 0.53, rail = '#d9d2ec';
  M.box(SHOP_W + 0.1, 0.38, 0.08, rail, 0, ly, FRONT + 0.0);
  for (const sx of [-1, 1]) M.box(0.08, 0.38, SHOP_D, rail, sx * (HALF + 0.01), ly, MID);
  let n = 0;
  const panel = (x, z, side) => {
    const [w, d] = side ? [0.04, 0.27] : [0.27, 0.04], blue = n++ % 2 === 0;
    M.box(w, 0.27, d, blue ? '#86b6f7' : '#f793c4', x, ly, z);
    (blue ? LA : LB).m.box(w + 0.01, 0.28, d + 0.01, blue ? '#5fb0ff' : '#ff6fbf', x, ly, z);
  };
  for (let i = 0; i < 10; i++) panel(-1.35 + i * 0.3, FRONT + 0.05, false);
  for (const sx of [-1, 1]) for (let i = 0; i < 7; i++) panel(sx * (HALF + 0.06), FRONT - 0.25 - i * 0.3, true);
  // 지붕 위 가운데 간판: 분홍 테 · 크림 판 · '코인노래방' (위 끝 = SHOP_TOP) · 받침 다리
  const bz = 0.6, by = SHOP_TOP - 0.34, roofY = KTOP + 0.34;
  for (const sx of [-1, 1]) M.box(0.06, by - roofY, 0.06, '#9aa0b0', sx * 0.5, (by + roofY) / 2, bz - 0.06);
  M.box(1.58, 0.68, 0.08, '#ff9cc8', 0, by, bz);
  M.box(1.46, 0.56, 0.04, CREAM, 0, by, bz + 0.045);
  letters(add, '코인노래방', 1.38, 0.44, 0, by, bz + 0.07, { w: 170, h: 54, size: 38, fg: '#ff5fae', stroke: '#5b2a86', line: 7 });
  // 네온 장식: 왼쪽 마이크 · 오른쪽 음표 둘 (낮엔 파스텔 · 밤엔 빛 껍질) · 가는 받침대
  const neon = (draw, day, night) => { draw(M, day, 1); draw(L.m, night, 1.18); };
  const mx = -1.1, nx = 1.08;
  for (const x of [mx + 0.05, nx + 0.05]) M.box(0.03, by - 0.18 - roofY, 0.03, '#9aa0b0', x, (by - 0.18 + roofY) / 2, bz);
  neon((m, c, k) => m.sphere(0.085 * k, c, mx, by + 0.12, bz), '#f5c9e2', '#ff8fd6');
  neon((m, c, k) => m.geom(g.disc, c, mx + 0.04, by - 0.06, bz, 0, 0.03 * k, 0.26, 0.03 * k, 0, 0.35), '#dcc0f5', '#c58cff');
  neon((m, c, k) => m.geom(g.disc, c, mx, by + 0.04, bz, 0, 0.07 * k, 0.03, 0.07 * k), '#e9b8f0', '#ff7fd0');
  for (const [x, y] of [[nx - 0.1, by - 0.16], [nx + 0.1, by - 0.1]]) {
    neon((m, c, k) => m.sphere(0.055 * k, c, x, y, bz, 1.3, 0.9, 0.7), '#c3e6ff', '#5fd8ff');
    neon((m, c, k) => m.box(0.024 * k, 0.28, 0.02 * k, c, x + 0.06, y + 0.14, bz), '#c3e6ff', '#5fd8ff');
  }
  neon((m, c, k) => m.box(0.22, 0.05 * k, 0.02 * k, c, nx + 0.06, by + 0.15, bz, 0, 0, 0.29), '#c3e6ff', '#5fd8ff');
  // 간판 비추는 작은 조명 둘 (간판 양옆 앞 · 간판 쪽으로 기울어짐)
  for (const sx of [-1, 1]) {
    const x = sx * 0.86;
    M.box(0.03, 0.2, 0.03, '#5d6270', x, ly + 0.28, FRONT - 0.02);
    M.box(0.12, 0.09, 0.14, '#3e4350', x, ly + 0.42, FRONT - 0.04, sx * 0.5, 0.55);
    M.sphere(0.035, '#fff3c4', x - sx * 0.04, ly + 0.44, FRONT - 0.1);
    L.m.sphere(0.045, '#fff6d0', x - sx * 0.04, ly + 0.44, FRONT - 0.1);
  }
  // 정면: 양옆 진열창 칸 (아래 나무 판자 · 위 연보라 판자) · 입구 칸 (x ±0.74 · 연어색 기둥 ±0.8)
  for (const sx of [-1, 1]) {
    const [x0, x1] = sx < 0 ? [-HALF, -0.86] : [0.86, HALF];
    front(M, PLANK, x0, x1, 0, 0.6);
    for (const y of [0.15, 0.3, 0.45]) M.box(x1 - x0, 0.02, 0.01, PLANK_LN, (x0 + x1) / 2, y, FRONT + 0.005);
    front(M, SIDING, x0, x1, 1.3, KTOP);
    for (const y of [1.56, 1.68]) M.box(x1 - x0, 0.018, 0.01, '#b9bfdc', (x0 + x1) / 2, y, FRONT + 0.005); // 가로 판자 줄
    front(M, SIDING, sx < 0 ? x0 : x1 - 0.06, sx < 0 ? x0 + 0.06 : x1, 0.6, 1.3);
    front(M, SIDING, sx < 0 ? x1 - 0.06 : x0, sx < 0 ? x1 : x0 + 0.06, 0.6, 1.3);
    const wx = (x0 + x1) / 2;
    showWindow(ctx, L, wx, 0.95, 0.57, 0.7, TRIM, '#ffe9d6');
    // 창 안 작은 노래방 부스: 소파 · 화면 · 마이크 스탠드
    const z = RECESS + 0.12, sofa = sx < 0 ? '#e45b6b' : '#9b6fe0';
    M.box(0.36, 0.1, 0.13, sofa, wx - 0.05, 0.66, z); M.box(0.36, 0.16, 0.04, sofa, wx - 0.05, 0.73, z - 0.07);
    M.box(0.24, 0.16, 0.03, '#3b3f5c', wx - 0.05, 1.08, RECESS + 0.03); M.box(0.2, 0.12, 0.01, '#7fc8ff', wx - 0.05, 1.08, RECESS + 0.05, 0, 0, 0, true);
    M.cyl(0.008, 0.008, 0.36, '#9aa0a8', wx + 0.19, 0.78, z + 0.06, 4); M.sphere(0.028, '#c9ccd6', wx + 0.19, 0.98, z + 0.06);
    // 파랑/흰 줄무늬 차양
    stripeAwning(M, x0 + 0.03, x1 - 0.03, 4, 1.43, 0.32, BLUE, '#ffffff');
  }
  front(M, SIDING, -0.86, 0.86, 1.36, KTOP);
  for (const sx of [-1, 1]) {
    M.box(0.12, 1.4, 0.16, TRIM, sx * 0.8, 0.7, FRONT - 0.04);
    for (const dx of [-0.03, 0.03]) M.box(0.012, 1.36, 0.01, '#d97f72', sx * 0.8 + dx, 0.7, FRONT + 0.045);
  }
  // 입구: 안쪽 크림 벽 · 파란 테두리 유리 양문 · 문 위 유리 · 양옆 유리창 안 네모 조명
  const dz = FRONT - 0.12;
  M.box(1.48, 1.36, 0.02, '#ffe9cc', 0, 0.68, RECESS + 0.01, 0, 0, 0, true);
  for (const sx of [-1, 1]) {
    M.box(0.33, 1.13, 0.03, '#b6dbf6', sx * 0.19, 0.58, dz, 0, 0, 0, true);
    M.box(0.02, 0.14, 0.03, GOLD, sx * 0.06, 0.62, dz + 0.03);
    M.box(0.34, 0.24, 0.03, '#a9bde8', sx * 0.56, 0.12, dz, 0, 0, 0, true);
    M.box(0.14, 0.14, 0.14, '#ffe49a', sx * 0.56, 0.98, RECESS + 0.16);
    L.m.box(0.16, 0.16, 0.16, '#ffd27a', sx * 0.56, 0.98, RECESS + 0.16);
    L.m.box(0.32, 1.08, 0.01, '#ffdca0', sx * 0.56, 0.8, RECESS + 0.03, 0, 0, 0, true);
    glass(add, 0.34, 1.1, sx * 0.56, 0.8);
  }
  glass(add, 1.46, 0.2, 0, 1.25);
  for (const x of [-0.74, -0.38, -0.02, 0.02, 0.38, 0.74]) M.box(0.04, 1.36, 0.05, BLUE, x, 0.68, dz + 0.02);
  for (const [x0, x1, y] of [[-0.74, 0.74, 1.36], [-0.74, 0.74, 1.15], [-0.74, -0.38, 0.25], [0.38, 0.74, 0.25], [-0.74, 0.74, 0.02]]) M.box(x1 - x0 + 0.04, 0.04, 0.05, BLUE, (x0 + x1) / 2, y, dz + 0.02);
  // 입구 위 케이크 차양: 크림 층 · 분홍 크림 윗단(네모 타일) · 앞으로 흘러내리는 분홍 물결
  const az = FRONT + 0.17;
  M.box(1.72, 0.14, 0.45, CREAM, 0, 1.43, az);
  M.box(1.78, 0.22, 0.5, CAKE, 0, 1.61, az);
  for (let i = 0; i < 5; i++) M.box(0.32, 0.05, 0.46, '#f9c0cc', -0.68 + i * 0.34, 1.735, az);
  for (let i = 0; i < 12; i++) M.sphere(0.072, CAKE, -0.79 + i * 0.1436, 1.5 - (i % 2) * 0.03, az + 0.24, 1, 1.25 + (i % 3) * 0.35, 0.45);
  M.box(1.72, 0.025, 0.46, '#8fb6e8', 0, 1.355, az);
  // 입구 앞 밝은 베이지 타일 보도
  pavers(M, '#f6ead2', '#ecdcbc', 0.26, 0.185);
  col(-HALF, HALF, BACK, FRONT);
  // 밤: 간판 네온 · 진열창 · 문 옆 조명 + LED 패널 번갈아 + 빛 고임
  L.build(); LA.build(); LB.build();
  onNight(world, (k, t) => {
    show(L, k);
    const w = Math.sin(t * 2.4);
    show(LA, k * (0.55 + 0.45 * w)); show(LB, k * (0.55 - 0.45 * w));
  });
  glowAt(ctx, 0, by, FRONT + 0.3, 2.4, '#ff9ad5');
  glowAt(ctx, 0, 0.9, FRONT + 0.3, 1.8, '#ffd48a');
  for (const sx of [-1, 1]) glowAt(ctx, sx * 1.2, 0.95, FRONT + 0.2, 1.4, '#ffc98a');
  marker(0, SHOP_TOP + 0.45, 1.0);
  mini('karaoke', '코인노래방 리듬게임', 0, 1.6, 0, 2.3, 1.6);
  sign('코인노래방', '홍대 코인노래방 (마포구)', ['홍대 앞 골목엔 코인노래방이 가득해요.\n오늘은 리듬게임으로 불러 봐요!'], 2.0, 1.4);
}
