import * as THREE from 'three';
import { box } from './world.js';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { FARM_ISLAND, FARM_PIER, FARM_PLAZA, FARM_PLOT_SITES, FARM_PLOT_W, FARM_PLOT_D } from './farmIsland.js';

const BORDER = '#8a5a32';

// 농장섬 겉모습: 선착장 환영 표지판 · 밭 둘레 나무 테두리 · 지도 핀. 작물 · 농부 NPC는 농사 기능이 붙을 때 얹는다.
export function buildFarmIsland(world) {
  const s = world.scene;

  // 선착장에서 내리면 바로 보이는 표지판 (길 오른쪽)
  const sx = FARM_PIER.x + 2.2, sz = FARM_PIER.shore + 1.5;
  const sign = new THREE.Mesh(rbox(1.8, 0.5, 0.08), toonMat({ map: signTexture('농장섬', { w: 112, h: 30, size: 15, bg: '#5c8a3a', fg: '#fff6dc' }) }));
  sign.position.set(sx, 1.5, sz); sign.rotation.y = Math.PI; s.add(sign);
  box(0.1, 1.5, 0.1, '#8a9096', sx, 0.75, sz, s);
  world.addCollider({ type: 'c', x: sx, z: sz, r: 0.12 });
  world.signSpots.push({ x: sx, z: sz });

  // 밭 둘레 낮은 나무 테두리 (걸어서 넘어갈 수 있게 충돌은 없음)
  for (const p of FARM_PLOT_SITES) {
    const hw = FARM_PLOT_W / 2, hd = FARM_PLOT_D / 2;
    box(FARM_PLOT_W, 0.12, 0.12, BORDER, p.x, 0.06, p.z - hd, s);
    box(FARM_PLOT_W, 0.12, 0.12, BORDER, p.x, 0.06, p.z + hd, s);
    box(0.12, 0.12, FARM_PLOT_D, BORDER, p.x - hw, 0.06, p.z, s);
    box(0.12, 0.12, FARM_PLOT_D, BORDER, p.x + hw, 0.06, p.z, s);
    world.signSpots.push({ x: p.x, z: p.z, r: Math.hypot(hw, hd) + 0.5 });
  }

  // 지도 · 장소 라벨 · 검색용 핀 (광장 가운데)
  const px = (FARM_PLAZA.x0 + FARM_PLAZA.x1) / 2, pz = (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2;
  world.landmarkPins?.push({
    id: 'farm-island', name: '농장섬', x: px, z: pz,
    a: { x: FARM_ISLAND.x, z: FARM_ISLAND.z, y: 2.5, hw: (FARM_PLAZA.x1 - FARM_PLAZA.x0) / 2, hd: (FARM_PLAZA.z1 - FARM_PLAZA.z0) / 2 },
  });
}
