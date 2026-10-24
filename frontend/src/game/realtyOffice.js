// ============================================================
//  🏘️ 서울섬 부동산 건물 (내 집 북쪽 빈 잔디) — 문 앞 E → 가게 안(Interior 'realty', 복덕방 너구리)
//  너구리에게 말 걸면 부동산 창(components/RealtyShop.jsx): 집 · 아파트 · 오피스텔 · 농장 빌딩 텃밭 분양 · 내 부동산
//  랜드마크(seoulMap LANDMARKS)로 넣으면 도로망(roads.json) · 길가 장식이 다시 만들어져서, 농장 상점처럼 따로 세운다.
//  자리: realtyOfficeSite.js
// ============================================================
import * as THREE from 'three';
import { box } from './world.js';
import { REALTY_OFFICE, REALTY_DOOR } from './realtyOfficeSite.js';
import { Merger, vcMat } from './city.js';
import { shopFront, planterBox, easel } from './shopFront.js';

export function buildRealtyOffice(world) {
  const { x, z, w, d, h } = REALTY_OFFICE, s = world.scene;
  const g = new THREE.Group(); g.name = 'realty-office'; g.position.set(x, 0, z); s.add(g);
  box(w + 1.6, 0.1, d + 2.6, '#e8dcc8', 0, 0.05, 0.5, g);                          // 앞마당 돌바닥
  // 동숲 상점 느낌 (shopFront.js): 분홍 벽 · 민트 금속 지붕 · 분홍 아치 간판 · 민트 물결 차양 · X 살 쌍여닫이 문 · 창에 매물 전단
  const M = new Merger(), add = (o) => g.add(o);
  const { front } = shopFront(M, add, {
    w, d, h: h - 0.2, wall: '#f4bfb3', wainscot: '#e9a093', roof: '#6fb8a3', seam: '#4e9682', trim: '#fffaf3',
    door: '#3f5d8a', doorStyle: 'x', glass: '#e6f6ff', awnings: ['#8fd6c0', '#ffffff'], bunting: false,
    sign: { text: '서울섬 부동산', bg: '#f4a6b6', fg: '#fff6dc', rim: '#d9788b', deco: '⌂', w: 2.7, h: 1.05 },
    items: [[['#ff8fa3', 'tall'], ['#6e9e3a', 'tall']], [['#7bc8f6', 'tall'], ['#ffd166', 'tall']]],
  });
  planterBox(M, { x: -1.95, z: front + 0.6, w: 1.0 });
  easel(M, add, { x: 2.0, z: front + 0.9, text: '매물 · 텃밭\n분양 중' }); // 입간판 (충돌체는 아래 그대로)
  g.add(M.build(vcMat()));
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
