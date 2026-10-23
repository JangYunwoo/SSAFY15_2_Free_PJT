import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { SeoulMap, T, WK, NX, NZ, HX, HZ, GU, W, WXZ, GANGDONG_PIER_TARGET, GANGWON_ISLAND, onGangwonIsland } from '../src/game/seoulMap.js';
import { NZ_BASE, RIVER_D } from '../src/game/mapConst.js';
import { isNortheastSeaTile } from '../src/game/gangwonNav.js';
import { onFarmIsland } from '../src/game/farmIsland.js';
import { cabPlaces } from '../src/game/cabDestinations.js';
import { CASINO_COLLIDER, CASINO_GROUND_OFFSET, CASINO_INTERACTION, prepareCasinoScene } from '../src/game/gangwonCasino.js';
import { CASINO_MACHINES, CASINO_ROOM, CASINO_SLOT_BANKS, CASINO_SLOT_COLLIDERS, CASINO_SLOT_GUIDE, CASINO_SLOT_INTERACTION, CASINO_TABLES, CASINO_ZONE_WALL, CasinoInterior } from '../src/game/casinoInterior.js';
import { SPRINT_MULTIPLIER, WALK_SPEED } from '../src/game/movementSpeed.js';
import { interactionProximity } from '../src/game/interactionZone.js';
import { InteriorView } from '../src/game/interiorCamera.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';

const m = new SeoulMap();
const at = (x, z) => { const [tx, tz] = m.t(x, z); return m.i(tx, tz); };

test('eastern ocean extends the map without shifting Seoul, and the larger island has a clear shore', () => {
  assert.equal(NX, 504);
  assert.equal(NZ_BASE, 330);
  assert.equal(NZ, NZ_BASE + RIVER_D); // 한강 넓히기: 아래로만 길어짐 (북쪽·강원 아일랜드 좌표는 그대로)
  assert.equal(HZ, NZ_BASE / 2);
  const { x, z } = GANGWON_ISLAND;
  assert.equal(x, W(170));
  assert.equal(z, W(-78) + RIVER_D); // 강동 선착장과 함께 한강 넓히기만큼 남쪽으로
  assert.ok(NX - HX - (x + GANGWON_ISLAND.rx) >= 6, 'east coast keeps open water at the map edge');
  assert.ok(z - GANGWON_ISLAND.rz + HZ >= 6, 'north coast keeps open water at the map edge');
  assert.ok(GANGWON_ISLAND.rx >= 26 && GANGWON_ISLAND.rz >= 23);
  assert.ok(onGangwonIsland(x, z));
  assert.equal(m.tile[at(x, z)], T.PLAZA);
  assert.equal(m.tile[at(x, z + 16)], T.PATH);
  assert.equal(m.tile[at(x, z + GANGWON_ISLAND.rz + 2)], T.WATER);
  assert.equal(m.wk[at(x, z + GANGWON_ISLAND.rz + 2)], WK.OUT);
  assert.equal(m.tile[at(W(200), 0)], T.WATER);
  assert.equal(m.wk[at(W(200), 0)], WK.OUT);
  for (let tz = 0; tz < NZ; tz++) for (let tx = 396; tx < NX; tx++) {
    const px = tx + 0.5 - HX, pz = tz + 0.5 - HZ, k = m.i(tx, tz);
    if (onGangwonIsland(px, pz)) assert.notEqual(m.tile[k], T.WATER, `island ${px},${pz}`);
    else if (onFarmIsland(px, pz)) continue; // 농장섬은 tests/farmIsland.test.js 에서 검사
    else { assert.equal(m.tile[k], T.WATER, `ocean ${px},${pz}`); assert.equal(m.wk[k], WK.OUT); }
  }
  assert.equal(m.tile[at(0, 0)], new SeoulMap().tile[at(0, 0)]);
});

test('island painting leaves every mainland terrain and rail tile unchanged', () => {
  class MainlandOnlyMap extends SeoulMap { paintGangwonIsland() {} }
  const original = new MainlandOnlyMap();
  for (const key of ['tile', 'wk', 'express', 'railReserve']) {
    for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < 396; tx++) {
      const k = m.i(tx, tz);
      assert.equal(m[key][k], original[key][k], `${key} at ${tx},${tz}`);
    }
  }
});

