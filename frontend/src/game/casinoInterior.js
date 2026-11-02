// The casino exterior is a landmark; this is its separate, walkable interior scene.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Avatar, npcLook } from './character.js';
import { toonMat } from './toon.js';
import { canvasTexture, signTexture } from './textures.js';
import { movementSteps, WALK_SPEED } from './movementSpeed.js';
import { InteriorView } from './interiorCamera.js';
import { moveDir } from './followCamera.js';
import { casinoDesign, buildCasinoDesign } from './casinoDesign.js';
import { buildRoulettePreview, BETTING_STATIONS } from './casinoRouletteInstallation.js';
import { buildCasinoFloorLayout, CASINO_FLOOR_ASSETS } from './casinoFloorLayout.js';
import { rouletteWheelAngle, wheelServerNow } from './rouletteWheelState.js';
import { pickStandSpot } from './seatStand.js';
import { casinoLoungeInteraction } from './casinoLoungeEntry.js';
import { casinoSofaSeats, sofaSeatAvailable, sofaStandSpot } from './casinoSofaSeats.js';

export const CASINO_ROOM = Object.freeze({ halfX: 22, halfZ: 16 });
export const CASINO_EXIT_CARPET = Object.freeze({ width: 4.8, depth: 1.3, z: CASINO_ROOM.halfZ - 1 });
export const CASINO_EXIT_INTERACTION = Object.freeze({
  kind: 'exit', x: 0, z: CASINO_EXIT_CARPET.z, r: 0.6,
  area: Object.freeze({
    x0: -CASINO_EXIT_CARPET.width / 2, x1: CASINO_EXIT_CARPET.width / 2,
    z0: CASINO_EXIT_CARPET.z - CASINO_EXIT_CARPET.depth / 2,
    z1: CASINO_EXIT_CARPET.z + CASINO_EXIT_CARPET.depth / 2,
  }),
  label: '카지노 밖으로 나가기',
});
export function casinoSpotDistance(spot, x, z) {
  if (spot.footprint) return Math.min(...spot.footprint.map((part) => casinoColliderDistance(part, x, z)));
  if (!spot.area) return Math.hypot(spot.x - x, spot.z - z);
  const { x0, x1, z0, z1 } = spot.area;
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
}
export function casinoColliderDistance(collider, x, z) {
  if (collider.shape === 'circle') return Math.max(0, Math.hypot(x - collider.x, z - collider.z) - collider.radius);
  if (collider.shape === 'stadium') {
    const dx = x - collider.x, dz = z - collider.z;
    const localX = dx * Math.cos(collider.turn) - dz * Math.sin(collider.turn);
    const localZ = dx * Math.sin(collider.turn) + dz * Math.cos(collider.turn);
    return Math.max(0, Math.hypot(Math.max(Math.abs(localX) - collider.straight, 0), localZ) - collider.radius);
  }
  if (collider.shape === 'd-table') {
    const dx = x - collider.x, dz = z - collider.z;
    const localX = dx * Math.cos(collider.turn) - dz * Math.sin(collider.turn);
    const localZ = dx * Math.sin(collider.turn) + dz * Math.cos(collider.turn);
    if (localZ < collider.rear) {
      return Math.hypot(Math.max(Math.abs(localX) - collider.radius, 0), collider.rear - localZ);
    }
    return Math.max(0, Math.hypot(localX, localZ - collider.rear) - collider.radius);
  }
  return Math.hypot(Math.max(collider.x0 - x, 0, x - collider.x1), Math.max(collider.z0 - z, 0, z - collider.z1));
}
// Keep the rear-left slot bank and the left-center roulette in their current bays.
// The other bays stay open for future games.
const SLOT_SCALE = 1.15 * 1.5;
export const CASINO_SLOT_BANKS = Object.freeze([
  { x: -17.2, z: -8.5, turn: Math.PI / 2, scale: SLOT_SCALE },
].map((bank) => Object.freeze(bank)));
// The wheel faces the center aisle; its interaction point sits just beyond the cabinet.
export const CASINO_ROULETTE = Object.freeze({ x: -17.2, z: 0, turn: Math.PI / 2, scale: 1.4 * 1.5 });
export const CASINO_ROULETTE_COLLIDER = Object.freeze({
  x0: CASINO_ROULETTE.x - 0.41 * CASINO_ROULETTE.scale,
  x1: CASINO_ROULETTE.x + 0.41 * CASINO_ROULETTE.scale,
  z0: CASINO_ROULETTE.z - 0.99 * CASINO_ROULETTE.scale,
  z1: CASINO_ROULETTE.z + 0.99 * CASINO_ROULETTE.scale,
});
export const CASINO_ROULETTE_INTERACTION = Object.freeze({
  kind: 'roulette',
  x: CASINO_ROULETTE_COLLIDER.x1 + 0.65,
  z: CASINO_ROULETTE.z,
  r: 1.25,
  label: '크림슨 룰렛 · 최대 8명',
});
// The source GLB is 3.635 m wide and 1.302 m deep. Quarter turns swap axes.
export const CASINO_SLOT_COLLIDERS = Object.freeze(CASINO_SLOT_BANKS.map((bank) => Object.freeze({
  x0: bank.x - (bank.turn > 0 ? 0.59 : 0.72) * bank.scale,
  x1: bank.x + (bank.turn > 0 ? 0.72 : 0.59) * bank.scale,
  z0: bank.z - 1.82 * bank.scale,
  z1: bank.z + 1.82 * bank.scale,
})));
// From the cabinet face, the E prompt reaches about 1.36 m (roughly 1.5 avatar widths).
// Centers sit just outside collision padding, so adjacent stations cover the whole cabinet front.
export const CASINO_SLOT_INTERACTION = Object.freeze({ faceOffset: 0.36, radius: 1 });
export const CASINO_MACHINES = Object.freeze(CASINO_SLOT_BANKS.flatMap((bank, bankIndex) =>
  [-1.1154, 0, 1.1154].map((localX, stationIndex) => ({
    id: `slot-bank-${bankIndex + 1}-station-${stationIndex + 1}`,
    bankIndex,
    x: bank.x,
    z: bank.z - Math.sin(bank.turn) * localX * bank.scale,
    useX: bank.turn > 0
      ? CASINO_SLOT_COLLIDERS[bankIndex].x1 + CASINO_SLOT_INTERACTION.faceOffset
      : CASINO_SLOT_COLLIDERS[bankIndex].x0 - CASINO_SLOT_INTERACTION.faceOffset,
    label: '777 슬롯머신 플레이',
  }))));
