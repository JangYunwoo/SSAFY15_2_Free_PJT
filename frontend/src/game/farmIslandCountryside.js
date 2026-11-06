// ============================================================
//  농장섬 시골 풍경 (2026-11-06 · 2 · 3단계 → 디테일): 동화풍 동물농장
//   남서쪽 풍차(날개 회전 · 돌 받침 · 나무 띠 · 아치 문 · 꽃 상자 창 · 발코니) · 서쪽 과수원 · 벌통 · 꽃밭
//   동쪽 장식 밭 · 허수아비 · 닭장 + 암탉 · 병아리 · 양 목장 + 양 · 새끼 양 · 남쪽 오리 연못 + 오리 · 아기 오리 · 사일로 · 건초
//  미리 그려 둔 에셋을 섞어 씀:
//   과일나무 = 섬 나무(city.js treeGeometry 'round') + 농부의마켓 과일(fruitModels.js 사과 · 귤 · 복숭아)
//   장식 밭 = 농장 빌딩 텃밭 작물 · 흙두둑(cropModels.js 딸기 · 상추 · 토마토, 새싹 → 자라는 중 → 수확)
//   꽃 = 광화문 꽃 키트(flowerKit.js bloom)
//  진짜 밭은 농장 빌딩 안 (farmTowerInterior.js) · 여기 밭은 구경용 (밟고 지나갈 수 있음)
//  비워 두는 곳: 길 · 광장 · 마당 · 첫 튜토리얼 밭과 카메라 자리 (tests/farmIslandCountryside.test.js)
//  그리기: 정적 소품 Merger 1 · 풍차 날개 1 · 나무 1 · 과일 (모형 조각마다) · 흙두둑 1 · 작물 (모양마다) · 동물 3 (닭 · 양 · 오리)
//  움직임: 플레이어가 섬 근처일 때만 (world.landmarkTicks) — 날개 · 닭 모이 쪼기 · 병아리 종종 · 양 숨쉬기 · 오리 줄지어 돌기
// ============================================================
import * as THREE from 'three';
import { Merger, vcMat, treeGeometry } from './city.js';
import { FARM_ISLAND } from './farmIsland.js';
import { picketLine } from './farmIslandDecor.js';
import { makeFruitModel } from './fruitModels.js';
import { bedGeometry, cropGeometry, cropMaterial } from './cropModels.js';
import { bloom, leafTuft, rng } from './flowerKit.js';

const CX = FARM_ISLAND.x, CZ = FARM_ISLAND.z;

// ---------- 자리 (테스트가 같은 값으로 길 · 튜토리얼 자리 · 바닷가를 봄) ----------
export const FARM_WINDMILL = Object.freeze({ x: CX - 11, z: CZ + 18, r: 1.7, h: 4.6 }); // 날개 · 문은 북쪽(광장 쪽 −z)을 봄
export const FARM_POND = Object.freeze({ x: CX + 2, z: CZ + 20.5, rx: 3.2, rz: 2.2 });
export const FARM_SILO = Object.freeze({ x: CX + 8.5, z: CZ + 19.5, r: 1.2, h: 4.4 });
export const FARM_HAY = Object.freeze([[CX - 5.5, CZ + 17.5], [CX - 3.7, CZ + 18.6], [CX - 6.7, CZ + 19.8]].map(([x, z]) => Object.freeze({ x, z, r: 0.6 })));
// 과수원: 4 × 4 격자에서 바닷가 쪽 모서리는 뺌 · 줄마다 사과 · 귤 · 복숭아 · 사과
export const ORCHARD_FRUITS = ['redApple', 'orange', 'peach', 'redApple'];
export const ORCHARD_TREE_SCALE = 0.82;
export const FARM_ORCHARD = Object.freeze([231, 235, 239, 243].flatMap((x, i) => [60, 64.5, 69, 73.5].map((z, j) => ({ x: x + (j % 2) * 0.8, z, fruit: ORCHARD_FRUITS[i], ry: (i * 7 + j * 3) % 6 })))
  .filter((t) => ((t.x - CX) / FARM_ISLAND.rx) ** 2 + ((t.z - CZ) / FARM_ISLAND.rz) ** 2 < 0.8 ** 2).map(Object.freeze));
// 과수원 사이 과일 상자 · 사다리 (나무에 기댐)
export const FARM_CRATES = Object.freeze([{ x: 237.4, z: 62.3, fruit: 'redApple', ry: 0.3 }, { x: 241.2, z: 66.6, fruit: 'peach', ry: -0.4 }].map((c) => Object.freeze({ ...c, r: 0.55 })));
export const FARM_LADDER_TREE = 5; // FARM_ORCHARD 몇 번째 나무에 기대나
export const FARM_HIVES = Object.freeze([[CX - 14.5, CZ - 3], [CX - 12.8, CZ - 3.2]].map(([x, z]) => Object.freeze({ x, z, r: 0.4 })));
// 장식 밭: 북동쪽 (튜토리얼 카메라 뒤) · 서 → 동 6칸 = 새싹 둘 · 자라는 중 둘 · 수확 둘 · 북 → 남 6칸 = 딸기 둘 · 상추 둘 · 토마토 둘
export const FARM_DECOR_FIELD = Object.freeze({ x0: CX + 14.5, x1: CX + 20, z0: CZ - 13.5, z1: CZ - 8 });
export const FARM_FIELD_ROWS = 6;
export const FIELD_CROPS = ['STRAWBERRY', 'LETTUCE', 'TOMATO'];
export const FARM_SCARECROW = Object.freeze({ x: CX + 17.2, z: CZ - 6.6, r: 0.35 });
// 닭장 마당 · 양 목장 (흰 울타리 · 서쪽에 드나드는 틈)
export const FARM_COOP_YARD = Object.freeze({ x0: CX + 12.5, x1: CX + 22, z0: CZ - 0.5, z1: CZ + 7 });
export const FARM_COOP = Object.freeze({ x: CX + 19.6, z: CZ + 3, w: 2.4, d: 2 });
export const FARM_PEN = Object.freeze({ x0: CX + 11.5, x1: CX + 18.5, z0: CZ + 9.5, z1: CZ + 15 });
const GATE = 1.4; // 서쪽 울타리 가운데 틈
export const FARM_CHICKENS = Object.freeze([[CX + 14.5, CZ + 1.5, 0.6], [CX + 16.5, CZ + 4.6, 2.4], [CX + 14, CZ + 5.4, -1.2], [CX + 17.4, CZ + 1.2, 3.6]].map(([x, z, ry]) => Object.freeze({ x, z, ry })));
// 병아리: 암탉 둘레를 작게 돌며 종종 (hen = FARM_CHICKENS 번호 · r = 도는 반지름)
export const FARM_CHICKS = Object.freeze([[0, 0.55, 0], [0, 0.6, 2.1], [0, 0.5, 4.2], [2, 0.5, 1]].map(([hen, r, phase]) => Object.freeze({ hen, r, phase })));
export const FARM_SHEEP = Object.freeze([[CX + 13.5, CZ + 11.5, 0.5], [CX + 16.8, CZ + 12.2, -2.2], [CX + 15, CZ + 13.7, 1.6]].map(([x, z, ry]) => Object.freeze({ x, z, ry })));
export const FARM_LAMBS = Object.freeze([[CX + 14.4, CZ + 10.6, 1.2], [CX + 17.4, CZ + 13.6, -1.6]].map(([x, z, ry]) => Object.freeze({ x, z, ry })));
export const FARM_DUCKLINGS = 3; // 엄마 오리 뒤를 줄지어 따라 돎

const rectCollider = (x0, x1, z0, z1) => ({ type: 'r', x0, x1, z0, z1, decor: true });
// 울타리 네 변 (서쪽 가운데 GATE 틈) → [x0, z0, x1, z1] 선분
export function penSides({ x0, x1, z0, z1 }) {
  const zm = (z0 + z1) / 2;
  return [[x0, z0, x1, z0], [x0, z1, x1, z1], [x1, z0, x1, z1], [x0, z0, x0, zm - GATE / 2], [x0, zm + GATE / 2, x0, z1]];
}

