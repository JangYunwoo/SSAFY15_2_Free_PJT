import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { HX, HZ, NX, NZ, SeoulMap, T, WK } from '../src/game/seoulMap.js';
import { boatWater } from '../src/game/gangwonNav.js';
import { buildBoatRoute, clearWater, createBoatRouteGuide } from '../src/game/boatRoute.js';
import { boatGuideHud } from '../src/game/boatGuide.js';
import { PIER_NO_FISHING_R, isSeaFishingShore, isSeaFishingWater, nearPier, nearestSeaFishingShore, seaFishingSpot } from '../src/game/seaFishingShore.js';
import { WorldSeaFishing } from '../src/game/worldSeaFishing.js';

const map = new SeoulMap();
const canSail = (x, z) => boatWater(map, x, z);
const world = (tx, tz) => ({ x: tx + 0.5 - HX, z: tz + 0.5 - HZ });

// 한강 물가 땅 칸 (낚시 자리)
function hanShore() {
  for (let tz = 3; tz < NZ - 3; tz++) for (let tx = 3; tx < NX - 3; tx++) {
    const k = map.i(tx, tz);
    if (map.tile[k] === T.WATER) continue;
    const p = world(tx, tz), spot = seaFishingSpot(map, p.x, p.z);
    if (spot?.water === 'han') return { ...p, spot };
  }
  return null;
}
// 한강 물 칸 (x 열에서 강 한가운데)
function hanWaterAt(x) {
  const tx = Math.floor(x + HX), rows = [];
  for (let tz = 0; tz < NZ; tz++) { const k = map.i(tx, tz); if (map.tile[k] === T.WATER && map.wk[k] === WK.HAN) rows.push(tz); }
  return rows.length ? world(tx, rows[Math.floor(rows.length / 2)]) : null;
}

test('Han River banks are fishing spots and a bobber in the Han counts as fishing water', () => {
  const shore = hanShore();
  assert.ok(shore, 'there is a Han River bank to fish from');
  assert.equal(isSeaFishingShore(map, shore.x, shore.z), true);
  assert.equal(shore.spot.blocked, undefined);
  assert.equal(isSeaFishingWater(map, shore.spot.x, shore.spot.z), true);
  const [tx, tz] = map.t(shore.spot.x, shore.spot.z);
  assert.equal(map.wk[map.i(tx, tz)], WK.HAN);
});

test('fishing is blocked inside the no-fishing zone around every pier', () => {
  const shore = hanShore();
  const pier = { id: 'test', name: '테스트', x: shore.x + 2, z: shore.z, boatAt: [shore.x + 4, shore.z], land: [shore.x + 1, shore.z] };
  assert.equal(nearPier([pier], shore.x, shore.z), pier);
  assert.equal(nearPier([pier], shore.x + 4 + PIER_NO_FISHING_R + 0.1, shore.z), null);
  const blocked = seaFishingSpot(map, shore.x, shore.z, [pier]);
  assert.equal(blocked.blocked, 'pier', 'the prompt explains why instead of starting');
  assert.equal(isSeaFishingShore(map, shore.x, shore.z, [pier]), false);

  // 낚시 길 안내는 선착장 둘레를 고르지 않음
  const spot = nearestSeaFishingShore(map, shore.x, shore.z, () => true, 60, [pier]);
  assert.ok(spot);
  assert.equal(nearPier([pier], spot.x, spot.z), null);
  assert.equal(isSeaFishingShore(map, spot.x, spot.z, [pier]), true);
});

test('a bobber landing next to a pier does not start a cast', () => {
  const tiles = new Uint8Array(100).fill(T.WATER), kinds = new Uint8Array(100).fill(WK.HAN);
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.map = { tile: tiles, wk: kinds, t: (x, z) => [Math.floor(x), Math.floor(z)], inb: (x, z) => x >= 0 && z >= 0 && x < 10 && z < 10, i: (x, z) => z * 10 + x };
  fishing.player = new THREE.Group(); fishing.spot = { dx: 1, dz: 0 };
  fishing.tip = new THREE.Object3D(); fishing.tmp = new THREE.Vector3();
  fishing.from = new THREE.Vector3(); fishing.to = new THREE.Vector3();
  fishing.bobber = { position: new THREE.Vector3() };
  fishing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  fishing.avatar = { joints: { armR: { rotation: { x: 0, z: 0 } } } };
  fishing.arm = fishing.armX = 0; fishing.reelEl = { hidden: true };
  fishing.message = () => {}; fishing.meter = () => {};
  let casts = 0;
  fishing.onCast = () => { casts++; return { name: '송사리', difficulty: 0 }; };
  fishing.piers = () => [{ x: 7, z: 0, boatAt: [8, 0], land: [6, 0] }];
  fishing.phase = 'charge'; fishing.held = true; fishing.power = 0;
  fishing.release();
  fishing.update(0.6, 0);
  assert.equal(fishing.phase, 'retrieve');
  assert.match(fishing.pendingResult.text, /선착장 근처에서는 낚시할 수 없어요/);
  assert.equal(casts, 0);

  fishing.piers = () => [{ x: 40, z: 40, boatAt: [40, 40], land: [40, 40] }];
  fishing.phase = 'charge'; fishing.held = true;
  fishing.release();
  fishing.update(0.6, 0);
  assert.equal(fishing.phase, 'wait', 'the Han River is fishable away from piers');
});

test('boat route follows open water from the boat to the pier', () => {
  const from = hanWaterAt(-60), to = hanWaterAt(60);
  assert.ok(from && to);
  const t0 = performance.now();
  const path = buildBoatRoute(canSail, from, to);
  assert.ok(performance.now() - t0 < 1500, 'route search stays quick');
  assert.ok(path && path.length >= 2);
  assert.deepEqual(path[0], from);
  assert.deepEqual(path.at(-1), to);
  for (let i = 1; i < path.length; i++) assert.ok(clearWater(canSail, path[i - 1], path[i]), `segment ${i} stays on water`);
  assert.equal(buildBoatRoute(() => false, from, to), null, 'no water, no route');
});

test('boat route guide draws on start, reroutes when off course, and clears on stop', () => {
  const drawn = [];
  let cleared = 0;
  const route = (a, b) => [{ x: a.x, z: a.z }, { x: b.x, z: b.z }];
  const guide = createBoatRouteGuide({ route, draw: (p) => drawn.push(p), clear: () => cleared++ });
  guide.start({ x: 0, z: 0 }, { x: 20, z: 0 });
  assert.equal(drawn.length, 1);
  const onRoute = guide.tick({ x: 5, z: 0.5 }, 0.2);
  assert.ok(Math.abs(onRoute.remaining - 15.5) < 1e-6);
  guide.tick({ x: 5, z: 12 }, 2);
  assert.equal(drawn.length, 2, 'rerouted from the boat');
  assert.deepEqual(guide.path[0], { x: 5, z: 12 });
  const before = cleared;
  guide.stop();
  assert.equal(cleared, before + 1);
  assert.equal(guide.path, null);

  const hud = boatGuideHud({ x: 0, z: 0 }, { name: '여의도', boatAt: [10, 0] }, 0, 5, { remaining: 30, next: { x: 0, z: -5 } });
  assert.equal(hud.steps, 30, 'remaining distance follows the route');
  assert.equal(hud.angle, 0, 'the arrow points at the next turn on the route');
});