// A full-height wall divides the slot bay from the open games floor.
// Keep one generous doorway near the entrance, so both zones remain reachable.
export const CASINO_ZONE_WALL = Object.freeze({ x: -6.5, doorwayZ0: 8, doorwayZ1: 12 });
export const CASINO_TABLES = Object.freeze([
  // Move the hold'em table toward the rear counter and enlarge the reference model.
  { x: 5.4, z: -6.5, turn: 0.18, scale: 1.75, kind: 'poker' },
]);
export const CASINO_POKER_MODEL = 'models/crimson_holdem_table.glb';
// Bounds include the five chairs after the table's 0.18-radian turn.
export const CASINO_POKER_COLLIDER = Object.freeze({
  x0: CASINO_TABLES[0].x - 3.9 * CASINO_TABLES[0].scale,
  x1: CASINO_TABLES[0].x + 3.9 * CASINO_TABLES[0].scale,
  z0: CASINO_TABLES[0].z - 1.8 * CASINO_TABLES[0].scale,
  z1: CASINO_TABLES[0].z + 2.77 * CASINO_TABLES[0].scale,
});
const pokerTable = CASINO_TABLES[0];
const pokerChairPositions = Object.freeze([
  [-3.34, 0], [3.34, 0], [-1.38, 1.94], [0, 2.03], [1.38, 1.94],
]);
export const CASINO_POKER_COLLIDERS = Object.freeze([
  Object.freeze({ shape: 'stadium', x: pokerTable.x, z: pokerTable.z, turn: pokerTable.turn,
    straight: 1.64 * pokerTable.scale, radius: 1.22 * pokerTable.scale }),
  ...pokerChairPositions.map(([localX, localZ]) => Object.freeze({
    shape: 'circle',
    x: pokerTable.x + (localX * Math.cos(pokerTable.turn) + localZ * Math.sin(pokerTable.turn)) * pokerTable.scale,
    z: pokerTable.z + (-localX * Math.sin(pokerTable.turn) + localZ * Math.cos(pokerTable.turn)) * pokerTable.scale,
    radius: 0.46 * pokerTable.scale,
  })),
]);
export const CASINO_POKER_INTERACTION = Object.freeze({
  kind: 'poker', x: pokerTable.x, z: pokerTable.z, footprint: CASINO_POKER_COLLIDERS,
  r: 0.95, label: '포커 테이블 · 혼자 / 2~6명',
});
export const CASINO_BLACKJACK_TABLE = Object.freeze({
  // The previous model's rightmost chair edge was x ≈ 19.04; keep it aligned as the model grows leftward.
  x: 12.98, z: 6.2, turn: -0.12, scale: 1.5, kind: 'blackjack',
});
export const CASINO_BLACKJACK_MODEL = 'models/crimson_blackjack_table.glb';
const blackjackTable = CASINO_BLACKJACK_TABLE;
const blackjackChairAngles = Object.freeze([12, 42, 72, 108, 138, 168]);
export const CASINO_BLACKJACK_COLLIDERS = Object.freeze([
  Object.freeze({ shape: 'd-table', x: blackjackTable.x, z: blackjackTable.z, turn: blackjackTable.turn,
    radius: 2.83 * blackjackTable.scale, rear: -0.91 * blackjackTable.scale }),
  ...blackjackChairAngles.map((degrees) => {
    const angle = degrees * Math.PI / 180;
    const localX = 3.39 * Math.cos(angle) * blackjackTable.scale;
    const localZ = (-0.89 + 3.39 * Math.sin(angle)) * blackjackTable.scale;
    return Object.freeze({ shape: 'circle',
      x: blackjackTable.x + localX * Math.cos(blackjackTable.turn) + localZ * Math.sin(blackjackTable.turn),
      z: blackjackTable.z - localX * Math.sin(blackjackTable.turn) + localZ * Math.cos(blackjackTable.turn),
      radius: 0.64 * blackjackTable.scale });
  }),
]);
export const CASINO_BLACKJACK_INTERACTION = Object.freeze({
  kind: 'blackjack', x: blackjackTable.x, z: blackjackTable.z,
  footprint: CASINO_BLACKJACK_COLLIDERS, r: 0.95 * blackjackTable.scale,
  label: '블랙잭 테이블 · 혼자 / 최대 6명',
});
export const CASINO_STAFF = Object.freeze([
  Object.freeze({ role: 'cashier', name: '환전 직원', x: -1.55, z: -15.05, turn: 0,
    useX: -1.55, useZ: -12.35, shirt: '#7b2635', pants: '#2b2028', hair: '#453126', hairStyle: 'bob' }),
  Object.freeze({ role: 'cashier', name: '환전 직원', x: 1.55, z: -15.05, turn: 0,
    useX: 1.55, useZ: -12.35, shirt: '#7b2635', pants: '#2b2028', hair: '#242329', hairStyle: 'short' }),
  Object.freeze({ role: 'dealer', name: '홀덤 딜러', x: 5.4, z: -9.55, turn: 0,
    shirt: '#7b2635', pants: '#241d26', hair: '#33241e', hairStyle: 'short' }),
  Object.freeze({ role: 'dealer', name: '블랙잭 딜러', x: 12.7, z: 3.62, turn: 0,
    shirt: '#253d72', pants: '#20273b', hair: '#5b3929', hairStyle: 'bob' }),
]);
const _fPos = new THREE.Vector3(), _fLook = new THREE.Vector3(), _oPos = new THREE.Vector3(), _oLook = new THREE.Vector3();
// C 홀 전체 보기: 입구 쪽 높은 곳에서 홀 전체를 내려다봄
const OVERVIEW = { position: [0, 30, 31], target: [0, 0, -1.5] };

