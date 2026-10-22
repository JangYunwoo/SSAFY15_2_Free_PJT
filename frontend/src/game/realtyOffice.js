// ============================================================
//  🏘️ 서울섬 부동산 건물 (내 집 북쪽 빈 잔디 · 동대문구 쪽) — 문 앞 E → 가게 안(Interior 'realty', 복덕방 너구리)
//  너구리에게 말 걸면 부동산 창(components/RealtyShop.jsx): 집 · 아파트 · 오피스텔 · 농장 빌딩 텃밭 분양 · 내 부동산
//  랜드마크(seoulMap LANDMARKS)로 넣으면 도로망(roads.json) · 길가 장식이 다시 만들어져서, 농장 상점처럼 따로 세운다.
//  자리: realtyOfficeSite.js
// ============================================================
import * as THREE from 'three';
import { box } from './world.js';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { REALTY_OFFICE, REALTY_DOOR } from './realtyOfficeSite.js';

export function buildRealtyOffice(world) {
  const { x, z, w, d, h } = REALTY_OFFICE, s = world.scene;
  const g = new THREE.Group(); g.name = 'realty-office'; g.position.set(x, 0, z); s.add(g);
  box(w + 1.6, 0.1, d + 2.6, '#e8dcc8', 0, 0.05, 0.5, g);                          // 앞마당 돌바닥
  box(w, h, d, '#eef5ec', 0, h / 2 + 0.1, 0, g);
  box(w + 0.12, 0.18, d + 0.12, '#5b8c6f', 0, h + 0.1, 0, g);                       // 처마 띠
  // 모임지붕 (낮은 피라미드 두 단)
  box(w + 0.5, 0.35, d + 0.5, '#5b8c6f', 0, h + 0.38, 0, g);
  box(w - 0.6, 0.35, d - 0.8, '#6f9f82', 0, h + 0.7, 0, g);
  const front = d / 2;
  // 문 + 차양 + 창(매물 전단)
  box(1.0, 1.6, 0.1, '#5b8c6f', 0, 0.9, front + 0.02, g);
  box(0.06, 0.06, 0.06, '#ffd166', 0.32, 0.9, front + 0.09, g);
  for (let i = 0; i < 5; i++) box(0.5, 0.08, 0.6, i % 2 ? '#ffffff' : '#8fc0a9', -1.0 + i * 0.5, 1.95, front + 0.3, g);
  for (const sx of [-1.6, 1.6]) {
    box(1.1, 0.9, 0.06, '#8a5a32', sx, 1.25, front + 0.02, g);
    box(0.95, 0.75, 0.06, '#e6f6ff', sx, 1.25, front + 0.05, g);
    for (const [dx, col] of [[-0.22, '#ff8fa3'], [0.22, '#6e9e3a']]) { box(0.3, 0.38, 0.02, '#ffffff', sx + dx, 1.25, front + 0.09, g); box(0.2, 0.12, 0.02, col, sx + dx, 1.32, front + 0.1, g); }
  }
  const sign = new THREE.Mesh(rbox(2.8, 0.5, 0.1), toonMat({ map: signTexture('🏘️ 서울섬 부동산', { w: 180, h: 32, size: 17, bg: '#fff6dc', fg: '#3f6b52' }) }));
  sign.position.set(0, h - 0.2, front + 0.08); g.add(sign);
  // 문 옆 입간판
  box(0.06, 0.8, 0.06, '#8a5a32', 2.0, 0.4, front + 1.0, g);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), toonMat({ map: signTexture('매물 · 텃밭 분양', { w: 110, h: 34, size: 13, bg: '#fff6dc', fg: '#5b8c6f' }) }));
  board.position.set(2.0, 0.95, front + 1.04); g.add(board);
  for (const o of g.children) { o.castShadow = true; o.receiveShadow = true; }

  world.addCollider({ type: 'r', x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
  world.addCollider({ type: 'c', x: x + 2.0, z: z + front + 1.0, r: 0.15 });
  world.signSpots.push({ x, z, r: Math.hypot(w, d) / 2 + 0.8 }); // 건물 자리에 나무 · 가로등이 나지 않게
  const door = { x: REALTY_DOOR.x, z: REALTY_DOOR.z, r: 1.5, label: '서울섬 부동산 들어가기', kind: 'shop', shop: 'realty', ret: [REALTY_DOOR.x, REALTY_DOOR.retZ], retYaw: 0 };
  world.interactables.push(door);
  world.shopDoors ||= {};
  world.shopDoors.realty = door;
  world.landmarkPins?.push({ id: 'realty-office', name: '🏘️ 서울섬 부동산', x: REALTY_DOOR.x, z: REALTY_DOOR.retZ, a: { x, z, y: h + 1.2, hw: w / 2, hd: d / 2 } });
}
