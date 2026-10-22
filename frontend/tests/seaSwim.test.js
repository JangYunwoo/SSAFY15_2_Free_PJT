import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T, NX, NZ, HX, HZ } from '../src/game/seoulMap.js';
import { groundMasks } from '../src/game/terrainSurface.js';
import { passableAt, swimmableAt, onWaterAt, inSea, SEA_SIZE, SEA_EDGE } from '../src/game/collision.js';

const map = new SeoulMap();
const { land, stream } = groundMasks(map);
const w = { map, landField: land, streamField: stream, walkRects: [], cgrid: new Map(), placing: false };
const canMove = (x, z, rad = 0.3) => passableAt(w, x, z, rad, false) || swimmableAt(w, x, z, rad);

test('지도 안 한강·바다 물 칸은 헤엄쳐 지나갈 수 있다', () => {
  let water = 0;
  for (let k = 0; k < NX * NZ; k += 97) {
    if (map.tile[k] !== T.WATER) continue;
    const x = (k % NX) + 0.5 - HX, z = ((k / NX) | 0) + 0.5 - HZ;
    if (!onWaterAt(w, x, z)) continue;
    water++;
    assert.ok(canMove(x, z), `물 칸 (${x}, ${z})`);
  }
  assert.ok(water > 100);
});

test('지도 밖 바다도 물 평면 가장자리 안쪽까지만 이동', () => {
  const edge = SEA_SIZE / 2 - SEA_EDGE;
  assert.ok(canMove(edge - 1, 0) && canMove(0, -(edge - 1)) && canMove(-(edge - 1), edge - 1));
  assert.ok(!canMove(edge + 0.5, 0) && !canMove(0, -(edge + 0.5)));
  assert.ok(!inSea(SEA_SIZE, 0));
});

test('충돌체는 물 위에서도 막고, 차는 여전히 물로 못 들어감', () => {
  const x = NX - HX + 20, z = 0;
  assert.ok(canMove(x, z));
  assert.ok(!passableAt(w, x, z, 0.12, true));
  const key = Math.floor(x / 4) * 1000 + Math.floor(z / 4);
  w.cgrid.set(key, [{ type: 'c', x, z, r: 1 }]);
  try { assert.ok(!canMove(x, z)); } finally { w.cgrid.delete(key); }
});