test('the casino entrance and the island path stay walkable up to the pier', () => {
  const { land, stream } = groundMasks(m);
  const { x, z, rz } = GANGWON_ISLAND;
  for (const dz of [5.6, 12, 17, rz - 3]) {
    assert.equal(surfacePassable(m, land, stream, x, z + dz, 0.3, false), true, `z offset ${dz}`);
  }
  assert.equal(surfacePassable(m, land, stream, x, z + rz + 2, 0.3, false), false, 'ocean remains impassable on foot');
});

test('Gangdong pier target has a nearby walkable coast with room for a five-tile dock', () => {
  assert.deepEqual(GANGDONG_PIER_TARGET, WXZ([119.5, -10.5])); // 강동구(한강 남쪽)라 한강을 넓힌 만큼 아래로
  const [x, z] = GANGDONG_PIER_TARGET;
  const gangdong = GU.findIndex((g) => g.name === '강동구');
  const { land, stream } = groundMasks(m);
  const candidates = [];
  for (let cz = Math.floor(z - 18); cz <= z + 18; cz++) for (let cx = Math.floor(x - 18); cx <= x + 18; cx++) {
    if (m.gu[at(cx, cz)] !== gangdong || !surfacePassable(m, land, stream, cx, cz, 0.4, false)) continue;
    for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      let clear = true;
      for (let step = 1; step <= 5 && clear; step++) for (const side of [-1, 0, 1]) {
        const k = at(cx + dx * step + (dz ? side : 0), cz + dz * step + (dx ? side : 0));
        if (m.tile[k] !== T.WATER || !isNortheastSeaTile(m, k)) { clear = false; break; }
      }
      if (clear) candidates.push([cx, cz, dx, dz]);
    }
  }
  assert.ok(candidates.some(([cx, cz]) => Math.hypot(cx - x, cz - z) < 5));
});

test('regular taxi search excludes every Gangwon Island destination but keeps mainland piers', () => {
  const { x, z } = GANGWON_ISLAND;
  const places = cabPlaces({
    landmarkPins: [{ name: '강원 아일랜드 카지노', x, z }, { name: '서울 은행', x: 0, z: 0 }],
    interactables: [], stations: [],
    piers: [
      { name: '강원 아일랜드', land: [x, z + 20] },
      { name: '강동', land: GANGDONG_PIER_TARGET },
    ],
  });
  assert.deepEqual(places.map((place) => place.name), ['서울 은행', '강동 선착장']);
});

test('casino building bends with the ground while its original neon material stays intact', () => {
  const scene = new THREE.Group();
  const site = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 2), new THREE.MeshStandardMaterial());
  site.name = 'GEO-SITE-paving';
  const neon = new THREE.MeshStandardMaterial({ color: '#ff3344', emissive: '#ff1122', emissiveIntensity: 2 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), neon);
  body.name = 'GEO-NEON-casino-neon';
  scene.add(site, body);

  prepareCasinoScene(scene);

  assert.equal(site.parent, null);
  assert.equal(body.material, neon);
  assert.equal(body.material.emissiveIntensity, 2);
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <fog_fragment>\n#include <clipping_planes_fragment>',
  };
  body.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /mvPosition\.y -= mvPosition\.z \* mvPosition\.z \* uCurve/);
});

