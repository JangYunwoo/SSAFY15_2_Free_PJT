import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BOAT_ANCHOR_SPEED, boatFishingBlockedText, boatFishingSpot } from '../src/game/boatFishing.js';
import { HX, HZ, NX, NZ, SeoulMap, T, WK } from '../src/game/seoulMap.js';
import { boatWater } from '../src/game/gangwonNav.js';
import { fishingWaterAt } from '../src/game/seaFishingShore.js';
import { WorldSeaFishing } from '../src/game/worldSeaFishing.js';

// 출항권은 없앴다: 배를 타고 멈추면 누구나 한강 · 바다에서 낚시한다
test('boat fishing starts without a ticket, on water, away from piers and when the boat is stopped', () => {
  assert.equal(boatFishingSpot({ riding: false, v: 0, heading: 0, water: 'sea' }), null);
  assert.equal(boatFishingSpot({ riding: true, v: 0, heading: 0, water: 'sea', nearPier: true }), null);
  assert.deepEqual(boatFishingSpot({ riding: true, v: BOAT_ANCHOR_SPEED + 0.5, heading: 0, water: 'sea' }), { blocked: 'moving' });
  const spot = boatFishingSpot({ riding: true, v: 0.1, heading: Math.PI / 2, water: 'sea' });
  assert.ok(Math.abs(spot.dx - 1) < 1e-9 && Math.abs(spot.dz) < 1e-9);
  assert.equal(spot.water, 'sea');
  assert.equal(boatFishingSpot({ riding: true, v: 0, heading: 0, water: 'han' }).water, 'han');
  assert.deepEqual(boatFishingSpot({ riding: true, v: 0, heading: 0, water: null }), { blocked: 'noWater' }, 'streams · under bridges');
  assert.equal(boatFishingSpot({ riding: true, v: 3, heading: 0, water: null }), null, 'quiet while sailing past');
  assert.match(boatFishingBlockedText('noWater').message, /하천/);
  assert.match(boatFishingBlockedText('moving').label, /멈추면/);
});

test('the sea named in the hint is reachable by water taxi from the Han, west and east', () => {
  const map = new SeoulMap();
  let start = -1;
  for (let k = 0; k < NX * NZ && start < 0; k++) if (map.tile[k] === T.WATER && map.wk[k] === WK.HAN) start = k;
  const seen = new Uint8Array(NX * NZ), q = [start];
  seen[start] = 1;
  let west = false, east = false;
  for (let h = 0; h < q.length && !(west && east); h++) {
    const k = q[h], tx = k % NX, tz = (k / NX) | 0, x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (fishingWaterAt(map, x, z) === 'sea') { if (x < 0) west = true; else east = true; }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = tx + dx, nz = tz + dz;
      if (!map.inb(nx, nz) || seen[map.i(nx, nz)] || !boatWater(map, nx + 0.5 - HX, nz + 0.5 - HZ)) continue;
      seen[map.i(nx, nz)] = 1; q.push(map.i(nx, nz));
    }
  }
  assert.ok(west && east, 'sea fishing water is reachable west (Gangseo) and east (Gangdong) of the Han');
});

test('a cast the server rejects keeps its reason on screen after the bobber comes back', async () => {
  const tiles = new Uint8Array(100).fill(T.WATER), kinds = new Uint8Array(100).fill(WK.OUT);
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.map = { tile: tiles, wk: kinds, t: (x, z) => [Math.floor(x), Math.floor(z)], inb: (x, z) => x >= 0 && z >= 0 && x < 10 && z < 10, i: (x, z) => z * 10 + x };
  fishing.player = new THREE.Group(); fishing.spot = { dx: 1, dz: 0 };
  fishing.tip = new THREE.Object3D(); fishing.tmp = new THREE.Vector3();
  fishing.from = new THREE.Vector3(); fishing.to = new THREE.Vector3();
  fishing.bobber = { position: new THREE.Vector3() };
  fishing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  fishing.avatar = { joints: { armR: { rotation: { x: 0, z: 0 } } } };
  fishing.arm = fishing.armX = 0; fishing.reelEl = { hidden: true };
  let shown = '';
  fishing.message = (text) => { shown = text; }; fishing.meter = () => {};
  fishing.piers = () => [];
  const reason = '배를 멈춘 뒤 낚시해 주세요.';
  fishing.onCast = () => Promise.reject(new Error(reason));
  fishing.phase = 'charge'; fishing.held = true; fishing.power = 0;
  fishing.release();
  fishing.update(0.6, 0);
  assert.equal(fishing.phase, 'wait');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fishing.phase, 'retrieve');
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught', 'the rejection is shown like a missed cast');
  assert.equal(shown, reason, 'not replaced by the ready text');
});
