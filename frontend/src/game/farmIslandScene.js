import * as THREE from 'three';
import { box } from './world.js';
import { basic, rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { Merger, vcMat } from './city.js';
import { shopFront, FRONTS } from './shopFront.js';
import { buildFarmIslandDecor } from './farmIslandDecor.js';
import { buildFarmCountryside } from './farmIslandCountryside.js';
import { buildFarmIslandLights } from './farmIslandLights.js';
import { buildFarmRiver } from './farmIslandRiver.js';
import { FARM_PLAZA, FARM_TOWER, FARM_TOWER_DOOR, FARM_SHOP, FARM_SHOP_DOOR, FARM_SHOP_PIN, FARM_SHOW_FIELD, FARM_SHOW_CAMERA } from './farmIsland.js';

const WALL = '#f4efe2', TRIM = '#6E9E3A', GLASS = '#bfe6f7', FRAME = '#8a5a32';
export const FARM_TOWER_MIN_FLOORS = 1; // 서버 층 수를 받기 전(손님 · 로그인 전)에 보이는 높이 (한 층 16칸)

// 농장섬 겉모습: 농장 빌딩 · 농장 상점 · 지도 핀. 농부 NPC · 빌딩 출입구 E 는 farm.js(FarmField)
//  빌딩은 텃밭 층 수만큼 높아진다 (setFloors). 출입구는 광장 쪽(−z) 정면 가운데.
export function buildFarmIsland(world) {
  const s = world.scene;

  // 첫 튜토리얼 농장 장면: 밭 · 카메라 자리 · 그 사이 나무를 비움 (흩뿌린 나무가 카메라 앞을 가렸음)
  const F = FARM_SHOW_FIELD, C = FARM_SHOW_CAMERA;
  (world.viewClear ||= []).push({ x: F.x, z: F.z, r: 5 }, { x: C.x, z: C.z, r: 5 }, { x: (F.x + C.x) / 2, z: (F.z + C.z) / 2, r: 4 });

  const tower = new FarmTower(world);
  world.farmTower = tower;
  buildFarmShop(world);
  buildFarmIslandDecor(world); // 울타리 · 아치 · 장터 가판대 · 우물 · 벤치 · 수레 (farmIslandDecor.js)
  buildFarmCountryside(world); // 풍차 · 과수원 · 장식 밭 · 닭장 · 양 목장 · 연못 · 사일로 (farmIslandCountryside.js)
  buildFarmIslandLights(world); // 밤 가로등 · 광장 꼬마전구 줄 (farmIslandLights.js)
  buildFarmRiver(world); // 하천 다리 둘 · 둑 · 돌길 (farmIslandRiver.js · 물 칸은 farmIsland.js)

  // 지도 · 장소 라벨 · 검색용 핀 (광장 가운데)
  const px = (FARM_PLAZA.x0 + FARM_PLAZA.x1) / 2, pz = (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2;
  world.landmarkPins?.push({
    id: 'farm-island', name: '농장섬', x: px, z: pz,
    a: { x: px, z: pz, y: 2.5, hw: (FARM_PLAZA.x1 - FARM_PLAZA.x0) / 2, hd: (FARM_PLAZA.z1 - FARM_PLAZA.z0) / 2 }, // 라벨은 광장 위 (빌딩 정면을 가리지 않게)
  });
  world.landmarkPins?.push({
    id: 'farm-tower', name: '농장 빌딩', x: FARM_TOWER_DOOR.x, z: FARM_TOWER_DOOR.retZ,
    a: { x: FARM_TOWER.x, z: FARM_TOWER.z, y: FARM_TOWER_MIN_FLOORS * FARM_TOWER.floorHeight + 1, hw: FARM_TOWER.w / 2, hd: FARM_TOWER.d / 2 },
  });
}

// 농장 상점: 빨간 박공지붕 헛간 + 줄무늬 차양 + 채소 상자. 문 앞 E → 가게 안(farmShop.js, engine.enterShop)
//  선착장 흙길 동쪽 · 정면이 길 쪽(−x)
function buildFarmShop(world) {
  const { x, z, w, d, h } = FARM_SHOP, s = world.scene;
  const g = new THREE.Group(); g.name = 'farm-shop'; g.position.set(x, 0, z); s.add(g);
  // 동숲 상점 느낌 (shopFront.js): 크림 벽 · 빨간 금속 지붕 · 아치 간판 · 초록 줄무늬 차양 · 나무 데크 · 창에 채소
  //  키트는 정면이 +z 라 −90° 돌려 정면을 −x(흙길 쪽)로 · 키트의 폭 = d(z 방향), 깊이 = w(x 방향)
  const front = new THREE.Group(); front.rotation.y = -Math.PI / 2; g.add(front);
  const M = new Merger(), add = (o) => front.add(o);
  shopFront(M, add, {
    w: d, d: w, h: h - 0.2, wall: '#f7e9cf', wainscot: '#e6c99a', roof: '#c8553d', seam: '#9e3f2c',
    ...FRONTS.farmshop,
    sign: { text: '농장 상점', bg: '#fff6dc', fg: '#8a3f2a', rim: '#8a3f2a', deco: '✿ ❀ ✿', w: 2.8, h: 1.1 },
    items: [[['#e8413a', 'ball'], ['#9ad65a', 'ball'], ['#ff9e3d', 'ball']], [['#9ad65a', 'box'], ['#e8413a', 'box'], ['#ffd166', 'ball']]],
  });
  front.add(M.build(vcMat()));
  const fx = -w / 2;                                                              // 정면 = −x
  // 문 옆 채소 상자 (밖에서 보이는 진열)
  for (const [sz, c] of [[-2.2, '#e8413a'], [2.2, '#9ad65a']]) {
    box(0.8, 0.45, 0.8, '#c98a5b', fx - 0.8, 0.22, sz, g);
    box(0.65, 0.2, 0.65, c, fx - 0.8, 0.52, sz, g);
    world.addCollider({ type: 'c', x: x + fx - 0.8, z: z + sz, r: 0.45 });
  }
  for (const o of g.children) { o.castShadow = true; o.receiveShadow = true; }
  world.addCollider({ type: 'r', x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
  world.signSpots.push({ x, z, r: Math.hypot(w, d) / 2 + 0.5 });
  world.landmarkPins?.push({ ...FARM_SHOP_PIN }); // 지도 · 검색 핀 (farmIsland.js)
  world.interactables.push({ x: FARM_SHOP_DOOR.x, z: FARM_SHOP_DOOR.z, r: 1.5, label: '농장 상점 들어가기', kind: 'shop', shop: 'farmshop', mapSearch: false,
    ret: [FARM_SHOP_DOOR.retX, FARM_SHOP_DOOR.z], retYaw: -Math.PI / 2 }); // 나오면 흙길(−x) 쪽을 봄
}

// 농장 빌딩: 층마다 크림색 벽 + 앞뒤 · 옆 유리창(안의 초록 텃밭이 비침) + 초록 띠, 꼭대기 유리 온실 지붕
//  디테일 (2026-11-06): 돌 받침 · 모서리 기둥 · 창틀 십자살 · 나무 덧창 · 창 밑 꽃 상자 · 출입구 벽등 · 화분 · 발판 · 차양 물결 · 온실 뼈대와 화분
//  밤: 창 · 유리문 · 온실 안에 따뜻한 불이 켜짐 (world.nightHooks, 노을·밤 정도 k) · 출입구 벽등 빛 번짐 (glowSpots)
const IRON = '#3b3330', SILL = '#a8743f', SHUTTER = '#c9905a', STONE = '#c8c0b2', STONE_DK = '#a9a194', PILLAR = '#e6dcc6';
const WIN_LIT = '#ffd98a', ROOF_LIT = '#ffe6a8';
const PLANTER_FLOWERS = ['#ff7fa8', '#ffd166', '#ffffff', '#ff9e5e', '#c9a7ff'];
// 출입구 벽등 자리 (빌딩 로컬: 문 양옆 · 정면 벽에서 조금 앞)
export const FARM_TOWER_DOOR_LAMPS = Object.freeze([-1, 1].map((s) => Object.freeze([s * 1.65, 2.0, -FARM_TOWER.d / 2 - 0.22])));
// 문 옆 화분 자리 (빌딩 로컬)
const DOOR_POTS = [-1, 1].map((s) => [s * 2.35, -FARM_TOWER.d / 2 - 0.45]);
// 한 층 창 자리: [로컬 x, 로컬 z, 면 방향 ry] · 앞뒤 넷씩 + 옆 둘씩 (1층 정면 가운데 둘은 출입구)
export function farmTowerWindows(floor) {
  const { w, d } = FARM_TOWER, out = [];
  for (const side of [-1, 1]) for (let k = 0; k < 4; k++) {
    const wx = -w / 2 + 1.5 + k * ((w - 3) / 3);
    if (floor === 0 && side < 0 && Math.abs(wx) < 2) continue;
    out.push([wx, side * (d / 2), side < 0 ? Math.PI : 0]);
  }
  for (const side of [-1, 1]) for (const wz of [-1.9, 1.9]) out.push([side * (w / 2), wz, side * Math.PI / 2]);
  return out;
}

export class FarmTower {
  constructor(world) {
    const { x, z, w, d } = FARM_TOWER;
    this.group = new THREE.Group(); this.group.name = 'farm-tower';
    this.group.position.set(x, 0, z);
    world.scene.add(this.group);
    world.addCollider({ type: 'r', x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
    for (const [px, pz] of DOOR_POTS) world.addCollider({ type: 'c', x: x + px, z: z + pz, r: 0.3 });
    world.signSpots.push({ x, z, r: Math.hypot(w, d) / 2 + 0.5 }); // 빌딩 자리에 표지판 · 나무가 나지 않게
    // 밤 불빛 재질: 낮엔 숨기고 노을·밤이 되면 불투명도가 올라감 (층을 다시 지어도 같은 재질)
    this.litMat = basic({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false });
    this.litMat.defines = { NO_GRADE: '' }; // 불빛 색은 노을 보정에서 빼기
    this.lit = null;
    this.night = 0;
    (world.nightHooks ||= []).push((k) => this.setNight(k));
    for (const [lx, ly, lz] of FARM_TOWER_DOOR_LAMPS) (world.glowSpots ||= []).push([x + lx, ly, z + lz, 1.8, '#ffb867', [x + lx, z + lz]]);
    this.floors = 0;
    this.setFloors(FARM_TOWER_MIN_FLOORS);
  }

  setNight(k) {
    this.night = k;
    this.litMat.opacity = k * 0.92;
    if (this.lit) this.lit.visible = k > 0.01;
  }

  setFloors(n) {
    n = Math.max(FARM_TOWER_MIN_FLOORS, Math.floor(n) || 0);
    if (n === this.floors) return;
    this.floors = n;
    const g = this.group, { w, d, floorHeight: H } = FARM_TOWER;
    for (const c of [...g.children]) { // 모양 · 재질은 공유 캐시 (rbox · toonMat) — 버리지 않음 · 합친 디테일 · 불빛 모양만 버림
      if (c.name === 'farm-tower-detail' || c.name === 'farm-tower-lights') c.geometry.dispose();
      g.remove(c);
    }
    const front = -d / 2, M = new Merger(), L = new Merger(); // M: 디테일 (툰) · L: 밤 불빛 (litMat)
    for (let f = 0; f < n; f++) {
      const y0 = f * H;
      box(w, H, d, WALL, 0, y0 + H / 2, 0, g);
      box(w + 0.1, 0.18, d + 0.1, TRIM, 0, y0 + H - 0.09, 0, g);                       // 층 띠
      farmTowerWindows(f).forEach(([wx, wz, ry], i) => windowAt(M, L, wx, y0 + 1.35, wz, ry, f * 13 + i));
    }
    // 모서리 기둥 · 1층 돌 받침 (정면은 출입구 자리를 비움)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.box(0.36, n * H, 0.36, PILLAR, sx * w / 2, n * H / 2, sz * d / 2);
    const plinth = (len, x, z, ry) => { M.box(len, 0.42, 0.12, STONE, x, 0.21, z, ry); M.box(len + 0.04, 0.06, 0.16, STONE_DK, x, 0.44, z, ry); };
    plinth(w + 0.24, 0, d / 2 + 0.06, 0);
    for (const s of [-1, 1]) plinth(d + 0.24, s * (w / 2 + 0.06), 0, Math.PI / 2);
    const seg = w / 2 + 0.12 - 1.3;
    for (const s of [-1, 1]) plinth(seg, s * (1.3 + seg / 2), front - 0.06, 0);
    // 출입구: 유리문 두 짝 + 차양 + 간판
    box(2.4, 2.3, 0.1, FRAME, 0, 1.15, front - 0.03, g);
    for (const sx of [-1, 1]) box(1.05, 2.1, 0.08, GLASS, sx * 0.55, 1.05, front - 0.08, g);
    L.box(2.0, 1.9, 0.01, WIN_LIT, 0, 1.05, front - 0.13);                                // 밤: 유리문 너머 불빛
    for (const sx of [-1, 1]) M.box(0.05, 0.42, 0.05, '#e8d8b0', sx * 0.14, 1.05, front - 0.16); // 문 손잡이
    box(3.2, 0.12, 1.0, TRIM, 0, 2.5, front - 0.5, g);
    for (let i = 0; i < 5; i++) M.box(0.32, 0.02, 1.0, '#fff4dc', -1.28 + i * 0.64, 2.565, front - 0.5);  // 차양 줄무늬
    for (let i = 0; i < 9; i++) M.sphere(0.18, i % 2 ? '#fff4dc' : TRIM, -1.42 + i * 0.355, 2.44, front - 1.0, 1, 0.55, 0.35); // 차양 앞 물결
    for (const sx of [-1, 1]) M.box(0.07, 0.07, 0.95, FRAME, sx * 1.45, 2.22, front - 0.42, 0, 0.55);   // 차양 받침대
    for (const [lx, ly, lz] of FARM_TOWER_DOOR_LAMPS) {                                   // 출입구 벽등 (쇠 팔 + 유리 등 + 지붕)
      M.box(0.05, 0.05, 0.2, IRON, lx, ly + 0.28, lz + 0.1);
      M.box(0.18, 0.26, 0.18, '#ffe7a8', lx, ly, lz);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.box(0.025, 0.28, 0.025, IRON, lx + dx * 0.09, ly, lz + dz * 0.09);
      M.box(0.24, 0.04, 0.24, IRON, lx, ly + 0.15, lz); M.box(0.12, 0.07, 0.12, IRON, lx, ly + 0.2, lz); M.box(0.2, 0.03, 0.2, IRON, lx, ly - 0.14, lz);
      L.box(0.2, 0.24, 0.2, '#ffcf7a', lx, ly, lz);
    }
    M.box(1.9, 0.02, 0.75, '#b5533c', 0, 0.01, front - 0.55); M.box(1.6, 0.025, 0.5, '#d9a066', 0, 0.012, front - 0.55); // 발판
    for (const [px, pz] of DOOR_POTS) {                                                   // 문 옆 둥근 나무 화분
      M.cyl(0.3, 0.22, 0.46, '#d0784a', px, 0.23, pz, 14); M.cyl(0.32, 0.32, 0.06, '#b9653c', px, 0.45, pz, 14);
      M.sphere(0.36, '#5fa845', px, 0.82, pz, 1, 0.95, 1); M.sphere(0.24, '#6fbf4a', px, 1.12, pz);
      for (let i = 0; i < 6; i++) { const a = i * 1.05 + px; M.sphere(0.055, PLANTER_FLOWERS[i % 5], px + Math.cos(a) * 0.33, 0.78 + (i % 3) * 0.13, pz + Math.sin(a) * 0.33); }
    }
    const sign = new THREE.Mesh(rbox(3.4, 0.6, 0.1), toonMat({ map: signTexture('🌱 농장 빌딩', { w: 220, h: 40, size: 22, bg: '#fff6dc', fg: '#4f7a2a' }) }));
    sign.position.set(0, Math.min(n * H - 0.5, H + 0.4), front - 0.1); sign.rotation.y = Math.PI; g.add(sign);
    // 꼭대기: 유리 온실 (나무 뼈대 · 안에 작물 화단 · 밤엔 안이 따뜻하게 켜짐)
    const top = n * H, gw = w - 2, gd = d - 2;
    box(w - 1, 0.12, d - 1, TRIM, 0, top + 0.06, 0, g);
    box(gw, 1.2, gd, (this.ghMat ||= toonMat(GLASS, { transparent: true, opacity: 0.6, depthWrite: false })), 0, top + 0.7, 0, g);
    box(w - 1.8, 0.1, 0.1, FRAME, 0, top + 1.32, 0, g);
    for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) M.box(0.07, 1.22, 0.07, FRAME, -gw / 2 + (gw * i) / 6, top + 0.7, s * gd / 2);
    for (let i = 1; i < 4; i++) for (const s of [-1, 1]) M.box(0.07, 1.22, 0.07, FRAME, s * gw / 2, top + 0.7, -gd / 2 + (gd * i) / 4);
    for (let i = 0; i <= 6; i++) M.box(0.06, 0.06, gd, FRAME, -gw / 2 + (gw * i) / 6, top + 1.31, 0);
    for (const s of [-1, 1]) { M.box(gw, 0.07, 0.07, FRAME, 0, top + 1.31, s * gd / 2); M.box(0.07, 0.07, gd, FRAME, s * gw / 2, top + 1.31, 0); }
    for (const rz of [-1.6, 0, 1.6]) {                                                    // 온실 안 작물 화단
      M.box(gw - 1.2, 0.28, 0.6, SILL, 0, top + 0.26, rz);
      for (let i = 0; i < 9; i++) {
        const px = -(gw - 1.6) / 2 + ((gw - 1.6) * i) / 8;
        M.sphere(0.2, i % 2 ? '#5fa845' : '#6fbf4a', px, top + 0.55, rz, 1, 0.9, 1);
        if (i % 3 === 1) M.sphere(0.06, '#e8413a', px + 0.12, top + 0.56, rz - 0.12);
      }
    }
    for (let i = 1; i < 6; i++) L.box(0.14, 0.06, gd - 0.6, ROOF_LIT, -gw / 2 + (gw * i) / 6, top + 1.24, 0); // 밤: 지붕 뼈대 밑 식물 조명 줄
    const detail = M.build(vcMat()); detail.name = 'farm-tower-detail'; g.add(detail);
    for (const o of g.children) { o.castShadow = true; o.receiveShadow = true; }
    this.lit = L.build(this.litMat); this.lit.name = 'farm-tower-lights';
    this.lit.castShadow = false; this.lit.receiveShadow = false; this.lit.renderOrder = 2;
    g.add(this.lit);
    this.setNight(this.night);
  }
}

// 창 하나: 창틀 · 유리 · 텃밭 초록 · 십자 창살 · 덧창 둘 · 창턱 · 꽃 상자 · 밤 불빛 (면 방향 ry · 바깥 = (sin ry, cos ry))
function windowAt(M, L, wx, y, wz, ry, seed) {
  const nx = Math.sin(ry), nz = Math.cos(ry), tx = Math.cos(ry), tz = -Math.sin(ry);
  const at = (u, o) => [wx + tx * u + nx * o, wz + tz * u + nz * o];
  const put = (bw, bh, bd, c, u, dy, o) => { const [px, pz] = at(u, o); M.box(bw, bh, bd, c, px, y + dy, pz, ry); };
  put(1.8, 1.1, 0.06, FRAME, 0, 0, 0.02);
  put(1.6, 0.95, 0.06, GLASS, 0, 0, 0.05);
  { const [px, pz] = at(0, 0.088); L.box(1.56, 0.9, 0.012, seed % 3 ? WIN_LIT : '#ffcf7a', px, y, pz, ry); }
  put(1.5, 0.22, 0.06, '#6fbf4a', 0, -0.37, 0.11);                                       // 창 너머 텃밭 초록
  put(0.06, 0.95, 0.05, FRAME, 0, 0, 0.12); put(1.6, 0.06, 0.05, FRAME, 0, 0.12, 0.12);  // 십자 창살
  for (const s of [-1, 1]) {                                                            // 나무 덧창 (가로 살)
    put(0.34, 1.1, 0.05, SHUTTER, s * 1.1, 0, 0.05);
    for (const dy of [-0.3, -0.1, 0.1, 0.3]) put(0.28, 0.035, 0.02, SILL, s * 1.1, dy, 0.085);
  }
  put(2.0, 0.08, 0.28, SILL, 0, -0.57, 0.14);                                            // 창턱
  put(1.7, 0.24, 0.26, '#8f5f33', 0, -0.73, 0.2);                                        // 꽃 상자
  for (let i = 0; i < 7; i++) {
    const u = -0.72 + i * 0.24, [px, pz] = at(u, 0.22);
    M.sphere(0.11, i % 2 ? '#5fa845' : '#4f9a3a', px, y - 0.56, pz, 1, 0.8, 1);
    const [fx, fz] = at(u + 0.05, 0.3); M.sphere(0.06, PLANTER_FLOWERS[(seed + i) % 5], fx, y - 0.5 + (i % 2) * 0.05, fz);
  }
}
