import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { onGangwonIsland } from '../src/game/seoulMap.js';
import { buildGangwonPool, GANGWON_POOL, POOL_SEAT_H, POOL_WATER_Y, inPoolWater, POOL_MESSAGE } from '../src/game/gangwonPool.js';
import { buildGangwonSpa, GANGWON_SPAS } from '../src/game/gangwonSpa.js';
import { buildGangwonSwimCart, SWIM_CART, SWIM_CART_BULBS } from '../src/game/gangwonSwimCart.js';
import { BEACH_ZONES, inBeachZone } from '../src/game/gangwonBeach.js';

// 깃발 글씨 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };

const fakeWorld = () => {
  const colliders = [];
  return { scene: new THREE.Scene(), interactables: [], colliders, glowSpots: [], landmarkPins: [], landmarkTicks: [], addCollider: (c) => colliders.push(c) };
};
const engineSrc = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');

test('수영장 · 온탕 들어가기: 물가 자리마다 물속 자리 (수영복을 입으면 담금) · 물속 자리는 물 안 · 수면이 가슴께', () => {
  const world = fakeWorld();
  buildGangwonPool(world, { bulbs: [], flames: [] });
  const pools = world.interactables.filter((it) => it.kind === 'pool');
  assert.equal(pools.length, 4);
  for (const it of pools) {
    assert.ok(it.water?.seats?.length >= 6);
    for (const [x, z] of it.water.seats) assert.ok(inPoolWater(x, z), `수영장 물 안 (${x.toFixed(1)}, ${z.toFixed(1)})`);
    assert.equal(it.water.seatH, POOL_SEAT_H);
  }
  assert.ok(POOL_SEAT_H < POOL_WATER_Y, '엉덩이는 수면 아래');
  const spaWorld = fakeWorld();
  buildGangwonSpa(spaWorld, { bulbs: [], flames: [] });
  const spas = spaWorld.interactables.filter((it) => it.kind === 'pool');
  assert.equal(spas.length, GANGWON_SPAS.length);
  spas.forEach((it, i) => { for (const [x, z] of it.water.seats) assert.ok(Math.hypot(x - GANGWON_SPAS[i].x, z - GANGWON_SPAS[i].z) < 1.5, '온탕 안'); });
  assert.match(POOL_MESSAGE, /수영복/);
});

test('엔진: 물가에서 E → 수영복 (category swim · 크롭 수영복 · 수영 반바지 무엇이든) 을 입었거나 자동으로 갈아입으면 벤치 앉기처럼 물에 담그고, 못 갈아입으면 안내 · 나올 때는 "물에서 나오기"', () => {
  assert.match(engineSrc, /if \(nearest\.kind === 'pool'\) \{ enterWater\(nearest\); return; \}/);
  assert.match(engineSrc, /async function enterWater\(it\) \{\s*if \(!it\.water\) \{ sfx\.click\(\); toast\(it\.message \|\| POOL_MESSAGE\); return; \}\s*if \(!wearingSwim\(S\.look\)\) \{[\s\S]*?if \(!\(await swimChanger\.change\(\)\)\) \{ sfx\.click\(\); toast\(it\.message \|\| POOL_MESSAGE\); return; \}[\s\S]*?sitOnBench\(\{ \.\.\.it\.water, water: true \}\);/);
  assert.match(engineSrc, /label: seated\.water \? '물에서 나오기' : '일어나기'/);
});

test('수영복 상점 (손수레 노점): 수영장 데크 북쪽 끝 섬 안 · 수영복 칸만 파는 swimshop 을 엶 · 둘레 야자수는 비움', () => {
  const world = fakeWorld();
  const spot = buildGangwonSwimCart(world);
  assert.equal(spot.kind, 'swim-cart');
  assert.ok(onGangwonIsland(SWIM_CART.x, SWIM_CART.z));
  assert.ok(Math.abs(SWIM_CART.x - GANGWON_POOL.x) < 1 && SWIM_CART.z < GANGWON_POOL.z - GANGWON_POOL.deckW / 2, '데크 북쪽 끝 바깥');
  assert.ok(Math.hypot(spot.x - GANGWON_POOL.x, spot.z - GANGWON_POOL.z) < 15, '수영장 바로 옆');
  assert.ok(world.colliders.length >= 2, '손수레 · 깃발 충돌');
  assert.match(spot.label, /수영복 상점/);
  assert.ok(world.landmarkPins.some((p) => p.id === 'gangwon-swim-cart' && p.name === '수영복 상점'));
  assert.ok(BEACH_ZONES.swimCart && inBeachZone(SWIM_CART.x, SWIM_CART.z), '야자수를 심지 않는 구역');
  assert.match(engineSrc, /if \(nearest\.kind === 'swim-cart'\) \{ openShopPanel\('swimshop'/);
  const shop = readFileSync(new URL('../src/components/CustomizationShop.jsx', import.meta.url), 'utf8');
  assert.match(shop, /kind === 'swimshop' \? \[SWIM_TAB\]/, '수영복 칸만');
  assert.match(shop, /kind === 'swimshop' \? SWIM_TAB : 'top'/, '처음부터 수영복 칸');
});

// 2026-11-10: 생선 카트처럼 차양 앞 처마 전구 줄 (해변 전구 목록으로 노을부터 켜짐)
test('수영복 상점 손수레도 차양 앞 처마에 따뜻한 전구 줄 · 해변 전구 목록으로 켜짐', () => {
  const world = fakeWorld(), lights = { bulbs: [], flames: [] };
  buildGangwonSwimCart(world, lights);
  assert.ok(SWIM_CART_BULBS.length >= 5);
  assert.equal(lights.bulbs.length, SWIM_CART_BULBS.length, '버리는 목록이 아니라 해변 전구 목록에 들어감');
  for (const b of SWIM_CART_BULBS) assert.ok(b.y > 1.8 && b.y < 2.15, '처마 아래 · 손님 머리 위');
  for (const [, y, , color] of lights.bulbs) { assert.ok(y > 1.8, '빛 번짐도 전구 높이'); assert.equal(color, '#ffe7a8'); }
});
