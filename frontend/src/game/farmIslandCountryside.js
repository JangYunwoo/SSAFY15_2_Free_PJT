// ============================================================
//  농장섬 꾸미기 2 · 3단계 (2026-11-06): 동화풍 동물농장 시골 풍경
//   2단계: 남서쪽 풍차(날개 회전) · 서쪽 과수원(사과 · 귤나무) · 벌통 · 동쪽 장식 밭(씨앗 → 새싹 → 다 자란 작물) · 허수아비
//   3단계: 동쪽 닭장 + 닭 넷 · 양 목장 + 양 셋 · 남쪽 오리 연못 + 오리 둘 · 사일로 · 건초 더미
//  진짜 밭은 농장 빌딩 안 (farmTowerInterior.js) · 여기 밭은 구경용 (밟고 지나갈 수 있음)
//  비워 두는 곳은 1단계와 같음 (tests/farmIslandDecor.test.js): 길 · 광장 · 마당 · 첫 튜토리얼 밭과 카메라 자리
//  그리기: 정적 소품은 Merger 한 번 · 풍차 날개 1 · 동물은 종류마다 InstancedMesh 1 (닭 · 양 · 오리)
//  움직임: 플레이어가 가까울 때만 (world.landmarkTicks) — 풍차 날개 돌기 · 닭 모이 쪼기 · 양 숨쉬기 · 오리 연못 돌기
// ============================================================
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { FARM_ISLAND } from './farmIsland.js';
import { picketLine } from './farmIslandDecor.js';

const CX = FARM_ISLAND.x, CZ = FARM_ISLAND.z;

// ---------- 자리 (테스트가 같은 값으로 길 · 튜토리얼 자리 · 바닷가를 봄) ----------
export const FARM_WINDMILL = Object.freeze({ x: CX - 11, z: CZ + 18, r: 1.7, h: 4.6 }); // 날개는 북쪽(광장 쪽 −z)을 봄
export const FARM_POND = Object.freeze({ x: CX + 2, z: CZ + 20.5, rx: 3.2, rz: 2.2 });
export const FARM_SILO = Object.freeze({ x: CX + 8.5, z: CZ + 19.5, r: 1.2, h: 4.4 });
export const FARM_HAY = Object.freeze([[CX - 5.5, CZ + 17.5], [CX - 3.7, CZ + 18.6], [CX - 6.7, CZ + 19.8]].map(([x, z]) => Object.freeze({ x, z, r: 0.6 })));
// 과수원: 4 × 4 격자에서 바닷가 쪽 모서리는 뺌
export const FARM_ORCHARD = Object.freeze([231, 235, 239, 243].flatMap((x, i) => [60, 64.5, 69, 73.5].map((z, j) => ({ x: x + (j % 2) * 0.8, z, fruit: (i + j) % 3 === 2 ? '#ff9e3d' : '#e8413a' })))
  .filter((t) => ((t.x - CX) / FARM_ISLAND.rx) ** 2 + ((t.z - CZ) / FARM_ISLAND.rz) ** 2 < 0.8 ** 2).map(Object.freeze));
