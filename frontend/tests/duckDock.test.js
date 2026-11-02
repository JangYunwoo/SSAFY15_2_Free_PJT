import assert from 'node:assert/strict';
import test from 'node:test';
import { SeoulMap, T, W } from '../src/game/seoulMap.js';
import { warpZ } from '../src/game/mapConst.js';
import { duckDockZ } from '../src/game/duckDock.js';

test('오리배 선착장: 지금 지도(강둑 모래 없음)에서도 물 바로 앞 땅에 생김', () => {
  const m = new SeoulMap(), tile = (x, z) => m.tile[m.i(...m.t(x, z))];
  const ox = W(31.5), oz = duckDockZ(tile, ox, warpZ(ox, W(12)), warpZ(ox, W(22)));
  assert.notEqual(oz, null);
  assert.notEqual(tile(ox, oz), T.WATER);
  assert.equal(tile(ox, oz + 1), T.WATER); // 바로 남쪽이 강 (오리배가 뜨는 쪽)
});

test('오리배 선착장: 모래가 있으면 모래 · 길 바로 뒤 물이면 안 지음', () => {
  const row = (tiles) => (x, z) => tiles[Math.floor(z)];
  assert.equal(duckDockZ(row([T.GRASS, T.SAND, T.WATER]), 0, 0, 3, 1) != null, true);
  assert.equal(duckDockZ(row([T.ROAD, T.WATER]), 0, 0, 2, 1), null);
  assert.equal(duckDockZ(row([T.GRASS, T.GRASS]), 0, 0, 2, 1), null);
});
