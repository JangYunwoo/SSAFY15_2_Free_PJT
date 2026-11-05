import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ko from '../src/i18n/locales/ko.js';
import * as THREE from 'three';
import { SeoulMap, T, WK, NX, NZ, HX, HZ, GU, W, WXZ, GANGDONG_PIER_TARGET, GANGWON_ISLAND, onGangwonIsland } from '../src/game/seoulMap.js';
import { NZ_BASE, RIVER_D } from '../src/game/mapConst.js';
import { isNortheastSeaTile } from '../src/game/gangwonNav.js';
import { onFarmIsland } from '../src/game/farmIsland.js';
import { cabPlaces } from '../src/game/cabDestinations.js';
import { CASINO_COLLIDER, CASINO_GROUND_OFFSET, CASINO_INTERACTION, prepareCasinoScene } from '../src/game/gangwonCasino.js';
import { CASINO_EXIT_CARPET, CASINO_EXIT_INTERACTION, casinoSpotDistance, CASINO_MACHINES, CASINO_ROOM, CASINO_ROULETTE, CASINO_ROULETTE_COLLIDER, CASINO_ROULETTE_INTERACTION, CASINO_SLOT_BANKS, CASINO_SLOT_COLLIDERS, CASINO_SLOT_INTERACTION, CASINO_TABLES, CASINO_POKER_COLLIDER, CASINO_POKER_COLLIDERS, CASINO_POKER_INTERACTION, CASINO_BLACKJACK_TABLE, CASINO_ZONE_WALL, CasinoInterior } from '../src/game/casinoInterior.js';
import { WALK_SPEED } from '../src/game/movementSpeed.js';
import { interactionProximity } from '../src/game/interactionZone.js';
import { ROULETTE_MULTIPLIERS, ROULETTE_ODDS, ROULETTE_TOTAL_WEIGHT, ROULETTE_EXPECTED_RETURN } from '../src/game/rouletteRules.js';
import { visibleRouletteResults } from '../src/game/roulettePresentation.js';
import { InteriorView } from '../src/game/interiorCamera.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';

test('the slot entry uses the chip session while the shared roulette path stays separate', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../src/components/CasinoPanel.jsx', import.meta.url), 'utf8');
  assert.match(engine, /createCasinoSlotSession/);
  assert.match(panel, /<SlotMachinePanel engine={engine} onTutorial={onTutorial}/);
  assert.match(panel, /state\.floor \? <RouletteFloorPanel/);
});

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
  assert.equal(m.tile[at(x, z + 16)], T.PLAZA); // 카지노 앞 산책로 · 분수쇼 호수 · 도착 광장이 한 장의 광장 (gangwonFountainShow.js)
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

