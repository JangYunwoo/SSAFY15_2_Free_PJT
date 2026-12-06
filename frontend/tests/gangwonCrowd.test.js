import test from 'node:test';
import assert from 'node:assert/strict';
import { GANGWON_CROWD_SPOTS, GANGWON_CASINO_WALK_ROUTES, stepCasinoWalker } from '../src/game/gangwonCrowdLayout.js';
import { GANGWON_SPAS } from '../src/game/gangwonSpa.js';
import { inPoolWater } from '../src/game/gangwonPool.js';
import { GANGWON_ISLAND, SeoulMap } from '../src/game/seoulMap.js';

test('casino resort crowd fills each requested attraction and stays in the water', () => {
  const count = (area) => GANGWON_CROWD_SPOTS.filter((spot) => spot.area === area).length;
  assert.equal(count('club'), 7);
  assert.equal(count('spa-west'), 1);
  assert.equal(count('spa-east'), 2);
  assert.equal(count('bar'), 5);
  assert.equal(count('pool'), 4);
  assert.equal(GANGWON_CROWD_SPOTS.length + GANGWON_CASINO_WALK_ROUTES.length, 23);
  for (const spot of GANGWON_CROWD_SPOTS.filter((item) => item.area === 'pool')) {
    assert.equal(inPoolWater(spot.x, spot.z, 0.35), true);
    assert.ok(spot.y < 0);
  }
  for (const [area, spa] of [['spa-west', GANGWON_SPAS[0]], ['spa-east', GANGWON_SPAS[1]]]) {
    for (const spot of GANGWON_CROWD_SPOTS.filter((item) => item.area === area)) {
      assert.ok(Math.hypot(spot.x - spa.x, spot.z - spa.z) < 1);
      assert.ok(spot.y < 0);
    }
  }
});

test('four walking loops stay on the paved area and clear of the entrance', () => {
  const map = new SeoulMap();
  assert.equal(GANGWON_CASINO_WALK_ROUTES.length, 4);
  for (const route of GANGWON_CASINO_WALK_ROUTES) {
    assert.equal(route.length, 4);
    for (const point of route) {
      assert.equal(map.surfaceAt(point.x, point.z), 'plaza');
      assert.ok(Math.abs(point.x - GANGWON_ISLAND.x) > 10.2);
      assert.ok(point.z > GANGWON_ISLAND.z + 3.2);
    }
  }
});

test('casino walker advances, pauses at corners, and turns away from blocked ground', () => {
  const route = [{ x: 0, z: 0 }, { x: 2, z: 0 }, { x: 2, z: 2 }];
  const start = { x: 0, z: 0, target: 1, wait: 0 };
  const moved = stepCasinoWalker(start, route, 1, 1, () => true);
  assert.equal(moved.x, 1);
  assert.equal(moved.moving, true);
  const blocked = stepCasinoWalker(start, route, 1, 1, () => false);
  assert.equal(blocked.x, 0);
  assert.equal(blocked.target, 2);
  assert.equal(blocked.moving, false);
  const corner = stepCasinoWalker({ ...start, x: 2 }, route, 1, 1, () => true);
  assert.equal(corner.target, 2);
  assert.ok(corner.wait > 0);
  assert.equal(stepCasinoWalker(corner, route, 1, 0.1, () => true).moving, false);
});