export const FARM_HIVES = Object.freeze([[CX - 14.5, CZ - 3], [CX - 12.8, CZ - 3.2]].map(([x, z]) => Object.freeze({ x, z, r: 0.4 })));
// 장식 밭: 북동쪽 (튜토리얼 카메라 뒤) · 이랑 6줄 = 씨앗 둘 · 새싹 둘 · 다 자란 작물 둘 (서 → 동)
export const FARM_DECOR_FIELD = Object.freeze({ x0: CX + 14.5, x1: CX + 20, z0: CZ - 13.5, z1: CZ - 8 });
export const FARM_FIELD_ROWS = 6;
export const FARM_SCARECROW = Object.freeze({ x: CX + 17.2, z: CZ - 6.6, r: 0.35 });
// 닭장 마당 · 양 목장 (흰 울타리 · 서쪽에 드나드는 틈)
export const FARM_COOP_YARD = Object.freeze({ x0: CX + 12.5, x1: CX + 22, z0: CZ - 0.5, z1: CZ + 7 });
export const FARM_COOP = Object.freeze({ x: CX + 19.6, z: CZ + 3, w: 2.4, d: 2 });
export const FARM_PEN = Object.freeze({ x0: CX + 11.5, x1: CX + 18.5, z0: CZ + 9.5, z1: CZ + 15 });
const GATE = 1.4; // 서쪽 울타리 가운데 틈
export const FARM_CHICKENS = Object.freeze([[CX + 14.5, CZ + 1.5, 0.6], [CX + 16.5, CZ + 4.6, 2.4], [CX + 14, CZ + 5.4, -1.2], [CX + 17.4, CZ + 1.2, 3.6]].map(([x, z, ry]) => Object.freeze({ x, z, ry })));
export const FARM_SHEEP = Object.freeze([[CX + 13.5, CZ + 11.5, 0.5], [CX + 16.8, CZ + 12.2, -2.2], [CX + 15, CZ + 13.7, 1.6]].map(([x, z, ry]) => Object.freeze({ x, z, ry })));

const rectCollider = (x0, x1, z0, z1) => ({ type: 'r', x0, x1, z0, z1, decor: true });
// 울타리 네 변 (서쪽 가운데 GATE 틈) → [x0, z0, x1, z1] 선분
export function penSides({ x0, x1, z0, z1 }) {
  const zm = (z0 + z1) / 2;
  return [[x0, z0, x1, z0], [x0, z1, x1, z1], [x1, z0, x1, z1], [x0, z0, x0, zm - GATE / 2], [x0, zm + GATE / 2, x0, z1]];
}

// 충돌체 (테스트도 이 목록으로 길이 막히지 않았는지 봄) · 장식 밭과 동물은 막지 않음
export function farmCountrysideColliders() {
  const out = [
    { type: 'c', x: FARM_WINDMILL.x, z: FARM_WINDMILL.z, r: FARM_WINDMILL.r, decor: true },
    { type: 'c', x: FARM_SILO.x, z: FARM_SILO.z, r: FARM_SILO.r, decor: true },
    { type: 'c', x: FARM_SCARECROW.x, z: FARM_SCARECROW.z, r: 0.2, decor: true },
    rectCollider(FARM_COOP.x - FARM_COOP.w / 2, FARM_COOP.x + FARM_COOP.w / 2, FARM_COOP.z - FARM_COOP.d / 2, FARM_COOP.z + FARM_COOP.d / 2),
  ];
  for (const p of [...FARM_HAY, ...FARM_HIVES]) out.push({ type: 'c', x: p.x, z: p.z, r: p.r, decor: true });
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
  for (const p of [...FARM_HAY, ...FARM_HIVES, ...FARM_ORCHARD]) c.push({ x: p.x, z: p.z, r: 1.6 });
  return c;
}

const WOOD = '#c08a56', WOOD_DK = '#9a6a3c', RED = '#e2574c', RED_DK = '#b9443a', CREAM = '#fff4dc', WHITE = '#fbf8f1';
const LEAF = '#5fa845', LEAF_DK = '#4a8f3a', LEAF_LT = '#8ccf5a', SOIL = '#9b6a42', SOIL_DK = '#7f5434', STRAW = '#e8c25a', STRAW_DK = '#c9a043';
const WATER = '#5aa6d6', STONE = '#b9b4aa';

let coneGeo, cylGeo;
const cone = () => (coneGeo ||= new THREE.ConeGeometry(1, 1, 16).toNonIndexed());
const cylH = () => (cylGeo ||= new THREE.CylinderGeometry(1, 1, 1, 16).toNonIndexed());