test('regular taxi search includes Gangwon Island destinations and mainland piers', () => {
  const { x, z } = GANGWON_ISLAND;
  const places = cabPlaces({
    landmarkPins: [{ name: '강원 아일랜드 카지노', x, z }, { name: '서울 은행', x: 0, z: 0 }],
    interactables: [], stations: [],
    piers: [
      { name: '강원 아일랜드', land: [x, z + 20] },
      { name: '강동', land: GANGDONG_PIER_TARGET },
    ],
  });
  assert.deepEqual(places.map((place) => place.name), ["강원 아일랜드 카지노","서울 은행","강원 아일랜드 선착장","강동 선착장"]);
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
  assert.equal(CASINO_SLOT_BANKS.length, 1, 'only the rear-left three-station slot bank remains visible');
  assert.equal(CASINO_MACHINES.length, 3, 'only its three slot stations are playable');
  assert.equal(new Set(CASINO_MACHINES.map((machine) => machine.id)).size, 3);
  assert.ok(CASINO_MACHINES.every((machine) => machine.x < 0));
  assert.deepEqual(CASINO_SLOT_BANKS.map(({ x, z }) => [x, z]), [
    [-17.2, -8.5],
  ], 'the rear-left slot keeps its position and the other bays are empty');
  assert.ok(CASINO_SLOT_BANKS.every((bank) => bank.scale === 1.15 * 1.5));
  assert.deepEqual(CASINO_SLOT_BANKS.map((bank) => bank.turn), [
    Math.PI / 2,
  ], 'the remaining slot faces the central aisle');
  for (const [index, bank] of CASINO_SLOT_BANKS.entries()) {
    assert.deepEqual(CASINO_SLOT_COLLIDERS[index], {
      x0: bank.x - (bank.turn > 0 ? 0.59 : 0.72) * bank.scale,
      x1: bank.x + (bank.turn > 0 ? 0.72 : 0.59) * bank.scale,
      z0: bank.z - 1.82 * bank.scale,
      z1: bank.z + 1.82 * bank.scale,
    });
  }
  assert.equal(CASINO_BLACKJACK_TABLE.kind, 'blackjack');
  assert.ok(CASINO_BLACKJACK_TABLE.x > CASINO_TABLES[0].x && CASINO_BLACKJACK_TABLE.z > CASINO_TABLES[0].z,
    'blackjack sits to the right and below hold’em');
  assert.ok(CASINO_BLACKJACK_TABLE.x + 4 < CASINO_ROOM.halfX, 'blackjack table fits inside the east wall');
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
  assert.equal(CASINO_TABLES[0].scale, 1.75);
  assert.deepEqual([CASINO_TABLES[0].x, CASINO_TABLES[0].z], [5.4, -6.5], 'holdem moves one chair width right toward the rear counter');
  assert.ok(CASINO_POKER_COLLIDER.x0 > CASINO_ZONE_WALL.x + 0.75, 'the enlarged table clears the slot-zone passage');
  assert.ok(CASINO_POKER_COLLIDER.z0 > -CASINO_ROOM.halfZ + 2, 'there is walking space behind the table');
  assert.ok(CASINO_POKER_COLLIDER.x1 < CASINO_ROOM.halfX - 1, 'the table fits inside the east wall');
  assert.equal(CASINO_POKER_COLLIDERS.length, 6, 'one oval table and five separate chairs block walking');
  assert.ok(CASINO_BLACKJACK_TABLE.x - 4 > CASINO_ZONE_WALL.x);
  assert.equal(walk.call({ colliders: [] }, 0, CASINO_ROOM.halfZ + 1), false);
});

test('holdem table blocks only its oval top and chairs and can be used from every side', () => {
  const table = CASINO_TABLES[0];
  const walk = CasinoInterior.prototype.canWalk;
  const room = { colliders: [...CASINO_POKER_COLLIDERS] };
  const at = (localX, localZ) => ({
    x: table.x + localX * Math.cos(table.turn) + localZ * Math.sin(table.turn),
    z: table.z - localX * Math.sin(table.turn) + localZ * Math.cos(table.turn),
  });
  assert.equal(walk.call(room, table.x, table.z), false, 'the tabletop blocks movement');
  for (const chair of CASINO_POKER_COLLIDERS.slice(1)) {
    assert.equal(walk.call(room, chair.x, chair.z), false, 'each chair blocks movement');
  }
  const formerBoxCorner = at(2.6 * table.scale, -1.2 * table.scale);
  assert.equal(walk.call(room, formerBoxCorner.x, formerBoxCorner.z), true,
    'empty space beside the rounded table is no longer blocked by a rectangle');
  const reach = 1.22 * table.scale + 0.6;
  const chairReach = (3.34 + 0.46) * table.scale + 0.6;
  const frontReach = (2.03 + 0.46) * table.scale + 0.6;
  for (const [side, point] of Object.entries({
    rear: at(0, -reach),
    front: at(0, frontReach),
    left: at(-chairReach, 0),
    right: at(chairReach, 0),
  })) {
    assert.equal(walk.call(room, point.x, point.z), true, `${side} approach is walkable`);
    assert.ok(casinoSpotDistance(CASINO_POKER_INTERACTION, point.x, point.z) < CASINO_POKER_INTERACTION.r,
      `${side} approach shows the holdem interaction`);
  }
  const distant = at(0, -reach - 1.2);
  assert.ok(casinoSpotDistance(CASINO_POKER_INTERACTION, distant.x, distant.z) > CASINO_POKER_INTERACTION.r,
    'the interaction stays local to the table');
});