// 충돌체 (테스트도 이 목록으로 길이 막히지 않았는지 봄) · 장식 밭과 동물은 막지 않음
export function farmCountrysideColliders() {
  const out = [
    { type: 'c', x: FARM_WINDMILL.x, z: FARM_WINDMILL.z, r: FARM_WINDMILL.r + 0.1, decor: true },
    { type: 'c', x: FARM_SILO.x, z: FARM_SILO.z, r: FARM_SILO.r, decor: true },
    { type: 'c', x: FARM_SCARECROW.x, z: FARM_SCARECROW.z, r: 0.2, decor: true },
    rectCollider(FARM_COOP.x - FARM_COOP.w / 2, FARM_COOP.x + FARM_COOP.w / 2, FARM_COOP.z - FARM_COOP.d / 2, FARM_COOP.z + FARM_COOP.d / 2),
  ];
  for (const p of [...FARM_HAY, ...FARM_HIVES]) out.push({ type: 'c', x: p.x, z: p.z, r: p.r, decor: true });
  for (const c of FARM_CRATES) out.push({ type: 'c', x: c.x, z: c.z, r: 0.4, decor: true });
  for (const t of FARM_ORCHARD) out.push({ type: 'c', x: t.x, z: t.z, r: 0.3, decor: true });
  for (const yard of [FARM_COOP_YARD, FARM_PEN]) for (const [ax, az, bx, bz] of penSides(yard)) {
    out.push(rectCollider(Math.min(ax, bx) - 0.06, Math.max(ax, bx) + 0.06, Math.min(az, bz) - 0.06, Math.max(az, bz) + 0.06));
  }
  // 연못: 물은 못 걸어 들어감 (타원을 원 셋으로)
  const { x, z, rx, rz } = FARM_POND;
  for (const dx of [-(rx - rz), 0, rx - rz]) out.push({ type: 'c', x: x + dx, z, r: rz - 0.25, decor: true });
  return out;
}

// 꾸민 자리 둘레 (흩뿌린 나무 · 덤불 · 꽃이 겹치지 않게)
export function farmCountrysideClear() {
  const f = FARM_DECOR_FIELD, c = [];
  const rectClear = ({ x0, x1, z0, z1 }, pad) => {
    for (let x = x0; x <= x1 + 0.01; x += 2) for (let z = z0; z <= z1 + 0.01; z += 2) c.push({ x, z, r: 1.5 + pad });
  };
  rectClear(f, 0.3); rectClear(FARM_COOP_YARD, 0.3); rectClear(FARM_PEN, 0.3);
  c.push({ x: FARM_WINDMILL.x, z: FARM_WINDMILL.z, r: 4 }, { x: FARM_POND.x, z: FARM_POND.z, r: FARM_POND.rx + 1.2 }, { x: FARM_SILO.x, z: FARM_SILO.z, r: 2.4 });
  for (const p of [...FARM_HAY, ...FARM_HIVES, ...FARM_ORCHARD, ...FARM_CRATES]) c.push({ x: p.x, z: p.z, r: 1.6 });
  return c;
}

const WOOD = '#c08a56', WOOD_DK = '#9a6a3c', WOOD_LT = '#d9a873', RED = '#e2574c', RED_DK = '#b9443a', CREAM = '#fff4dc', CREAM_DK = '#f0e0bf', WHITE = '#fbf8f1';
const LEAF = '#5fa845', LEAF_DK = '#4a8f3a', LEAF_LT = '#8ccf5a', SOIL_DK = '#7f5434', STRAW = '#e8c25a', STRAW_DK = '#c9a043';
const WATER = '#5aa6d6', STONE = '#b9b4aa', STONE_DK = '#9e998f', GLASS = '#bfe6f7', GOLD = '#f2c14e', INK = '#2b1d14';

let coneGeo, cylGeo, prismGeo;
const cone = () => (coneGeo ||= new THREE.ConeGeometry(1, 1, 16).toNonIndexed());
const cylH = () => (cylGeo ||= new THREE.CylinderGeometry(1, 1, 1, 16).toNonIndexed());
// 세모 기둥 (박공 · 밑변 가운데가 원점, 밑변 폭 1 · 높이 1 · 깊이 1)
const prism = () => (prismGeo ||= (() => {
  const s = new THREE.Shape(); s.moveTo(-0.5, 0); s.lineTo(0.5, 0); s.lineTo(0, 1); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).toNonIndexed();
})());
// 로컬 (lx 옆 · lz 앞) → 세계 좌표 (ry 를 보는 소품)
const frame = (x, z, ry) => { const c = Math.cos(ry), s = Math.sin(ry); return (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c]; };

export function buildFarmCountryside(world) {
  const M = new Merger();
  windmillBody(M);
  orchardGround(M);
  for (const h of FARM_HIVES) beehive(M, h);
  flowerBeds(M);
  fieldGround(M);
  scarecrow(M, FARM_SCARECROW);
  coop(M);
  for (const yard of [FARM_COOP_YARD, FARM_PEN]) for (const [ax, az, bx, bz] of penSides(yard)) picketLine(M, ax, az, bx, bz);
  penProps(M);
  pond(M);
  silo(M);
  FARM_HAY.forEach((h, i) => hay(M, h, i));
  const mesh = M.build(vcMat()); mesh.name = 'farm-island-countryside'; mesh.castShadow = true; mesh.receiveShadow = true;
  world.scene.add(mesh);

  for (const c of farmCountrysideColliders()) world.addCollider(c);
  const clear = farmCountrysideClear();
  (world.viewClear ||= []).push(...clear);
  (world.propClear ||= []).push(...clear);
  (world.flowerClear ||= []).push(...clear);

  // 밤 불빛: 풍차 문 옆 랜턴 · 닭장 둥근 창
  const W = FARM_WINDMILL, lz = W.z - wallR(0.9) - 0.18, cw = FARM_COOP.x - FARM_COOP.w / 2 - 0.06;
  (world.glowSpots ||= []).push([W.x + 0.62, 1.7, lz, 1.6, '#ffb867', [W.x + 0.62, lz]], [cw, 1.55, FARM_COOP.z, 1.2, '#ffcf7a', [cw, FARM_COOP.z]]);
  orchardTrees(world);
  orchardFruit(world);
  fieldCrops(world);
  const sails = windmillSails(world);
  animate(world, sails);
  return mesh;
}

// ---------- 인스턴스 도우미 ----------
const _o = new THREE.Object3D(); _o.rotation.order = 'YXZ'; // 먼저 고개(x) → 몸 방향(y)
const _c = new THREE.Color();
function instanced(world, geo, mat, n, name, shadow = true) {
  const im = new THREE.InstancedMesh(geo, mat, n);
  im.name = name; im.castShadow = shadow; im.receiveShadow = true; im.frustumCulled = false;
  world.scene.add(im);
  return im;
}
const setAt = (im, i, x, y, z, ry = 0, s = 1, pitch = 0, roll = 0) => {
  _o.position.set(x, y, z); _o.rotation.set(pitch, ry, roll); _o.scale.setScalar(s); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix);
};

// 과일 모형(fruitModels.js · 조각마다 모양 · 재질이 따로)을 조각마다 InstancedMesh 하나로: list = [{ x, y, z, ry, tilt, s }]
function fruitInstances(world, kind, list, name) {
  const model = makeFruitModel(kind); model.updateMatrixWorld(true);
  const m = new THREE.Matrix4();
  model.traverse((part) => {
    if (!part.isMesh) return;
    const im = instanced(world, part.geometry, part.material, list.length, `${name}-${kind}`);
    list.forEach((f, i) => {
      _o.position.set(f.x, f.y, f.z); _o.rotation.set(f.tilt || 0, f.ry || 0, 0); _o.scale.setScalar(f.s); _o.updateMatrix();
      im.setMatrixAt(i, m.multiplyMatrices(_o.matrix, part.matrixWorld));
    });
  });
}

