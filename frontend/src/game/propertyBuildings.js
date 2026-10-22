import * as THREE from 'three';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { addBuildingAsset } from './seoulBuildingModels.js';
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

function statusMarker(group, display, layout) {
  if (!display) return;
  if (display.kind === 'available') {
    const material = toonMat({ map: signTexture(`${display.title}\n${display.subtitle}`, { w: 180, h: 82, size: 22, bg: '#fff6dc', fg: '#6b4f2e' }) });
    material.userData.propertyStatusOwned = true;
    const board = new THREE.Mesh(rbox(1.8, 0.82, 0.1), material);
    board.position.set(-layout.width / 2 + 0.7, 1.15, layout.depth / 2 + 0.48);
    const pole = mesh(group, 0.1, 1.1, 0.1, '#a8733f', board.position.x, 0.55, board.position.z);
    pole.userData.propertyStatus = true; board.userData.propertyStatus = true; group.add(board);
    return;
  }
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
    const ctx = {
      add(object) { group.add(object); return object; },
      col(x0, x1, z0, z1) { addRotatedCollider(world, lot, x0, x1, z0, z1); },
    };
    addBuildingAsset(ctx, 'cafe_timber');
    const plate = new THREE.Mesh(rbox(1.7, 0.52, 0.1), toonMat({ map: signTexture('하늘아파트', { w: 150, h: 42, size: 21, bg: '#5f4634', fg: '#fff6dc' }) }));
    plate.position.set(0, 2.45, layout.depth / 2 + 0.12); group.add(plate);
  }

  const door = propertyLotDoor(lot);
  const interaction = { x: door.x, z: door.z, r: 1.55, label: `${lot.name} 매물 상세 보기`, kind: 'property', parcelCode: lot.parcelCode, parcelId: null };
  world.interactables.push(interaction);
  const bounds = propertyLotBounds(lot);
  world.signSpots.push({ x: lot.x, z: lot.z, r: Math.hypot((bounds.x1 - bounds.x0) / 2, (bounds.z1 - bounds.z0) / 2) + 0.7 });
  world.landmarkPins.push({
    id: `property-${lot.parcelCode}`, name: `${layout.icon} ${lot.name}`, x: door.x, z: door.z,
    a: { x: lot.x, z: lot.z, y: layout.height * PROPERTY_SCALE + 1.1, hw: (bounds.x1 - bounds.x0) / 2, hd: (bounds.z1 - bounds.z0) / 2 },
  });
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
