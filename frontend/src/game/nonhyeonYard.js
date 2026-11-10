// ============================================================
//  🛋️ 논현 가구점 · 🎨 논현 홈데코 앞마당 (shops.js furniture · homedecor 끝에서 부름)
//   공통 정원: 건물 양옆 꽃 핀 동백 덤불 · 마당 앞 경계 풀숲(가운데 입구 비움) (seongsuYard.js)
//   가구점 (보도블록 광장 위): 문 앞에 내놓은 야외 가구 전시 — 왼쪽 러그 위 민트 2인 소파 · 오른쪽 파라솔 원목 테이블 세트
//                            건물 옆: 팔레트 위 포장 상자 더미 · 큰 화분 올리브 나무
//   홈데코: 건물 밑부터 네모난 보도블록 마당 · 양옆 푸른 보라 꽃 덤불 한 줄 · 앞 풀숲 · 문에서 입구로 돌 징검다리
//          페인트 색 견본판 · 벽지 롤 바구니 · 바닥 타일 견본 패치 · 그 앞 팬지 화분 넷 · 건물 뒤 왼쪽 벚꽃나무
//  좌표는 건물 가운데 기준 (정면 = +z 남쪽 · 건물 4.4 × 3.4 · 앞면 z 1.7 · 문 E 자리 z 2.6) · 소품은 ctx.M Merger · 잎 덩이는 인스턴싱
// ============================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { camelliaBush, borderShrubs, steppingStones, leafMesh, CAMELLIA_VIOLET } from './seongsuYard.js';
import { vcMat } from './city.js';
import { planterGeo } from './props.js';

const WOOD = '#c99468', WOOD_DK = '#a8743f', MINT = '#7fcb98', MINT_DK = '#6bb886', CREAM = '#fff6e2';

