import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findWalkingRoute, clearSegment, routeProgress, reachedDestination, nearestWalkable, routeTo, createNavigator, walkingStep, pickMapPlace } from '../src/game/navigation.js';
import { NX, NZ, HX, HZ } from '../src/game/mapConst.js';

const bounds = { width: 20, height: 20 };

test('world routes cover the eastern island and southern extension using the map origin', () => {
  const walk = (x, z) => x >= -HX && x < NX - HX && z >= -HZ && z < NZ - HZ;
  for (const heightAt of [null, () => 0]) {
    for (const [start, target] of [
      [{ x: NX / 2 + 8, z: -90 }, { x: NX / 2 + 14, z: -90 }],
      [{ x: 0, z: NZ / 2 + 3 }, { x: 0, z: NZ / 2 + 7 }],
      [{ x: -HX + 2, z: -HZ + 2 }, { x: -HX + 6, z: -HZ + 2 }],
    ]) {
      const path = routeTo(walk, start, target, { heightAt });
      assert.ok(path, `route at ${start.x},${start.z}`);
      assert.ok(path.every(p => walk(p.x, p.z)));
      assert.equal(path.at(-1).x, target.x);
      assert.equal(path.at(-1).z, target.z);
    }
    assert.equal(routeTo(walk, { x: -HX - 5, z: 0 }, { x: -HX + 2, z: 0 }, { heightAt }), null);
  }
});

test('custom grids can use an explicit origin while centered grids keep their existing coordinates', () => {
  const walk = (x, z) => x >= 100 && x < 110 && z >= 200 && z < 210;
  const start = { x: 102, z: 202 }, target = { x: 108, z: 208 };
  assert.equal(routeTo(walk, start, target, { width: 10, height: 10 }), null);
  const path = routeTo(walk, start, target, { width: 10, height: 10, minX: 100, minZ: 200 });
  assert.ok(path);
  assert.deepEqual(path.at(-1), target);
  assert.ok(path.every(p => walk(p.x, p.z)));
});

test('automatic walking follows bridge and building routes without cutting corners at different frame rates', () => {
  for (const fps of [20, 60, 120]) {
    const canWalk = (x, z) => Math.abs(z) >= 2 || Math.abs(x - 4) <= 0.6;
    const position = { x: -4, z: -7 }, target = { x: -4, z: 7 };
    const path = findWalkingRoute(canWalk, position, target, bounds);
    let index = 1, frames = 0;
    while (!reachedDestination(path, position, canWalk) && frames++ < fps * 30) {
      const step = walkingStep(path, position, index, 5 / fps);
      index = step.index;
      const next = { x: position.x + step.x, z: position.z + step.z };
      assert(clearSegment(canWalk, position, next), 'automatic steps must stay on the bridge');
      Object.assign(position, next);
    }
    assert(reachedDestination(path, position, canWalk));
  }
});

test('automatic walking stops at the last waypoint without overshooting a sharp corner', () => {
  const path = [{ x: 0, z: 0 }, { x: 0.05, z: 0 }, { x: 0.05, z: 2 }];
  const step = walkingStep(path, path[0], 1, 1);
  assert.equal(step.x, 0.05); assert.equal(step.z, 0);
  assert.deepEqual(walkingStep(path, path.at(-1), 2, 1), { x: 0, z: 0, index: 3 });
});