// ---------- 과수원: 섬 나무 + 과일 ----------
// 나무 한 그루에 매다는 과일 자리 (나무 꼭대기 덩어리 둘레 · 잎 바깥으로 살짝)
export function treeFruitSpots(t, n = 9) {
  const s = ORCHARD_TREE_SCALE, r = rng(Math.round(t.x * 7 + t.z * 13)), out = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + r() * 0.5, yl = 1.55 + r() * 1.25;                   // 나무 단위 높이 (수관 1.2 ~ 3.5)
    const rh = 1.55 * Math.sqrt(Math.max(0.25, 1 - ((yl - 2.15) / 1.45) ** 2));            // 그 높이에서 수관 바깥 반지름
    out.push({ x: t.x + Math.cos(a) * rh * s, y: yl * s, z: t.z + Math.sin(a) * rh * s, ry: r() * 6, tilt: (r() - 0.5) * 0.5 });
  }
  return out;
}

function orchardTrees(world) {
  const im = instanced(world, treeGeometry('round'), vcMat(), FARM_ORCHARD.length, 'farm-orchard-trees');
  FARM_ORCHARD.forEach((t, i) => { setAt(im, i, t.x, 0, t.z, t.ry, ORCHARD_TREE_SCALE); im.setColorAt(i, _c.setScalar(0.94 + ((i * 13) % 9) / 140)); });
}

function orchardFruit(world) {
  for (const kind of new Set(ORCHARD_FRUITS)) {
    const list = [];
    for (const t of FARM_ORCHARD.filter((q) => q.fruit === kind)) {
      for (const f of treeFruitSpots(t)) list.push({ ...f, s: 0.62 });
      const r = rng(Math.round(t.x * 3 + t.z * 5));
      for (let k = 0; k < 2; k++) { const a = r() * 6.28, d = 0.6 + r() * 0.7; list.push({ x: t.x + Math.cos(a) * d, y: 0.11, z: t.z + Math.sin(a) * d, ry: r() * 6, tilt: 1.2, s: 0.6 }); } // 떨어진 과일
    }
    for (const c of FARM_CRATES.filter((q) => q.fruit === kind)) { // 과일 상자 안 (두 줄 · 위로 소복이)
      const at = frame(c.x, c.z, c.ry);
      for (let k = 0; k < 8; k++) { const [px, pz] = at(-0.27 + (k % 4) * 0.18, k < 4 ? -0.1 : 0.1); list.push({ x: px, y: 0.42 + (k % 3 === 1 ? 0.04 : 0), z: pz, ry: k * 1.7, s: 0.55 }); }
      for (let k = 0; k < 3; k++) { const [px, pz] = at(-0.18 + k * 0.18, 0); list.push({ x: px, y: 0.55, z: pz, ry: k, s: 0.55 }); }
    }
    fruitInstances(world, kind, list, 'farm-orchard-fruit');
  }
}

// 과수원 바닥 소품: 나무 그늘 · 과일 상자 · 사다리 · 바구니
function orchardGround(M) {
  for (const c of FARM_CRATES) crate(M, c);
  const t = FARM_ORCHARD[FARM_LADDER_TREE];
  if (t) { // 나무 동쪽에 기댄 사다리
    const lx = t.x + 0.95, lz = t.z;
    for (const s of [-1, 1]) M.box(0.06, 2.3, 0.06, WOOD, lx + 0.32, 1.1, lz + s * 0.22, 0, 0, 0.32);
    for (let k = 0; k < 6; k++) { const y = 0.25 + k * 0.36; M.box(0.05, 0.05, 0.5, WOOD_DK, lx + 0.32 + (1.1 - y) * Math.tan(0.32), y, lz); }
    M.cyl(0.24, 0.19, 0.24, '#c98a5b', t.x - 0.9, 0.12, t.z + 0.7, 12);          // 바구니
    M.cyl(0.25, 0.25, 0.03, '#a8733f', t.x - 0.9, 0.24, t.z + 0.7, 12);
    M.box(0.03, 0.03, 0.5, '#a8733f', t.x - 0.9, 0.42, t.z + 0.7, 0, 0, 0);
    for (const s of [-1, 1]) M.box(0.03, 0.2, 0.03, '#a8733f', t.x - 0.9, 0.32, t.z + 0.7 + s * 0.23);
  }
}

function crate(M, { x, z, ry }) {
  const at = frame(x, z, ry);
  const [cx, cz] = at(0, 0);
  M.box(0.8, 0.08, 0.5, WOOD_DK, cx, 0.04, cz, ry);
  for (const s of [-1, 1]) {
    for (const y of [0.12, 0.27]) { const [px, pz] = at(0, s * 0.24); M.box(0.8, 0.1, 0.03, WOOD_LT, px, y, pz, ry); }
    for (const y of [0.12, 0.27]) { const [px, pz] = at(s * 0.39, 0); M.box(0.03, 0.1, 0.5, WOOD_LT, px, y, pz, ry); }
    const [hx, hz] = at(s * 0.39, 0); M.box(0.04, 0.05, 0.16, WOOD_DK, hx, 0.3, hz, ry); // 손잡이 구멍 테
  }
  for (const [lx, lz] of [[-0.38, -0.23], [0.38, -0.23], [-0.38, 0.23], [0.38, 0.23]]) { const [px, pz] = at(lx, lz); M.box(0.05, 0.34, 0.05, WOOD_DK, px, 0.17, pz, ry); }
}