export function buildFarmCountryside(world) {
  const M = new Merger();
  windmillBody(M);
  orchard(M);
  for (const h of FARM_HIVES) beehive(M, h);
  field(M);
  scarecrow(M, FARM_SCARECROW);
  coop(M);
  for (const yard of [FARM_COOP_YARD, FARM_PEN]) for (const [ax, az, bx, bz] of penSides(yard)) picketLine(M, ax, az, bx, bz);
  pond(M);
  silo(M);
  for (const h of FARM_HAY) hay(M, h);
  const mesh = M.build(vcMat()); mesh.name = 'farm-island-countryside'; mesh.castShadow = true; mesh.receiveShadow = true;
  world.scene.add(mesh);

  for (const c of farmCountrysideColliders()) world.addCollider(c);
  const clear = farmCountrysideClear();
  (world.viewClear ||= []).push(...clear);
  (world.propClear ||= []).push(...clear);
  (world.flowerClear ||= []).push(...clear);

  const sails = windmillSails(world);
  const animals = {
    chicken: herd(world, chickenGeo(), FARM_CHICKENS, 'farm-chickens'),
    sheep: herd(world, sheepGeo(), FARM_SHEEP, 'farm-sheep'),
    duck: herd(world, duckGeo(), [0, 1].map(() => ({ x: FARM_POND.x, z: FARM_POND.z, ry: 0 })), 'farm-ducks'),
  };
  const o = new THREE.Object3D();
  o.rotation.order = 'YXZ'; // 먼저 고개(x) → 몸 방향(y)
  const put = (im, i, x, y, z, ry, pitch = 0) => { o.position.set(x, y, z); o.rotation.set(pitch, ry, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); };
  (world.landmarkTicks ||= []).push((dt, t, player) => {
    if (player && Math.hypot(player.x - CX, player.z - CZ) > 70) return; // 섬 밖에선 안 움직임
    sails.rotation.z = t * 0.9;
    FARM_CHICKENS.forEach((c, i) => { // 모이 쪼기: 몇 초마다 고개를 두세 번 숙임
      const u = (t * 0.55 + i * 0.37) % 1, peck = u < 0.3 ? Math.max(0, Math.sin(u / 0.3 * Math.PI * 3)) * 0.55 : 0;
      put(animals.chicken, i, c.x, 0, c.z, c.ry + Math.sin(t * 0.4 + i) * 0.25, peck);
    });
    FARM_SHEEP.forEach((s, i) => put(animals.sheep, i, s.x, Math.max(0, Math.sin(t * 2.2 + i * 2.1)) * 0.03, s.z, s.ry + Math.sin(t * 0.25 + i * 1.3) * 0.3));
    for (let i = 0; i < 2; i++) { // 오리 둘: 연못 안 타원을 천천히 돎
      const a = t * 0.22 + i * Math.PI, x = FARM_POND.x + Math.cos(a) * (FARM_POND.rx - 1.1), z = FARM_POND.z + Math.sin(a) * (FARM_POND.rz - 0.8);
      put(animals.duck, i, x, 0.06 + Math.sin(t * 2.6 + i) * 0.015, z, -a); // 도는 방향(접선)을 봄
    }
    for (const im of Object.values(animals)) im.instanceMatrix.needsUpdate = true;
  });
  return mesh;
}

// ---------- 풍차 ----------
function windmillBody(M) {
  const { x, z, r, h } = FARM_WINDMILL;
  M.cyl(r * 0.62, r, h, CREAM, x, h / 2, z, 16);                    // 위로 좁아지는 몸통
  M.cyl(r * 1.02, r * 1.05, 0.35, STONE, x, 0.17, z, 16);           // 돌 받침
  M.geom(cone(), RED, x, h + 0.75, z, 0, r * 0.85, 1.5, r * 0.85);  // 빨간 고깔 지붕
  M.box(0.85, 1.4, 0.1, WOOD_DK, x, 0.7, z - r * 0.98);             // 문 (북쪽)
  M.box(0.55, 0.55, 0.08, '#bfe6f7', x, h * 0.62, z - r * 0.78);    // 창
  M.box(0.67, 0.67, 0.06, WOOD_DK, x, h * 0.62, z - r * 0.77);
  M.cyl(0.13, 0.13, 0.9, WOOD_DK, x, h + 0.1, z - r * 0.7, 10);     // 날개 축 받침 (세운 기둥)
}