function box(width, height, depth, color, x, y, z, parent) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), toonMat(color));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function carpetTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d');
  c.fillStyle = '#c93b2c';
  c.fillRect(0, 0, 256, 256);
  // A repeatable warm paisley-inspired pattern, rather than a flat red tile grid.
  for (const [cx, cy] of [[58, 58], [186, 58], [58, 186], [186, 186]]) {
    c.save();
    c.translate(cx, cy);
    c.rotate(Math.PI / 5);
    c.strokeStyle = '#e7a746';
    c.lineWidth = 6;
    c.beginPath();
    c.ellipse(0, 0, 30, 15, 0, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = '#f7c985';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(-10, -2, 11, -0.8, Math.PI * 1.1);
    c.stroke();
    c.fillStyle = '#f7c985';
    c.beginPath();
    c.arc(14, 0, 4, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  c.strokeStyle = '#f0af59';
  c.lineWidth = 4;
  for (const n of [0, 128]) {
    c.beginPath();
    c.moveTo(n + 17, 128);
    c.bezierCurveTo(n + 39, 99, n + 80, 100, n + 108, 128);
    c.bezierCurveTo(n + 80, 156, n + 39, 157, n + 17, 128);
    c.stroke();
  }
  const texture = canvasTexture(canvas, true);
  texture.repeat.set(10, 7);
  return texture;
}

function column(scene, x, z) {
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.53, 5.1, 16), toonMat('#ead2a3'));
  shaft.position.set(x, 2.55, z);
  shaft.castShadow = true;
  scene.add(shaft);
  for (const y of [0.25, 4.9]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.69, 0.69, 0.28, 16), toonMat('#d7a751'));
    cap.position.set(x, y, z);
    scene.add(cap);
  }
}

function wallSign(text, width, height, x, y, z, scene) {
  const texture = signTexture(text, { w: 192, h: 52, bg: '#461c32', fg: '#ffe7a5', size: 28 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), toonMat({ map: texture }));
  mesh.position.set(x, y, z);
  scene.add(mesh);
  return mesh;
}