test('casino exit prompt covers the full doorway carpet without reaching the rest of the hall', () => {
  const { area } = CASINO_EXIT_INTERACTION;
  assert.equal(area.x1 - area.x0, CASINO_EXIT_CARPET.width);
  assert.ok(Math.abs(area.z1 - area.z0 - CASINO_EXIT_CARPET.depth) < 1e-9);
  for (const x of [area.x0, 0, area.x1]) {
    for (const z of [area.z0, area.z1]) {
      assert.equal(casinoSpotDistance(CASINO_EXIT_INTERACTION, x, z), 0, 'every carpet corner offers exit');
    }
  }
  assert.ok(casinoSpotDistance(CASINO_EXIT_INTERACTION, 0, area.z0 - 0.5) < CASINO_EXIT_INTERACTION.r);
  assert.ok(casinoSpotDistance(CASINO_EXIT_INTERACTION, 0, area.z0 - 0.8) > CASINO_EXIT_INTERACTION.r);
  assert.equal(casinoSpotDistance({ x: 1, z: 2 }, 4, 6), 5, 'round game spots keep their distance logic');
  const interior = readFileSync(new URL('../src/game/casinoInterior.js', import.meta.url), 'utf8');
  assert.match(interior, /const d = casinoSpotDistance\(spot, p\.x, p\.z\)/);
});

test('casino entrance starts in third person and preserves interior view choices', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const expression = engine.match(/const fp = ([^;]+);\s*interior\?\.view\?\.start\(\{ fp \}\)/)?.[1];
  assert.ok(expression, 'interior entry chooses a camera mode before starting its view');
  const entryView = new Function('prev', 'ui', 'interior', 'cam', `return ${expression};`);
  for (const firstPerson of [false, true]) {
    const ui = { get: () => ({ firstPerson }) };
    assert.equal(entryView('world', ui, { kind: 'casino' }, { fp: firstPerson }), false);
    assert.equal(entryView('world', ui, { kind: 'shop' }, { fp: firstPerson }), true);
    for (const kind of ['casino', 'shop']) assert.equal(entryView('interior', ui, { kind }, { fp: !firstPerson }), firstPerson);
  }
});

test('casino exit has a visible door behind the carpet without blocking its interaction area', () => {
  const room = { scene: new THREE.Scene(), colliders: [] };
  CasinoInterior.prototype.buildExitDoor.call(room);
  const door = room.scene.children.filter((child) => child.isMesh);
  assert.ok(door.length >= 8, 'door panels, frame, and handles are visible');
  assert.ok(door.some((mesh) => mesh.geometry.parameters.height > 3 && Math.abs(mesh.position.x) < 2.4),
    'full-height door panels stand over the exit carpet');
  assert.equal(CasinoInterior.prototype.canWalk.call(room, 0, CASINO_EXIT_CARPET.z), true,
    'the player can stand on the carpet and press E');
  assert.equal(CasinoInterior.prototype.canWalk.call(room, 0, CASINO_ROOM.halfZ - 0.2), false,
    'the closed door stops walking through the exit wall');
  assert.ok(CasinoInterior.prototype.cameraWalls().some(({ id }) => id === 'front'),
    'third-person camera can fade the door when it is outside the room');
});