// 풍차 날개: 축 하나에 날개 넷 (나무 살 + 크림 천) · 돌리기만 하는 따로 그린 판
function windmillSails(world) {
  const { x, z, r, h } = FARM_WINDMILL, S = new Merger();
  S.cyl(0.2, 0.2, 0.3, WOOD_DK, 0, 0, 0, 12);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
    S.box(0.12, 3.0, 0.08, WOOD_DK, -s * 1.5, c * 1.5, 0.05, 0, 0, a);            // 살
    S.box(0.7, 2.3, 0.04, CREAM, -s * 1.85 + c * 0.42, c * 1.85 + s * 0.42, 0.1, 0, 0, a);       // 천
    for (const t of [0.9, 1.6, 2.3]) S.box(0.75, 0.05, 0.05, WOOD_DK, -s * t + c * 0.42, c * t + s * 0.42, 0.13, 0, 0, a); // 가로 살
  }
  const g = new THREE.Group(); g.position.set(x, h + 0.15, z - r * 0.7 - 0.55); g.name = 'farm-windmill-sails';
  const mesh = S.build(vcMat()); mesh.castShadow = true;
  // 축이 z 방향이라 판은 xy 평면 (북쪽 −z 를 봄)
  g.add(mesh); world.scene.add(g);
  return mesh;
}

// ---------- 과수원 · 벌통 ----------
function orchard(M) {
  for (const [i, t] of FARM_ORCHARD.entries()) {
    M.cyl(0.13, 0.18, 1.3, '#8a5a32', t.x, 0.65, t.z, 10);
    M.sphere(1.0, LEAF, t.x, 1.95, t.z, 1, 0.9, 1);
    M.sphere(0.65, LEAF_LT, t.x + 0.45, 2.35, t.z - 0.25);
    M.sphere(0.6, LEAF_DK, t.x - 0.5, 1.75, t.z + 0.35);
    for (let k = 0; k < 7; k++) { // 잎 바깥으로 보이는 열매
      const a = k * 0.9 + i, y = 1.55 + ((k * 37) % 9) / 10;
      M.sphere(0.13, t.fruit, t.x + Math.cos(a) * 0.95, y, t.z + Math.sin(a) * 0.95);
    }
    M.sphere(0.12, t.fruit, t.x + 0.4, 0.1, t.z + 0.5, 1, 0.8, 1); // 떨어진 열매
  }
}

function beehive(M, { x, z }) {
  M.box(0.55, 0.2, 0.55, WOOD_DK, x, 0.1, z);
  for (let k = 0; k < 3; k++) M.box(0.5, 0.2, 0.5, k % 2 ? '#ffe08a' : WHITE, x, 0.3 + k * 0.21, z);
  M.box(0.66, 0.06, 0.66, RED, x, 0.95, z);
  M.box(0.16, 0.04, 0.02, '#3b2a1a', x, 0.27, z - 0.26); // 벌 드나드는 구멍
  for (let k = 0; k < 5; k++) { const a = k * 1.3; M.sphere(0.08, ['#ff8fb1', '#ffd166', '#b88cff'][k % 3], x + 0.55 + Math.cos(a) * 0.25, 0.12, z + Math.sin(a) * 0.3); }
}

// ---------- 장식 밭 · 허수아비 ----------
export function fieldRowX(i) {
  const f = FARM_DECOR_FIELD, w = (f.x1 - f.x0) / FARM_FIELD_ROWS;
  return f.x0 + w * (i + 0.5);
}
// 이랑 i 의 작물 단계: 0 씨앗 · 1 새싹 · 2 다 자람 (서 → 동으로 자라남)
export const fieldStage = (i) => Math.floor((i * 3) / FARM_FIELD_ROWS);