export class CasinoInterior {
  constructor({ look, rouletteFloor = false, design = import.meta.env?.DEV ? new URLSearchParams(globalThis.location?.search).get('casinoDesign') : null }) {
    this.kind = 'casino';
    this.rouletteFloor = rouletteFloor;
    this.design = casinoDesign(design) ?? (rouletteFloor ? casinoDesign('deco') : null);
    this.info = { title: '크림슨 카지노', panel: null };
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#f3ddbb');
    this.scene.add(new THREE.HemisphereLight('#fff7e8', '#bf785b', 1.9));
    this.scene.add(new THREE.AmbientLight('#fff4df', 0.75));
    const mainLight = new THREE.DirectionalLight('#fff0cf', 1.6);
    mainLight.position.set(-7, 14, 9);
    this.scene.add(mainLight);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    this.colliders = [];
    this.sofaSpots = casinoSofaSeats(this.design?.id);
    this.spots = [CASINO_EXIT_INTERACTION, ...this.sofaSpots];
    this.assetLoads = [];
    this.assetErrors = [];
    this.buildRoom();
    this.loading = this.assetLoads.length > 0;
    this.ready = Promise.all(this.assetLoads).then(() => {
      this.loading = false;
      return { failed: this.assetErrors };
    });
    this.setLook(look);
    this.yaw = Math.PI;
    // 다른 건물 안과 같은 따라가기 카메라 (드래그 · 휠 · F 1인칭 · C 홀 전체 보기)
    this.view = new InteriorView(this);
  }

  async prepareEntry(warmUp) {
    await this.ready;
    await warmUp(this.scene, this.camera);
  }

  // 따라가기 카메라가 알아야 할 홀 크기 · 천장이 없고 앞(입구)이 열려 있어 높이·앞으로 넉넉히 (예전 카메라는 22m 위 · 30m 앞)
  cameraRoom() { return { halfX: CASINO_ROOM.halfX, halfZ: CASINO_ROOM.halfZ, wallH: this.design ? 7.2 : 5.4, above: 10, front: 14 }; }
  // 잘라 낼 벽: 뒷벽 · 양옆 벽 · 출구 문 + 슬롯 구역 칸막이.
  cameraWalls() {
    const { halfX, halfZ } = CASINO_ROOM, { x } = CASINO_ZONE_WALL;
    const doorZ = halfZ - 0.12;
    const walls = [
      { id: 'back', axis: 'z', at: -halfZ, out: -1, slab: [-halfZ - 0.75, -halfZ + 0.12] },
      { id: 'left', axis: 'x', at: -halfX, out: -1, slab: [-halfX - 0.75, -halfX + 0.12] },
      { id: 'right', axis: 'x', at: halfX, out: 1, slab: [halfX - 0.12, halfX + 0.75] },
      { id: 'front', axis: 'z', at: doorZ, out: 1, slab: [doorZ - 0.35, doorZ + 0.35] },
      { id: 'zone', axis: 'x', at: x, inner: true, slab: [x - 0.35, x + 0.35] },
    ];
    return walls.filter((wall) => !this.design || wall.id !== 'zone').map((wall) => ({
      ...wall, pick: (mesh) => mesh.userData.casinoWall === wall.id,
    }));
  }

