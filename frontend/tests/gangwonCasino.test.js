import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { SeoulMap, T, WK, NX, NZ, HX, HZ, GU, W, WXZ, GANGDONG_PIER_TARGET, GANGWON_ISLAND, onGangwonIsland } from '../src/game/seoulMap.js';
import { NZ_BASE, RIVER_D } from '../src/game/mapConst.js';
import { isNortheastSeaTile } from '../src/game/gangwonNav.js';
import { cabPlaces } from '../src/game/cabDestinations.js';
import { CASINO_COLLIDER, CASINO_GROUND_OFFSET, CASINO_INTERACTION, prepareCasinoScene } from '../src/game/gangwonCasino.js';
import { CASINO_MACHINES, CASINO_ROOM, CASINO_TABLES, CasinoInterior } from '../src/game/casinoInterior.js';
import { SPRINT_MULTIPLIER, WALK_SPEED } from '../src/game/movementSpeed.js';
import { interactionProximity } from '../src/game/interactionZone.js';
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
  assert.equal(CASINO_TABLES.length, 3);
  assert.equal(CASINO_MACHINES.length, 5);
  assert.equal(new Set(CASINO_MACHINES.map((machine) => machine.id)).size, 5);
  assert.equal(CASINO_TABLES.some((table) => table.x > 0 && table.z > 3), false, 'southeast table bay stays open');
  assert.equal(CASINO_MACHINES.some((machine) => machine.x > 0 && machine.z > 3), false, 'southeast machine bay stays open');
  const walk = CasinoInterior.prototype.canWalk;
  for (const machine of CASINO_MACHINES) {
    assert.ok(Math.abs(machine.x) < CASINO_ROOM.halfX);
    assert.ok(Math.abs(machine.z) < CASINO_ROOM.halfZ);
    assert.ok(Math.abs(machine.useX) < Math.abs(machine.x), `${machine.id} can be used from the central aisle`);
    const room = { colliders: [{ x0: machine.x - 0.65, x1: machine.x + 0.65, z0: machine.z - 0.85, z1: machine.z + 0.85 }] };
    assert.equal(walk.call(room, machine.useX, machine.z), true, `${machine.id} interaction position is walkable`);
    assert.equal(walk.call(room, machine.x, machine.z), false, `${machine.id} cabinet blocks walking`);
  }
  for (const table of CASINO_TABLES) {
    assert.ok(Math.abs(table.x) + 4 < Math.abs(CASINO_MACHINES[0].useX), 'table leaves a lane to the slots');
    assert.ok(Math.abs(table.x) - 4 > 2.45, 'central aisle remains open');
  }
  assert.equal(walk.call({ colliders: [] }, 0, CASINO_ROOM.halfZ + 1), false);
});

test('Shift sprints inside the casino without crossing a narrow collision barrier', () => {
  function move(keys, canWalk = () => true) {
    const poses = [];
    const room = {
      player: { position: new THREE.Vector3() },
      avatar: { animate: (_, __, pose) => poses.push(pose) },
      camera: new THREE.PerspectiveCamera(),
      spots: [], canWalk, yaw: Math.PI,
      cameraYaw: 0, cameraPitch: Math.atan2(22.2, 30), cameraDistance: Math.hypot(22.2, 30),
    };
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
    const room = {
      player: { position: new THREE.Vector3() },
      avatar: { animate: () => {} },
      camera: new THREE.PerspectiveCamera(),
      spots: [], canWalk: () => true, yaw: Math.PI,
      cameraYaw, cameraPitch: Math.atan2(22.2, 30), cameraDistance: Math.hypot(22.2, 30),
    };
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
  const room = {
    cameraYaw: 0,
    cameraPitch: Math.atan2(22.2, 30),
    cameraDistance: Math.hypot(22.2, 30),
  };
  CasinoInterior.prototype.zoomCamera.call(room, -100);
  assert.ok(room.cameraDistance < Math.hypot(22.2, 30));
  CasinoInterior.prototype.rotateCamera.call(room, 100, 50);
  assert.ok(room.cameraYaw < 0);
  assert.ok(room.cameraPitch > Math.atan2(22.2, 30));
  CasinoInterior.prototype.zoomCamera.call(room, -10000);
  CasinoInterior.prototype.rotateCamera.call(room, 10000, -10000);
  assert.equal(room.cameraDistance, 11);
  assert.ok(room.cameraYaw < -2 * Math.PI, 'camera can orbit fully like the outdoor camera');
  assert.equal(room.cameraPitch, 0.25);
  CasinoInterior.prototype.zoomCamera.call(room, 10000);
  assert.equal(room.cameraDistance, 48);
});

test('casino camera orbits the player position rather than a fixed room-centered point', () => {
  const room = {
    player: { position: new THREE.Vector3(12, 0, -7) },
    avatar: { animate: () => {} },
    camera: new THREE.PerspectiveCamera(),
    spots: [], canWalk: () => true, yaw: Math.PI,
    cameraYaw: 0, cameraPitch: Math.atan2(22.2, 30), cameraDistance: Math.hypot(22.2, 30),
  };
  CasinoInterior.prototype.update.call(room, 0.016, 0, new Set(), false);
  assert.equal(room.camLook.x, 12);
  assert.equal(room.camLook.z, -7);
  assert.equal(room.camera.position.x, 12);
  assert.ok(Math.abs(room.camera.position.z - 23) < 1e-9);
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