function field(M) {
  const f = FARM_DECOR_FIELD, w = (f.x1 - f.x0) / FARM_FIELD_ROWS, len = f.z1 - f.z0;
  M.box(f.x1 - f.x0 + 0.3, 0.04, len + 0.3, SOIL_DK, (f.x0 + f.x1) / 2, 0.02, (f.z0 + f.z1) / 2); // 고랑 (밭 바닥)
  for (let i = 0; i < FARM_FIELD_ROWS; i++) {
    const x = fieldRowX(i), stage = fieldStage(i);
    M.box(w * 0.68, 0.16, len, SOIL, x, 0.08, (f.z0 + f.z1) / 2); // 이랑
    for (let z = f.z0 + 0.45; z < f.z1 - 0.2; z += 0.85) {
      if (stage === 0) { M.sphere(0.09, SOIL_DK, x, 0.17, z, 1, 0.5, 1); M.sphere(0.03, LEAF_LT, x, 0.21, z); }
      else if (stage === 1) { for (const s of [-1, 1]) M.sphere(0.08, LEAF_LT, x + s * 0.07, 0.25, z, 1.4, 0.4, 0.8); M.cyl(0.015, 0.015, 0.12, LEAF, x, 0.2, z, 4); }
      else if (i % 2) { M.sphere(0.27, '#9fd86a', x, 0.36, z, 1, 0.85, 1); M.sphere(0.2, '#c6ec96', x, 0.44, z); } // 배추
      else { M.sphere(0.17, '#f08a24', x, 0.3, z, 1.2, 0.85, 1.2); M.sphere(0.12, LEAF, x + 0.15, 0.25, z + 0.12, 1, 0.4, 1); } // 호박
    }
  }
  // 밭 앞 작은 나무 팻말 셋 (단계마다)
  for (let s = 0; s < 3; s++) {
    const x = fieldRowX(s * 2) + w / 2, z = f.z1 + 0.45;
    M.box(0.06, 0.5, 0.06, WOOD_DK, x, 0.25, z);
    M.box(0.42, 0.26, 0.05, CREAM, x, 0.55, z);
    M.sphere(0.06 + s * 0.03, s === 0 ? SOIL_DK : s === 1 ? LEAF_LT : '#9fd86a', x, 0.56, z + 0.04, 1, 1, 0.4); // 팻말 그림: 씨앗 · 새싹 · 다 자람
  }
}

function scarecrow(M, { x, z }) {
  M.box(0.09, 1.7, 0.09, WOOD_DK, x, 0.85, z);
  M.box(1.3, 0.08, 0.08, WOOD_DK, x, 1.25, z);
  M.box(0.55, 0.6, 0.3, '#5b8fd6', x, 1.15, z);                     // 파란 셔츠
  M.box(0.16, 0.14, 0.1, '#e05a4c', x + 0.15, 1.25, z + 0.16);      // 덧댄 천
  for (const s of [-1, 1]) M.sphere(0.1, STRAW, x + s * 0.7, 1.25, z, 1.2, 0.8, 0.8); // 소매 밖 지푸라기
  M.sphere(0.23, '#f3d9a4', x, 1.68, z);                            // 머리 (자루)
  for (const s of [-1, 1]) M.sphere(0.03, '#3b2a1a', x + s * 0.08, 1.72, z + 0.21); // 얼굴은 남쪽(밭 밖 · 광장 쪽)
  M.cyl(0.42, 0.42, 0.04, STRAW_DK, x, 1.85, z, 16);                // 밀짚모자 챙
  M.geom(cone(), STRAW, x, 2.0, z, 0, 0.24, 0.3, 0.24);
  M.box(0.36, 0.04, 0.02, RED, x, 1.9, z + 0.2);
}

