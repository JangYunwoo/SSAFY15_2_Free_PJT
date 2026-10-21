import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { MarketNavigation, MARKET_NAVIGATION as nav } from '../src/game/marketNavigation.js';
import { BUILDING_ASSETS } from '../src/game/buildingAssets.js';
import { LANDMARKS } from '../src/game/seoulMap.js';

const navigation = new MarketNavigation();
const point = (x, y, z) => ({ x, y, z });

test('spawn, exit approach and all twelve stall interactions are walkable', () => {
  assert(navigation.canWalk(nav.spawn[0], nav.spawn[2]));
  assert(navigation.canWalk(nav.exit.center[0], nav.exit.center[2] - 0.5));
  assert.equal(nav.interaction_points.length, 12);
  for (const { name, position: [x, , z] } of nav.interaction_points) assert(navigation.canWalk(x, z), name);
});

test('ground floor paths connect every stall, the guide and the stairs to the entrance', () => {
  // Flood fill checks actual exported obstacles, including narrow gaps between stalls.
  const step = 0.25, queue = [[0, 13.5]], visited = new Set(['0,54']);
  for (let i = 0; i < queue.length; i++) {
    const [x, z] = queue[i];
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const nx = x + dx, nz = z + dz, key = `${nx / step},${nz / step}`;
      if (visited.has(key) || !navigation.canWalk(nx, nz, 0)) continue;
      visited.add(key); queue.push([nx, nz]);
    }
  }
  for (const target of [...nav.interaction_points.map((s) => s.position), [-3.2, 0, 12.5], [13.7, 0, -2.5]]) {
    assert(queue.some(([x, z]) => Math.hypot(x - target[0], z - target[2]) < 0.4), `unreachable ${target}`);
  }
});

test('movement stops at stalls, walls and stairs even during a long frame', () => {
  const p = point(-4.8, 0, 10);
  navigation.move(p, 0, -20);
  assert(p.z >= 7 + 3.8 / 2 + nav.player_radius - 0.01);
  assert(!navigation.canWalk(20, 0));
  assert(!navigation.canWalk(0, 15));
  assert(!navigation.canWalk(NaN, 0));
  assert(!navigation.canWalk(13.7, -7, 0), 'cannot jump into the middle of the stairs');
});

test('walks up the whole staircase, across the balcony and back down', () => {
  const p = point(13.7, 0, -2.5);
  for (let i = 0; i < 100; i++) navigation.move(p, 0, -0.1);
  assert(Math.abs(p.z + 12.5) < 0.01);
  assert.equal(p.y, nav.balcony.height);
  navigation.move(p, -20, 0);
  assert(p.x < 0); assert.equal(p.y, nav.balcony.height);
  const z = p.z;
  navigation.move(p, 0, 5);
  assert(p.z < -11.6, 'balcony railing prevents walking off');
  navigation.move(p, 13.7 - p.x, z - p.z);
  for (let i = 0; i < 100; i++) navigation.move(p, 0, 0.1);
  assert(Math.abs(p.z + 2.5) < 0.01);
  assert.equal(p.y, 0);
});

test('floor selection and obstacles depend on height under the balcony', () => {
  assert.equal(navigation.heightAt(-4, -13, 0), 0);
  assert.equal(navigation.heightAt(-4, -13, 4.23), 4.23);
  assert(!navigation.canWalk(-8, -13.7, 0), 'counter blocks ground floor');
  assert(navigation.canWalk(-8, -13.7, 4.23), 'counter does not block upstairs');
  const p = point(13.7, 2, -7);
  navigation.move(p, -4, 0);
  assert(p.x > 13, 'stair side rail prevents leaving the staircase');
});

test('deployed GLBs match authored files and exterior fits its reserved site', () => {
  for (const name of ['noryangjin_fish_market', 'noryangjin_market_interior']) {
    const file = readFileSync(new URL(`../public/models/${name}.glb`, import.meta.url));
    const source = readFileSync(new URL(`../../assets/seoul-buildings/exports/${name}.glb`, import.meta.url));
    assert(file.equals(source), name);
    assert.equal(file.toString('ascii', 0, 4), 'glTF');
  }
  const site = LANDMARKS.find((l) => l.id === 'noryangjin'), asset = BUILDING_ASSETS.noryangjin;
  assert(60 / 2 * asset.scale <= site.hw);
  assert(29.05 / 2 * asset.scale <= site.hd);
  assert(site.door[1] > asset.collision[3] * asset.scale + 0.4);
});