test('casino carpet is flush with walkable ground and E covers the marked area', () => {
  const glb = readFileSync(new URL('../public/models/crimson_casino.glb', import.meta.url));
  const asset = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const carpet = asset.nodes.find((node) => node.name === 'GEO-GLAZING-casino-velvet');
  const carpetTop = Math.max(...asset.meshes[carpet.mesh].primitives.map((part) => asset.accessors[part.attributes.POSITION].max[1]));
  const glass = asset.nodes.find((node) => node.name === 'GEO-GLAZING-casino-gold');
  const glassFront = Math.max(...asset.meshes[glass.mesh].primitives.map((part) => asset.accessors[part.attributes.POSITION].max[2]));
  const { x, z } = GANGWON_ISLAND;
  assert.ok(Math.abs(CASINO_GROUND_OFFSET + carpetTop) < 0.03, 'carpet top aligns with ground y=0');
  assert.ok(Math.abs(CASINO_COLLIDER.z1 - (z - 3 + glassFront)) < 0.1, 'collision stops at the glass wall');
  assert.ok(CASINO_INTERACTION.area.z0 <= CASINO_COLLIDER.z1 + 0.1, 'E extends inward past the closest reachable point');
  assert.equal(CASINO_COLLIDER.x0, x - 10.2);
  assert.equal(CASINO_COLLIDER.x1, x + 10.2);
  assert.equal(CASINO_INTERACTION.area.x0, x - 4.8);
  assert.equal(CASINO_INTERACTION.area.x1, x + 4.8);
  const { land, stream } = groundMasks(m);
  for (const dx of [-4.5, 0, 4.5]) {
    assert.equal(surfacePassable(m, land, stream, x + dx, z + 5, 0.3, false), true, `entrance ground at x offset ${dx}`);
  }
  assert.equal(interactionProximity(CASINO_INTERACTION, { x: x - 4.5, z: z + 5.5 }), 0);
  assert.equal(interactionProximity(CASINO_INTERACTION, { x: x + 4.5, z: z + 5.5 }), 0);
  assert.equal(interactionProximity(CASINO_INTERACTION, { x, z: z + 5 }), 0);
  assert.equal(interactionProximity(CASINO_INTERACTION, { x, z: z + 3.48 }), 0, 'E remains visible against the glass wall');
  assert.equal(interactionProximity(CASINO_INTERACTION, { x, z: z + 3.5 }), 0);
  assert.equal(interactionProximity(CASINO_INTERACTION, { x: x + 6, z: z + 5.5 }), Infinity);
  assert.equal(interactionProximity(CASINO_INTERACTION, { x, z: z + 9 }), Infinity);
  assert.equal(interactionProximity({ x, z, r: 2 }, { x: x + 1, z }), 1, 'other round interactions still work');
});

test('casino exterior enters a spacious hall with an asymmetric layout and room for later games', () => {
  assert.equal(CASINO_INTERACTION.kind, 'shop');
  assert.equal(CASINO_INTERACTION.shop, 'casino');
  assert.ok(CASINO_ROOM.halfX >= 20 && CASINO_ROOM.halfZ >= 15);
  assert.equal(CASINO_TABLES.length, 1, 'the two left-side tables are removed');
  assert.equal(CASINO_SLOT_BANKS.length, 5, 'five three-station banks are visible');
  assert.equal(CASINO_MACHINES.length, 15, 'each visible station is playable');
  assert.equal(new Set(CASINO_MACHINES.map((machine) => machine.id)).size, 15);
  assert.ok(CASINO_MACHINES.every((machine) => machine.x < 0));
  assert.deepEqual(CASINO_SLOT_BANKS.map(({ x, z }) => [x, z]), [
    [-17.2, -8.5], [-9.4, -8.5], [-17.2, 0], [-9.4, 0], [-17.2, 8.5],
  ], 'three left banks and two right banks leave the near-right doorway bay open');
  assert.ok(CASINO_SLOT_BANKS.every((bank) => bank.scale === 1.15 * 1.5));
  assert.deepEqual(CASINO_SLOT_BANKS.map((bank) => bank.turn), [
    Math.PI / 2, -Math.PI / 2, Math.PI / 2, -Math.PI / 2, Math.PI / 2,
  ], 'each row faces the central aisle');
  for (const [index, bank] of CASINO_SLOT_BANKS.entries()) {
    assert.deepEqual(CASINO_SLOT_COLLIDERS[index], {
      x0: bank.x - (bank.turn > 0 ? 0.59 : 0.72) * bank.scale,
      x1: bank.x + (bank.turn > 0 ? 0.72 : 0.59) * bank.scale,
      z0: bank.z - 1.82 * bank.scale,
      z1: bank.z + 1.82 * bank.scale,
    });
  }
  assert.equal(CASINO_TABLES.some((table) => table.x > 0 && table.z > 3), false, 'southeast table bay stays open');
  assert.equal(CASINO_MACHINES.some((machine) => machine.x > 0 && machine.z > 3), false, 'southeast machine bay stays open');
  const walk = CasinoInterior.prototype.canWalk;
  const room = { colliders: [...CASINO_SLOT_COLLIDERS] };
  for (const machine of CASINO_MACHINES) {
    assert.ok(Math.abs(machine.x) < CASINO_ROOM.halfX);
    assert.ok(Math.abs(machine.z) < CASINO_ROOM.halfZ);
    const bank = CASINO_SLOT_BANKS[machine.bankIndex];
    const collider = CASINO_SLOT_COLLIDERS[machine.bankIndex];
    assert.equal(machine.useX, bank.turn > 0
      ? collider.x1 + CASINO_SLOT_INTERACTION.faceOffset
      : collider.x0 - CASINO_SLOT_INTERACTION.faceOffset);
    assert.equal(walk.call(room, machine.useX, machine.z), true, `${machine.id} interaction position is walkable`);
    assert.equal(walk.call(room, machine.x, machine.z), false, `${machine.id} cabinet blocks walking`);
  }
  for (const table of CASINO_TABLES) {
    assert.ok(table.x - 4 > CASINO_ZONE_WALL.x, 'table stays beyond the slot zone wall');
    assert.ok(Math.abs(table.x) - 4 > 2.45, 'central aisle remains open');
  }
  assert.equal(walk.call({ colliders: [] }, 0, CASINO_ROOM.halfZ + 1), false);
});

