import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T, WK, NX, NZ, HX, HZ, inLandFill } from '../src/game/seoulMap.js';
import { boatWater } from '../src/game/gangwonNav.js';

const m = new SeoulMap();
const center = (k) => [(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ];

test('수상택시는 지도 안 한강·지천·바다 물 칸 어디든 다닌다', () => {
  let sea = 0;
  for (let k = 0; k < NX * NZ; k++) {
    const t = m.tile[k], [x, z] = center(k);
    assert.equal(boatWater(m, x, z), (t === T.WATER || t === T.BRIDGE) && !inLandFill(x, z), `칸 ${x},${z}`); // 메운 물가(땅으로 그림)는 빼고
    if (t === T.WATER && m.wk[k] === WK.OUT) sea++;
  }
  assert.ok(sea > 1000, '바깥 바다 칸이 충분히 있음');
});

test('지도 밖으로는 못 나간다', () => {
  for (const [x, z] of [[-HX - 0.5, 0], [NX - HX + 0.5, 0], [0, -HZ - 0.5], [0, NZ - HZ + 0.5]]) assert.equal(boatWater(m, x, z), false);
  // 지도 네 귀퉁이 바다 칸은 다님
  assert.equal(boatWater(m, -HX + 0.5, -HZ + 0.5), m.tile[0] === T.WATER);
});

test('땅 위로는 못 올라간다', () => {
  const k = m.tile.findIndex((t) => t === T.GRASS);
  assert.equal(boatWater(m, ...center(k)), false);
});