// ---------- 풍차 ----------
const wallR = (y) => { const { r, h } = FARM_WINDMILL; return r - (r - r * 0.62) * (y / h); }; // 높이 y 에서 몸통 반지름
function windmillBody(M) {
  const { x, z, r, h } = FARM_WINDMILL;
  // 돌 받침: 납작한 둥근 단 + 둘레 돌덩이
  M.cyl(r * 1.1, r * 1.16, 0.28, STONE_DK, x, 0.14, z, 18);
  for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; M.sphere(0.2 + (k % 3) * 0.03, k % 2 ? STONE : '#c7c2b8', x + Math.cos(a) * r * 1.12, 0.22, z + Math.sin(a) * r * 1.12, 1.35, 0.7, 1); }
  // 몸통 (위로 좁아짐) · 나무 띠 둘 · 벽에 박힌 벽돌 몇 장
  M.cyl(r * 0.62, r, h, CREAM, x, h / 2, z, 20);
  for (const y of [1.65, 3.25]) M.cyl(wallR(y) + 0.04, wallR(y) + 0.05, 0.14, WOOD, x, y, z, 20);
  for (const [a, y] of [[0.6, 0.7], [0.8, 0.95], [2.3, 2.4], [2.55, 2.2], [4.1, 1.1], [3.8, 3.8], [5.4, 2.7]]) {
    const rr = wallR(y) + 0.01; M.box(0.26, 0.12, 0.05, '#e8b48a', x + Math.sin(a) * rr, y, z - Math.cos(a) * rr, -a);
  }
  // 아치 문 (북쪽) + 문턱 돌 + 손잡이 + 위 랜턴
  const fy = 0.9, fr = wallR(fy), [dx, dz] = [x, z - fr];
  M.box(1.0, 1.55, 0.14, WOOD_DK, dx, 0.78, dz);
  M.geom(cylH(), WOOD_DK, dx, 1.55, dz, 0, 0.5, 0.14, 0.5, Math.PI / 2);
  M.box(0.8, 1.42, 0.1, '#b5794a', dx, 0.72, dz - 0.04);
  M.geom(cylH(), '#b5794a', dx, 1.43, dz - 0.04, 0, 0.4, 0.1, 0.4, Math.PI / 2);
  for (const lx of [-0.2, 0.2]) M.box(0.025, 1.5, 0.02, WOOD_DK, dx + lx, 0.78, dz - 0.1); // 판자 줄
  for (const y of [0.4, 1.1]) M.box(0.82, 0.07, 0.03, '#7a5230', dx, y, dz - 0.1);          // 쇠 띠
  M.sphere(0.05, GOLD, dx + 0.27, 0.75, dz - 0.12);
  M.box(1.2, 0.1, 0.55, STONE, dx, 0.05, dz - 0.35);
  M.box(0.05, 0.3, 0.05, INK, dx + 0.62, 1.9, dz - 0.15); M.box(0.16, 0.2, 0.16, '#ffe7a8', dx + 0.62, 1.7, dz - 0.18); M.box(0.2, 0.04, 0.2, INK, dx + 0.62, 1.82, dz - 0.18);
  // 창: 앞(북) 위 · 양옆 (창틀 · 십자 살 · 창턱 꽃 상자)
  windowWithBox(M, FARM_WINDMILL, Math.PI, 3.0, 11);
  windowWithBox(M, FARM_WINDMILL, Math.PI / 2, 2.0, 12);
  windowWithBox(M, FARM_WINDMILL, -Math.PI / 2, 2.0, 13);
  // 발코니 (나무 띠 위 · 둘레 난간 기둥 + 난간대)
  const by = 3.32, br = wallR(by) + 0.38, N = 20;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2, a2 = ((k + 1) / N) * Math.PI * 2;
    const px = x + Math.cos(a) * br, pz = z + Math.sin(a) * br;
    M.box(0.05, 0.4, 0.05, WOOD_DK, px, by + 0.2, pz);
    const mx = x + Math.cos((a + a2) / 2) * br, mz = z + Math.sin((a + a2) / 2) * br, seg = 2 * br * Math.sin(Math.PI / N);
    M.box(seg + 0.02, 0.05, 0.06, WOOD, mx, by + 0.4, mz, Math.PI / 2 - (a + a2) / 2);
    M.box(seg + 0.02, 0.06, 0.4, WOOD_LT, x + Math.cos((a + a2) / 2) * (br - 0.18), by - 0.02, z + Math.sin((a + a2) / 2) * (br - 0.18), Math.PI / 2 - (a + a2) / 2);
  }
  // 지붕: 빨간 고깔 + 처마 테 + 기와 줄 + 꼭대기 금색 공
  const R = r * 0.85, H = 1.5;
  M.cyl(r * 0.66, r * 0.7, 0.12, RED_DK, x, h + 0.04, z, 20);
  M.geom(cone(), RED, x, h + H / 2, z, 0, R, H, R);
  for (const dy of [0.3, 0.62, 0.94, 1.2]) { const rr = R * (1 - dy / H) + 0.025; M.cyl(rr, rr + 0.02, 0.05, RED_DK, x, h + dy, z, 20); }
  M.cyl(0.03, 0.03, 0.35, GOLD, x, h + H + 0.12, z, 8); M.sphere(0.1, GOLD, x, h + H + 0.3, z);
  // 날개 축 상자 (지붕 앞)
  M.box(0.55, 0.5, 0.9, WOOD_DK, x, h + 0.2, z - r * 0.62);
  M.box(0.62, 0.08, 0.98, RED_DK, x, h + 0.48, z - r * 0.62);
}

// 둥근 벽 창: 바깥쪽 각 a (0 = +z · π = −z 북쪽) · 높이 y · 창틀 + 유리 + 십자 살 + 창턱 꽃 상자
function windowWithBox(M, { x, z }, a, y, seed) {
  const rr = wallR(y), ry = a, at = frame(x, z, ry); // 로컬 +z = 바깥
  const P = (lx, lz) => at(lx, rr + lz);
  let [px, pz] = P(0, 0.02); M.box(0.66, 0.74, 0.08, WOOD_DK, px, y, pz, ry);
  [px, pz] = P(0, 0.05); M.box(0.52, 0.6, 0.05, GLASS, px, y, pz, ry);
  [px, pz] = P(0, 0.08); M.box(0.05, 0.6, 0.02, WOOD_DK, px, y, pz, ry); M.box(0.52, 0.05, 0.02, WOOD_DK, px, y, pz, ry);
  [px, pz] = P(0, 0.15); M.box(0.78, 0.06, 0.26, WOOD, px, y - 0.4, pz, ry);           // 창턱
  [px, pz] = P(0, 0.2); M.box(0.72, 0.2, 0.22, '#b5794a', px, y - 0.53, pz, ry);       // 꽃 상자
  const r = rng(seed);
  for (let k = 0; k < 4; k++) { const [fx, fz] = P(-0.24 + k * 0.16, 0.2); bloom(M, ['tulip', 'anemone', 'rose', 'cosmos'][k], fx, fz, 0.42, r, y - 0.43, 0.5); }
  for (let k = 0; k < 3; k++) { const [fx, fz] = P(-0.2 + k * 0.2, 0.22); leafTuft(M, fx, y - 0.44, fz, 0.6, r, 4); }
}

// 풍차 날개: 축 하나에 날개 넷 (나무 살 격자 + 크림 천) · 돌리기만 하는 따로 그린 판 (축이 z · 북쪽 −z 를 봄)
function windmillSails(world) {
  const { x, z, r, h } = FARM_WINDMILL, S = new Merger();
  S.cyl(0.24, 0.24, 0.3, WOOD_DK, 0, 0, 0, 12); S.sphere(0.13, GOLD, 0, 0, -0.18);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a), P = (u, v) => [-s * u + c * v, c * u + s * v]; // u: 날개 길이 · v: 날개 폭
    let [px, py] = P(1.6, 0); S.box(0.12, 3.2, 0.08, WOOD_DK, px, py, 0.05, 0, 0, a);                        // 살
    [px, py] = P(1.95, 0.44); S.box(0.74, 2.4, 0.04, k % 2 ? CREAM : CREAM_DK, px, py, 0.1, 0, 0, a);       // 천
    for (const u of [0.85, 1.35, 1.85, 2.35, 2.85]) { [px, py] = P(u, 0.44); S.box(0.82, 0.05, 0.05, WOOD_DK, px, py, 0.13, 0, 0, a); } // 가로 살
    for (const v of [0.08, 0.82]) { [px, py] = P(1.95, v); S.box(0.04, 2.4, 0.05, WOOD_DK, px, py, 0.13, 0, 0, a); }            // 세로 테
  }
  const g = new THREE.Group(); g.position.set(x, h + 0.2, z - r * 0.62 - 0.6); g.name = 'farm-windmill-sails';
  const mesh = S.build(vcMat()); mesh.castShadow = true;
  g.add(mesh); world.scene.add(g);
  return mesh;
}

// ---------- 벌통 · 꽃밭 ----------
function beehive(M, { x, z }) {
  M.box(0.55, 0.2, 0.55, WOOD_DK, x, 0.1, z);
  for (let k = 0; k < 3; k++) { M.box(0.5, 0.2, 0.5, k % 2 ? '#ffe08a' : WHITE, x, 0.3 + k * 0.21, z); M.box(0.52, 0.02, 0.52, '#d9c29a', x, 0.4 + k * 0.21, z); }
  M.box(0.66, 0.06, 0.66, RED, x, 0.95, z);
  M.box(0.18, 0.04, 0.03, '#3b2a1a', x, 0.27, z - 0.26); // 벌 드나드는 구멍
  for (let k = 0; k < 3; k++) { // 벌 (노랑 · 검정 줄 · 흰 날개)
    const bx = x + (k - 1) * 0.3, by = 1.15 + (k % 2) * 0.2, bz = z - 0.35 - k * 0.1;
    M.sphere(0.045, '#ffd23f', bx, by, bz, 1.3, 1, 1); M.box(0.02, 0.07, 0.07, INK, bx, by, bz);
    for (const s of [-1, 1]) M.sphere(0.03, '#ffffff', bx, by + 0.04, bz + s * 0.03, 0.6, 0.3, 1);
  }
}

