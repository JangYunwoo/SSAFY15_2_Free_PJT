// ============================================================
//  농장섬 꾸미기 1단계 (2026-11-06): 동화풍 동물농장 마을 입구와 장터
//   선착장 → 광장 북쪽 나무 아치(어서 오세요) · 아치 옆 꽃 화분 · 흙길 서쪽 과일 가판대 둘 (상점을 봄)
//   광장: 돌 우물 · 나무 벤치 둘(앉기) · 호박 수레
//  비워 두는 곳 (tests/farmIslandDecor.test.js):
//   선착장 → 광장 → 빌딩 문 길 · 상점 문 → 광장 · 농부 보리 둘레 · 첫 튜토리얼 밭과 카메라 자리(FARM_SHOW_FIELD / CAMERA)
//  소품은 Merger 하나로 합쳐 한 번에 그림 (아치 간판 글씨만 따로)
// ============================================================
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { benchSpot } from './props.js';
import { bloom, flowerPot, leafTuft, rng } from './flowerKit.js';
import { FARM_ISLAND, FARM_PIER, FARM_PLAZA, FARM_SHOP, FARM_DIRT_END, dirtHalf } from './farmIsland.js';

const CX = FARM_ISLAND.x;
const PATH_HALF = 1.5; // 선착장 → 빌딩 길 반폭 (farmIsland.js PATHS)

// 나무 아치: 광장 북쪽 끝 · 기둥은 흙길 양옆 (입구 울타리 · 가로등 · 팻말은 2026-11-06 뺌)
export const FARM_ARCH = Object.freeze({ x: CX, z: FARM_PLAZA.z0 - 0.3, half: PATH_HALF + 0.35, h: 3.1 });
// 아치 간판 글씨 · 보는 쪽 (−1 = 선착장 쪽 앞면, +1 = 섬 안쪽 뒷면)
export const ARCH_SIGN_TEXTS = Object.freeze([['어서 오세요', -1], ['안녕히 가세요', 1]].map(Object.freeze));
// 입구 길가 가로등: 2026-11-06 뺌 (밤 입구는 가판대 랜턴이 밝힘) · 다른 모듈 · 테스트가 같은 이름으로 읽으므로 빈 목록으로 둠
export const FARM_DECOR_LAMPS = Object.freeze([]);