// ---------- 닭장 · 연못 · 사일로 · 건초 ----------
function coop(M) {
  const { x, z, w, d } = FARM_COOP;
  M.box(w, 1.2, d, RED, x, 0.75, z);
  for (const s of [-1, 1]) for (const sx of [-1, 1]) M.box(0.1, 0.3, 0.1, WOOD_DK, x + sx * (w / 2 - 0.1), 0.08, z + s * (d / 2 - 0.1)); // 다리
  for (const s of [-1, 1]) M.box(w + 0.3, 0.07, d * 0.62, WHITE, x, 1.62, z + s * d * 0.27, 0, s * 0.62); // 흰 지붕
  M.box(0.06, 1.1, d + 0.02, WHITE, x - w / 2 - 0.01, 0.75, z, 0, 0, 0); // 정면 테두리
  M.box(0.05, 0.6, 0.5, '#3b2a1a', x - w / 2 - 0.03, 0.55, z);           // 드나드는 문 (서쪽 · 마당 쪽)
  M.box(0.9, 0.05, 0.4, WOOD, x - w / 2 - 0.5, 0.2, z, 0, 0, -0.35);     // 경사로
  M.sphere(0.2, '#fff8e8', x - w / 2 - 0.9, 0.12, z + 0.9, 1, 0.5, 1);    // 바닥 모이 접시
}

function pond(M) {
  const { x, z, rx, rz } = FARM_POND;
  M.geom(cylH(), WATER, x, 0.03, z, 0, rx, 0.05, rz);
  M.geom(cylH(), '#7cc0e6', x - 0.4, 0.06, z - 0.3, 0, rx * 0.55, 0.01, rz * 0.45); // 하이라이트
  for (let k = 0; k < 26; k++) { // 돌 테두리
    const a = (k / 26) * Math.PI * 2;
    M.sphere(0.22 + (k % 3) * 0.04, k % 2 ? STONE : '#a9a49a', x + Math.cos(a) * (rx + 0.1), 0.06, z + Math.sin(a) * (rz + 0.1), 1.2, 0.55, 1);
  }
  for (const [lx, lz] of [[0.9, 0.5], [-1.4, -0.6], [1.6, -0.7]]) M.geom(cylH(), '#6fbf4a', x + lx, 0.07, z + lz, 0, 0.3, 0.015, 0.3); // 연잎
  M.sphere(0.07, '#ff8fb1', x + 0.9, 0.12, z + 0.5);
  for (const [a, n] of [[2.4, 5], [0.4, 4]]) for (let k = 0; k < n; k++) { // 갈대
    const ex = x + Math.cos(a) * (rx + 0.35) + (k - n / 2) * 0.13, ez = z + Math.sin(a) * (rz + 0.35) + (k % 2) * 0.12, hh = 0.7 + (k % 3) * 0.18;
    M.box(0.035, hh, 0.035, LEAF_DK, ex, hh / 2, ez);
    if (k % 2 === 0) M.sphere(0.05, '#8a5a32', ex, hh + 0.03, ez, 1, 2.2, 1);
  }
}

function silo(M) {
  const { x, z, r, h } = FARM_SILO;
  M.cyl(r, r, h, RED, x, h / 2, z, 16);
  for (const y of [0.9, 2.1, 3.3]) M.cyl(r + 0.03, r + 0.03, 0.1, WHITE, x, y, z, 16);
  M.sphere(r, '#d9dde2', x, h, z, 1, 0.75, 1);
  M.box(0.06, h - 0.4, 0.06, WHITE, x - r - 0.05, (h - 0.4) / 2 + 0.2, z, 0); // 사다리
  for (let y = 0.5; y < h - 0.3; y += 0.4) M.box(0.04, 0.04, 0.35, WHITE, x - r - 0.07, y, z);
  M.box(0.06, h - 0.4, 0.06, WHITE, x - r - 0.05, (h - 0.4) / 2 + 0.2, z + 0.3);
}