test('all five slot banks have a short continuous interaction reach along their fronts', () => {
  assert.ok(Math.abs(CASINO_SLOT_INTERACTION.faceOffset + CASINO_SLOT_INTERACTION.radius - 1.36) < 1e-9);
  assert.ok(CASINO_SLOT_INTERACTION.faceOffset > 0.35, 'E target stays outside player collision padding');
  for (const bank of CASINO_SLOT_BANKS) {
    const stations = CASINO_MACHINES.filter((machine) => machine.bankIndex === CASINO_SLOT_BANKS.indexOf(bank));
    const sorted = stations.map((machine) => machine.z).sort((a, b) => a - b);
    assert.ok(sorted[1] - sorted[0] < CASINO_SLOT_INTERACTION.radius * 2, 'no dead gap between adjacent stations');
    assert.ok(sorted[2] - sorted[1] < CASINO_SLOT_INTERACTION.radius * 2, 'no dead gap between adjacent stations');
    for (const station of stations) {
      assert.ok(Math.abs(station.useX - station.x) > CASINO_SLOT_INTERACTION.radius,
        'the E target is in front of the cabinet, not its center');
    }
  }
});

test('the slot guide stands ahead of the middle bank without blocking a machine or its E position', () => {
  const { x, z, useZ, radius } = CASINO_SLOT_GUIDE;
  const nearBank = CASINO_SLOT_COLLIDERS[3];
  const signCollider = { x0: x - 0.8, x1: x + 0.8, z0: z - 0.12, z1: z + 0.12 };
  const walk = CasinoInterior.prototype.canWalk;
  const room = { colliders: [...CASINO_SLOT_COLLIDERS, signCollider] };
  assert.ok(z > nearBank.z1 + 0.7, 'guide is ahead of the machine rather than inside it');
  assert.equal(walk.call(room, x, z), false, 'players cannot walk through the standing board');
  assert.equal(walk.call(room, x, useZ), true, 'the guide can be read from its front');
  assert.ok(useZ - z < radius, 'the sign is within E range from the approach point');
  for (const machine of CASINO_MACHINES) {
    assert.equal(walk.call(room, machine.useX, machine.z), true, `${machine.id} remains usable`);
  }
});