// 소품 자리 · 차지하는 반지름 r (충돌 · 비움 판정) · ry: 앞(+z)이 보는 쪽
//  과일 가판대 둘: 입구 흙길 서쪽에 나란히 · 길 건너 농장 상점(동쪽)을 봄 (가판대는 따로 그린 메시를 통째로 돌림)
//  수레 바퀴는 기울기(rx/rz)를 써서 ry 0 으로만 둠 (Euler 순서상 ry 와 같이 돌리면 틀어짐)
export const FARM_STALL_X = CX - PATH_HALF - 2.2;
export const FARM_DECOR_PROPS = Object.freeze([
  { kind: 'stall', x: FARM_STALL_X, z: FARM_SHOP.z - 1.4, ry: Math.PI / 2, r: 1.25, produce: ['#e8413a', '#ff9e3d', '#ffd166'] },
  { kind: 'stall', x: FARM_STALL_X, z: FARM_SHOP.z + 1.4, ry: Math.PI / 2, r: 1.25, produce: ['#9ad65a', '#e8413a', '#a35bd1'] },
  { kind: 'well', x: FARM_PLAZA.x0 + 1.8, z: FARM_PLAZA.z1 - 1.6, ry: 0, r: 0.8 },
  { kind: 'bench', x: CX - 3.0, z: FARM_PLAZA.z1 - 1.4, ry: Math.PI, r: 0.9 },
  { kind: 'bench', x: CX + 3.0, z: FARM_PLAZA.z1 - 1.4, ry: Math.PI, r: 0.9 },
  { kind: 'cart', x: CX + 4.8, z: (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2 + 0.2, ry: 0, r: 0.85 },
  { kind: 'pot', x: CX - FARM_ARCH.half - 0.7, z: FARM_ARCH.z + 0.2, ry: 0, r: 0.3 },
  { kind: 'pot', x: CX + FARM_ARCH.half + 0.7, z: FARM_ARCH.z + 0.2, ry: 0, r: 0.3 },
].map(Object.freeze));

// 아치 기둥 · 소품 충돌 (테스트에서 길이 막히지 않았는지 같은 목록으로 봄)
export function farmDecorColliders() {
  const out = [];
  for (const s of [-1, 1]) out.push({ type: 'c', x: FARM_ARCH.x + s * FARM_ARCH.half, z: FARM_ARCH.z, r: 0.2, decor: true });
  for (const p of FARM_DECOR_PROPS) out.push({ type: 'c', x: p.x, z: p.z, r: p.r * 0.8, decor: true });
  return out;
}

const WHITE = '#fbf8f1', WHITE_DK = '#e6dfd0';
const WOOD = '#c08a56', WOOD_DK = '#9a6a3c', LOG = '#a8743f';
const RED = '#e2574c', CREAM = '#fff4dc', LEAF = '#5fa845', STONE = '#b9b4aa', STONE_DK = '#9b968c';
const POT = '#d0784a', WATER = '#5aa6d6', VINE = '#3f7f2c', IRON = '#3b3330', RUT = '#b98552';
const WISTERIA = [['#a98be8', '#d9c8ff'], ['#f08cb8', '#ffd6e6'], ['#c9b8f5', '#f4f0ff']];
const LEAVES = ['#4f9a3a', '#63b046', '#3f8530'];
const ROSES = [['#ff7fa8', '#e8457a'], ['#ffb38a', '#ff8a5c'], ['#fff2ee', '#ffd6dc'], ['#ff6b7a', '#d93a52']]; // [바깥, 안쪽]

// 로컬 (lx 옆 · lz 앞) → 세계 좌표 (ry 를 보는 소품)
const frame = (x, z, ry) => { const c = Math.cos(ry), s = Math.sin(ry); return (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c]; };

let wheelGeo;
export function buildFarmIslandDecor(world) {
  const M = new Merger();
  dirtRoad(M);
  arch(world, M);
  for (const p of FARM_DECOR_PROPS) ({ stall, well, bench, cart, pot })[p.kind](world, M, p);
  for (const c of farmDecorColliders()) world.addCollider(c);
  // 흩뿌린 나무가 흙길 · 아치 · 가판대에 겹치지 않게 (광장은 원래 나무가 안 남)
  const vc = (world.viewClear ||= []);
  for (let z = FARM_PIER.shore + 2; z <= FARM_ARCH.z + 0.01; z += 1.5) vc.push({ x: CX, z, r: PATH_HALF + 1.6 }, { x: FARM_STALL_X, z, r: 1.6 });
  const mesh = M.build(vcMat()); mesh.name = 'farm-island-decor'; mesh.castShadow = true; mesh.receiveShadow = true;
  world.scene.add(mesh);
  return mesh;
}

// 입구 흙길 꾸밈: 수레바퀴 자국 두 줄 · 자갈 · 길가 풀포기 (흙 그림은 땅 · farmIsland.farmGroundKind)
function dirtRoad(M) {
  const z0 = FARM_PIER.shore + 1, z1 = FARM_DIRT_END - 0.4, r = rng(19);
  for (let z = z0; z < z1; z += 0.5) {
    const wob = 0.12 * Math.sin(z * 0.9);
    for (const s of [-0.55, 0.55]) M.box(0.16, 0.012, 0.52, RUT, CX + s + wob, 0.012, z + 0.25);
  }
  for (let i = 0; i < 46; i++) { // 자갈
    const z = z0 + r() * (z1 - z0), h = dirtHalf(z), x = CX + (r() * 2 - 1) * (h - 0.2);
    M.sphere(0.04 + r() * 0.05, r() < 0.5 ? '#b8ab98' : '#d6ccbc', x, 0.015, z, 1.3, 0.45, 1);
  }
  for (let z = z0 + 0.3; z < z1; z += 0.7) for (const s of [-1, 1]) { // 흙길 가장자리 풀포기
    if (r() < 0.25) continue;
    const x = CX + s * (dirtHalf(z) + 0.05 + r() * 0.2);
    leafTuft(M, x, 0.01, z, 1.3, r, 5);
    if (r() < 0.25) M.sphere(0.04, ['#ffd166', '#ffffff', '#ff8fb1'][(r() * 3) | 0], x, 0.12, z);
  }
}

// 흰 나무 울타리 한 줄 (x 또는 z 방향 직선) · 닭장 · 양 목장 둘레도 같은 모양 (farmIslandCountryside.js)
export function picketLine(M, x0, z0, x1, z1) {
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0), len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 0.45));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n;
    if (alongX) {
      M.box(0.16, 0.62, 0.07, WHITE, x, 0.31, z);
      M.box(0.11, 0.11, 0.07, WHITE, x, 0.63, z, 0, 0, Math.PI / 4); // 뾰족한 끝
    } else {
      M.box(0.07, 0.62, 0.16, WHITE, x, 0.31, z);
      M.box(0.07, 0.11, 0.11, WHITE, x, 0.63, z, 0, Math.PI / 4);
    }
  }
  for (const y of [0.22, 0.48]) M.box(alongX ? len : 0.05, 0.07, alongX ? 0.05 : len, WHITE_DK, (x0 + x1) / 2, y, (z0 + z1) / 2);
}