function hay(M, { x, z }, k = Math.round((x + z) * 10) % 2) {
  if (k) { // 둥근 건초 (누운 원기둥)
    M.geom(cylH(), STRAW, x, 0.5, z, 0, 0.5, 0.9, 0.5, Math.PI / 2);
    M.geom(cylH(), STRAW_DK, x, 0.5, z, 0, 0.35, 0.92, 0.35, Math.PI / 2);
  } else { // 네모 건초 둘 쌓기
    M.box(1.0, 0.45, 0.6, STRAW, x, 0.23, z);
    M.box(0.9, 0.42, 0.55, STRAW_DK, x + 0.05, 0.66, z, 0.3);
    for (const s of [-0.25, 0.25]) M.box(0.04, 0.46, 0.62, '#b88a3a', x + s, 0.23, z);
  }
}

// ---------- 동물 (원점 = 발 · +z 가 앞) ----------
function herd(world, geo, list, name) {
  const im = new THREE.InstancedMesh(geo, vcMat(), list.length);
  const o = new THREE.Object3D();
  list.forEach((a, i) => { o.position.set(a.x, 0, a.z); o.rotation.set(0, a.ry, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
  im.name = name; im.castShadow = true; im.frustumCulled = false;
  world.scene.add(im);
  return im;
}

function chickenGeo() {
  const M = new Merger();
  M.sphere(0.2, '#fffaf0', 0, 0.3, 0, 1, 0.85, 1.2);
  M.sphere(0.13, '#fffaf0', 0, 0.5, 0.17);
  M.sphere(0.05, '#ff6b6b', 0, 0.65, 0.17, 0.8, 1, 1.6); // 볏
  M.sphere(0.035, '#ff6b6b', 0, 0.42, 0.26, 0.8, 1.2, 0.8); // 턱볏
  M.box(0.06, 0.05, 0.1, '#ffb347', 0, 0.5, 0.31);          // 부리
  for (const s of [-1, 1]) M.sphere(0.022, '#2b1d14', s * 0.07, 0.54, 0.27);
  M.sphere(0.09, '#f1e6d0', 0, 0.4, -0.24, 0.8, 1.2, 1);     // 꼬리
  for (const s of [-1, 1]) { M.box(0.03, 0.16, 0.03, '#ffb347', s * 0.07, 0.08, 0); M.sphere(0.1, '#f6efe0', s * 0.17, 0.3, -0.02, 0.4, 0.7, 1); } // 다리 · 날개
  return M.geometry();
}

function sheepGeo() {
  const M = new Merger();
  for (const [x, y, z, r] of [[0, 0.5, 0, 0.36], [0.18, 0.55, 0.18, 0.24], [-0.18, 0.55, 0.18, 0.24], [0.18, 0.55, -0.2, 0.24], [-0.18, 0.55, -0.2, 0.24], [0, 0.72, 0, 0.26], [0, 0.5, -0.3, 0.22]]) M.sphere(r, '#fbf8f1', x, y, z); // 뭉게 털
  M.sphere(0.17, '#4a4140', 0, 0.62, 0.42, 0.9, 1, 1.15);     // 얼굴
  M.sphere(0.11, '#fbf8f1', 0, 0.78, 0.38);                   // 정수리 털
  for (const s of [-1, 1]) { M.sphere(0.06, '#4a4140', s * 0.17, 0.66, 0.38, 1.6, 0.6, 0.8); M.sphere(0.025, '#ffffff', s * 0.07, 0.66, 0.56); }
  for (const [x, z] of [[0.17, 0.18], [-0.17, 0.18], [0.17, -0.2], [-0.17, -0.2]]) M.box(0.08, 0.3, 0.08, '#4a4140', x, 0.15, z);
  return M.geometry();
}

function duckGeo() {
  const M = new Merger();
  M.sphere(0.2, '#fffaf0', 0, 0.08, 0, 1, 0.65, 1.3);
  M.sphere(0.12, '#fffaf0', 0, 0.27, 0.17);
  M.box(0.09, 0.04, 0.12, '#ffa63d', 0, 0.25, 0.32);
  for (const s of [-1, 1]) M.sphere(0.02, '#2b1d14', s * 0.06, 0.3, 0.26);
  M.sphere(0.07, '#fffaf0', 0, 0.16, -0.25, 0.8, 0.8, 1.2);
  return M.geometry();
}