// 꽃밭 (광화문 꽃 키트): 풍차 둘레 (문 쪽 빼고) · 벌통 사이 · 연못 남쪽 둑 · 닭장 앞
function flowerBeds(M) {
  const r = rng(77), W = FARM_WINDMILL;
  for (let k = 0; k < 16; k++) {
    const a = 0.75 + (k / 15) * (Math.PI * 2 - 1.5); // 각 0 = 북쪽(−z · 문 앞) ± 0.75 는 비움
    const d = W.r * 1.12 + 0.55 + (k % 2) * 0.3, px = W.x + Math.sin(a) * d, pz = W.z - Math.cos(a) * d;
    bloom(M, ['tulip', 'cosmos', 'anemone', 'hyacinth'][k % 4], px, pz, 1.3, r);
  }
  const [h0, h1] = FARM_HIVES;
  for (let k = 0; k < 9; k++) bloom(M, ['cosmos', 'tulip', 'lily'][k % 3], h0.x - 0.6 + (k % 5) * 0.62, h0.z + 0.8 + Math.floor(k / 5) * 0.5, 1.2, r);
  for (let k = 0; k < 5; k++) bloom(M, 'anemone', h1.x + 0.8 + (k % 2) * 0.3, h1.z - 0.6 + k * 0.32, 1.1, r);
  const P = FARM_POND;
  for (let k = 0; k < 10; k++) { const a = 0.35 + k * 0.24; bloom(M, k % 2 ? 'lily' : 'hyacinth', P.x + Math.cos(a) * (P.rx + 0.75), P.z + Math.sin(a) * (P.rz + 0.7), 1.2, r); }
}

// ---------- 장식 밭 (텃밭 작물 에셋) · 허수아비 ----------
export function fieldRowX(i) {
  const f = FARM_DECOR_FIELD, w = (f.x1 - f.x0) / FARM_FIELD_ROWS;
  return f.x0 + w * (i + 0.5);
}
// 칸 i(서 → 동)의 작물 단계: 0 새싹 · 1 자라는 중 · 2 수확
export const fieldStage = (i) => Math.floor((i * 3) / FARM_FIELD_ROWS);
const STAGE_KIND = [['sprout', 0], ['growing', 0.55], ['ripe', 1]];
export const fieldCellZ = (j) => FARM_DECOR_FIELD.z0 + ((FARM_DECOR_FIELD.z1 - FARM_DECOR_FIELD.z0) / FARM_FIELD_ROWS) * (j + 0.5);
export const fieldCrop = (j) => FIELD_CROPS[Math.floor((j * FIELD_CROPS.length) / FARM_FIELD_ROWS)];

function fieldCrops(world) {
  const f = FARM_DECOR_FIELD, cw = (f.x1 - f.x0) / FARM_FIELD_ROWS, cd = (f.z1 - f.z0) / FARM_FIELD_ROWS, n = FARM_FIELD_ROWS * FARM_FIELD_ROWS;
  const beds = instanced(world, bedGeometry(cw * 0.86, cd * 0.86, false), cropMaterial(), n, 'farm-field-beds', false);
  const groups = new Map();
  for (let i = 0; i < FARM_FIELD_ROWS; i++) for (let j = 0; j < FARM_FIELD_ROWS; j++) {
    const x = fieldRowX(i), z = fieldCellZ(j), r = ((i * 31 + j * 17) % 23) / 23;
    setAt(beds, i * FARM_FIELD_ROWS + j, x, 0.04, z);
    const [kind, p] = STAGE_KIND[fieldStage(i)], geo = cropGeometry(fieldCrop(j), kind, p);
    if (!groups.has(geo)) groups.set(geo, []);
    groups.get(geo).push([x, z, r]);
  }
  for (const [geo, list] of groups) {
    const im = instanced(world, geo, cropMaterial(), list.length, 'farm-field-crops');
    list.forEach(([x, z, r], k) => setAt(im, k, x, 0.14, z, r * Math.PI * 2, 1.45 * (0.93 + 0.14 * r)));
  }
}

// 밭 바닥 (고랑) · 단계 팻말 · 물뿌리개 · 수확 바구니
function fieldGround(M) {
  const f = FARM_DECOR_FIELD, w = (f.x1 - f.x0) / FARM_FIELD_ROWS;
  M.box(f.x1 - f.x0 + 0.35, 0.04, f.z1 - f.z0 + 0.35, SOIL_DK, (f.x0 + f.x1) / 2, 0.02, (f.z0 + f.z1) / 2);
  for (let s = 0; s < 3; s++) { // 팻말: 씨앗 · 새싹 · 다 자람 그림
    const x = fieldRowX(s * 2) + w / 2, z = f.z1 + 0.5;
    M.box(0.06, 0.5, 0.06, WOOD_DK, x, 0.25, z);
    M.box(0.46, 0.3, 0.05, CREAM, x, 0.56, z); M.box(0.5, 0.34, 0.03, WOOD, x, 0.56, z - 0.02);
    if (s === 0) M.sphere(0.06, SOIL_DK, x, 0.55, z + 0.04, 1, 0.8, 0.4);
    else if (s === 1) for (const d of [-1, 1]) M.sphere(0.05, LEAF_LT, x + d * 0.05, 0.6, z + 0.04, 1.4, 0.6, 0.4);
    else { M.sphere(0.09, '#e8443a', x - 0.06, 0.55, z + 0.04, 1, 1, 0.4); M.sphere(0.08, '#9fd86a', x + 0.08, 0.56, z + 0.04, 1, 1, 0.4); }
  }
  // 물뿌리개 (밭 서쪽 앞)
  const wx = f.x0 - 0.45, wz = f.z1 - 0.6;
  M.cyl(0.14, 0.16, 0.26, '#6fb7d9', wx, 0.13, wz, 12); M.cyl(0.15, 0.15, 0.03, '#4f97b9', wx, 0.27, wz, 12);
  M.box(0.04, 0.04, 0.32, '#6fb7d9', wx, 0.2, wz - 0.24, 0, -0.7);
  M.cyl(0.045, 0.03, 0.05, '#4f97b9', wx, 0.32, wz - 0.37, 8);
  M.box(0.03, 0.2, 0.2, '#4f97b9', wx, 0.36, wz + 0.05, 0, 0, 0);
  // 수확 바구니 (토마토 · 상추)
  const kx = f.x1 + 0.5, kz = f.z1 - 0.5;
  M.cyl(0.26, 0.2, 0.26, '#c98a5b', kx, 0.13, kz, 12); M.cyl(0.27, 0.27, 0.03, '#a8733f', kx, 0.26, kz, 12);
  for (const [dx, dz, c, rr] of [[-0.08, -0.06, '#e8443a', 0.09], [0.09, 0.04, '#e8443a', 0.08], [0, 0.1, '#9fd86a', 0.11], [-0.1, 0.1, '#ff7a5c', 0.07]]) M.sphere(rr, c, kx + dx, 0.3, kz + dz);
}