// 나무 아치: 통나무 기둥 둘 · 위 가로대 · 꽃 덩굴 · '어서 오세요' 간판
function arch(world, M) {
  const { x, z, half, h } = FARM_ARCH, r = rng(31);
  for (const s of [-1, 1]) {
    const px = x + s * half;
    M.cyl(0.15, 0.17, h, LOG, px, h / 2, z, 10);
    M.cyl(0.2, 0.22, 0.12, WOOD_DK, px, h + 0.06, z, 10);
    for (const y of [0.9, 1.9]) M.cyl(0.165, 0.165, 0.05, WOOD_DK, px, y, z, 10); // 통나무 마디
    // 기둥을 나선으로 감고 올라가는 덩굴장미: 줄기 + 둥근 잎 덩이(몽글몽글) + 장미 송이 · 꽃봉오리 + 꽃 키트 잎 · 꽃
    for (let i = 0; i < 22; i++) {
      const a = i * 0.72 + (s > 0 ? 1.6 : 0), y = 0.18 + i * 0.13, c = Math.cos(a), n = Math.sin(a);
      const vx = px + c * 0.19, vz = z + n * 0.19;
      M.sphere(0.028, VINE, vx, y, vz);
      for (let k = 0; k < 2; k++) { const b = a + (k ? 0.5 : -0.4), rr = 0.23 + k * 0.03; M.sphere(0.07 + k * 0.015, LEAVES[(i + k) % 3], px + Math.cos(b) * rr, y + k * 0.05, z + Math.sin(b) * rr, 1.1, 0.8, 1.1); }
      if (i % 3 === 0) leafTuft(M, vx, y - 0.02, vz, 1.0, r, 4);
      if (i % 2 === 0) rose(M, px + c * 0.29, y + 0.04, z + n * 0.29, ROSES[(i / 2) % ROSES.length], 0.9 + (i % 4) * 0.1);
      else if (i % 4 === 1) M.sphere(0.035, ROSES[i % ROSES.length][0], px + c * 0.27, y + 0.06, z + n * 0.27, 0.8, 1.2, 0.8); // 꽃봉오리
    }
    for (const k of [0, 1, 2]) bloom(M, ['cosmos', 'anemone', 'tulip'][k], px + (k - 1) * 0.22, z + 0.32 * (k === 1 ? -1 : 1), 0.95, r); // 기둥 밑동 꽃
    // 기둥 안쪽 랜턴 (쇠 받침 + 유리 등 + 지붕) · 밤에 불빛
    const lx = px - s * 0.42, ly = 2.15;
    M.box(0.3, 0.04, 0.04, IRON, px - s * 0.22, ly + 0.32, z);
    M.box(0.02, 0.1, 0.02, IRON, lx, ly + 0.25, z);
    M.box(0.17, 0.24, 0.17, '#ffe7a8', lx, ly, z);
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.box(0.025, 0.26, 0.025, IRON, lx + dx * 0.085, ly, z + dz * 0.085);
    M.box(0.22, 0.04, 0.22, IRON, lx, ly + 0.14, z); M.box(0.12, 0.06, 0.12, IRON, lx, ly + 0.19, z); M.box(0.19, 0.03, 0.19, IRON, lx, ly - 0.13, z);
    (world.glowSpots ||= []).push([lx, ly, z, 1.6, '#ffb867', [lx, z]]);
  }
  M.box(half * 2 + 0.7, 0.24, 0.3, WOOD, x, h - 0.15, z);
  M.box(half * 2 + 0.4, 0.14, 0.24, WOOD_DK, x, h - 0.45, z);
  // 가로대 위 꽃 덩굴: 둥근 잎 덩이 + 장미 송이 (앞뒤) + 앞뒤로 늘어진 담쟁이
  const span = half * 2 + 0.7;
  for (let i = 0; i <= 24; i++) {
    const lx = -span / 2 + (span * i) / 24, side = i % 2 ? 1 : -1;
    M.sphere(0.1, LEAVES[i % 3], x + lx, h + 0.02, z + side * 0.06, 1.2, 0.75, 1.1);
    if (i % 3 === 0) leafTuft(M, x + lx, h + 0.03, z, 1.1, r, 4);
    if (i % 2 === 0) rose(M, x + lx, h + 0.1, z + side * 0.13, ROSES[(i / 2) % ROSES.length], 1.05);
  }
  for (let i = 0; i <= 26; i++) for (const side of [-1, 1]) { // 가로대 위 모서리를 따라 이어진 잎 띠 (앞뒤)
    const lx = -span / 2 + (span * i) / 26; M.sphere(0.065, LEAVES[(i + (side > 0 ? 1 : 0)) % 3], x + lx, h - 0.05, z + side * 0.15, 1.3, 0.8, 0.7);
  }
  for (let i = 0; i < 9; i++) { // 담쟁이: 양 끝(기둥 쪽)에서만 앞뒤로 잎 사슬이 늘어짐
    const lx = -span / 2 + 0.2 + ((span - 0.4) * i) / 8, n = Math.abs(lx) < 1.5 ? 0 : 3 + (i % 2);
    for (const side of [-1, 1]) for (let j = 0; j < n; j++) M.sphere(0.055 - j * 0.006, LEAVES[(i + j) % 3], x + lx + (j % 2 ? 0.03 : -0.03), h - 0.1 - j * 0.08, z + side * 0.17, 1.2, 1, 0.7);
  }
  // 가로대 밑으로 늘어진 등나무꽃 송이 (작은 꽃이 고깔 모양으로 모임 · 위 진하고 아래 연함) · 가운데 간판 자리는 비움
  for (let i = 0; i < 10; i++) {
    const lx = -half + 0.15 + ((half * 2 - 0.3) * i) / 9;
    if (Math.abs(lx) < 1.25) continue;
    const [top, tip] = WISTERIA[i % WISTERIA.length], rows = 6 + (i % 2);
    for (const side of [-1, 1]) {
      const cz = z + side * 0.13;
      for (let j = 0; j < rows; j++) {
        const t = j / rows, ring = 0.055 * (1 - t) + 0.012, y = h - 0.4 - j * 0.065, col = j < rows / 2 ? top : tip;
        for (let k = 0; k < 3; k++) { const a = k * 2.09 + j * 0.9; M.sphere(0.026, col, x + lx + Math.cos(a) * ring, y, cz + Math.sin(a) * ring); }
      }
      M.sphere(0.02, tip, x + lx, h - 0.4 - rows * 0.065, cz);
      M.box(0.012, 0.1, 0.012, VINE, x + lx, h - 0.33, cz);
    }
  }
  // 간판 두 장을 등을 맞대 붙임: 선착장(−z)에서 들어올 땐 '어서 오세요' · 섬 안(+z)에서 나갈 땐 '안녕히 가세요'
  for (const [text, side] of ARCH_SIGN_TEXTS) {
    const sign = new THREE.Mesh(rbox(2.2, 0.55, 0.04), toonMat({ map: signTexture(text, { w: 132, h: 33, size: text.length > 5 ? 15 : 17, bg: CREAM, fg: '#8a3f2a' }) }));
    sign.position.set(x, h - 0.92, z + side * 0.021); sign.rotation.y = side < 0 ? Math.PI : 0; sign.castShadow = true;
    world.scene.add(sign);
  }
  for (const s of [-1, 1]) M.box(0.04, 0.3, 0.04, WOOD_DK, x + s * 0.8, h - 0.62, z);  // 간판 거는 줄
  for (const s of [-1, 1]) { rose(M, x + s * 1.02, h - 0.68, z - 0.08, ROSES[s > 0 ? 0 : 2], 1.1); M.sphere(0.06, LEAVES[0], x + s * 1.12, h - 0.74, z - 0.06, 1.2, 0.7, 0.8); } // 간판 모서리 장미
}

