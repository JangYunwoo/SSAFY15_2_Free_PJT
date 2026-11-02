// 서울시청 앞마당 꽃밭 · 선로 옆 미니 정원 (cityHall.js 가 부지 기준 좌표로 부름 · 모두 Merger 한 덩어리)
//  sideGarden: 현관 양옆 둥근 흙 꽃밭 — 가운데 검은 가로등(world 가로등 'black') · 둘레 둥근 덤불 · 바깥 튤립 · 데이지 · 히아신스 (레퍼런스: 동물의 숲 광장 꽃밭)
//  railGarden: 부지 남쪽 ~ 2호선 선로 사이 보도블럭 위 직사각 잔디 정원 (선로와 나란히)
//   — 큰 나무 둘 · 덩굴 덮인 나무 파고라 · 그 밑 징검돌 · 둥근 덤불 · 흰 튤립 · 데이지 · 흰 울타리 조각 · 토끼 조각상 + 레이스 받침 · 석등
import * as THREE from 'three';
import { brickPaveTexture } from './textures.js';
import { toonMat } from './toon.js';
import { ROUND, BUD } from './gwanghwamunPlaza.js';

const PETAL = new THREE.OctahedronGeometry(1, 0).toNonIndexed();
const LEAF = '#4f9a3a', LEAF_DK = '#3f8530', BUSH = '#4c9440', BUSH_LT = '#62ad4f', BUSH_DK = '#3d7f35';
const DIRT = '#b48c5f', DIRT_DK = '#9c774f', SLAB = '#c9c4ba', SLAB_DK = '#aaa49a';
const WHITE = '#fbf8ef', CREAM = '#f3eedf', WOOD = '#7a5236', WOOD_DK = '#5e3e28';
const STONE = '#cfc6b6';

function rng(seed) { let s = (seed * 9301 + 49297) % 233280; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; }

// ---------- 꽃 한 송이 (y = 0 땅) ----------
function stem(M, x, z, h) { M.box(0.025, h, 0.025, LEAF_DK, x, h / 2, z); }
function leaves(M, x, z, n, len, r) {
  for (let i = 0; i < n; i++) { const a = i * 2.4 + r(); M.geom(PETAL, i % 2 ? LEAF : LEAF_DK, x + Math.cos(a) * len * 0.6, 0.06, z - Math.sin(a) * len * 0.6, a, len, 0.015, len * 0.35, 0, 0.25); }
}
// 튤립: 꽃잎 셋이 오므린 컵
function tulip(M, x, z, color, r, k = 1) {
  const h = (0.34 + r() * 0.1) * k;
  leaves(M, x, z, 2, 0.15 * k, r); stem(M, x, z, h);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + r(); M.geom(BUD, color, x + Math.cos(a) * 0.035 * k, h + 0.06 * k, z - Math.sin(a) * 0.035 * k, a, 0.045 * k, 0.08 * k, 0.04 * k, 0, -0.18); }
  M.geom(BUD, color, x, h + 0.05 * k, z, 0, 0.04 * k, 0.065 * k, 0.04 * k);
}
// 데이지 · 코스모스 모양: 납작한 꽃잎 여덟 장 + 가운데
function daisy(M, x, z, color, mid, r, k = 1) {
  const h = (0.3 + r() * 0.12) * k, a0 = r();
  leaves(M, x, z, 3, 0.12 * k, r); stem(M, x, z, h);
  for (let i = 0; i < 8; i++) { const a = a0 + (i / 8) * Math.PI * 2; M.geom(ROUND, color, x + Math.cos(a) * 0.075 * k, h, z - Math.sin(a) * 0.075 * k, a, 0.07 * k, 0.016, 0.03 * k, 0, 0.12); }
  M.sphere(0.035 * k, mid, x, h + 0.012, z, 1, 0.55, 1);
}
// 히아신스: 줄기 위 작은 꽃 송이를 쌓음
function hyacinth(M, x, z, color, r, k = 1) {
  const h = (0.26 + r() * 0.08) * k;
  leaves(M, x, z, 3, 0.12 * k, r); stem(M, x, z, h * 0.7);
  for (let q = 0; q < 6; q++) { const y = h * 0.65 + q * 0.045 * k, rr = (0.055 - q * 0.006) * k; for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + q * 0.6; M.geom(BUD, i % 2 ? color : WHITE, x + Math.cos(a) * rr, y, z - Math.sin(a) * rr, a, 0.03 * k, 0.03 * k, 0.03 * k); } }
}
// 둥근 덤불: 큰 공 + 위쪽 밝은 공 몇 개 (덩어리 진 잎)
function bush(M, x, z, rad, r) {
  M.sphere(rad, BUSH, x, rad * 0.78, z, 1, 0.86, 1);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + r(); M.sphere(rad * 0.55, i % 2 ? BUSH_LT : BUSH, x + Math.cos(a) * rad * 0.48, rad * 1.05, z - Math.sin(a) * rad * 0.48, 1, 0.8, 1); }
  M.sphere(rad * 0.5, BUSH_LT, x, rad * 1.35, z, 1, 0.75, 1);
  M.sphere(rad * 0.7, BUSH_DK, x, rad * 0.3, z, 1.15, 0.5, 1.15);
}