function scarecrow(M, { x, z }) {
  M.box(0.09, 1.7, 0.09, WOOD_DK, x, 0.85, z);
  M.box(1.3, 0.08, 0.08, WOOD_DK, x, 1.25, z);
  M.box(0.55, 0.6, 0.3, '#5b8fd6', x, 1.15, z);                     // 파란 셔츠
  for (const s of [-1, 1]) M.box(0.06, 0.6, 0.31, '#3f6fb5', x + s * 0.12, 1.15, z); // 멜빵
  M.box(0.16, 0.14, 0.1, '#e05a4c', x + 0.15, 1.25, z + 0.16);      // 덧댄 천
  for (const s of [-1, 1]) { M.box(0.32, 0.22, 0.24, '#5b8fd6', x + s * 0.42, 1.25, z); M.sphere(0.1, STRAW, x + s * 0.7, 1.25, z, 1.2, 0.8, 0.8); } // 소매 · 지푸라기
  M.sphere(0.23, '#f3d9a4', x, 1.68, z);                            // 머리 (자루)
  for (const s of [-1, 1]) { M.sphere(0.03, INK, x + s * 0.08, 1.72, z + 0.21); M.sphere(0.035, '#f4a3a3', x + s * 0.13, 1.64, z + 0.18, 1, 0.6, 0.5); } // 눈 · 볼 (남쪽)
  M.box(0.12, 0.02, 0.02, INK, x, 1.6, z + 0.22);                   // 바느질 입
  M.cyl(0.42, 0.42, 0.04, STRAW_DK, x, 1.85, z, 16);                // 밀짚모자 챙
  M.geom(cone(), STRAW, x, 2.0, z, 0, 0.24, 0.3, 0.24);
  M.box(0.36, 0.04, 0.02, RED, x, 1.9, z + 0.2);
  // 팔 위에 앉은 까마귀 (겁 안 남)
  M.sphere(0.09, '#2e2b33', x - 0.55, 1.38, z, 1, 0.9, 1.3); M.sphere(0.06, '#2e2b33', x - 0.55, 1.48, z + 0.08);
  M.box(0.03, 0.02, 0.06, '#f2c14e', x - 0.55, 1.47, z + 0.15); M.box(0.08, 0.02, 0.1, '#2e2b33', x - 0.55, 1.36, z - 0.13, 0, 0.4);
}

// ---------- 닭장 · 목장 소품 · 연못 · 사일로 · 건초 ----------
function coop(M) {
  const { x, z, w, d } = FARM_COOP, top = 1.35;
  M.box(w, 1.2, d, RED, x, 0.75, z);
  for (let y = 0.3; y < top; y += 0.2) for (const s of [-1, 1]) M.box(w + 0.01, 0.015, 0.012, RED_DK, x, y, z + s * (d / 2 + 0.002)); // 판자 줄 (남 · 북)
  for (let y = 0.3; y < top; y += 0.2) M.box(0.012, 0.015, d + 0.01, RED_DK, x + w / 2 + 0.002, y, z);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    M.box(0.1, 0.32, 0.1, WOOD_DK, x + sx * (w / 2 - 0.1), 0.08, z + sz * (d / 2 - 0.1));        // 다리
    M.box(0.08, 1.2, 0.08, WHITE, x + sx * (w / 2 + 0.01), 0.75, z + sz * (d / 2 + 0.01));       // 흰 모서리
  }
  M.geom(prism(), RED, x, top + 0.02, z, Math.PI / 2, d, 0.55, w);                                  // 박공
  for (const s of [-1, 1]) {                                                                        // 흰 지붕 + 기와 줄
    const th = s * 0.62, nY = Math.cos(th), nZ = Math.sin(th), uY = -Math.sin(th), uZ = Math.cos(th);
    const cy = 1.62, cz = z + s * d * 0.27;
    M.box(w + 0.3, 0.07, d * 0.62, WHITE, x, cy, cz, 0, th);
    for (const t of [-0.22, 0.05, 0.3]) M.box(w + 0.32, 0.03, 0.05, '#e6dfd0', x, cy + uY * t * s + nY * 0.05, cz + uZ * t * s + nZ * 0.05, 0, th);
  }
  M.box(w + 0.34, 0.08, 0.1, WHITE, x, 1.95, z);
  // 서쪽(마당 쪽) 정면: 흰 테 · 드나드는 문 · 둥근 창 · 문패
  const fx = x - w / 2;
  M.box(0.05, 0.62, 0.52, '#3b2a1a', fx - 0.03, 0.62, z);
  M.box(0.06, 0.68, 0.06, WHITE, fx - 0.04, 0.62, z - 0.29); M.box(0.06, 0.68, 0.06, WHITE, fx - 0.04, 0.62, z + 0.29); M.box(0.06, 0.06, 0.64, WHITE, fx - 0.04, 0.96, z);
  M.geom(cylH(), WHITE, fx - 0.03, 1.55, z, 0, 0.2, 0.05, 0.2, 0, Math.PI / 2); M.geom(cylH(), '#ffe2a0', fx - 0.05, 1.55, z, 0, 0.14, 0.04, 0.14, 0, Math.PI / 2); M.box(0.02, 0.28, 0.03, WHITE, fx - 0.08, 1.55, z); M.box(0.02, 0.03, 0.28, WHITE, fx - 0.08, 1.55, z); // 불 켜진 둥근 창 + 창살
  // 경사로 (가로 발판 살)
  M.box(0.9, 0.04, 0.42, WOOD, fx - 0.45, 0.2, z, 0, 0, -0.35);
  for (let k = 0; k < 4; k++) M.box(0.03, 0.03, 0.42, WOOD_DK, fx - 0.15 - k * 0.2, 0.32 - k * 0.075, z);
  // 알 상자 (남쪽 벽에 붙은 작은 상자 · 지푸라기 · 알)
  M.box(0.8, 0.45, 0.4, RED_DK, x + 0.3, 0.75, z + d / 2 + 0.2); M.box(0.86, 0.05, 0.46, WHITE, x + 0.3, 1.0, z + d / 2 + 0.2, 0, 0.25);
  M.box(0.7, 0.1, 0.3, STRAW, x + 0.3, 0.92, z + d / 2 + 0.22);
  for (const dx of [0.1, 0.3, 0.5]) M.sphere(0.06, '#fff8e8', x + dx, 0.98, z + d / 2 + 0.22, 1, 1.25, 1);
}

// 마당 · 목장 안 소품: 모이 접시 · 물그릇 · 여물통 · 건초 시렁
function penProps(M) {
  const { x, z, w } = FARM_COOP, fx = x - w / 2;
  M.cyl(0.24, 0.2, 0.08, '#d9d4c8', fx - 1.2, 0.04, z + 1.0, 14); for (let k = 0; k < 7; k++) M.sphere(0.03, '#e8c25a', fx - 1.2 + Math.cos(k) * 0.12, 0.09, z + 1.0 + Math.sin(k) * 0.12); // 모이
  M.cyl(0.2, 0.18, 0.1, '#8fb6c8', fx - 1.3, 0.05, z - 1.0, 14); M.cyl(0.17, 0.17, 0.02, WATER, fx - 1.3, 0.09, z - 1.0, 14);       // 물그릇
  const P = FARM_PEN, tx = P.x1 - 1.1, tz = (P.z0 + P.z1) / 2;
  M.box(0.5, 0.3, 1.5, WOOD, tx, 0.25, tz); M.box(0.4, 0.06, 1.4, '#cfe49a', tx, 0.38, tz);                                            // 여물통 + 풀
  for (const s of [-1, 1]) M.box(0.06, 0.4, 0.06, WOOD_DK, tx, 0.2, tz + s * 0.7);
  M.box(0.6, 0.5, 0.7, STRAW, P.x1 - 0.7, 0.25, P.z0 + 0.8); M.box(0.62, 0.04, 0.72, '#b88a3a', P.x1 - 0.7, 0.3, P.z0 + 0.8);           // 건초 덩이
}