// 장미 한 송이: 바깥 꽃잎 다섯 장(살짝 벌어짐) + 안쪽 말린 꽃잎 + 가운데 · 밑 꽃받침 · k 크기
function rose(M, x, y, z, [outer, inner], k = 1) {
  for (let i = 0; i < 5; i++) { const a = i * 1.257; M.sphere(0.045 * k, outer, x + Math.cos(a) * 0.04 * k, y, z + Math.sin(a) * 0.04 * k, 1, 0.65, 1); }
  M.sphere(0.042 * k, inner, x, y + 0.018 * k, z, 1, 0.9, 1);
  M.sphere(0.022 * k, outer, x + 0.008 * k, y + 0.045 * k, z);
  M.sphere(0.03 * k, VINE, x, y - 0.03 * k, z, 1, 0.5, 1);
}

// 장터 가판대: 나무 진열대 + 작물 상자 셋 + 기둥 넷 + 빨강·크림 줄무늬 차양 + 차양 밑 랜턴 (밤 입구 불빛)
//  가판대 자기 좌표(앞 = +z)로 따로 만들어 메시째 ry 만큼 돌림 (차양 기울기가 회전과 섞여 틀어지지 않게)
const STALL = { W: 2.1, D: 0.9, lantern: [2.1 / 2 - 0.08, 0.9 / 2 + 0.55, 1.68] }; // 랜턴: 앞 모서리 차양 밑 (로컬 x · z · 높이)
export function stallLantern({ x, z, ry }) {
  const [lx, lz, y] = STALL.lantern, [wx, wz] = frame(x, z, ry)(lx, lz);
  return [wx, y, wz];
}
function stall(world, M0, p) {
  const { x, z, ry, produce } = p, { W, D } = STALL, M = new Merger();
  M.box(W, 0.8, D, WOOD, 0, 0.4, 0);
  M.box(W + 0.1, 0.06, D + 0.1, WOOD_DK, 0, 0.83, 0.02);
  produce.forEach((c, i) => {
    const lx = (i - 1) * 0.68;
    M.box(0.58, 0.18, 0.52, '#d9a066', lx, 0.95, 0.05);
    for (const [dx, dz] of [[-0.13, -0.1], [0.13, -0.1], [-0.13, 0.12], [0.13, 0.12], [0, 0.01]]) M.sphere(0.1, c, lx + dx, dx || dz ? 1.08 : 1.15, 0.05 + dz);
  });
  for (const [lx, lz] of [[-W / 2 + 0.05, D / 2 + 0.25], [W / 2 - 0.05, D / 2 + 0.25], [-W / 2 + 0.05, -D / 2], [W / 2 - 0.05, -D / 2]]) M.box(0.08, 2.0, 0.08, WOOD_DK, lx, 1.0, lz);
  const N = 6, sw = (W + 0.3) / N; // 차양: 앞으로 기울어진 줄무늬 판 + 앞 가장자리 물결
  for (let i = 0; i < N; i++) {
    const lx = -W / 2 - 0.15 + sw * (i + 0.5), col = i % 2 ? CREAM : RED;
    M.box(sw, 0.06, D + 0.75, col, lx, 2.02, 0.12, 0, 0.28);
    M.sphere(sw / 2, col, lx, 1.86, D / 2 + 0.5, 1, 0.55, 0.4);
  }
  M.cyl(0.2, 0.16, 0.22, '#c98a5b', -W / 2 + 0.2, 0.11, D / 2 + 0.45, 10); M.sphere(0.15, produce[0], -W / 2 + 0.2, 0.26, D / 2 + 0.45, 1, 0.6, 1); // 앞 땅 위 작물 바구니
  const [lx, lz, ly] = STALL.lantern; // 차양 밑 랜턴 (쇠 고리 + 유리 등 + 지붕)
  M.box(0.02, 0.2, 0.02, IRON, lx, ly + 0.2, lz);
  M.box(0.15, 0.2, 0.15, '#ffe7a8', lx, ly, lz);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.box(0.022, 0.22, 0.022, IRON, lx + dx * 0.075, ly, lz + dz * 0.075);
  M.box(0.19, 0.035, 0.19, IRON, lx, ly + 0.12, lz); M.box(0.17, 0.03, 0.17, IRON, lx, ly - 0.11, lz);
  const mesh = M.build(vcMat()); mesh.position.set(x, 0, z); mesh.rotation.y = ry; mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'farm-stall';
  world.scene.add(mesh);
  const [gx, gy, gz] = stallLantern(p);
  (world.glowSpots ||= []).push([gx, gy, gz, 1.6, '#ffb867', [gx, gz]]);
  world.signSpots?.push({ x, z, r: 1.4 }); // 길가 가로등 · 표지판이 가판대에 붙지 않게
}

