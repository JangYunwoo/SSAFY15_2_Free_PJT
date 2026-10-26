import * as THREE from 'three';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import {
  PROPERTY_CLASS_LAYOUTS, PROPERTY_LOTS, PROPERTY_SCALE, mapParcelsToLots,
  propertyLotBounds, propertyLotDoor, propertyLotPoint, propertyStatusDisplay,
} from '../data/propertyLots.js';

const STATUS_COLORS = { available: '#ffd166', mine: '#7fcb98' };

function mesh(group, w, h, d, color, x, y, z) {
  const object = new THREE.Mesh(rbox(w, h, d), toonMat(color));
  object.position.set(x, y, z);
  object.castShadow = object.receiveShadow = true;
  group.add(object);
  return object;
}

function garage(group) {
  mesh(group, 3.8, 0.18, 2.8, '#d7c8ac', 0, 0.09, 0);
  mesh(group, 3.6, 2.15, 2.55, '#f0c987', 0, 1.17, 0);
  mesh(group, 3.85, 0.28, 2.85, '#c76b55', 0, 2.38, 0);
  for (const x of [-0.92, 0.92]) {
    mesh(group, 1.5, 1.45, 0.09, '#e9eef0', x, 0.88, 1.32);
    for (const y of [0.45, 0.85, 1.25]) mesh(group, 1.38, 0.035, 0.02, '#9aa8ad', x, y, 1.38);
  }
  mesh(group, 0.28, 0.52, 0.2, '#ffd166', 0, 2.0, 1.37);
}

function workshop(group) {
  mesh(group, 5.0, 0.2, 3.4, '#c7bca8', 0, 0.1, 0);
  mesh(group, 4.8, 2.6, 3.15, '#8eb5aa', 0, 1.4, 0);
  mesh(group, 5.1, 0.24, 3.45, '#4f665f', 0, 2.82, 0);
  mesh(group, 3.0, 1.75, 0.1, '#dce3e0', -0.55, 1.1, 1.63);
  for (const y of [0.55, 1.0, 1.45]) mesh(group, 2.84, 0.04, 0.02, '#81918b', -0.55, y, 1.69);
  mesh(group, 0.82, 1.7, 0.1, '#5d4b3f', 1.72, 1.06, 1.63);
  const sign = new THREE.Mesh(rbox(2.4, 0.58, 0.1), toonMat({ map: signTexture('정비소', { w: 160, h: 40, size: 23, bg: '#fff6dc', fg: '#41655b' }) }));
  sign.position.set(0, 2.3, 1.68); group.add(sign);
  mesh(group, 0.32, 0.8, 0.32, '#596b66', -1.9, 3.18, -0.85);
}

// 하늘아파트: 5층 · 층마다 두 집 · 이 매물(301호) 창만 따뜻한 색 — 부동산 창 미리보기(propertyExteriors APT_301)와 같은 모양
//  예전엔 스타벅스 팀버 DT 모델(cafe_timber)에 아파트 간판만 붙여 두었음
function apartment(group, layout, unit = '301') {
  const floor = Number(unit[0]), column = Number(unit[2]) - 1, front = 0.95;
  mesh(group, layout.width, 0.18, layout.depth, '#d6ccbb', 0, 0.09, 0);
  mesh(group, 3.9, 5.2, 2.3, '#e4dfcc', 0, 2.78, -0.2);
  mesh(group, 4.2, 0.24, 2.55, '#637f82', 0, 5.5, -0.2);
  mesh(group, 0.8, 0.9, 0.1, '#63817d', 0, 0.63, front + 0.03);
  for (let level = 1; level <= 5; level++) for (let col = 0; col < 2; col++) {
    const x = col === 0 ? -0.95 : 0.95, y = 0.55 + level * 0.88, mine = level === floor && col === column;
    mesh(group, 1.24, 0.72, 0.12, mine ? '#e2ae62' : '#869d9a', x, y, front + 0.04);
    mesh(group, 1.04, 0.53, 0.06, mine ? '#ffe7a0' : '#b5d5dc', x, y, front + 0.11);
    mesh(group, 1.38, 0.08, 0.4, mine ? '#b07868' : '#a5b9b2', x, y - 0.43, front + 0.2);
  }
  for (const x of [-2.05, 2.05]) mesh(group, 0.55, 0.55, 0.55, '#739762', x, 0.45, 1.0);
  const sign = new THREE.Mesh(rbox(1.9, 0.5, 0.1), toonMat({ map: signTexture('하늘아파트', { w: 150, h: 42, size: 21, bg: '#5f4634', fg: '#fff6dc' }) }));
  sign.position.set(0, 5.95, front - 0.1); group.add(sign);
}