// ---------- 현관 양옆 둥근 꽃밭 (가운데 가로등 자리는 cityHall.js 가 world.gardenLamps 로) ----------
//  rad: 흙 반지름 (정원) · seed: 꽃 배치
export const SIDE_GARDEN = Object.freeze({ bushR: 0.36, bushAt: 0.52 });
export function sideGarden(M, cx, cz, seed, rad = 1.6) {
  const G = { ...SIDE_GARDEN, rx: rad, rz: rad }, r = rng(seed);
  // 흙 바닥: 납작한 타원 · 가장자리는 조금 짙게 · 흙 위 작은 돌 몇 개
  M.cyl(1, 1, 0.05, DIRT_DK, cx, 0.035, cz, 28, G.rx + 0.08, G.rz + 0.08);
  M.cyl(1, 1, 0.05, DIRT, cx, 0.045, cz, 28, G.rx, G.rz);
  for (const a of [0.5, 2.3, 3.9, 5.3]) M.cyl(1, 1, 0.03, SLAB, cx + Math.cos(a + seed) * G.rx * 0.93, 0.065, cz + Math.sin(a + seed) * G.rz * 0.93, 7, 0.1, 0.075);
  // 가로등 둘레 덤불 다섯 (가로등 기둥은 비움)
  for (let i = 0; i < 5; i++) { const a = 0.3 + (i / 5) * Math.PI * 2; bush(M, cx + Math.cos(a) * G.bushAt, cz + Math.sin(a) * G.bushAt, G.bushR * (i % 2 ? 0.92 : 1), r); }
  // 바깥 띠: 종류마다 덩어리 (주황 튤립 · 빨강 · 노랑 · 흰 데이지 · 흰 히아신스)
  const kinds = [
    (x, z) => tulip(M, x, z, '#f28a2e', r, 1.2), (x, z) => daisy(M, x, z, '#e3392f', '#f2c12e', r, 1.25), (x, z) => daisy(M, x, z, '#f7cf3b', '#e9a321', r, 1.25),
    (x, z) => daisy(M, x, z, WHITE, '#f2c12e', r, 1.25), (x, z) => hyacinth(M, x, z, '#f1ecdf', r, 1.2), (x, z) => tulip(M, x, z, '#ef6b2a', r, 1.2),
  ];
  for (const [ring, n] of [[0.6, 18], [0.74, 24], [0.88, 30]]) for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + ring * 3 + r() * 0.1, k = Math.floor(((a + seed) / (Math.PI * 2)) * 7);
    kinds[((k % kinds.length) + kinds.length) % kinds.length](cx + Math.cos(a) * G.rx * ring, cz + Math.sin(a) * G.rz * ring);
  }
}

// ---------- 부지 남쪽 ~ 선로 사이 보도블럭 ----------
//  edgeZ(x): 부지 기준 x 에서 깔 수 있는 남쪽 끝 z (선로 바닥 앞) · 위쪽(z0)은 부지 남쪽 끝
//  벽돌 무늬는 앞마당(brickFloor)과 같은 칸에 맞춤 (u = x + hw · v = hd − z)
export function railSidePaving(add, hw, hd, edgeZ, STEP = 0.5) {
  const pos = [], uv = [], idx = [], cols = Math.ceil((hw * 2) / STEP), ROWS = 6;
  for (let i = 0; i <= cols; i++) {
    const x = Math.min(hw, -hw + i * STEP), z1 = edgeZ(x);
    for (let j = 0; j <= ROWS; j++) { const z = hd + (z1 - hd) * (j / ROWS); pos.push(x, 0.03, z); uv.push(x + hw, hd - z); }
  }
  const at = (i, j) => i * (ROWS + 1) + j;
  for (let i = 0; i < cols; i++) for (let j = 0; j < ROWS; j++) idx.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const tex = brickPaveTexture(); tex.repeat.set(1, 1);
  const m = new THREE.Mesh(g, toonMat({ map: tex })); m.receiveShadow = true; add(m);
}
// 선로 쪽 끝 돌 턱 (짧은 토막을 이어 비스듬한 끝을 따라감)
export function railSideCurb(M, hw, edgeZ, STEP = 0.5) {
  for (let x = -hw; x < hw - 1e-6; x += STEP) {
    const x1 = Math.min(hw, x + STEP), z0 = edgeZ(x) - 0.06, z1 = edgeZ(x1) - 0.06, len = Math.hypot(x1 - x, z1 - z0);
    M.box(len + 0.02, 0.12, 0.12, STONE, (x + x1) / 2, 0.06, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x));
  }
}