// 돌 우물: 둥근 돌 둘레 + 물 + 나무 기둥 둘 + 빨간 박공 지붕 + 두레박
function well(world, M, { x, z }) {
  M.cyl(0.62, 0.68, 0.62, STONE, x, 0.31, z, 14);
  M.cyl(0.66, 0.66, 0.08, STONE_DK, x, 0.66, z, 14);
  M.cyl(0.5, 0.5, 0.04, WATER, x, 0.5, z, 14);
  for (const s of [-1, 1]) M.box(0.1, 1.5, 0.1, WOOD_DK, x + s * 0.58, 1.1, z);
  M.box(1.3, 0.07, 0.07, WOOD_DK, x, 1.55, z); // 도르래 축
  for (const s of [-1, 1]) M.box(1.55, 0.06, 0.62, RED, x, 1.98, z + s * 0.27, 0, s * 0.6);
  M.box(1.6, 0.06, 0.06, '#b9443a', x, 2.16, z);
  M.cyl(0.012, 0.012, 0.5, '#8a7058', x, 1.3, z, 4);
  M.cyl(0.11, 0.09, 0.16, WOOD, x, 1.0, z, 8); // 두레박
}

// 나무 벤치 (동화풍 크림 판 + 나무 다리) · 앉기 (props.benchSpot)
function bench(world, M, { x, z, ry }) {
  const at = frame(x, z, ry), W = 1.7, H = 0.38;
  for (const lz of [-0.11, 0, 0.11]) { const [px, pz] = at(0, lz); M.box(W, 0.05, 0.1, WOOD, px, H, pz, ry); }
  for (const y of [H + 0.2, H + 0.36]) { const [px, pz] = at(0, -0.2); M.box(W, 0.1, 0.045, WOOD, px, y, pz, ry); }
  for (const lx of [-W / 2 + 0.1, W / 2 - 0.1]) {
    const [fx, fz] = at(lx, 0.1); M.box(0.08, H, 0.08, WOOD_DK, fx, H / 2, fz, ry);
    const [bx, bz] = at(lx, -0.2); M.box(0.08, H + 0.42, 0.08, WOOD_DK, bx, (H + 0.42) / 2, bz, ry);
  }
  world.interactables?.push(benchSpot(x, z, ry, H, [-0.42, 0.42]));
}