  buildRoom() {
    if (this.rouletteFloor) {
      this.colliders.push(...buildCasinoDesign(this.scene, this.design, CASINO_ROOM));
      this.buildExitDoor();
      this.buildStaff();
      this.assetLoads.push(this.buildLiveFloor().catch((error) => {
        this.assetErrors.push({ asset: 'casino-floor', error });
        console.error('카지노 게임 좌석을 불러오지 못했어요', error);
      }));
      return;
    }
    if (this.design) {
      this.colliders.push(...buildCasinoDesign(this.scene, this.design, CASINO_ROOM));
      this.buildExitDoor();
      for (const table of CASINO_TABLES) this.buildPokerTable(table);
      this.buildBlackjackTable();
      this.buildStaff();
      this.buildMachine();
      return;
    }
    const scene = this.scene;
    const { halfX, halfZ } = CASINO_ROOM;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(halfX * 2, halfZ * 2), toonMat({ map: carpetTexture() }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    // Keep the central circulation area open; future games can occupy the unused bays.
    for (const x of [-20, 20]) box(0.18, 0.06, halfZ * 2, '#e0ad5b', x, 0.04, 0, scene);
    box(CASINO_EXIT_CARPET.width, 0.04, CASINO_EXIT_CARPET.depth, '#8d2931', 0, 0.04, CASINO_EXIT_CARPET.z, scene);
    this.buildExitDoor();

    box(halfX * 2 + 0.6, 5.4, 0.4, '#eeddbd', 0, 2.7, -halfZ - 0.22, scene);
    for (const side of [-1, 1]) {
      box(0.4, 5.4, halfZ * 2 + 0.4, '#eeddbd', side * (halfX + 0.2), 2.7, 0, scene);
      box(0.15, 0.16, halfZ * 2, '#d4a452', side * (halfX - 0.02), 4.55, 0, scene);
      box(0.15, 0.16, halfZ * 2, '#d4a452', side * (halfX - 0.02), 0.7, 0, scene);
    }
    for (const [x, z] of [[-19.2, -12], [-19.2, 0], [-19.2, 12], [19.2, -8], [19.2, 9]]) {
      const side = Math.sign(x);
      box(0.08, 2.7, 3.0, '#d9b57d', side * (halfX - 0.02), 2.5, z, scene);
      box(0.09, 2.5, 2.75, '#fff0ce', side * (halfX - 0.01), 2.5, z, scene);
      box(0.11, 0.13, 3.05, '#ca964d', side * (halfX - 0.01), 3.85, z, scene);
      column(scene, x, z);
      this.colliders.push({ x0: x - 0.55, x1: x + 0.55, z0: z - 0.55, z1: z + 0.55 });
    }
    box(halfX * 2, 0.18, 0.2, '#d4a452', 0, 0.12, -halfZ + 0.05, scene);
    for (const x of [-16, -8, 8, 16]) {
      box(0.12, 4.8, 0.12, '#d4a452', x, 2.5, -halfZ + 0.04, scene);
      box(5.8, 0.13, 0.12, '#d4a452', x < 0 ? x + 3.9 : x - 3.9, 4.8, -halfZ + 0.05, scene);
    }
    wallSign('CRIMSON CASINO', 8.2, 1.8, 0, 3.55, -halfZ + 0.04, scene);

    // Gold-edged ceiling coffers stay over the edges: the overhead game camera
    // still has an unobstructed view of the playable floor.
    for (const [x, z] of [[-17, -10], [-17, 8], [-8, -12], [10, -8], [18, 4]]) {
      box(4.8, 0.11, 0.16, '#b8803e', x, 5.25, z - 2.2, scene);
      box(4.8, 0.11, 0.16, '#b8803e', x, 5.25, z + 2.2, scene);
      box(0.16, 0.11, 4.5, '#b8803e', x - 2.3, 5.25, z, scene);
      box(0.16, 0.11, 4.5, '#b8803e', x + 2.3, 5.25, z, scene);
      const light = new THREE.PointLight('#ffe7ae', 0.85, 11);
      light.position.set(x, 4.9, z);
      scene.add(light);
    }

    for (const [cx, z] of [[3, -2]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.12, 8, 40), toonMat('#e5b765'));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(cx, 5.35, z);
      scene.add(ring);
      for (let i = 0; i < 12; i++) {
        const angle = i * Math.PI / 6;
        const crystal = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.11, 0.85, 6),
          toonMat({ color: '#fff4d4', transparent: true, opacity: 0.75 }));
        crystal.position.set(cx + Math.cos(angle) * 1.75, 4.8, z + Math.sin(angle) * 1.75);
        scene.add(crystal);
      }
    }

    this.buildZoneWall();
    for (const table of CASINO_TABLES) this.buildPokerTable(table);
    this.buildBlackjackTable();
    // The rear bar is scenery for now; it does not claim to offer another game.
    box(6.8, 0.82, 1.2, '#8a4b36', 0, 0.41, -13.9, scene);
    box(7.2, 0.12, 1.3, '#e4b66d', 0, 0.88, -13.9, scene);
    for (const x of [-2.4, 0, 2.4]) {
      box(0.42, 1.5, 0.42, '#d6a657', x, 2.05, -15.15, scene);
      box(0.58, 0.18, 0.58, '#fff0ce', x, 2.9, -15.15, scene);
    }
    this.colliders.push({ x0: -3.7, x1: 3.7, z0: -14.8, z1: -13.1 });
    this.buildStaff();
    this.buildMachine();
  }

  buildStaff() {
    this.staff = CASINO_STAFF.filter((member) => !this.rouletteFloor || member.role === 'cashier').map((member) => {
      const avatar = new Avatar(npcLook({ type: 'human', shirt: member.shirt, pants: member.pants,
        hair: member.hair, hairStyle: member.hairStyle, skin: '#f6cba6' }), { height: 1.7 });
      avatar.root.position.set(member.x, 0, member.z);
      avatar.root.rotation.y = member.turn;
      this.scene.add(avatar.root);
      if (member.role === 'cashier') this.spots.push({ kind: 'casino-cashier', x: member.useX,
        z: member.useZ, r: 1.2, label: '카지노 칩 환전', name: member.name });
      return avatar;
    });
  }

  async buildLiveFloor() {
    const installation = await buildRoulettePreview(this.scene);
    installation.root.userData.visualOnly = false;
    this.rouletteWheel = installation.root.getObjectByName('RouletteWheel');
    this.colliders.push(...installation.colliders);
    for (const station of BETTING_STATIONS) {
      this.spots.push({ kind: 'roulette-seat', seatNo: station.id, x: station.x, z: station.z + 1.45,
        r: 1.65, label: `룰렛 ${station.id}번 의자에 앉기` });
    }
    const floor = await buildCasinoFloorLayout(this.scene);
    this.colliders.push(...floor.colliders);
    for (const [index, spec] of CASINO_FLOOR_ASSETS.entries()) {
      const kind = spec.id === 'slots' ? 'slot' : spec.id === 'holdem' ? 'poker' : 'blackjack';
      this.spots.push({ kind, x: spec.x, z: spec.z, footprint: [floor.colliders[index]], r: 1,
        label: kind === 'slot' ? '777 슬롯머신 플레이' : kind === 'poker' ? '포커 테이블' : '블랙잭 테이블' });
    }
  }

  setRouletteState(snapshot) {
    this.rouletteSnapshot = snapshot;
    if (this.rouletteSeat && snapshot.mySeatNo !== this.rouletteSeat.id) this.standRoulette();
    if (snapshot.mySeatNo != null && !this.rouletteSeat) this.sitRoulette(snapshot.mySeatNo);
    for (const spot of this.spots) if (spot.kind === 'roulette-seat') {
      const occupied = snapshot.members?.some((member) => member.seatNo === spot.seatNo);
      spot.label = occupied ? `룰렛 ${spot.seatNo}번 · 사용 중` : `룰렛 ${spot.seatNo}번 의자에 앉기`;
    }
  }

  sitRoulette(seatNo) {
    const station = BETTING_STATIONS.find((seat) => seat.id === seatNo);
    if (!station) return;
    this.sofaSeat = null;
    this.sofaFrom = null;
    if (!this.rouletteSeat) this.rouletteStandPosition = this.player.position.clone();
    this.rouletteSeat = station;
    this.player.position.set(station.x, 0, station.z + 1.45);
    this.yaw = Math.PI;
    this.player.rotation.y = this.yaw;
    this.rouletteSeatDrop = this.avatar.seatDrop();
  }

  standRoulette() {
    if (!this.rouletteSeat) return;
    const { x, z } = this.rouletteSeat;
    const [standX, standZ] = pickStandSpot({ seat: [x, z + 1.45], away: [1, 0],
      saved: this.rouletteStandPosition && [this.rouletteStandPosition.x, this.rouletteStandPosition.z] },
    (px, pz) => this.canWalk(px, pz));
    this.player.position.set(standX, 0, standZ);
    this.rouletteSeat = null;
    this.rouletteStandPosition = null;
  }

  sitSofa(spot, people = []) {
    const sofa = this.sofaSpots.find(candidate => candidate.id === spot?.id);
    if (!sofa || this.sofaSeat || this.rouletteSeat || !sofaSeatAvailable(sofa.seat, people)) return false;
    this.sofaFrom = [this.player.position.x, this.player.position.z];
    this.sofaDrop = this.avatar.seatDrop();
    this.sofaSeat = sofa.seat;
    this.player.position.set(sofa.seat.x, 0, sofa.seat.z);
    this.yaw = this.player.rotation.y = sofa.seat.yaw;
    return true;
  }

  standSofa(people = []) {
    if (!this.sofaSeat) return false;
    const point = sofaStandSpot(this.sofaSeat, this.sofaFrom, (x, z) => this.canWalk(x, z), people);
    if (!point) return false;
    this.player.position.set(point[0], 0, point[1]);
    this.sofaSeat = null;
    this.sofaFrom = null;
    return true;
  }

  buildExitDoor() {
    const z = CASINO_ROOM.halfZ - 0.12;
    const scene = this.scene;
    // 출구 카펫 끝에 닫힌 양문을 세우되, 카펫 중앙은 E 상호작용을 위해 비워 둔다.
    for (const side of [-1, 1]) {
      const x = side * 1.1;
      box(2.15, 4.3, 0.18, '#651e2c', x, 2.15, z, scene);
      box(1.84, 3.96, 0.04, '#cf9c50', x, 2.15, z - 0.12, scene);
      box(1.72, 3.84, 0.05, '#842b37', x, 2.15, z - 0.16, scene);
      box(0.09, 0.62, 0.12, '#f1cf80', side * 0.22, 2.05, z - 0.23, scene);
      box(0.28, 4.68, 0.32, '#c99850', side * 2.4, 2.34, z, scene);
    }
    box(5.08, 0.38, 0.35, '#c99850', 0, 4.49, z, scene);
    box(4.88, 0.1, 0.38, '#f3d58f', 0, 4.73, z, scene);
    this.colliders.push({ x0: -2.28, x1: 2.28, z0: z - 0.08, z1: z + 0.08 });
  }

  buildZoneWall() {
    const { x, doorwayZ0, doorwayZ1 } = CASINO_ZONE_WALL;
    const addSegment = (z0, z1) => {
      const length = z1 - z0;
      const centerZ = (z0 + z1) / 2;
      box(0.34, 4.9, length, '#ead8b7', x, 2.45, centerZ, this.scene);
      box(0.43, 0.16, length, '#bd8944', x, 0.12, centerZ, this.scene);
      box(0.43, 0.18, length, '#bd8944', x, 4.91, centerZ, this.scene);
      this.colliders.push({ x0: x - 0.22, x1: x + 0.22, z0, z1 });
    };
    addSegment(-CASINO_ROOM.halfZ, doorwayZ0);
    addSegment(doorwayZ1, CASINO_ROOM.halfZ);

    // Gold-trimmed structural opening, not a low café-style divider.
    for (const z of [doorwayZ0, doorwayZ1]) {
      box(0.52, 4.9, 0.42, '#d0a45f', x, 2.45, z, this.scene);
      box(0.38, 4.66, 0.27, '#fff0ce', x, 2.45, z, this.scene);
    }
    box(0.53, 0.52, doorwayZ1 - doorwayZ0, '#d0a45f', x, 4.65,
      (doorwayZ0 + doorwayZ1) / 2, this.scene);
  }

  buildPokerTable({ x, z, turn = 0, scale = 1 }) {
    this.colliders.push(...CASINO_POKER_COLLIDERS);
    this.spots.push(CASINO_POKER_INTERACTION);
    this.assetLoads.push(new GLTFLoader().loadAsync(`${import.meta.env?.BASE_URL ?? '/'}${CASINO_POKER_MODEL}`).then(({ scene }) => {
      scene.position.set(x, 0, z);
      scene.rotation.y = turn;
      scene.scale.setScalar(scale);
      scene.traverse((part) => {
        if (!part.isMesh) return;
        part.castShadow = true;
        part.receiveShadow = true;
      });
      this.scene.add(scene);
    }).catch((error) => {
      this.assetErrors.push({ asset: CASINO_POKER_MODEL, error });
      console.error('홀덤 테이블 GLB를 불러오지 못했어요', error);
    }));
  }

  buildBlackjackTable() {
    this.colliders.push(...CASINO_BLACKJACK_COLLIDERS);
    this.spots.push(CASINO_BLACKJACK_INTERACTION);
    this.assetLoads.push(new GLTFLoader().loadAsync(`${import.meta.env?.BASE_URL ?? '/'}${CASINO_BLACKJACK_MODEL}`).then(({ scene }) => {
      scene.position.set(blackjackTable.x, 0, blackjackTable.z);
      scene.rotation.y = blackjackTable.turn;
      scene.scale.setScalar(blackjackTable.scale);
      scene.traverse((part) => {
        if (!part.isMesh) return;
        part.castShadow = true;
        part.receiveShadow = true;
      });
      this.scene.add(scene);
    }).catch((error) => {
      this.assetErrors.push({ asset: CASINO_BLACKJACK_MODEL, error });
      console.error('블랙잭 테이블 GLB를 불러오지 못했어요', error);
    }));
  }

  buildMachine() {
    this.assetLoads.push(new GLTFLoader().loadAsync(`${import.meta.env?.BASE_URL ?? '/'}models/triple_slot_machine.glb`).then(({ scene }) => {
      for (const { x, z, turn, scale } of CASINO_SLOT_BANKS) {
        const bank = scene.clone(true);
        bank.position.set(x, 0, z);
        bank.rotation.y = turn;
        bank.scale.setScalar(scale);
        bank.traverse((part) => {
          if (!part.isMesh) return;
          part.castShadow = true;
          part.receiveShadow = true;
        });
        this.scene.add(bank);
      }
    }).catch((error) => {
      this.assetErrors.push({ asset: 'models/triple_slot_machine.glb', error });
      console.error('카지노 슬롯머신 GLB를 불러오지 못했어요', error);
    }));

    this.assetLoads.push(new GLTFLoader().loadAsync(`${import.meta.env?.BASE_URL ?? '/'}models/crimson_roulette.glb`).then(({ scene }) => {
      scene.position.set(CASINO_ROULETTE.x, 0, CASINO_ROULETTE.z);
      scene.rotation.y = CASINO_ROULETTE.turn;
      scene.scale.setScalar(CASINO_ROULETTE.scale);
      scene.traverse((part) => {
        if (!part.isMesh) return;
        part.castShadow = true;
        part.receiveShadow = true;
      });
      this.scene.add(scene);
    }).catch((error) => {
      this.assetErrors.push({ asset: 'models/crimson_roulette.glb', error });
      console.error('카지노 룰렛 GLB를 불러오지 못했어요', error);
    }));

    this.colliders.push(...CASINO_SLOT_COLLIDERS, CASINO_ROULETTE_COLLIDER);
    for (const machine of CASINO_MACHINES) {
      this.spots.push({ kind: 'slot', ...machine, x: machine.useX, r: CASINO_SLOT_INTERACTION.radius });
    }
    this.spots.push(CASINO_ROULETTE_INTERACTION);
  }

  setLook(look) {
    const position = this.player?.position.clone() || new THREE.Vector3(0, 0, CASINO_ROOM.halfZ - 2.2);
    const rotation = this.player?.rotation.y ?? Math.PI;
    if (this.avatar) this.scene.remove(this.avatar.root);
    this.avatar = new Avatar(look, { height: 1.7 });
    this.player = this.avatar.root;
    this.player.position.copy(position);
    this.player.rotation.y = rotation;
    this.scene.add(this.player);
    if (this.sofaSeat) this.sofaDrop = this.avatar.seatDrop();
  }

  canWalk(x, z) {
    if (Math.abs(x) > CASINO_ROOM.halfX - 0.45 || z < -CASINO_ROOM.halfZ + 0.45 || z > CASINO_ROOM.halfZ - 0.1) return false;
    return !this.colliders.some((c) => casinoColliderDistance(c, x, z) < 0.35);
  }

  //  stick: 모바일 조이스틱 { x: 오른쪽, y: 앞 } (키를 안 누를 때만)
  update(dt, t, keys, busy, mirror = null, stick = null) {
    const uiBusy = busy;
    if (this.rouletteWheel && this.rouletteSnapshot) {
      const snapshot = this.rouletteSnapshot;
      const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      this.rouletteWheel.rotation.z = -rouletteWheelAngle(snapshot, wheelServerNow(snapshot, snapshot.receivedAt), reduced);
    }
    if (this.loading || this.rouletteSeat || this.sofaSeat) busy = true;
    const view = this.view, follow = !view.overview;
    if (!view.started) view.start();
    let forward = 0, right = 0, push = 1;
    if (!busy) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) forward++;
      if (keys.has('KeyS') || keys.has('ArrowDown')) forward--;
      if (keys.has('KeyD') || keys.has('ArrowRight')) right++;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) right--;
      if (!forward && !right && stick) { forward = stick.y; right = stick.x; push = Math.max(0.35, Math.min(1, Math.hypot(forward, right))); }
    }
    const moving = !!(forward || right);
    const running = false;
    const p = this.player.position;
    if (moving) {
      // Match the outdoor controls: W moves away from the camera, A/D strafe across its view.
      // 홀 전체 보기는 카메라가 입구 쪽에서 보므로 yaw 0 기준
      const { x: moveX, z: moveZ } = moveDir(follow ? view.yaw : 0, forward, right);
      const distance = WALK_SPEED * dt * push;
      const steps = movementSteps(distance);
      const step = distance / (Math.hypot(moveX, moveZ) * steps);
      const dx = moveX * step, dz = moveZ * step;
      for (let i = 0; i < steps; i++) {
        if (this.canWalk(p.x + dx, p.z)) p.x += dx;
        if (this.canWalk(p.x, p.z + dz)) p.z += dz;
      }
      this.yaw = Math.atan2(moveX, moveZ);
    }
    if (!this.sofaSeat && follow && view.bodyYaw() !== null) this.yaw = view.bodyYaw(); // 1인칭: 몸은 늘 보는 쪽
    this.avatar.animate(dt, t, { moving, run: running, yaw: this.yaw, fidget: !this.rouletteSeat && !this.sofaSeat });
    if (this.rouletteFloor || this.design) {
      const seatWeight = this.avatar.seatPose(dt, !!this.rouletteSeat || !!this.sofaSeat, this.sofaSeat ? .1 : 1.4);
      if (this.rouletteSeat) this.player.position.y = (.89 - this.rouletteSeatDrop) * seatWeight;
      if (this.sofaSeat) this.player.position.y = (this.sofaSeat.seatTop - this.sofaDrop) * seatWeight;
    }

    // 카메라: 따라가기는 그대로 붙어 가고, C 로 바꾼 직후만 부드럽게 넘어감 (interior.js 와 같은 방식)
    view.update(dt, p, _fPos, _fLook, follow);
    const wantPos = follow ? _fPos : _oPos.set(...OVERVIEW.position), wantLook = follow ? _fLook : _oLook.set(...OVERVIEW.target);
    if (follow !== this.followCam) { this.followCam = follow; this.camSwitchT = this.camPos ? 2 : 0; }
    if (this.camSwitchT) {
      this.camSwitchT = Math.max(0, this.camSwitchT - dt);
      if (follow && this.camPos.distanceToSquared(wantPos) < 0.0025) this.camSwitchT = 0;
    }
    const k = !this.camPos ? 1 : follow && !this.camSwitchT ? 1 : 1 - Math.exp(-dt * 5);
    this.camPos ||= new THREE.Vector3(); this.camLook ||= new THREE.Vector3();
    this.camPos.lerp(wantPos, k); this.camLook.lerp(wantLook, k);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    // 1인칭: 머리만 숨김 (몸·손은 보임) · near 를 당기고 시야를 넓힘
    const fpT = follow ? view.fpT : 0, fpSeen = (this.fpSeen = fpT >= 0.5); // fpSeen: 1인칭이면 내 이름표 숨김 (engine 이 같이 있는 주민을 그릴 때)
    this.avatar.hideHeadNear(this.camPos, fpSeen);
    const near = fpSeen ? 0.03 : 0.1, fov = this.baseFov() + 16 * fpT * fpT * (3 - 2 * fpT);
    if (this.camera.near !== near || this.camera.fov !== fov) { this.camera.near = near; this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    view.see(dt, this.camPos, p, true);

    if (this.sofaSeat && !uiBusy) return { kind: 'leaveCasinoSofa', label: '소파에서 일어나기', x: p.x, z: p.z, r: 1 };
    if (busy) return null;
    let nearest = null, distance = Infinity;
    for (const spot of this.spots) {
      const d = casinoSpotDistance(spot, p.x, p.z);
      if (d < spot.r && d < distance) { nearest = spot; distance = d; }
    }
    return casinoLoungeInteraction({ x: p.x, z: p.z, nearest, busy, seated: !!this.rouletteSeat });
  }

  baseFov() { return this.camera.aspect < 1 ? 57 : 42; }
  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.fov = this.baseFov();
    this.camera.updateProjectionMatrix();
  }

  cancelPlacing() {}
  get saving() { return false; }
}