test('full-height casino zone wall blocks crossing except through its doorway', () => {
  const room = { scene: new THREE.Scene(), colliders: [] };
  CasinoInterior.prototype.buildZoneWall.call(room);
  assert.equal(room.colliders.length, 2);
  assert.equal(CasinoInterior.prototype.canWalk.call(room, CASINO_ZONE_WALL.x, 0), false);
  assert.equal(CasinoInterior.prototype.canWalk.call(room, CASINO_ZONE_WALL.x, 10), true);
  assert.equal(CasinoInterior.prototype.canWalk.call(room, CASINO_ZONE_WALL.x, 14), false);
  assert.equal(room.scene.children.length > 6, true, 'the wall has full-height sections and door trim');
});

test('the casino slot GLB contains one connected bank with separately named controls', () => {
  const glb = readFileSync(new URL('../public/models/triple_slot_machine.glb', import.meta.url));
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  assert.equal(glb.readUInt32LE(4), 2);
  assert.equal(glb.readUInt32LE(8), glb.length);
  const asset = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const names = asset.nodes.map((node) => node.name ?? '');
  const count = (prefix) => names.filter((name) => name.startsWith(prefix)).length;
  assert.equal(count('TripleSlotMachine'), 1);
  assert.equal(count('Station_'), 3);
  assert.equal(count('Reel_'), 9);
  assert.equal(count('StartButton_'), 3);
  assert.equal(count('Lever_'), 3);
});

// 카지노 update 를 부를 수 있는 가짜 방 (카메라는 실제 InteriorView · cameraYaw = 따라가기 카메라 yaw)
function casinoRoom({ position = new THREE.Vector3(), cameraYaw = 0, canWalk = () => true, animate = () => {} } = {}) {
  const proto = CasinoInterior.prototype;
  const room = {
    player: { position, visible: true }, avatar: { animate }, camera: new THREE.PerspectiveCamera(), scene: new THREE.Scene(),
    spots: [], canWalk, yaw: Math.PI, cameraRoom: proto.cameraRoom, cameraWalls: proto.cameraWalls, baseFov: proto.baseFov,
  };
  room.view = new InteriorView(room);
  room.view.start();
  room.view.yaw = cameraYaw;
  return room;
}

test('Shift sprints inside the casino without crossing a narrow collision barrier', () => {
  function move(keys, canWalk = () => true) {
    const poses = [];
    const room = casinoRoom({ canWalk, animate: (_, __, pose) => poses.push(pose) });
    CasinoInterior.prototype.update.call(room, 0.05, 0, keys, false);
    return { z: room.player.position.z, pose: poses[0] };
  }
  const walking = move(new Set(['KeyW']));
  const sprinting = move(new Set(['KeyW', 'ShiftLeft']));
  assert.ok(Math.abs(walking.z + WALK_SPEED * 0.05) < 1e-9);
  assert.ok(Math.abs(sprinting.z + WALK_SPEED * SPRINT_MULTIPLIER * 0.05) < 1e-9);
  assert.equal(walking.pose.run, false);
  assert.equal(sprinting.pose.run, true);
  const blocked = move(new Set(['KeyW', 'ShiftRight']), (_, z) => !(z < -0.3 && z > -0.65));
  assert.ok(blocked.z > -0.3, 'sprint substeps do not jump over a thin obstacle');
});

test('casino WASD follows the outdoor camera-relative movement directions', () => {
  function move(cameraYaw, keys) {
    const room = casinoRoom({ cameraYaw });
    CasinoInterior.prototype.update.call(room, 0.1, 0, new Set(keys), false);
    return room;
  }
  const west = move(Math.PI / 2, ['KeyW']);
  assert.ok(Math.abs(west.player.position.x + WALK_SPEED * 0.1) < 1e-9);
  assert.ok(Math.abs(west.player.position.z) < 1e-9);
  assert.ok(Math.abs(west.yaw + Math.PI / 2) < 1e-9);
  const north = move(Math.PI / 2, ['KeyD']);
  assert.ok(Math.abs(north.player.position.x) < 1e-9);
  assert.ok(Math.abs(north.player.position.z + WALK_SPEED * 0.1) < 1e-9);
  const south = move(Math.PI, ['KeyW']);
  assert.ok(Math.abs(south.player.position.z - WALK_SPEED * 0.1) < 1e-9);
  const diagonal = move(Math.PI / 2, ['KeyW', 'KeyD']);
  assert.ok(Math.abs(Math.hypot(diagonal.player.position.x, diagonal.player.position.z) - WALK_SPEED * 0.1) < 1e-9);
});