test('map selection picks the nearest place, ignores regional labels and misses empty areas', () => {
  const shop = { id: 'shop', cat: '상점', x: 2, z: 1 };
  const places = [shop, { id: 'region', cat: '지역', x: 0, z: 0 }, { id: 'far', cat: '명소', x: 8, z: 0 }];
  assert.equal(pickMapPlace(places, { x: 0, z: 0 }, 3), shop);
  assert.equal(pickMapPlace(places, { x: 20, z: 20 }, 3), null);
});
function verify(path, canWalk, target) {
  assert(path?.length >= 2);
  for (let i = 1; i < path.length; i++) assert(clearSegment(canWalk, path[i - 1], path[i]), 'every route segment must avoid obstacles');
  assert(Math.hypot(path.at(-1).x - target.x, path.at(-1).z - target.z) <= 1.3);
}
test('finds a route around a building instead of drawing through it', () => {
  const walk = (x, z) => !(Math.abs(x) < 2 && Math.abs(z) < 3);
  const target = { x: 7, z: 0 };
  const path = findWalkingRoute(walk, { x: -7, z: 0 }, target, bounds);
  verify(path, walk, target);
  assert(path.some((p) => Math.abs(p.z) >= 3));
});
test('crosses the river using a narrow bridge', () => {
  const walk = (x, z) => Math.abs(z) >= 2 || Math.abs(x - 4) <= 0.6;
  const target = { x: -4, z: 7 };
  const path = findWalkingRoute(walk, { x: -4, z: -7 }, target, bounds);
  verify(path, walk, target);
  assert(path.some((p) => Math.abs(p.x - 4) <= 0.6));
});
test('chooses an accessible approach beside a blocked sign', () => {
  const walk = (x, z) => Math.hypot(x - 4, z) > 0.8;
  const target = { x: 4, z: 0 };
  const path = findWalkingRoute(walk, { x: -4, z: 0 }, target, bounds);
  verify(path, walk, target);
  assert(walk(path.at(-1).x, path.at(-1).z));
});
test('disconnected destinations and invalid starting points fail safely', () => {
  assert.equal(findWalkingRoute((x) => Math.abs(x) > 1, { x: -5, z: 0 }, { x: 5, z: 0 }, bounds), null);
  assert.equal(findWalkingRoute(() => false, { x: 0, z: 0 }, { x: 5, z: 0 }, bounds), null);
});
test('remaining route decreases, detects deviation, and ends at zero', () => {
  const path = [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 5, z: 5 }];
  assert.equal(routeProgress(path, path[0]).remaining, 10);
  assert.equal(routeProgress(path, { x: 5, z: 2 }).remaining, 3);
  assert.equal(routeProgress(path, path.at(-1)).remaining, 0);
  assert(routeProgress(path, { x: -4, z: -4 }).offRoute > 3);
});
test('diagonal routes do not cut through blocked corners', () => {
  const walk = (x, z) => !(x > 0 && x < 2 && z > -2 && z < 0);
  const target = { x: 4, z: 3 };
  const path = findWalkingRoute(walk, { x: -4, z: -3 }, target, bounds);
  verify(path, walk, target);
});
test('arrival triggers near the accessible endpoint, but not across a wall', () => {
  const path = [{ x: -3, z: 0 }, { x: 0, z: 0 }];
  assert.equal(reachedDestination(path, { x: -1, z: 0 }, () => true), false);
  assert.equal(reachedDestination(path, { x: -0.5, z: 0 }, () => true), true);
  assert.equal(reachedDestination(path, path.at(-1), () => true), true);
  assert.equal(reachedDestination(path, { x: -0.5, z: 0 }, (x) => !(x > -0.4 && x < -0.1)), false);
  assert.equal(reachedDestination([], { x: 0, z: 0 }, () => true), false);
});

test('nearestWalkable keeps walkable clicks and snaps blocked ones to the closest walkable spot', () => {
  const road = (x, z) => Math.abs(z) <= 1; // a road along x, buildings elsewhere
  assert.deepEqual(nearestWalkable(road, 3, 0.5), { x: 3, z: 0.5, snapped: false });
  const snapped = nearestWalkable(road, 3, 4);
  assert.equal(snapped.snapped, true);
  assert(road(snapped.x, snapped.z));
  assert(Math.hypot(snapped.x - 3, snapped.z - 4) <= 3.01, 'closest ring wins');
});

test('nearestWalkable gives up safely inside a bounded radius', () => {
  let calls = 0;
  const sea = () => { calls++; return false; };
  assert.equal(nearestWalkable(sea, 0, 0, { maxRadius: 4, step: 0.25 }), null);
  assert(calls < 2000, `bounded search, made ${calls} checks`);
  assert.equal(nearestWalkable((x) => x > 20, 0, 0, { maxRadius: 4 }), null, 'far land is out of range');
});

