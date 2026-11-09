import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildGangwonPool, POOL_SEAT_H, POOL_WATER_Y, inPoolWater, POOL_MESSAGE } from '../src/game/gangwonPool.js';
import { buildGangwonSpa, GANGWON_SPAS } from '../src/game/gangwonSpa.js';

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

test('엔진: 물가에서 E → 수영복 (category swim) 을 입었을 때만 벤치 앉기처럼 물에 담그고, 아니면 안내 · 나올 때는 "물에서 나오기"', () => {
  assert.match(engineSrc, /if \(nearest\.kind === 'pool'\) \{ enterWater\(nearest\); return; \}/);
  assert.match(engineSrc, /function enterWater\(it\) \{\s*if \(CUSTOM_ITEMS\[S\.look\?\.onepiece\]\?\.category !== 'swim' \|\| !it\.water\) \{ sfx\.click\(\); toast\(POOL_MESSAGE\); return; \}\s*sitOnBench\(\{ \.\.\.it\.water, water: true \}\);/);
  assert.match(engineSrc, /label: seated\.water \? '물에서 나오기' : '일어나기'/);
});
