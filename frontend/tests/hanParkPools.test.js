// 한강공원 물놀이장 (잠실 직사각 풀 · 둥근 아기 풀 · 난지 반원 풀) 에 수영복 입고 들어가기 · 물 위 소품 비우기 (hanParkScene.hanPool)
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

// 판자 무늬 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'getImageData' || k === 'createImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { SeoulMap } = await import('../src/game/seoulMap.js');
const { buildHanParks, HAN_POOL_MESSAGE } = await import('../src/game/hanParkScene.js');
const { groundMasks } = await import('../src/game/terrainSurface.js');
const { waterAt, SWIM_MARGIN } = await import('../src/game/swim.js');

const built = (() => {
  const map = new SeoulMap(), { land, stream } = groundMasks(map);
  const world = { map, scene: new THREE.Scene(), interactables: [], treeList: [], signSpots: [], glowSpots: [], landmarkPins: [], landField: land, streamField: stream, colliders: [], addCollider(c) { this.colliders.push(c); } };
  buildHanParks(world);
  return world;
})();
const pools = built.hanPools || [];
const near = (list, x, z) => (list || []).some((c) => Math.hypot(c.x - x, c.z - z) < c.r);

test('잠실 (직사각 · 둥근 아기 풀) · 난지 (반원) 물놀이장 셋 다 수영장처럼 들어가는 물', () => {
  assert.equal(pools.length, 3);
  for (const { water } of pools) {
    const entries = built.interactables.filter((it) => it.water === water);
    assert.ok(entries.length >= 1, '물가에서 E 로 들어가는 곳');
    for (const e of entries) {
      assert.equal(e.kind, 'pool');
      assert.equal(e.message, HAN_POOL_MESSAGE, '수영복 없으면 강원 수영복 상점 안내');
      assert.ok(!water.inside(e.x, e.z), '들어가는 곳은 물 밖');
    }
    assert.ok(water.seats.length >= 1 && water.seats.every(([x, z]) => water.inside(x, z)), '물속 자리는 헤엄치는 물 안');
    assert.ok(water.surfaceY > 0 && water.surfaceY < 0.2 && water.seatH < water.surfaceY, '수면은 파란 바닥 높이 · 몸은 그 아래');
    const [sx, sz] = water.seats[0];
    assert.equal(waterAt(built.interactables, sx, sz), water, '다른 주민 화면도 이 물 안에서 헤엄으로 그림 (others.js waterAt)');
  }
});

test('물 위 (테두리 바깥 조금까지) 엔 흩어 심는 나무 · 벤치 · 덤불 · 꽃을 두지 않음', () => {
  for (const { water, inside } of pools) for (const [x, z] of water.seats) {
    for (const list of ['viewClear', 'propClear', 'flowerClear']) assert.ok(near(built[list], x, z), `${list} 가 물 위를 덮음`);
  }
  // 물 가장자리 바로 바깥까지 덮음 (잠실 풀 위 벤치 · 난지 풀 가장자리 꽃이 걸쳐 있었음)
  for (const { inside } of pools) {
    const pts = built.viewClear.filter((c) => inside(c.x, c.z, -0.5));
    assert.ok(pts.length >= 4);
  }
  assert.ok(SWIM_MARGIN > 0);
});

test('engine: 물놀이장마다 정한 안내 문구를 씀 (강원 수영장은 기본 문구)', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(src, /toast\(it\.message \|\| POOL_MESSAGE\)/);
});