function pond(M) {
  const { x, z, rx, rz } = FARM_POND;
  M.geom(cylH(), '#4a8fbe', x, 0.02, z, 0, rx, 0.04, rz);                     // 깊은 물
  M.geom(cylH(), WATER, x, 0.035, z, 0, rx * 0.86, 0.04, rz * 0.82);
  M.geom(cylH(), '#7cc0e6', x - 0.5, 0.06, z - 0.3, 0, rx * 0.4, 0.01, rz * 0.3); // 하이라이트
  for (const [dx, dz, k] of [[-1.1, 0.4, 1], [0.6, -0.9, 0.8], [1.5, 0.5, 0.7]]) M.geom(cylH(), '#ffffff', x + dx, 0.065, z + dz, 0, 0.18 * k, 0.005, 0.05 * k); // 물결 반짝
  for (let k = 0; k < 30; k++) { // 돌 테두리
    const a = (k / 30) * Math.PI * 2;
    M.sphere(0.2 + (k % 3) * 0.05, k % 2 ? STONE : '#a9a49a', x + Math.cos(a) * (rx + 0.08), 0.06, z + Math.sin(a) * (rz + 0.08), 1.25, 0.5, 1);
  }
  for (const [lx, lz, f] of [[0.9, 0.5, '#ff8fb1'], [-1.4, -0.6, '#ffffff'], [1.6, -0.7, null], [-0.4, 0.9, null], [-2.0, 0.3, '#ff8fb1']]) { // 연잎 (홈 하나) · 연꽃
    M.geom(cylH(), '#6fbf4a', x + lx, 0.07, z + lz, lx, 0.3, 0.015, 0.3);
    M.box(0.3, 0.02, 0.06, WATER, x + lx + 0.12 * Math.cos(lx), 0.072, z + lz - 0.12 * Math.sin(lx), lx);
    if (f) { for (let k = 0; k < 6; k++) { const a = k * 1.05; M.sphere(0.06, f, x + lx + Math.cos(a) * 0.06, 0.12, z + lz + Math.sin(a) * 0.06, 1, 0.6, 1.4); } M.sphere(0.035, '#ffd23f', x + lx, 0.15, z + lz); }
  }
  // 연잎 위 개구리
  const gx = x - 0.4, gz = z + 0.9;
  M.sphere(0.1, '#7cc95a', gx, 0.15, gz, 1.2, 0.8, 1); for (const s of [-1, 1]) { M.sphere(0.04, '#ffffff', gx + s * 0.05, 0.23, gz - 0.06); M.sphere(0.02, INK, gx + s * 0.05, 0.24, gz - 0.09); M.sphere(0.04, '#5aa83c', gx + s * 0.1, 0.1, gz + 0.02, 1.4, 0.5, 1); }
  for (const [a, n] of [[2.4, 6], [0.4, 5], [4.0, 4]]) for (let k = 0; k < n; k++) { // 갈대 + 부들
    const ex = x + Math.cos(a) * (rx + 0.35) + (k - n / 2) * 0.13, ez = z + Math.sin(a) * (rz + 0.35) + (k % 2) * 0.12, hh = 0.7 + (k % 3) * 0.18;
    M.box(0.035, hh, 0.035, LEAF_DK, ex, hh / 2, ez);
    if (k % 2 === 0) M.sphere(0.05, '#8a5a32', ex, hh + 0.03, ez, 1, 2.2, 1);
    else M.box(0.02, hh * 0.7, 0.06, LEAF, ex + 0.05, hh * 0.35, ez, 0, 0, 0.25);
  }
  // 북쪽 둑 징검돌 (빌딩 쪽에서 다가오는 길)
  for (let k = 0; k < 4; k++) M.sphere(0.24, '#c7c2b8', x - 1.2 + k * 0.55, 0.04, z - rz - 0.75 - (k % 2) * 0.25, 1.1, 0.3, 0.9);
}

function silo(M) {
  const { x, z, r, h } = FARM_SILO;
  M.cyl(r + 0.08, r + 0.12, 0.2, STONE_DK, x, 0.1, z, 18);
  M.cyl(r, r, h, RED, x, h / 2, z, 20);
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; M.box(0.03, h - 0.3, 0.03, RED_DK, x + Math.cos(a) * (r + 0.005), h / 2, z + Math.sin(a) * (r + 0.005)); } // 세로 판 줄
  for (const y of [0.9, 2.1, 3.3]) M.cyl(r + 0.04, r + 0.04, 0.1, WHITE, x, y, z, 20);
  M.sphere(r + 0.04, '#d9dde2', x, h, z, 1, 0.75, 1);
  M.cyl(0.18, 0.22, 0.25, '#c4c9cf', x, h + r * 0.75, z, 12); M.geom(cone(), '#c4c9cf', x, h + r * 0.75 + 0.22, z, 0, 0.26, 0.2, 0.26);
  // 사다리 (서쪽 · 연못 쪽) + 아래 문
  for (const dz of [-0.15, 0.15]) M.box(0.05, h - 0.4, 0.05, WHITE, x - r - 0.06, (h - 0.4) / 2 + 0.2, z + dz);
  for (let y = 0.5; y < h - 0.3; y += 0.35) M.box(0.04, 0.04, 0.3, WHITE, x - r - 0.06, y, z);
  M.box(0.05, 1.0, 0.7, WHITE, x, 0.6, z - r - 0.01, Math.PI / 2); M.box(0.06, 0.85, 0.55, RED_DK, x, 0.6, z - r - 0.03, Math.PI / 2);
  for (const t of [0.7, -0.7]) M.box(0.75, 0.05, 0.05, WHITE, x, 0.6, z - r - 0.06, 0, 0, t); // X 자 버팀
}

function hay(M, { x, z }, i) {
  if (i % 2 === 0) { // 둥근 건초 (누운 원기둥 · 감긴 줄)
    M.geom(cylH(), STRAW, x, 0.5, z, 0, 0.5, 0.9, 0.5, Math.PI / 2);
    M.geom(cylH(), STRAW_DK, x, 0.5, z, 0, 0.36, 0.92, 0.36, Math.PI / 2);
    M.geom(cylH(), '#f2d27a', x, 0.5, z, 0, 0.2, 0.93, 0.2, Math.PI / 2);
    for (const dz of [-0.25, 0.25]) M.geom(cylH(), '#b88a3a', x, 0.5, z + dz, 0, 0.51, 0.04, 0.51, Math.PI / 2);
  } else { // 네모 건초 둘 쌓기 + 쇠스랑
    M.box(1.0, 0.45, 0.6, STRAW, x, 0.23, z);
    M.box(0.9, 0.42, 0.55, STRAW_DK, x + 0.05, 0.66, z, 0.3);
    for (const s of [-0.25, 0.25]) { M.box(0.04, 0.46, 0.62, '#b88a3a', x + s, 0.23, z); M.box(0.04, 0.43, 0.57, '#b88a3a', x + s + 0.05, 0.66, z, 0.3); }
    for (let k = 0; k < 5; k++) M.box(0.03, 0.08, 0.03, STRAW, x - 0.45 + k * 0.22, 0.5, z - 0.3); // 삐져나온 지푸라기
    const px = x + 0.65, pz = z - 0.1;
    M.box(0.04, 1.3, 0.04, WOOD, px, 0.7, pz, 0, 0, -0.25);
    for (const dz of [-0.07, 0, 0.07]) M.box(0.015, 0.22, 0.015, '#8d949c', px + 0.18, 1.38, pz + dz, 0, 0, -0.25);
    M.box(0.02, 0.02, 0.18, '#8d949c', px + 0.16, 1.28, pz, 0, 0, -0.25);
  }
}

// ---------- 동물 (원점 = 발 · +z 가 앞) ----------
function chickenGeo() {
  const M = new Merger();
  M.sphere(0.2, '#fffaf0', 0, 0.3, -0.02, 1, 0.86, 1.2);
  M.sphere(0.15, '#fff6e6', 0, 0.3, 0.12);                   // 가슴
  M.sphere(0.12, '#fffaf0', 0, 0.48, 0.15);                  // 목
  M.sphere(0.12, '#fffaf0', 0, 0.56, 0.18);                  // 머리
  for (const [dz, rr] of [[0.12, 0.04], [0.18, 0.05], [0.24, 0.04]]) M.sphere(rr, '#e8413a', 0, 0.68, dz, 0.55, 1, 1); // 볏
  M.sphere(0.035, '#e8413a', 0, 0.47, 0.28, 0.7, 1.3, 0.7);   // 턱볏
  M.geom(cone(), '#ffb347', 0, 0.55, 0.31, 0, 0.035, 0.09, 0.035, Math.PI / 2); // 부리
  for (const s of [-1, 1]) {
    M.sphere(0.024, INK, s * 0.075, 0.59, 0.27); M.sphere(0.008, '#ffffff', s * 0.07, 0.6, 0.29);
    M.sphere(0.026, '#ffb3b3', s * 0.09, 0.53, 0.25, 1, 0.6, 0.6); // 볼
    M.sphere(0.12, '#f3ead8', s * 0.17, 0.32, -0.03, 0.35, 0.7, 1.15); // 날개
    M.box(0.03, 0.16, 0.03, '#ffb347', s * 0.07, 0.08, 0);
    for (const t of [-0.5, 0, 0.5]) M.box(0.015, 0.015, 0.08, '#ffb347', s * 0.07 + t * 0.03, 0.01, 0.04, t);
  }
  for (const [lx, rz] of [[-0.05, 0.3], [0, 0], [0.05, -0.3]]) M.box(0.05, 0.22, 0.05, '#f3ead8', lx, 0.45, -0.25, 0, -0.5, rz); // 꼬리 깃
  return M.geometry();
}