// 마당 배치 (건물 가운데 기준) — 문 앞 입구 길 |x| < gate 는 비움
export const NONHYEON_YARD = Object.freeze({
  furniture: Object.freeze({
    gate: 0.85,
    bushes: Object.freeze([{ x: -3.05, z: -0.9, k: 0.42, seed: 3 }, { x: 2.75, z: -0.95, k: 0.36, seed: 7 }]),
    shrubs: Object.freeze([]), shrubZ: 6.1, shrubK: 0.36, // 앞 경계 풀숲 없음 (보도블록 광장이 그대로 이어짐)
    stones: Object.freeze([]),
    sofa: Object.freeze({ x: -2.1, z: 4.2 }),        // 러그 위 2인 소파 (남쪽을 봄)
    table: Object.freeze({ x: 2.15, z: 4.35 }),      // 파라솔 원목 테이블 + 의자 둘
    pallet: Object.freeze({ x: -3.05, z: 0.55 }),    // 건물 서쪽 옆 팔레트 상자 더미
    olive: Object.freeze({ x: 2.75, z: 0.75 }),      // 건물 동쪽 옆 큰 화분 나무
    area: Object.freeze({ x0: -3.6, x1: 3.5, z0: -1.9, z1: 6.7 }),
  }),
  homedecor: (() => {
    //  네모난 보도블록 마당 (건물 뒤 끝 ~ 앞 풀숲) · 양옆 경계는 푸른 보라 꽃 덤불 한 줄 · 앞 경계는 낮은 풀숲 (가운데 입구 비움)
    //  세로 길이는 한 줄 꽃 덤불 다섯 개만큼 (덤불 간격 1.3) · 뒤 끝은 건물 바로 뒤 (뒤 차도에 닿지 않게)
    const BUSHES = 5, STEP = 1.3, first = -1.2;
    const pave = { x0: -3.45, x1: 3.45, z0: -1.9, z1: first + (BUSHES - 1) * STEP + 0.45 }, bushX = 3.95, bushes = [];
    for (const [sx, seed] of [[-1, 2], [1, 11]]) for (let i = 0; i < BUSHES; i++) bushes.push({ x: sx * bushX, z: first + i * STEP, k: 0.5, seed: seed + i });
    return Object.freeze({
      gate: 0.85,
      pave: Object.freeze(pave),
      bushes: Object.freeze(bushes), petals: 'violet',
      shrubs: Object.freeze([[pave.x0 - 0.1, -0.95], [0.95, pave.x1 + 0.1]]), shrubZ: pave.z1 + 0.25, shrubK: 0.36,
      // 문 앞에서 입구(앞 풀숲 틈)를 지나 잔디까지 회색 돌 징검다리
      stones: Object.freeze([[-0.08, 3.15, 0.27], [0.1, 3.8, 0.26], [-0.1, 4.45, 0.27], [0.08, 5.1, 0.25], [-0.06, 5.75, 0.26]]),
      stoneColors: Object.freeze(['#8d939a', '#b8bdc3']),
      chips: Object.freeze({ x: -2.15, z: 3.2 }),            // 페인트 색 견본판 (남쪽을 봄)
      rolls: Object.freeze({ x: -3.0, z: 2.95 }),            // 벽지 롤 바구니
      tiles: Object.freeze({ x: 2.05, z: 3.2 }),             // 바닥 타일 견본 패치 셋 (가운데)
      planters: Object.freeze([[-2.75, 4.15], [-1.55, 4.15], [1.55, 4.15], [2.75, 4.15]]), // 견본 앞 팬지 화분 (props.js planterGeo · 양쪽 둘씩)
      cherry: Object.freeze({ x: -3.0, z: -2.35, s: 0.9 }),  // 건물 뒤 왼쪽 벚꽃나무 (city.js 'maple' = 벚꽃 · 뒤 차도와 0.5칸 넘게)
      area: Object.freeze({ x0: -4.5, x1: 4.5, z0: -1.9, z1: 7.4 }), // 나무 · 소품 비움 (앞은 잔디까지 넉넉히 · 정면을 가리던 은행나무)
    });
  })(),
  //  홍대 미용실 (홈데코 · 성수 옷가게처럼): 네모난 보도블록 마당 · 양옆 보라 꽃 덤불 한 줄(5개) · 앞 풀숲(가운데 입구) · 회색 돌 징검다리 · 앞 팬지 화분 넷 · 건물 뒤 벚꽃나무
  //  문 앞 기존 소품(칠판 · 꽃 상자 · 물뿌리개 · 보라 벤치 · 옆벽 이발소 기둥)은 shops.js salon 그대로
  salon: (() => {
    const BUSHES = 5, STEP = 1.3, first = -1.2;
    const pave = { x0: -3.45, x1: 3.45, z0: -1.9, z1: first + (BUSHES - 1) * STEP + 0.45 }, bushX = 3.95, bushes = [];
    for (const [sx, seed] of [[-1, 4], [1, 13]]) for (let i = 0; i < BUSHES; i++) bushes.push({ x: sx * bushX, z: first + i * STEP, k: 0.5, seed: seed + i });
    return Object.freeze({
      gate: 0.85,
      pave: Object.freeze(pave),
      bushes: Object.freeze(bushes), petals: 'violet',
      shrubs: Object.freeze([[pave.x0 - 0.1, -0.95], [0.95, pave.x1 + 0.1]]), shrubZ: pave.z1 + 0.25, shrubK: 0.36,
      stones: Object.freeze([[-0.08, 3.15, 0.27], [0.1, 3.8, 0.26], [-0.1, 4.45, 0.27], [0.08, 5.1, 0.25], [-0.06, 5.75, 0.26]]),
      stoneColors: Object.freeze(['#8d939a', '#b8bdc3']),
      planters: Object.freeze([[-2.75, 4.15], [-1.55, 4.15], [1.55, 4.15], [2.75, 4.15]]),
      cherry: Object.freeze({ x: -3.0, z: -2.35, s: 0.9 }),
      area: Object.freeze({ x0: -4.5, x1: 4.5, z0: -1.9, z1: 7.4 }),
    });
  })(),
});

