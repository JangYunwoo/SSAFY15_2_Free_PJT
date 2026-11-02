import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import {
  MarketNavigation, MARKET_NAVIGATION as nav, MARKET_HALF, MARKET_BUYER, MARKET_BUYER_COUNTER,
  MARKET_FISH_TANKS, MARKET_ICE_DISPLAYS, MARKET_FILLET_TABLES, isOnMarketFloor,
} from '../src/game/marketNavigation.js';
import { BUILDING_ASSETS } from '../src/game/buildingAssets.js';
import { LANDMARKS } from '../src/game/seoulMap.js';

const navigation = new MarketNavigation();
const point = (x, y, z) => ({ x, y, z });

test('the market is one small floor: no stairs, balcony or buying wing', () => {
  assert(MARKET_HALF.x * 2 <= 24 && MARKET_HALF.z * 2 <= 20, 'smaller than the old 41 × 30m hall');
  assert.equal(nav.stair_ramp, undefined);
  assert.equal(nav.balcony, undefined);
  assert.equal(nav.floor.regions, undefined, 'a single rectangle, no side wing');
  assert(!nav.colliders.some(({ name }) => /stair|mezzanine|balcony|wing|partition/.test(name)));
  assert(nav.colliders.every(({ center }) => center[1] < 3), 'every collider stands on the ground floor');
  assert.equal(navigation.heightAt(0, 0, 4.2), 0, 'there is no upper floor to climb to');
});

test('the fish buyer stands straight ahead of the entrance on the line of sight', () => {
  const [sx, , sz] = nav.spawn, [ex, , ez] = nav.exit.center;
  assert.equal(sx, 0); assert.equal(ex, 0);
  assert.equal(MARKET_BUYER.x, sx, 'buyer is centred on the entrance, not off to the left');
  assert.equal(MARKET_BUYER_COUNTER.center[0], sx);
  assert(MARKET_BUYER.z < MARKET_BUYER_COUNTER.center[2], 'buyer stands behind the counter');
  assert(MARKET_BUYER_COUNTER.center[2] < -nav.floor.max_xz[1] / 2, 'counter is at the far (back) end facing the door');
  assert.equal(MARKET_BUYER.yaw, 0, 'buyer faces the entrance');
  // 입구에서 매입 카운터 앞까지 곧장 걸어갈 수 있다 (가는 길에 아무것도 없음)
  for (let z = sz; z >= MARKET_BUYER.spot.z; z -= 0.1) assert(navigation.canWalk(sx, z), `aisle blocked at z=${z.toFixed(1)}`);
  const p = point(sx, 0, sz);
  navigation.move(p, 0, MARKET_BUYER.spot.z - sz);
  assert(Math.abs(p.z - MARKET_BUYER.spot.z) < 1e-6 && p.x === sx, 'one straight walk reaches the buyer');
  // 통로 양옆 진열대 사이로 매입상이 가려지지 않는다
  for (const { center: [x], size: [w] } of MARKET_ICE_DISPLAYS) assert(Math.abs(x) - w / 2 > 2.5, 'displays leave a wide central aisle');
});

test('spawn, exit and the buyer are walkable while fixtures block movement', () => {
  assert(navigation.canWalk(nav.spawn[0], nav.spawn[2]));
  assert(navigation.canWalk(nav.exit.center[0], nav.exit.center[2] - 0.3));
  assert(navigation.canWalk(MARKET_BUYER.spot.x, MARKET_BUYER.spot.z));
  assert(!navigation.canWalk(...[MARKET_BUYER_COUNTER.center[0], MARKET_BUYER_COUNTER.center[2]]));
  assert.equal(MARKET_FISH_TANKS.length, 6);
  for (const { center: [x, , z] } of [...MARKET_FISH_TANKS, ...MARKET_ICE_DISPLAYS, ...MARKET_FILLET_TABLES]) {
    assert(!navigation.canWalk(x, z), `fixture at ${x},${z} blocks walking`);
  }
  for (const { center: [x] } of MARKET_FISH_TANKS) assert(Math.abs(x) > 8, 'live tanks line the side walls');
  assert(!navigation.canWalk(NaN, 0));
  assert(!navigation.canWalk(0, MARKET_HALF.z + 1));
  assert(isOnMarketFloor(0, 0, nav.player_radius));
  assert(!isOnMarketFloor(MARKET_HALF.x, 0, nav.player_radius));
});

test('every walkable spot is reachable from the entrance', () => {
  const step = 0.25, key = (x, z) => `${Math.round(x / step)},${Math.round(z / step)}`;
  const queue = [[nav.spawn[0], nav.spawn[2]]], seen = new Set([key(...queue[0])]);
  for (let i = 0; i < queue.length; i++) {
    const [x, z] = queue[i];
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const nx = x + dx, nz = z + dz, k = key(nx, nz);
      if (seen.has(k) || !navigation.canWalk(nx, nz)) continue;
      seen.add(k); queue.push([nx, nz]);
    }
  }
  for (const [x, z] of [[MARKET_BUYER.spot.x, MARKET_BUYER.spot.z], [-7.6, 0], [7.6, 0], [-7.4, -5.9], [7.4, -5.9]]) {
    assert(queue.some(([qx, qz]) => Math.hypot(qx - x, qz - z) < 0.3), `unreachable ${x},${z}`);
  }
  assert(!queue.some(([qx, qz]) => Math.hypot(qx - MARKET_BUYER.x, qz - MARKET_BUYER.z) < 0.6), 'the area behind the counter is staff only');
});

test('movement stops at fixtures and walls even during a long frame', () => {
  const p = point(MARKET_BUYER.spot.x, 0, MARKET_BUYER.spot.z);
  navigation.move(p, 0, -20);
  const counterFront = MARKET_BUYER_COUNTER.center[2] + MARKET_BUYER_COUNTER.size[2] / 2;
  assert(p.z >= counterFront + nav.player_radius - 0.01, 'stops at the buyer counter');
  const q = point(-7.6, 0, 0);
  navigation.move(q, -20, 0);
  assert(q.x > -9, 'stops at the wall tanks');
  assert.equal(q.y, 0);
});

test('the old interior GLB is no longer shipped and the exterior still fits its site', () => {
  assert(!existsSync(new URL('../public/models/noryangjin_market_interior.glb', import.meta.url)));
  const interior = readFileSync(new URL('../src/game/noryangjinInterior.js', import.meta.url), 'utf8');
  assert.doesNotMatch(interior, /GLTFLoader|noryangjin_market_interior/);
  const file = readFileSync(new URL('../public/models/noryangjin_fish_market.glb', import.meta.url));
  const source = readFileSync(new URL('../../assets/seoul-buildings/exports/noryangjin_fish_market.glb', import.meta.url));
  assert(file.equals(source));
  const site = LANDMARKS.find((l) => l.id === 'noryangjin'), asset = BUILDING_ASSETS.noryangjin;
  assert(60 / 2 * asset.scale <= site.hw);
  assert(29.05 / 2 * asset.scale <= site.hd);
  assert(site.door[1] > asset.collision[3] * asset.scale + 0.4);
});