test('routeTo ends exactly on a walkable clicked destination', () => {
  const walk = (x, z) => !(Math.abs(x) < 2 && Math.abs(z) < 3);
  const target = { x: 7.13, z: 0.37 };
  const path = routeTo(walk, { x: -7, z: 0 }, target, bounds);
  verify(path, walk, target);
  assert.deepEqual(path.at(-1), target);
});

function fakeGuide(canWalk) {
  const log = [];
  const guide = createNavigator({
    canWalk,
    route: (walk, from, to) => routeTo(walk, from, to, bounds),
    draw: (path) => log.push(['draw', path.at(-1)]),
    clear: () => log.push(['clear']),
  });
  return { guide, log };
}

test('navigator starts place and clicked destinations through the same flow', () => {
  const sign = (x, z) => Math.hypot(x - 4, z) > 0.8; // search place sits on a blocked sign
  const { guide, log } = fakeGuide(sign);
  const placed = guide.start({ x: -4, z: 0 }, { x: 4, z: 0, name: '안내판', id: 'p:1' });
  assert.equal(placed.ok, true);
  assert.deepEqual(guide.current.place, { x: 4, z: 0, name: '안내판', id: 'p:1' }, 'pin stays on the place');
  assert(sign(guide.current.target.x, guide.current.target.z), 'route ends on a walkable snapped point');
  assert.deepEqual(guide.current.path.at(-1), guide.current.target);
  assert.deepEqual(log.map((l) => l[0]), ['draw']);
});

test('replacing a destination clears the previous route; failures keep the old one', () => {
  const walk = (x) => x < 6 || x > 8; // wall-less but x in (6, 8) is a river
  const { guide, log } = fakeGuide((x, z) => walk(x, z) && Math.abs(z) < 9);
  assert.equal(guide.start({ x: -5, z: 0 }, { x: 0, z: 5, name: '선택한 위치' }).ok, true);
  const first = guide.current;
  assert.equal(guide.start({ x: -5, z: 0 }, { x: 2, z: -5, name: '선택한 위치' }).ok, true);
  assert.notEqual(guide.current, first);
  assert.deepEqual(log.map((l) => l[0]), ['draw', 'clear', 'draw']);
  const second = guide.current;
  assert.deepEqual(guide.start({ x: -5, z: 0 }, { x: 9, z: 0 }), { ok: false, reason: 'noRoute' });
  assert.deepEqual(guide.start({ x: -5, z: 0 }, { x: 50, z: 50 }), { ok: false, reason: 'unwalkable' });
  assert.deepEqual(guide.start({ x: -5, z: 0 }, { x: NaN, z: 0 }), { ok: false, reason: 'invalid' });
  assert.equal(guide.current, second, 'failed starts leave the active guide alone');
  assert.equal(log.length, 3);
});

test('reroute redraws from the new position and stop clears once', () => {
  const { guide, log } = fakeGuide(() => true);
  guide.start({ x: -5, z: 0 }, { x: 5, z: 0, name: '선택한 위치' });
  const path = guide.reroute({ x: 0, z: 6 });
  assert.deepEqual(path[0], { x: 0, z: 6 });
  assert.deepEqual(path.at(-1), { x: 5, z: 0 });
  guide.stop(); guide.stop();
  assert.equal(guide.current, null);
  assert.equal(guide.reroute({ x: 0, z: 0 }), null);
  assert.deepEqual(log.map((l) => l[0]), ['draw', 'clear', 'draw', 'clear']);
});

test('a snapped spot behind a wall falls back to approaching the original place', () => {
  const walk = (x, z) => Math.hypot(x, z) > 0.5; // place sits on a small blocked post
  const pocket = { x: 1.5, z: 3.6, snapped: true }; // pretend the closest walkable spot is sealed off
  const guide = createNavigator({ canWalk: walk, snap: () => pocket,
    route: (w, from, to) => (to === pocket ? null : routeTo(w, from, to, bounds)), draw() {}, clear() {} });
  assert.equal(guide.start({ x: -5, z: 0 }, { x: 0, z: 0, name: '기둥' }).ok, true);
  assert.deepEqual(guide.current.target, guide.current.path.at(-1));
  assert(Math.hypot(guide.current.target.x, guide.current.target.z) <= 1.3);
});
