import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T, NX, HX, HZ } from '../src/game/seoulMap.js';
import { groundMasks } from '../src/game/terrainSurface.js';
import { smoothRoads } from '../src/game/roadNetwork.js';
import { roadBridges } from '../src/game/roadBridges.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

// 지천을 건너는 차도 다리: 칸 대신 그린 차도 곡선을 따라 상판·난간 (칸대로면 곡선 차도와 어긋나 끊기고 차도 위로 튀어나옴)
const map = new SeoulMap();
const { land, stream } = groundMasks(map);
const rb = roadBridges(map, smoothRoads(ROADS.roads), land, stream);

test('road bridges over streams follow the drawn road and cover its bridge tiles', () => {
  assert.ok(rb.bridges.length >= 10);
  let tiles = 0, under = 0;
  for (let k = 0; k < map.tile.length; k++) {
    if (map.tile[k] !== T.BRIDGE || map.bkind[k] !== 2 || !map.roadClass[k]) continue;
    tiles++;
    if (rb.deckAt((k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ)) under++;
  }
  assert.ok(under >= tiles - 2, `${tiles - under} of ${tiles} road bridge tiles have no deck`);
});

test('each road bridge has at least one parapet, running unbroken along the road edge', () => {
  for (const b of rb.bridges) {
    const sides = b.sides.filter(Boolean);
    assert.ok(sides.length >= 1, `${b.road}: no parapet`);
    for (const [i0, i1] of sides) {
      assert.ok(i1 > i0);
      for (let i = i0; i < i1; i++) assert.ok(Math.hypot(b.pts[i + 1].x - b.pts[i].x, b.pts[i + 1].z - b.pts[i].z) < 0.3, `${b.road}: parapet gap`);
    }
  }
});