// ---------- 선로 옆 미니 정원 ----------
//  (cx, cz) 가운데 · th: 긴 쪽(u)이 +x 에서 +z 로 돈 각 (선로와 나란히) · v+ 는 선로 쪽
//  반환: 충돌체 자리 [{ x, z, r }] (나무는 tree 가 따로)
export const RAIL_GARDEN = Object.freeze({ L: 7.6, D: 2.7 });
export function railGarden(M, tree, cx, cz, th) {
  const { L, D } = RAIL_GARDEN, c = Math.cos(th), s = Math.sin(th), ry = -th, r = rng(7);
  const P = (u, v) => [cx + u * c - v * s, cz + u * s + v * c];
  const box = (w, h, d, color, u, y, v, rot = 0) => { const [x, z] = P(u, v); M.box(w, h, d, color, x, y, z, ry + rot); };
  const sph = (rad, color, u, y, v, sx = 1, sy = 1, sz = 1) => { const [x, z] = P(u, v); M.sphere(rad, color, x, y, z, sx, sy, sz); };
  const cols = [];
  // 잔디 바닥 + 돌 테두리
  box(L, 0.08, D, '#7fbf55', 0, 0.04, 0);
  for (const sv of [-1, 1]) box(L + 0.14, 0.12, 0.14, STONE, 0, 0.06, sv * (D / 2 + 0.07));
  for (const su of [-1, 1]) box(0.14, 0.12, D, STONE, su * (L / 2 + 0.07), 0.06, 0);
  // 큰 나무 둘 (섬 나무 · 잎이 선로 위로 넘어가 열차에 닿지 않게 앞마당 쪽으로)
  const TREES = [[-2.55, -0.4], [2.65, -0.45]];
  for (const [u, v] of TREES) { const [x, z] = P(u, v); tree(x, z, 'round', 0.8); }
  // 덩굴 덮인 나무 파고라 (가운데) — 기둥 넷 · 위 들보 · 가로 살 · 덩굴 지붕 · 늘어진 줄기
  const PU = 0.62, PV = 0.56, PH = 1.85;
  for (const su of [-1, 1]) for (const sv of [-1, 1]) {
    box(0.15, PH, 0.15, WOOD, su * PU, PH / 2, sv * PV);
    box(0.21, 0.08, 0.21, WOOD_DK, su * PU, 0.04, sv * PV);
    const [x, z] = P(su * PU, sv * PV); cols.push({ x, z, r: 0.12 });
  }
  for (const sv of [-1, 1]) box(PU * 2 + 0.5, 0.1, 0.1, WOOD_DK, 0, PH + 0.03, sv * PV);
  for (let u = -PU - 0.15; u <= PU + 0.16; u += 0.3) box(0.07, 0.07, PV * 2 + 0.4, WOOD, u, PH + 0.11, 0);
  for (let iu = 0; iu < 6; iu++) for (let iv = 0; iv < 5; iv++) { // 덩굴 지붕: 격자로 빈틈없이 + 흔들림
    const u = -PU - 0.3 + iu * ((PU * 2 + 0.6) / 5) + (r() - 0.5) * 0.12, v = -PV - 0.25 + iv * ((PV * 2 + 0.5) / 4) + (r() - 0.5) * 0.12;
    sph(0.24 + r() * 0.08, [BUSH, BUSH_LT, BUSH_DK, LEAF][(iu + iv * 2) % 4], u, PH + 0.2 + r() * 0.1, v, 1.2, 0.75, 1.2);
  }
  for (let i = 0; i < 10; i++) sph(0.2 + r() * 0.06, i % 2 ? BUSH_LT : LEAF, (r() - 0.5) * PU * 2, PH + 0.38 + r() * 0.08, (r() - 0.5) * PV * 2, 1.2, 0.7, 1.2); // 위로 볼록
  for (let i = 0; i < 22; i++) { // 기둥 · 들보에서 늘어진 덩굴
    const su = i % 2 ? 1 : -1, v = (r() - 0.5) * PV * 2.3, len = 0.3 + r() * 0.7;
    box(0.06, len, 0.06, i % 3 ? LEAF_DK : LEAF, su * (PU + 0.02 + r() * 0.05), PH - len / 2 + 0.05, v);
  }
  for (const su of [-1, 1]) for (const sv of [-1, 1]) for (let y = 0.35; y < PH; y += 0.42) sph(0.09, y % 0.84 < 0.42 ? LEAF : BUSH_LT, su * PU + su * 0.05, y, sv * PV, 1, 1.3, 1); // 기둥을 감은 잎
  // 파고라 밑 징검돌 (앞 → 뒤 · 돌판과 나무 토막을 번갈아)
  [-1.15, -0.72, -0.28, 0.16, 0.6, 1.02].forEach((v, i) => {
    const u = (i % 2 ? 0.08 : -0.06) + (r() - 0.5) * 0.06;
    if (i % 2) { const [x, z] = P(u, v); M.cyl(0.18, 0.18, 0.05, '#a97c55', x, 0.09, z, 12); }
    else box(0.46, 0.05, 0.26, i === 2 ? SLAB_DK : SLAB, u, 0.09, v, (r() - 0.5) * 0.3);
  });
  // 둥근 덤불
  for (const [u, v, rad] of [[-3.45, -0.72, 0.36], [-3.4, 0.82, 0.34], [-1.55, -0.85, 0.34], [-1.4, 0.8, 0.38], [1.45, -0.82, 0.36], [1.55, 0.8, 0.34], [3.4, -0.72, 0.36], [3.5, 0.82, 0.32], [-2.3, 0.85, 0.3], [2.4, 0.85, 0.3]]) {
    const [x, z] = P(u, v); bush(M, x, z, rad, r); cols.push({ x, z, r: rad * 0.8 });
  }
  // 흰 튤립 · 흰 데이지 (잔디 위 여기저기 · 덤불 · 나무 · 길 사이)
  const free = (u, v) => Math.abs(u) > PU + 0.3 && TREES.every(([tu, tv]) => Math.hypot(u - tu, v - tv) > 0.5);
  for (let n = 0, t = 0; n < 34 && t < 400; t++) {
    const u = (r() - 0.5) * (L - 0.4), v = (r() - 0.5) * (D - 0.35);
    if (!free(u, v)) continue;
    const [x, z] = P(u, v);
    if (n % 3 === 0) daisy(M, x, z, WHITE, '#f2c12e', r, 1.25); else tulip(M, x, z, n % 2 ? WHITE : CREAM, r, 1.05);
    n++;
  }
  // 흰 울타리 조각 (뾰족한 말뚝 셋 + 가로대 둘)
  const picket = (u0, v, rot) => {
    for (let i = 0; i < 3; i++) {
      const u = u0 + i * 0.2; box(0.09, 0.42, 0.05, WHITE, u, 0.29, v, rot);
      const [x, z] = P(u, v); M.geom(new THREE.ConeGeometry(0.065, 0.1, 4).rotateY(Math.PI / 4), WHITE, x, 0.55, z, ry + rot, 1, 1, 0.55);
    }
    for (const y of [0.22, 0.4]) box(0.56, 0.05, 0.04, CREAM, u0 + 0.2, y, v + 0.03, rot);
  };
  picket(-1.05, -1.08, 0); picket(2.05, 0.95, 0);
  // 토끼 조각상 + 흰 레이스 받침 (앞쪽 · 파고라 오른쪽)
  { const u = 0.95, v = -0.88, [x, z] = P(u, v);
    M.cyl(0.26, 0.26, 0.02, WHITE, x, 0.09, z, 20);
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; M.sphere(0.04, WHITE, x + Math.cos(a) * 0.27, 0.095, z + Math.sin(a) * 0.27, 1, 0.3, 1); }
    const BR = '#5c4030', BR_LT = '#6f4f3b';
    M.sphere(0.13, BR, x, 0.2, z, 1, 1.05, 1.15);                      // 몸통
    M.sphere(0.085, BR_LT, x, 0.36, z + 0.03, 1, 1, 1);               // 머리
    for (const sx of [-1, 1]) M.box(0.035, 0.14, 0.025, BR, x + sx * 0.035, 0.48, z + 0.01, 0, 0, sx * 0.15); // 귀
    M.sphere(0.04, '#f6f0e6', x, 0.17, z - 0.14);                     // 꼬리
    cols.push({ x, z, r: 0.2 });
  }
  // 석등 (흰 돌 · 앞 왼쪽 모서리)
  { const u = -3.55, v = -1.05, [x, z] = P(u, v);
    box(0.3, 0.08, 0.3, '#e8e3d8', u, 0.13, v); box(0.11, 0.26, 0.11, '#efebe2', u, 0.3, v);
    box(0.24, 0.05, 0.24, '#e8e3d8', u, 0.45, v); box(0.2, 0.17, 0.2, '#f4f1ea', u, 0.56, v);
    box(0.08, 0.1, 0.205, '#d9cfa8', u, 0.56, v); box(0.205, 0.1, 0.08, '#d9cfa8', u, 0.56, v);
    M.geom(new THREE.ConeGeometry(0.22, 0.14, 4).rotateY(Math.PI / 4), '#e8e3d8', x, 0.71, z, ry);
    M.sphere(0.035, '#e8e3d8', x, 0.8, z);
    cols.push({ x, z, r: 0.18 });
  }
  return cols;
}