// 호박 수레: 나무 짐칸 + 바퀴 둘 + 손잡이 + 호박 · 사과
function cart(world, M, { x, z, ry }) {
  const at = frame(x, z, ry);
  wheelGeo ||= new THREE.CylinderGeometry(0.3, 0.3, 0.08, 16).toNonIndexed();
  const [cx, cz] = at(0, 0); M.box(1.2, 0.36, 0.78, WOOD, cx, 0.6, cz, ry);
  M.box(1.24, 0.06, 0.82, WOOD_DK, cx, 0.8, cz, ry);
  for (const s of [-1, 1]) {
    const [wx, wz] = at(0, s * 0.45); M.geom(wheelGeo, WOOD_DK, wx, 0.3, wz, ry, 1, 1, 1, Math.PI / 2);
    const [hx, hz] = at(0.85, s * 0.28); M.box(0.7, 0.06, 0.06, WOOD_DK, hx, 0.55, hz, ry, 0, -0.35);
  }
  for (const [lx, lz, r, c] of [[-0.3, -0.15, 0.24, '#f08a24'], [0.25, 0.12, 0.22, '#f39a35'], [-0.25, 0.2, 0.16, '#e8413a'], [0.3, -0.18, 0.14, '#e8413a']]) {
    const [px, pz] = at(lx, lz); M.sphere(r, c, px, 0.8 + r * 0.75, pz, 1.1, 0.8, 1.1);
  }
}

// 꽃 화분: 테라코타 + 잎 덩이 + 꽃
function pot(world, M, { x, z }) {
  M.cyl(0.26, 0.19, 0.38, POT, x, 0.19, z, 14);
  M.cyl(0.28, 0.28, 0.06, '#b9653c', x, 0.36, z, 14);   // 화분 테
  M.cyl(0.23, 0.23, 0.02, '#6b4a2e', x, 0.38, z, 14);   // 흙
  flowerPot(M, { x0: x - 0.18, x1: x + 0.18, z0: z - 0.16, z1: z + 0.16, y: 0.38, n: 5, k: 0.85, hk: 0.6, seed: Math.round(x * 7) });
  for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.4; M.sphere(0.05, LEAF, x + Math.cos(a) * 0.27, 0.3 - (i % 2) * 0.08, z + Math.sin(a) * 0.27, 1, 1.4, 1); } // 화분 밖으로 늘어진 잎
}