// ── 가구점 소품 ──
// 러그 위 민트 2인 소파 (등받이 북쪽 · 남쪽을 봄) · 쿠션 둘 · 옆 작은 원목 협탁
function sofa(M, { x, z }) {
  M.box(1.9, 0.02, 1.35, '#e8584a', x, 0.01, z + 0.2);               // 러그 (빨강 테)
  M.box(1.7, 0.025, 1.15, '#fff1d6', x, 0.015, z + 0.2);
  for (let i = 0; i < 4; i++) M.box(1.5, 0.028, 0.06, '#f4b860', x, 0.017, z - 0.15 + i * 0.25);
  M.box(1.45, 0.3, 0.62, MINT, x, 0.33, z);                          // 좌석
  M.box(1.45, 0.48, 0.16, MINT_DK, x, 0.66, z - 0.26);               // 등받이
  for (const s of [-1, 1]) M.box(0.16, 0.42, 0.62, MINT_DK, x + s * 0.72, 0.42, z); // 팔걸이
  for (const [dx, dz] of [[-0.62, -0.24], [0.62, -0.24], [-0.62, 0.24], [0.62, 0.24]]) M.box(0.06, 0.18, 0.06, WOOD_DK, x + dx, 0.09, z + dz);
  M.box(0.36, 0.3, 0.12, '#ffd166', x - 0.38, 0.62, z - 0.12, 0, 0, 0.2);  // 쿠션
  M.box(0.34, 0.28, 0.12, '#ff8fa3', x + 0.4, 0.61, z - 0.12, 0, 0, -0.2);
  M.cyl(0.24, 0.24, 0.05, WOOD, x + 1.15, 0.45, z + 0.05, 14); M.cyl(0.04, 0.05, 0.42, WOOD_DK, x + 1.15, 0.22, z + 0.05, 8); // 협탁
  M.cyl(0.07, 0.06, 0.12, '#7fb3d5', x + 1.15, 0.53, z + 0.05, 10); M.sphere(0.08, '#ff6b81', x + 1.15, 0.64, z + 0.05); // 꽃병
}

