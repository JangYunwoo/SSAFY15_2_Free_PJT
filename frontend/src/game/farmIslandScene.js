import * as THREE from 'three';
import { box } from './world.js';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { FARM_PIER, FARM_PLAZA, FARM_TOWER, FARM_TOWER_DOOR } from './farmIsland.js';

const WALL = '#f4efe2', TRIM = '#6E9E3A', GLASS = '#bfe6f7', FRAME = '#8a5a32';
export const FARM_TOWER_MIN_FLOORS = 2; // 서버 층 수를 받기 전(손님 · 로그인 전)에 보이는 높이

// 농장섬 겉모습: 선착장 환영 표지판 · 농장 빌딩 · 지도 핀. 농부 NPC · 출입구 E 는 farm.js(FarmField)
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

  const tower = new FarmTower(world);
  world.farmTower = tower;

  // 지도 · 장소 라벨 · 검색용 핀 (광장 가운데)
  const px = (FARM_PLAZA.x0 + FARM_PLAZA.x1) / 2, pz = (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2;
  world.landmarkPins?.push({
    id: 'farm-island', name: '농장섬', x: px, z: pz,
    a: { x: px, z: pz, y: 2.5, hw: (FARM_PLAZA.x1 - FARM_PLAZA.x0) / 2, hd: (FARM_PLAZA.z1 - FARM_PLAZA.z0) / 2 }, // 라벨은 광장 위 (빌딩 정면을 가리지 않게)
  });
  world.landmarkPins?.push({
    id: 'farm-tower', name: '🌱 농장 빌딩', x: FARM_TOWER_DOOR.x, z: FARM_TOWER_DOOR.retZ,
    a: { x: FARM_TOWER.x, z: FARM_TOWER.z, y: FARM_TOWER_MIN_FLOORS * FARM_TOWER.floorHeight + 1, hw: FARM_TOWER.w / 2, hd: FARM_TOWER.d / 2 },
  });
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