test('casino camera supports full drag orbit and bounded wheel zoom', () => {
  const { view } = casinoRoom(), { minDist, maxDist, minPitch, startDist } = view.limits, pitch = view.pitch;
  assert.ok(maxDist > 15, `넓은 홀이라 멀리까지 물러날 수 있음 (${maxDist})`);
  view.wheel(-100);
  assert.ok(view.dist < startDist);
  view.drag(100, 50);
  assert.ok(view.yaw < 0);
  assert.ok(view.pitch > pitch);
  view.drag(10000, -10000);
  assert.ok(view.yaw < -2 * Math.PI, 'camera can orbit fully like the outdoor camera');
  assert.equal(view.pitch, minPitch);
  view.wheel(10000);
  assert.equal(view.dist, maxDist);
  for (let i = 0; i < 60 && !view.fp; i++) view.wheel(-200); // 끝까지 당긴 채 더 굴리면 1인칭 (월드와 같음)
  assert.equal(view.fp, true);
  assert.equal(view.dist, minDist);
});

test('casino zone wall fades only while it stands between the camera and the player', async () => {
  const { cutWalls } = await import('../src/game/followCamera.js');
  const walls = CasinoInterior.prototype.cameraWalls(), x = CASINO_ZONE_WALL.x;
  assert.deepEqual(cutWalls({ x: x - 3, y: 8, z: 10 }, walls, { x: x + 3, y: 0, z: 0 }), ['zone']);
  assert.deepEqual(cutWalls({ x: x + 6, y: 8, z: 10 }, walls, { x: x + 3, y: 0, z: 0 }), []);
});

test('casino camera orbits the player position rather than a fixed room-centered point', () => {
  const room = casinoRoom({ position: new THREE.Vector3(12, 0, -7) });
  CasinoInterior.prototype.update.call(room, 0.016, 0, new Set(), false);
  assert.equal(room.camLook.x, 12);
  assert.equal(room.camLook.z, -7);
  assert.equal(room.camera.position.x, 12);
  assert.ok(room.camera.position.z > -7 + 5, '캐릭터 뒤(입구 쪽)에서 내려다봄');
  // C 홀 전체 보기: 캐릭터와 상관없이 고정 시점 (바로 붙지 않고 넘어감)
  room.view.overview = true;
  for (let i = 0; i < 200; i++) CasinoInterior.prototype.update.call(room, 0.05, 0, new Set(), false);
  assert.ok(Math.abs(room.camera.position.x) < 0.01 && room.camera.position.y > 20);
});

test('northeast sailing corridor connects the river to the island but excludes the other open sea', () => {
  const start = at(W(80), W(10) + RIVER_D), goal = at(GANGWON_ISLAND.x, GANGWON_ISLAND.z + GANGWON_ISLAND.rz + 2);
  const canSail = (k) => m.tile[k] === T.WATER && (m.wk[k] === WK.HAN || m.wk[k] === WK.STREAM || isNortheastSeaTile(m, k));
  assert.ok(canSail(start));
  assert.ok(canSail(goal));
  assert.equal(isNortheastSeaTile(m, at(-100, -80)), false);
  assert.equal(isNortheastSeaTile(m, at(GANGWON_ISLAND.x + GANGWON_ISLAND.rx + 2, GANGWON_ISLAND.z)), true);
  const seen = new Uint8Array(NX * NZ), q = [start]; seen[start] = 1;
  for (let i = 0; i < q.length && !seen[goal]; i++) {
    const k = q[i], x = k % NX, z = Math.floor(k / NX);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!m.inb(x + dx, z + dz)) continue;
      const next = m.i(x + dx, z + dz);
      if (!seen[next] && canSail(next)) { seen[next] = 1; q.push(next); }
    }
  }
  assert.equal(seen[goal], 1, 'a boat can reach the Gangwon dock');
});