// 파라솔 (파랑 · 노랑 조각 8개) 아래 원목 둥근 테이블 · 의자 둘 (동서로 마주 봄)
function tableSet(M, { x, z }) {
  M.cyl(0.46, 0.46, 0.05, WOOD, x, 0.72, z, 18);
  M.cyl(0.05, 0.06, 0.7, WOOD_DK, x, 0.36, z, 8); M.cyl(0.26, 0.28, 0.04, WOOD_DK, x, 0.02, z, 14);
  M.cyl(0.08, 0.07, 0.14, CREAM, x + 0.12, 0.8, z - 0.05, 10); M.cyl(0.06, 0.06, 0.1, '#e8584a', x - 0.15, 0.79, z + 0.1, 10); // 찻잔 · 컵
  for (const s of [-1, 1]) {
    const cx = x + s * 0.72;
    M.box(0.42, 0.06, 0.42, WOOD, cx, 0.45, z);
    M.box(0.06, 0.48, 0.42, WOOD, cx + s * 0.21, 0.72, z);           // 등받이 (바깥쪽)
    for (const [dx, dz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) M.box(0.05, 0.43, 0.05, WOOD_DK, cx + dx, 0.21, z + dz);
  }
  const h = 2.15, R = 1.15;
  M.cyl(0.03, 0.03, h - 0.72, '#f4efe6', x, 0.72 + (h - 0.72) / 2, z, 6);
  for (let k = 0; k < 8; k++) M.geom(new THREE.ConeGeometry(R, 0.42, 6, 1, true, (k / 8) * Math.PI * 2, Math.PI / 4), k % 2 ? '#ffd166' : '#4a69b8', x, h, z);
  M.sphere(0.05, '#f4efe6', x, h + 0.2, z);
}

// 팔레트 위 포장 상자 더미 (갈색 상자 · 테이프 · 큰 상자 위 작은 상자)
function pallet(M, { x, z }) {
  M.box(1.0, 0.1, 1.0, WOOD_DK, x, 0.05, z);
  for (let i = 0; i < 5; i++) M.box(0.16, 0.03, 1.0, WOOD, x - 0.4 + i * 0.2, 0.115, z);
  for (const [dx, dz, w, h, d] of [[-0.22, -0.2, 0.5, 0.42, 0.5], [0.23, -0.18, 0.44, 0.5, 0.48], [-0.05, 0.25, 0.7, 0.36, 0.42], [0.0, -0.2, 0.42, 0.3, 0.38]]) {
    const y = 0.13 + (h === 0.3 ? 0.5 : 0) + h / 2;
    M.box(w, h, d, '#d9a66b', x + dx, y, z + dz);
    M.box(w + 0.01, 0.04, 0.1, '#f2e2b8', x + dx, y + h / 2 - 0.015, z + dz);   // 테이프
  }
}

// 큰 화분 올리브 나무 (테라코타 화분 · 가는 줄기 · 은녹색 잎 덩이)
function olive(M, { x, z }) {
  M.cyl(0.34, 0.26, 0.5, '#c8664f', x, 0.25, z, 14); M.cyl(0.36, 0.36, 0.06, '#9e4c3a', x, 0.5, z, 14);
  M.cyl(0.3, 0.3, 0.02, '#6b4a2f', x, 0.52, z, 14);
  M.cyl(0.04, 0.06, 1.0, '#8a6a46', x, 1.0, z, 6);
  for (const [dx, dy, dz, r] of [[0, 1.65, 0, 0.42], [-0.28, 1.45, 0.1, 0.3], [0.3, 1.5, -0.05, 0.3], [0.05, 1.9, 0.08, 0.26]]) M.sphere(r, dy > 1.6 ? '#9cbf86' : '#86ab72', x + dx, dy, z + dz, 1, 0.85, 1);
}

// ── 홈데코 소품 ──
// 네모난 보도블록 마당: 크림 바탕 · 엇갈린 벽돌 줄눈 · 둘레 진한 테 (홈데코 아래 고르지 않던 바닥 칸을 덮음)
function paving(M, { x0, x1, z0, z1 }) {
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  M.box(w + 0.12, 0.012, d + 0.12, '#d9c7a0', cx, 0.006, cz); // 얇게 깔아 위 타일 견본 · 징검다리가 묻히지 않게
  M.box(w, 0.016, d, '#f3e6c6', cx, 0.008, cz);
  const bw = 0.6, bd = 0.3;
  for (let z = z0 + bd, row = 0; z < z1 - 0.01; z += bd, row++) {
    M.box(w, 0.02, 0.022, '#e2d1aa', cx, 0.01, z);
    for (let x = x0 + (row % 2 ? bw / 2 : bw); x < x1 - 0.05; x += bw) M.box(0.022, 0.02, bd, '#e2d1aa', x, 0.01, z - bd / 2);
  }
}

// 페인트 색 견본판: 원목 다리 둘 · 흰 판 · 색 칩 8개 (2줄) · 위 작은 팔레트 간판
const CHIPS = ['#ff8fa3', '#ffd166', '#a5e07f', '#7fcbb4', '#7fb3d5', '#b39ddb', '#f4a261', '#e8584a'];
function chipBoard(M, { x, z }) {
  for (const s of [-1, 1]) M.box(0.06, 1.25, 0.06, WOOD_DK, x + s * 0.55, 0.62, z);
  M.box(1.25, 0.85, 0.05, '#ffffff', x, 0.95, z + 0.02);
  M.box(1.31, 0.9, 0.03, '#3f7d6e', x, 0.95, z - 0.01);
  CHIPS.forEach((c, i) => M.box(0.24, 0.3, 0.02, c, x - 0.43 + (i % 4) * 0.29, 1.13 - Math.floor(i / 4) * 0.37, z + 0.055));
  M.cyl(0.17, 0.17, 0.03, '#e9c99a', x, 1.52, z + 0.02, 16, 1, 1); // 위 팔레트 모양 간판
  for (const [dx, c] of [[-0.07, '#ff8fa3'], [0.0, '#7fb3d5'], [0.07, '#ffd166']]) M.sphere(0.03, c, x + dx, 1.56, z + 0.05);
}

// 벽지 롤 바구니: 둥근 고리 바구니 · 세워 꽂은 벽지 롤 다섯 (색 · 줄무늬)
function wallpaperRolls(M, { x, z }) {
  M.cyl(0.32, 0.27, 0.36, '#c8a46a', x, 0.18, z, 16); M.cyl(0.33, 0.33, 0.04, '#a8843f', x, 0.36, z, 16);
  [['#fde8ec', -0.12, -0.1], ['#fff1b8', 0.12, -0.08], ['#e3f6ec', 0, 0.12], ['#e6f1fb', -0.15, 0.1], ['#ece3fb', 0.15, 0.12]].forEach(([c, dx, dz], i) => {
    const h = 0.75 + (i % 2) * 0.12;
    M.cyl(0.08, 0.08, h, c, x + dx, 0.2 + h / 2, z + dz, 12);
    M.cyl(0.081, 0.081, 0.04, CHIPS[i], x + dx, 0.2 + h * 0.7, z + dz, 12);
  });
}

// 바닥 타일 견본 패치 셋 (2 × 2 체크 · 땅에 깐 판)
function tilePatches(M, { x, z }) {
  [[-0.72, ['#e9c99a', '#c99468']], [0, ['#cbd3d8', '#f4f6f8']], [0.72, ['#a9746e', '#e8c3a6']]].forEach(([dx, [a, b]]) => {
    M.box(0.66, 0.03, 0.66, '#9aa3ad', x + dx, 0.015, z);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) M.box(0.3, 0.035, 0.3, (i + j) % 2 ? a : b, x + dx - 0.155 + i * 0.31, 0.03, z - 0.155 + j * 0.31);
  });
}