function sheepGeo() {
  const M = new Merger(), r = rng(5);
  M.sphere(0.32, '#fbf8f1', 0, 0.5, 0, 1, 0.85, 1.2);
  for (let k = 0; k < 16; k++) { // 뭉게 털 (몸통 타원 겉에 작은 털뭉치)
    const a = (k / 16) * Math.PI * 2, e = (k % 3 - 1) * 0.5;
    M.sphere(0.13 + r() * 0.04, k % 4 ? '#fbf8f1' : '#f1ece2', Math.cos(a) * Math.cos(e) * 0.3, 0.52 + Math.sin(e) * 0.24, Math.sin(a) * Math.cos(e) * 0.36);
  }
  M.sphere(0.2, '#fbf8f1', 0, 0.7, 0);
  M.sphere(0.15, '#4a4140', 0, 0.6, 0.42, 0.9, 1, 1.15);      // 얼굴
  M.sphere(0.09, '#5c524f', 0, 0.54, 0.53, 1, 0.8, 0.8);      // 주둥이
  for (const [dx, dz] of [[0, 0.38], [-0.07, 0.34], [0.07, 0.34]]) M.sphere(0.075, '#fbf8f1', dx, 0.74, dz); // 앞머리 털
  for (const s of [-1, 1]) {
    M.sphere(0.07, '#4a4140', s * 0.17, 0.65, 0.38, 1.8, 0.5, 0.8); M.sphere(0.04, '#f2b8b8', s * 0.18, 0.65, 0.4, 1.5, 0.3, 0.6); // 귀
    M.sphere(0.032, '#ffffff', s * 0.065, 0.64, 0.53); M.sphere(0.018, INK, s * 0.065, 0.645, 0.56);
    M.sphere(0.012, '#ffb3b3', s * 0.03, 0.52, 0.6);          // 콧구멍 (분홍)
  }
  for (const [x, z] of [[0.17, 0.2], [-0.17, 0.2], [0.17, -0.22], [-0.17, -0.22]]) { M.box(0.08, 0.3, 0.08, '#4a4140', x, 0.15, z); M.box(0.09, 0.05, 0.09, '#2e2826', x, 0.025, z); }
  M.sphere(0.07, '#fbf8f1', 0, 0.55, -0.45);                  // 꼬리
  return M.geometry();
}

function duckGeo() {
  const M = new Merger();
  M.sphere(0.2, '#fffaf0', 0, 0.08, 0, 1, 0.65, 1.3);
  M.sphere(0.12, '#fffaf0', 0, 0.28, 0.16);
  M.sphere(0.06, '#ffa63d', 0, 0.25, 0.3, 1, 0.45, 1.3);      // 부리
  for (const s of [-1, 1]) { M.sphere(0.022, INK, s * 0.07, 0.31, 0.24); M.sphere(0.008, '#ffffff', s * 0.065, 0.32, 0.26); M.sphere(0.09, '#f3ead8', s * 0.15, 0.12, -0.03, 0.4, 0.5, 1.2); }
  M.sphere(0.07, '#fffaf0', 0, 0.17, -0.26, 0.8, 0.8, 1.2); M.box(0.08, 0.1, 0.04, '#fffaf0', 0, 0.22, -0.3, 0, -0.6); // 들린 꼬리
  return M.geometry();
}

// 병아리 · 새끼 양 · 아기 오리는 같은 모양을 작게 + 색 (instanceColor) — 그리는 횟수를 늘리지 않음
const CHICK = new THREE.Color(1, 0.9, 0.42), LAMB = new THREE.Color(1, 0.97, 0.92), DUCKLING = new THREE.Color(1, 0.88, 0.4), PLAIN = new THREE.Color(1, 1, 1), BROWN_HEN = new THREE.Color(0.95, 0.72, 0.5);

function animate(world, sails) {
  const nh = FARM_CHICKENS.length, ns = FARM_SHEEP.length;
  const hens = instanced(world, chickenGeo(), vcMat(), nh + FARM_CHICKS.length, 'farm-chickens');
  const sheep = instanced(world, sheepGeo(), vcMat(), ns + FARM_LAMBS.length, 'farm-sheep');
  const ducks = instanced(world, duckGeo(), vcMat(), 1 + FARM_DUCKLINGS, 'farm-ducks');
  for (let i = 0; i < nh + FARM_CHICKS.length; i++) hens.setColorAt(i, i >= nh ? CHICK : i === 1 ? BROWN_HEN : PLAIN);
  for (let i = 0; i < ns + FARM_LAMBS.length; i++) sheep.setColorAt(i, i >= ns ? LAMB : PLAIN);
  for (let i = 0; i <= FARM_DUCKLINGS; i++) ducks.setColorAt(i, i ? DUCKLING : PLAIN);
  const pose = (t) => {
    sails.rotation.z = t * 0.9;
    FARM_CHICKENS.forEach((c, i) => { // 모이 쪼기: 몇 초마다 고개를 두세 번 숙임
      const u = (t * 0.55 + i * 0.37) % 1, peck = u < 0.3 ? Math.max(0, Math.sin(u / 0.3 * Math.PI * 3)) * 0.55 : 0;
      setAt(hens, i, c.x, 0, c.z, c.ry + Math.sin(t * 0.4 + i) * 0.25, 1, peck);
    });
    FARM_CHICKS.forEach((k, i) => { // 병아리: 암탉 둘레를 종종 · 콩콩 뜀
      const h = FARM_CHICKENS[k.hen], a = t * 0.5 + k.phase;
      setAt(hens, nh + i, h.x + Math.cos(a) * k.r, Math.abs(Math.sin(t * 7 + i)) * 0.03, h.z + Math.sin(a) * k.r, -a, 0.42);
    });
    FARM_SHEEP.forEach((s, i) => setAt(sheep, i, s.x, Math.max(0, Math.sin(t * 2.2 + i * 2.1)) * 0.03, s.z, s.ry + Math.sin(t * 0.25 + i * 1.3) * 0.3, 1, Math.max(0, Math.sin(t * 0.3 + i * 2)) * 0.25)); // 가끔 풀 뜯기
    FARM_LAMBS.forEach((s, i) => setAt(sheep, ns + i, s.x, Math.abs(Math.sin(t * 3 + i)) * 0.05, s.z, s.ry + Math.sin(t * 0.5 + i) * 0.4, 0.6));
    for (let i = 0; i <= FARM_DUCKLINGS; i++) { // 엄마 오리 + 뒤를 줄지어 따르는 아기 오리 (연못 안 타원)
      const a = t * 0.22 - i * 0.32, x = FARM_POND.x + Math.cos(a) * (FARM_POND.rx - 1.1), z = FARM_POND.z + Math.sin(a) * (FARM_POND.rz - 0.8);
      setAt(ducks, i, x, 0.05 + Math.sin(t * 2.6 + i) * 0.015, z, -a, i ? 0.55 : 1); // 도는 방향(접선)을 봄
    }
    for (const im of [hens, sheep, ducks]) im.instanceMatrix.needsUpdate = true;
  };
  pose(0);
  (world.landmarkTicks ||= []).push((dt, t, player) => {
    if (player && Math.hypot(player.x - CX, player.z - CZ) > 70) return; // 섬 밖에선 안 움직임
    pose(t);
  });
}
