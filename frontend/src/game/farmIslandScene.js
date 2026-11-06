import * as THREE from 'three';
import { box } from './world.js';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { Merger, vcMat } from './city.js';
import { shopFront, FRONTS } from './shopFront.js';
import { buildFarmIslandDecor } from './farmIslandDecor.js';
import { buildFarmCountryside } from './farmIslandCountryside.js';
import { buildFarmIslandLights } from './farmIslandLights.js';
import { buildFarmRiver } from './farmIslandRiver.js';
import { FARM_PIER, FARM_PLAZA, FARM_TOWER, FARM_TOWER_DOOR, FARM_SHOP, FARM_SHOP_DOOR, FARM_SHOW_FIELD, FARM_SHOW_CAMERA } from './farmIsland.js';

const WALL = '#f4efe2', TRIM = '#6E9E3A', GLASS = '#bfe6f7', FRAME = '#8a5a32';
export const FARM_TOWER_MIN_FLOORS = 1; // 서버 층 수를 받기 전(손님 · 로그인 전)에 보이는 높이 (한 층 16칸)

// 농장섬 겉모습: 선착장 환영 표지판 · 농장 빌딩 · 농장 상점 · 지도 핀. 농부 NPC · 빌딩 출입구 E 는 farm.js(FarmField)
//  빌딩은 텃밭 층 수만큼 높아진다 (setFloors). 출입구는 광장 쪽(−z) 정면 가운데.
export function buildFarmIsland(world) {
  const s = world.scene;

  // 선착장에서 내리면 바로 보이는 표지판 (길 오른쪽)
  const sx = FARM_PIER.x + 2.2, sz = FARM_PIER.shore + 1.5;
  const sign = new THREE.Mesh(rbox(1.8, 0.5, 0.08), toonMat({ map: signTexture('농장섬', { w: 112, h: 30, size: 15, bg: '#5c8a3a', fg: '#fff6dc' }) }));
  sign.position.set(sx, 1.5, sz); sign.rotation.y = Math.PI; s.add(sign);
  box(0.1, 1.5, 0.1, '#8a9096', sx, 0.75, sz, s);
  world.addCollider({ type: 'c', x: sx, z: sz, r: 0.12 });
  world.signSpots.push({ x: sx, z: sz });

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
  world.interactables.push({ x: FARM_SHOP_DOOR.x, z: FARM_SHOP_DOOR.z, r: 1.5, label: '농장 상점 들어가기', kind: 'shop', shop: 'farmshop',
    ret: [FARM_SHOP_DOOR.retX, FARM_SHOP_DOOR.z], retYaw: -Math.PI / 2 }); // 나오면 흙길(−x) 쪽을 봄
}

// 농장 빌딩: 층마다 크림색 벽 + 앞뒤 유리창(안의 초록 텃밭이 비침) + 초록 띠, 꼭대기 유리 온실 지붕
export class FarmTower {
  constructor(world) {
    const { x, z, w, d } = FARM_TOWER;
    this.group = new THREE.Group(); this.group.name = 'farm-tower';
    this.group.position.set(x, 0, z);
    world.scene.add(this.group);
    world.addCollider({ type: 'r', x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
    world.signSpots.push({ x, z, r: Math.hypot(w, d) / 2 + 0.5 }); // 빌딩 자리에 표지판 · 나무가 나지 않게
    this.floors = 0;
    this.setFloors(FARM_TOWER_MIN_FLOORS);
  }

  setFloors(n) {
    n = Math.max(FARM_TOWER_MIN_FLOORS, Math.floor(n) || 0);
    if (n === this.floors) return;
    this.floors = n;
    const g = this.group, { w, d, floorHeight: H } = FARM_TOWER;
    for (const c of [...g.children]) g.remove(c); // 모양 · 재질은 공유 캐시 (rbox · toonMat) — 버리지 않음
    const front = -d / 2;
    for (let f = 0; f < n; f++) {
      const y0 = f * H;
      box(w, H, d, WALL, 0, y0 + H / 2, 0, g);
      box(w + 0.1, 0.18, d + 0.1, TRIM, 0, y0 + H - 0.09, 0, g);                       // 층 띠
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const wx = -w / 2 + 1.5 + k * ((w - 3) / 3);
          if (f === 0 && side < 0 && Math.abs(wx) < 2) continue;                         // 1층 정면 가운데 = 출입구
          box(1.8, 1.1, 0.06, FRAME, wx, y0 + 1.35, side * (d / 2 + 0.02), g);
          box(1.6, 0.95, 0.06, GLASS, wx, y0 + 1.35, side * (d / 2 + 0.05), g);
          box(1.5, 0.22, 0.06, '#6fbf4a', wx, y0 + 0.98, side * (d / 2 + 0.07), g);        // 창 너머 텃밭 초록
        }
      }
    }
    // 출입구: 유리문 두 짝 + 차양 + 간판
    box(2.4, 2.3, 0.1, FRAME, 0, 1.15, front - 0.03, g);
    for (const sx of [-1, 1]) box(1.05, 2.1, 0.08, GLASS, sx * 0.55, 1.05, front - 0.08, g);
    box(3.2, 0.12, 1.0, TRIM, 0, 2.5, front - 0.5, g);
    const sign = new THREE.Mesh(rbox(3.4, 0.6, 0.1), toonMat({ map: signTexture('🌱 농장 빌딩', { w: 220, h: 40, size: 22, bg: '#fff6dc', fg: '#4f7a2a' }) }));
    sign.position.set(0, Math.min(n * H - 0.5, H + 0.4), front - 0.1); sign.rotation.y = Math.PI; g.add(sign);
    // 꼭대기: 유리 온실
    const top = n * H;
    box(w - 1, 0.12, d - 1, TRIM, 0, top + 0.06, 0, g);
    box(w - 2, 1.2, d - 2, toonMat(GLASS, { transparent: true, opacity: 0.6 }), 0, top + 0.7, 0, g);
    box(w - 1.8, 0.1, 0.1, FRAME, 0, top + 1.32, 0, g);
    for (const o of g.children) { o.castShadow = true; o.receiveShadow = true; }
  }
}