/** 논현 가게 앞마당 · kind: 'furniture' | 'homedecor' · 돌려줌: { colliders: [...], bushes, shrubs } (테스트용 · 건물 가운데 기준) */
export function buildNonhyeonYard(ctx, kind) {
  const Y = NONHYEON_YARD[kind];
  const { M, world, l } = ctx, cols = [];
  const col = (x0, x1, z0, z1) => { ctx.col(x0, x1, z0, z1); cols.push({ type: 'r', x0, x1, z0, z1 }); };
  const colC = (x, z, r) => { ctx.colC(x, z, r); cols.push({ type: 'c', x, z, r }); };
  const bush = [], shrub = [], trees = [];
  if (Y.pave) paving(M, Y.pave);
  for (const b of Y.bushes) camelliaBush(M, colC, bush, b.x, b.z, b.k, b.seed, Y.petals === 'violet' ? CAMELLIA_VIOLET : undefined);
  for (const [x0, x1] of Y.shrubs) borderShrubs(col, shrub, x0, x1, Y.shrubZ, Y.shrubK);
  steppingStones(M, Y.stones, Y.stoneColors);
  if (kind === 'furniture') {
    sofa(M, Y.sofa); col(Y.sofa.x - 0.82, Y.sofa.x + 1.4, Y.sofa.z - 0.35, Y.sofa.z + 0.35);
    tableSet(M, Y.table); col(Y.table.x - 0.95, Y.table.x + 0.95, Y.table.z - 0.3, Y.table.z + 0.3);
    pallet(M, Y.pallet); col(Y.pallet.x - 0.5, Y.pallet.x + 0.5, Y.pallet.z - 0.5, Y.pallet.z + 0.5);
    olive(M, Y.olive); colC(Y.olive.x, Y.olive.z, 0.36);
  } else if (kind === 'homedecor') {
    chipBoard(M, Y.chips); col(Y.chips.x - 0.65, Y.chips.x + 0.65, Y.chips.z - 0.1, Y.chips.z + 0.1);
    wallpaperRolls(M, Y.rolls); colC(Y.rolls.x, Y.rolls.z, 0.34);
    tilePatches(M, Y.tiles); // 밟고 지나가는 바닥 판 (충돌 없음)
  }
  // 팬지 화분 (길가 꽃 화분과 같은 모양 · 조금 크게) — 홈데코: 견본 앞 · 미용실: 앞 풀숲 안쪽
  if (Y.planters?.length) {
    const pk = 1.35, pots = Y.planters.map(([x, z], i) => planterGeo(i + 1).clone().scale(pk, pk, pk).translate(x, 0, z));
    const pot = new THREE.Mesh(mergeGeometries(pots), vcMat()); pot.castShadow = true; pot.receiveShadow = true; ctx.add(pot);
    pots.forEach((g) => g.dispose());
    for (const [x, z] of Y.planters) col(x - 0.5, x + 0.5, z - 0.24, z + 0.24);
  }
  // 건물 뒤 벚꽃나무 (섬 나무와 같은 모델 · 자리를 정해 심어 garden: 마당 비움 · 길 판정에 안 지워짐)
  if (Y.cherry) {
    const t = { x: l.x + Y.cherry.x, z: l.z + Y.cherry.z, kind: 'maple', s: Y.cherry.s, ry: 0.7, garden: true };
    trees.push(t); (world.treeList ||= []).push(t); world.addCollider?.({ type: 'c', x: t.x, z: t.z, r: 0.42 * t.s, decor: true });
  }
  leafMesh(ctx.add, bush, 'bush', 0.86); leafMesh(ctx.add, shrub, 'hedge');
  // 마당에 섬 나무 · 길가 소품 · 꽃 · 길가 가로등이 들어오지 않게 (앞을 가리던 은행나무 · 풀숲을 뚫던 가로등도 비킴)
  const { x0, x1, z0, z1 } = Y.area;
  for (let x = x0; x <= x1 + 0.01; x += 1.2) for (let z = z0; z <= z1 + 0.01; z += 1.2) {
    const c = { x: l.x + x, z: l.z + z, r: 1.3 };
    (world.propClear ||= []).push(c); (world.flowerClear ||= []).push(c); (world.viewClear ||= []).push(c); (world.lampClear ||= []).push(c);
  }
  return { colliders: cols, bushes: bush, shrubs: shrub, trees };
}