// x0~z1 은 모델 단위 (그룹이 PROPERTY_SCALE 배로 커지므로 충돌체도 같은 배율)
function addRotatedCollider(world, lot, x0, x1, z0, z1) {
  const s = PROPERTY_SCALE; x0 *= s; x1 *= s; z0 *= s; z1 *= s;
  const points = [propertyLotPoint(lot, x0, z0), propertyLotPoint(lot, x1, z0), propertyLotPoint(lot, x1, z1), propertyLotPoint(lot, x0, z1)];
  world.addCollider({
    type: 'r',
    x0: Math.min(...points.map((p) => p.x)), x1: Math.max(...points.map((p) => p.x)),
    z0: Math.min(...points.map((p) => p.z)), z1: Math.max(...points.map((p) => p.z)),
  });
}

function clearDynamic(group) {
  for (const child of [...group.children]) {
    child.traverse((object) => {
      for (const material of [object.material].flat().filter(Boolean)) if (material.userData.propertyStatusOwned) {
        material.map?.dispose?.(); material.dispose?.();
      }
    });
    child.removeFromParent();
  }
}

// 분양 중인 매물은 팻말 없이 둔다 (가격은 문 앞 안내·매물 상세에서 보여 준다)
function statusMarker(group, display, layout) {
  if (!display || display.kind !== 'mine') return;
  const pole = mesh(group, 0.08, 1.7, 0.08, '#fff8ec', layout.width / 2 - 0.45, layout.height + 0.6, 0);
  const flag = mesh(group, 0.92, 0.5, 0.05, STATUS_COLORS.mine, layout.width / 2, layout.height + 1.05, 0);
  const glow = mesh(group, layout.width + 0.18, 0.08, layout.depth + 0.18, '#9be7ac', 0, layout.height + 0.05, 0);
  pole.userData.propertyStatus = flag.userData.propertyStatus = glow.userData.propertyStatus = true;
}

function buildLot(world, lot) {
  const layout = PROPERTY_CLASS_LAYOUTS[lot.propertyClass];
  const group = new THREE.Group();
  group.name = `property-${lot.parcelCode}`;
  group.position.set(lot.x, world.groundY?.(lot.x, lot.z) || 0, lot.z);
  group.rotation.y = lot.rotY; group.scale.setScalar(PROPERTY_SCALE);
  const status = new THREE.Group(); status.name = 'property-status'; group.add(status);

  if (lot.propertyClass === 'SMALL_GARAGE') {
    garage(group);
    addRotatedCollider(world, lot, -layout.width / 2, layout.width / 2, -layout.depth / 2, layout.depth / 2);
  } else if (lot.propertyClass === 'WORKSHOP') {
    workshop(group);
    addRotatedCollider(world, lot, -layout.width / 2, layout.width / 2, -layout.depth / 2, layout.depth / 2);
  } else {
    apartment(group, layout, lot.parcelCode.slice(-3));
    addRotatedCollider(world, lot, -layout.width / 2, layout.width / 2, -layout.depth / 2, layout.depth / 2);
  }

  const door = propertyLotDoor(lot);
  const interaction = { x: door.x, z: door.z, r: 1.55, label: `${lot.name} 매물 상세 보기`, kind: 'property', parcelCode: lot.parcelCode, parcelId: null };
  const bounds = propertyLotBounds(lot);
  world.signSpots.push({ x: lot.x, z: lot.z, r: Math.hypot((bounds.x1 - bounds.x0) / 2, (bounds.z1 - bounds.z0) / 2) + 0.7 });
  // 판매 중지한 매물(retired)은 건물만 남김: 문 앞 E · 지도 핀 없음 (이미 산 주민은 부동산 창 내 부동산에서 들어감)
  if (!lot.retired) {
    world.interactables.push(interaction);
    world.landmarkPins.push({
      id: `property-${lot.parcelCode}`, name: `${layout.icon} ${lot.name}`, x: door.x, z: door.z,
      a: { x: lot.x, z: lot.z, y: layout.height * PROPERTY_SCALE + 1.1, hw: (bounds.x1 - bounds.x0) / 2, hd: (bounds.z1 - bounds.z0) / 2 },
    });
  }
  world.scene.add(group);
  return { lot, layout, group, status, interaction, statusKey: null };
}

export class PropertyBuildings {
  constructor(world) {
    this.entries = new Map(PROPERTY_LOTS.map((lot) => [lot.parcelCode, buildLot(world, lot)]));
  }

  update(parcels) {
    const seen = new Set();
    for (const { lot, parcel } of mapParcelsToLots(parcels)) {
      const entry = this.entries.get(lot.parcelCode); if (!entry) continue;
      seen.add(lot.parcelCode);
      entry.interaction.parcelId = parcel.parcelId;
      entry.interaction.label = `${parcel.name || lot.name} 매물 상세 보기`;
      const display = propertyStatusDisplay(parcel.status, parcel.price);
      const key = JSON.stringify(display);
      if (entry.statusKey === key) continue;
      clearDynamic(entry.status); statusMarker(entry.status, display, entry.layout); entry.statusKey = key;
    }
    for (const [code, entry] of this.entries) if (!seen.has(code) && entry.statusKey !== null) {
      entry.interaction.parcelId = null; clearDynamic(entry.status); entry.statusKey = null;
    }
  }
}

export function buildPropertyBuildings(world) { return new PropertyBuildings(world); }
