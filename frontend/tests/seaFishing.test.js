import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { GANGWON_ISLAND, HX, HZ, NX, NZ, SeoulMap, T, WK, onGangwonIsland } from '../src/game/seoulMap.js';
import { isSeaFishingShore, seaFishingSpot } from '../src/game/seaFishingShore.js';
import { WorldSeaFishing, reelBarAfterPress, reelBarAfterTick, reelFishAfterTick } from '../src/game/worldSeaFishing.js';

const map = new SeoulMap();

test('sea fishing is available at outer coasts, not in the river or on the water', () => {
  const { x, z } = GANGWON_ISLAND;
  assert.equal(isSeaFishingShore(map, x + 16, z + 31), true);
  assert.equal(isSeaFishingShore(map, x, z), false);
  assert.equal(isSeaFishingShore(map, x + 16, z + 35), false);

  let otherCoast = null;
  for (let tz = 3; tz < NZ - 3 && !otherCoast; tz++) for (let tx = 3; tx < NX - 3; tx++) {
    const k = map.i(tx, tz), px = tx + 0.5 - HX, pz = tz + 0.5 - HZ;
    if (map.tile[k] === T.SAND && !onGangwonIsland(px, pz) && isSeaFishingShore(map, px, pz)) {
      otherCoast = [px, pz]; break;
    }
  }
  assert.ok(otherCoast, 'sea fishing is not limited to Gangwon Island');
  const river = map.i(...map.t(0, 0));
  assert.notEqual(map.wk[river], WK.OUT);
  assert.equal(isSeaFishingShore(map, 0, 0), false);
});

test('sea fishing points the character toward open water without entering a game scene', () => {
  const { x, z } = GANGWON_ISLAND;
  const shore = seaFishingSpot(map, x + 16, z + 31);
  assert.ok(shore);
  assert.ok(Math.abs(Math.hypot(shore.dx, shore.dz) - 1) < 1e-8);
  const [tx, tz] = map.t(shore.x, shore.z);
  assert.equal(map.wk[map.i(tx, tz)], WK.OUT);
});

test('world fishing charges and casts toward the sea without switching scenes', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.phase = 'ready';
  fishing.message = () => {};
  fishing.meter = () => {};
  fishing.tip = new THREE.Object3D();
  fishing.tmp = new THREE.Vector3();
  fishing.from = new THREE.Vector3();
  fishing.to = new THREE.Vector3();
  fishing.player = new THREE.Group();
  fishing.spot = { dx: 1, dz: 0 };
  fishing.press();
  assert.equal(fishing.phase, 'charge');
  fishing.power = 0.5;
  fishing.release();
  assert.equal(fishing.phase, 'fly');
  assert.ok(Math.abs(fishing.to.x - 12.6) < 1e-8);
});

test('reel bar rises a fixed step per press, holds while pressed, and falls when released', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.phase = 'reel';
  fishing.held = false;
  fishing.barPos = 0.2;
  fishing.barEl = { style: {} };
  fishing.press();
  assert.ok(Math.abs(fishing.barPos - 0.28) < 1e-8);
  fishing.press();
  assert.ok(Math.abs(fishing.barPos - 0.28) < 1e-8, 'holding does not auto-repeat');
  fishing.release();
  fishing.press();
  assert.ok(Math.abs(fishing.barPos - 0.36) < 1e-8);

  assert.ok(Math.abs(reelBarAfterPress(0.2) - 0.28) < 1e-8);
  assert.ok(Math.abs(reelBarAfterPress(0.65) - 0.7) < 1e-8);
  assert.equal(reelBarAfterTick(0.35, 0.5, true), 0.35);
  assert.ok(Math.abs(reelBarAfterTick(0.35, 0.5, false) - 0.24) < 1e-8);
  assert.equal(reelBarAfterTick(0.1, 1, false), 0);
});

test('fish movement is capped at a slower rate', () => {
  assert.ok(Math.abs(reelFishAfterTick(0.2, 0.9, 0.5) - 0.31) < 1e-8);
  assert.ok(Math.abs(reelFishAfterTick(0.8, 0.1, 0.5) - 0.69) < 1e-8);
});
