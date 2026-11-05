import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import CART from '../../shared/fishCart.json' with { type: 'json' };
import { SeoulMap, T, onGangwonIsland } from '../src/game/seoulMap.js';
import { GANGWON_LAKE, inGangwonLake } from '../src/game/gangwonFountainShow.js';
import { buildGangwonBeach } from '../src/game/gangwonBeach.js';
import { gangwonPalms } from '../src/game/gangwonCasino.js';
import { buildGangwonFishCart, FISH_CART } from '../src/game/gangwonFishCart.js';
import { interactionProximity } from '../src/game/interactionZone.js';

const fakeWorld = () => {
  const colliders = [];
  return { scene: new THREE.Scene(), interactables: [], colliders, glowSpots: [], addCollider: (c) => colliders.push(c) };
};
const overlaps = (a, b) => {
  if (b.type === 'c') {
    const cx = Math.max(a.x0, Math.min(b.x, a.x1)), cz = Math.max(a.z0, Math.min(b.z, a.z1));
    return Math.hypot(cx - b.x, cz - b.z) < b.r;
  }
  return a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
};

test('fish cart sits at the shared spot the server checks, left (west) of the fountain lake', () => {
  assert.equal(FISH_CART.x, CART.x);
  assert.equal(FISH_CART.z, CART.z);
  assert.ok(onGangwonIsland(CART.x, CART.z));
  assert.ok(CART.x < GANGWON_LAKE.x - GANGWON_LAKE.rx, 'west of the lake');
  assert.ok(CART.z <= GANGWON_LAKE.z && CART.z >= GANGWON_LAKE.z - GANGWON_LAKE.rz, 'beside the lake, not north or south of it');
});

test('fish cart opens the same fish-buyer sale as Noryangjin and the prompt only shows where the server accepts the sale', () => {
  const world = fakeWorld();
  const spot = buildGangwonFishCart(world);
  assert.equal(world.interactables.length, 1);
  assert.equal(spot.kind, 'fish-buyer', 'same kind as the Noryangjin buyer → same FishMarket panel');
  assert.match(spot.label, /생선 판매 카트/);
  // 상호작용 표시가 뜨는 가장 먼 자리도 서버 판정 반경 안
  assert.ok(Math.hypot(spot.x - CART.x, spot.z - CART.z) + spot.r <= CART.sellRadius);
  assert.ok(interactionProximity(spot, { x: spot.x, z: spot.z }) < Infinity);
  assert.ok(spot.x > CART.x, 'customer side faces east, toward the fountain');
  assert.equal(world.scene.children.length, 1, 'one merged mesh like the other beach props');
});

test('fish cart does not overlap the lake, cabana, palms or block the walkway beside the fountain', () => {
  const world = fakeWorld();
  buildGangwonFishCart(world);
  const cart = world.colliders[0];
  assert.equal(cart.type, 'r');
  for (const [x, z] of [[cart.x0, cart.z0], [cart.x0, cart.z1], [cart.x1, cart.z0], [cart.x1, cart.z1]]) {
    assert.ok(!inGangwonLake(x, z, -0.6), `corner ${x},${z} clear of the lake curb`);
  }
  const beach = fakeWorld();
  buildGangwonBeach(beach, []);
  for (const c of beach.colliders) assert.ok(!overlaps(cart, c), `clear of beach collider ${JSON.stringify(c)}`);
  for (const it of beach.interactables) assert.ok(Math.hypot(Math.max(cart.x0 - it.x, 0, it.x - cart.x1), Math.max(cart.z0 - it.z, 0, it.z - cart.z1)) > 2, 'clear of cabana seats');
  for (const [px, pz] of gangwonPalms()) assert.ok(!overlaps(cart, { type: 'c', x: px, z: pz, r: 1.2 }), `clear of palm ${px},${pz}`);
  // 카트와 호수 사이 산책로가 넉넉히 남음
  assert.ok(GANGWON_LAKE.x - GANGWON_LAKE.rx - cart.x1 >= 3.5, 'walkway between cart and lake stays at least 3.5 wide');
  // 카트는 포장 산책로(광장) 가장자리 위
  const m = new SeoulMap();
  const [tx, tz] = m.t(CART.x, CART.z);
  assert.equal(m.tile[m.i(tx, tz)], T.PLAZA);
});

test('the world interaction and the Noryangjin interior share one fish-buyer handler', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /nearest\.kind === 'fish-buyer'\) \{ openFishBuyer\(nearest\)/);
  assert.match(engine, /n\.kind === 'fish-buyer'\) openFishBuyer\(n\)/);
  assert.match(engine, /function openFishBuyer\(spot\)[\s\S]{0,300}openShopPanel\('fishmarket'/);
  const casino = readFileSync(new URL('../src/game/gangwonCasino.js', import.meta.url), 'utf8');
  assert.match(casino, /buildGangwonFishCart\(world\)/);
});