test('the remaining slot bank has a short continuous interaction reach along its front', () => {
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

test('left-center roulette has its own playable spot and a 30-sector wheel', () => {
  assert.deepEqual([CASINO_ROULETTE.x, CASINO_ROULETTE.z, CASINO_ROULETTE.turn], [-17.2, 0, Math.PI / 2]);
  assert.equal(CASINO_ROULETTE.scale, 1.4 * 1.5, 'roulette GLB is 1.5 times larger');
  assert.equal(CASINO_MACHINES.some((machine) => machine.x === CASINO_ROULETTE.x && machine.z === CASINO_ROULETTE.z), false);
  const walk = CasinoInterior.prototype.canWalk;
  assert.equal(walk.call({ colliders: [CASINO_ROULETTE_COLLIDER] }, CASINO_ROULETTE.x, CASINO_ROULETTE.z), false);
  assert.equal(walk.call({ colliders: [CASINO_ROULETTE_COLLIDER] }, CASINO_ROULETTE_COLLIDER.x1 + 1, 0), true);

  const glb = readFileSync(new URL('../public/models/crimson_roulette.glb', import.meta.url));
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  assert.equal(glb.readUInt32LE(8), glb.length);
  const asset = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const names = asset.nodes.map((node) => node.name);
  assert.ok(names.includes('RouletteWheel'), 'wheel can later animate independently');
  assert.ok(names.includes('FixedPointer'), 'pointer does not spin with the wheel');
  assert.ok(!names.includes('SpinControl'), 'the cabinet front has no spin or coin buttons');
  const title = asset.nodes.find((node) => node.name === 'Cabinet title');
  assert.deepEqual(title.translation.slice(0, 2), [0, 0.61], 'the title is centered on the front panel');
  const support = asset.nodes.find((node) => node.name === 'Solid wheel support backing');
  assert.ok(support, 'the pedestal closes the gap behind the wheel');
  const supportPosition = asset.accessors[asset.meshes[support.mesh].primitives[0].attributes.POSITION];
  assert.ok(support.translation[1] + supportPosition.min[1] <= 1.05, 'support reaches the pedestal cap');
  assert.ok(support.translation[1] + supportPosition.max[1] >= 1.9, 'support reaches behind the wheel');
  const housingFace = asset.nodes.find((node) => node.name === 'Housing face enamel');
  assert.ok(housingFace.translation[2] < 0, 'the cabinet face stays behind the wheel instead of hiding its lower sectors');
  assert.equal(names.filter((name) => name?.startsWith('Wedge ')).length, 30);
  assert.equal(names.filter((name) => name?.startsWith('Rim peg ')).length, 30);
  assert.equal(ROULETTE_MULTIPLIERS.length, 30);
  assert.equal(ROULETTE_TOTAL_WEIGHT, 1000);
  assert.deepEqual(ROULETTE_ODDS.map(({ multiplier, weight }) => [multiplier, weight]),
    [[0, 625], [1, 260], [3, 70], [5, 30], [10, 10], [20, 5]]);
  assert.equal(ROULETTE_EXPECTED_RETURN, 0.82);
  const spot = CASINO_ROULETTE_INTERACTION;
  assert.ok(spot, 'roulette has an E interaction');
  assert.equal(walk.call({ colliders: [CASINO_ROULETTE_COLLIDER] }, spot.x, spot.z), true, 'players can reach the roulette E position');
});

test('spinning wheel is clipped without clipping the fixed pointer or scrolling the dialog', () => {
  const panel = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/roulette.css', import.meta.url), 'utf8');
  assert.match(panel, /roulette-pointer[^\n]*\/>\s*<div className="roulette-wheel-viewport">/);
  assert.match(css, /\.roulette-wheel-viewport\s*\{[^}]*overflow:\s*hidden/);
});

test('roulette shows up to five recent results above the participant list', () => {
  const panel = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  assert.ok(panel.indexOf('className="roulette-history"') < panel.indexOf('className="roulette-participants"'));
  assert.match(panel, /visibleRouletteResults\(state\.recentResults, state\.roundNo, spinPending\)/);
  assert.match(panel, /visibleRecentResults === null/);
  assert.match(panel, /t\('rouletteRecentFailed'\)/);
  assert.match(ko.rouletteRecentFailed, /최근 결과를 불러올 수 없어요/);
  assert.doesNotMatch(panel, /기대 반환|결과 확률:/);
});

test('roulette block notice stays the same after the join error is replaced by a state poll', () => {
  const panel = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /state\.blockedUntil\s*\?\s*<p className="roulette-error" role="alert">\{t\('rouletteBlocked'/);
  assert.match(ko.rouletteBlocked, /^경고 누적으로/);
  assert.match(panel, /:\s*state\.error\s*&&\s*<p className="roulette-error" role="alert">/);
});

test('roulette waits for the initial room state instead of flashing an empty wheel and seats', () => {
  const panel = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  const loadingGuard = panel.indexOf('if (state.loading) return');
  const failureGuard = panel.indexOf('if (!state.phase) return');
  assert.ok(loadingGuard > 0 && failureGuard > loadingGuard && failureGuard < panel.indexOf('const { phase, members'), 'initial response is required before the game view');
  const loadingMarkup = panel.slice(loadingGuard, panel.indexOf('if (state.lobby)', loadingGuard));
  assert.match(loadingMarkup, /className="roulette-loading(?: [^"]+)?" role="status">\{t\('rouletteLoading'\)\}/);
  assert.match(ko.rouletteLoading, /^룰렛 정보를 불러오는 중/);
  assert.doesNotMatch(loadingMarkup, /roulette-panel|RouletteWheel/, 'loading only shows a compact message');
  const css = readFileSync(new URL('../src/styles/roulette.css', import.meta.url), 'utf8');
  assert.match(css, /\.roulette-loading\s*\{[^}]*left:\s*50%;\s*top:\s*50%/);
});

test('roulette close X is drawn around the button center', () => {
  const css = readFileSync(new URL('../src/styles/roulette.css', import.meta.url), 'utf8');
  assert.match(css, /\.roulette-close::before, \.roulette-close::after\s*\{[^}]*left:\s*50%;\s*top:\s*50%/);
  assert.match(css, /\.roulette-close::before\s*\{[^}]*translate\(-50%, -50%\) rotate\(45deg\)/);
  assert.match(css, /\.roulette-close::after\s*\{[^}]*translate\(-50%, -50%\) rotate\(-45deg\)/);
});

test('roulette accepts a typed wager and keeps the host spin control visible but disabled until bet', () => {
  const panel = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const api = readFileSync(new URL('../src/api/rouletteApi.js', import.meta.url), 'utf8');
  assert.match(panel, /type="number"[^>]*min=\{?1\}?/);
  assert.match(panel, /rouletteAction\('bet', betAmount\)/);
  assert.match(panel, /disabled=\{!canAct \|\| !wager \|\| !othersReady\}/);
  assert.match(engine, /async rouletteAction\(kind, amount\)/);
  assert.match(api, /action: \(kind, key, amount\)/);
  assert.doesNotMatch(panel, /\{!wager && <button/);
});

test('roulette has no fixed 10,000-bell betting cap in the UI or server', () => {
  const panel = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  const service = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/casino/roulette/RouletteService.java', import.meta.url), 'utf8');
  assert.doesNotMatch(panel, /state\.maxBet|max=\{/);
  assert.doesNotMatch(service, /result\.put\("maxBet"|1~10,000/);
  assert.match(panel, /betAmount <= Number\(state\.coinBalance \?\? 0\)/);
});

test('roulette reveals the latest result and wallet only after the wheel finishes', () => {
  const panel = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(panel, /onSettled\(spinKey\)/);
  assert.match(panel, /revealedSpinKey !== spinKey/);
  assert.match(panel, /visibleRecentResults = visibleRouletteResults/);
  assert.match(panel, /engine\?\.revealRouletteResult\(settledKey\)/);
  assert.doesNotMatch(panel, /className="roulette-outcome"/);
  assert.match(engine, /rouletteUnrevealedSpin = spinKey/);
  assert.match(engine, /rouletteUnrevealedSpin !== spinKey/);
  assert.match(engine, /revealRouletteResult\(spinKey\)[\s\S]*?toast\(`\$\{Number\(current\.payout\)/);
});

test('roulette keeps five older results during a spin, then adds the new one', () => {
  const results = [6, 5, 4, 3, 2, 1].map((roundNo) => ({ roundNo, multiplier: roundNo }));
  assert.deepEqual(visibleRouletteResults(results, 6, true).map((entry) => entry.roundNo), [5, 4, 3, 2, 1]);
  assert.deepEqual(visibleRouletteResults(results, 6, false).map((entry) => entry.roundNo), [6, 5, 4, 3, 2]);
  const service = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/casino/roulette/RouletteService.java', import.meta.url), 'utf8');
  assert.match(service, /ORDER BY round_no DESC LIMIT 6/);
});

test('roulette seats show a participant wager after it is placed', () => {
  const service = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/casino/roulette/RouletteService.java', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  assert.match(service, /seat\.put\("wager",/);
  assert.match(panel, /seat\.wager != null/);
  assert.match(panel, /t\('rouletteSeatWager', \{ amount: Number\(seat\.wager\)\.toLocaleString\(\) \}\)/);
  assert.equal(ko.rouletteSeatWager, '베팅 {amount}냥');
});

test('roulette allows eight actual participants without rendering empty seats', () => {
  const service = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/casino/roulette/RouletteService.java', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  const migration = readFileSync(new URL('../../backend/src/main/resources/db/migration/V20261027000257__roulette_eight_players.sql', import.meta.url), 'utf8');
  assert.match(service, /MAX_PLAYERS = 8/);
  assert.match(panel, /MAX_PLAYERS = 8/);
  assert.match(panel, /members\.map\(\(seat, index\)/);
  assert.doesNotMatch(panel, /빈자리|length: 4/);
  assert.match(migration, /seat_no BETWEEN 1 AND 8/);
});

test('roulette removes an empty room from the lobby and each new room starts at round one without deleting history', () => {
  const service = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/casino/roulette/RouletteService.java', import.meta.url), 'utf8');
  assert.match(service, /if \(removed > 0\) closeIfEmpty\(room\)/);
  assert.match(service, /UPDATE casino_roulette_rooms SET active=false/);
  assert.match(service, /INSERT INTO casino_roulette_rooms\(id,machine_code,room_name,password_hash\)/);
  assert.match(service, /displayRoundNo\(/);
  assert.doesNotMatch(service, /DELETE FROM casino_roulette_rounds/);
});

test('the old slot guide no longer occupies the center aisle or creates an E interaction', () => {
  const room = { colliders: [...CASINO_SLOT_COLLIDERS, CASINO_ROULETTE_COLLIDER] };
  assert.equal(CasinoInterior.prototype.canWalk.call(room, -9.4, 4.55), true);
  assert.equal(CasinoInterior.prototype.buildSlotGuide, undefined);
  const casinoSource = readFileSync(new URL('../src/game/casinoInterior.js', import.meta.url), 'utf8');
  assert.doesNotMatch(casinoSource, /777 슬롯 이용 안내 읽기|buildSlotGuide/);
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
    player: { position, visible: true }, avatar: { animate, setFirstPerson() {}, hideHeadNear() {} }, camera: new THREE.PerspectiveCamera(), scene: new THREE.Scene(),
    spots: [], canWalk, yaw: Math.PI, cameraRoom: proto.cameraRoom, cameraWalls: proto.cameraWalls, baseFov: proto.baseFov,
  };
  room.view = new InteriorView(room);
  room.view.start();
  room.view.yaw = cameraYaw;
  return room;
}

test('Shift does not sprint inside the casino', () => {
  function move(keys, canWalk = () => true) {
    const poses = [];
    const room = casinoRoom({ canWalk, animate: (_, __, pose) => poses.push(pose) });
    CasinoInterior.prototype.update.call(room, 0.05, 0, keys, false);
    return { z: room.player.position.z, pose: poses[0] };
  }
  const walking = move(new Set(['KeyW']));
  const sprinting = move(new Set(['KeyW', 'ShiftLeft']));
  assert.ok(Math.abs(walking.z + WALK_SPEED * 0.05) < 1e-9);
  assert.ok(Math.abs(sprinting.z + WALK_SPEED * 0.05) < 1e-9);
  assert.equal(walking.pose.run, false);
  assert.equal(sprinting.pose.run, false);
  const blocked = move(new Set(['KeyW', 'ShiftRight']), (_, z) => !(z < -0.3 && z > -0.65));
  assert.ok(blocked.z > -0.3, 'walking substeps do not jump over a thin obstacle');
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
  const hanDeck = (k) => m.tile[k] === T.BRIDGE && m.bkind[k] === 1; // 배는 한강 다리 밑으로 지나감 (gangwonNav.boatWater 와 같게 · 천호대교가 북동 물길을 가로지름)
  const canSail = (k) => hanDeck(k) || (m.tile[k] === T.WATER && (m.wk[k] === WK.HAN || m.wk[k] === WK.STREAM || isNortheastSeaTile(m, k)));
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
