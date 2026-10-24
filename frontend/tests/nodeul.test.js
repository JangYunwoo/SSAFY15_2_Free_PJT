import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, T, WK } from '../src/game/seoulMap.js';

// 노들섬: 넓힌 한강 가운데 · 예전(반지름 4.8×2.4)보다 크게 · 남북 강둑에서 걸어 오는 나무 보행교 (seoulMap.nodeulFootbridge)
const map = new SeoulMap();
const L = LANDMARKS.find((l) => l.id === 'nodeul');
const tileAt = (x, z) => map.tile[map.i(...map.t(x, z))];
const han = (x, z) => { const k = map.i(...map.t(x, z)); return map.tile[k] === T.WATER && map.wk[k] === WK.HAN; };

test('노들섬 sits in the middle of the widened Han, bigger than before, west of 한강대교', () => {
  assert.ok(L.hw * L.hd > 4.8 * 2.4, `island radii ${L.hw}×${L.hd}`);
  assert.notEqual(tileAt(L.x, L.z), T.WATER, 'island center is land');
  // 섬 가운데 줄에서 북·남 강둑까지 물 길이가 비슷 (가운데)
  const reach = (dz) => { let z = L.z + dz * (L.hd + 0.5), n = 0; while ([T.WATER, T.BRIDGE].includes(tileAt(L.x - 0.5, z)) && n < 80) { z += dz; n++; } return n; }; // 보행교 줄 (섬 가운데)
  const north = reach(-1), south = reach(1);
  assert.ok(north >= 8 && south >= 8 && Math.abs(north - south) <= Math.max(north, south) * 0.4, `water north ${north} · south ${south}`);
  const b = map.bridgeInfo.find((q) => q.name === '한강대교'), a = (L.x + L.hw - b.cx) * b.vx + (L.z - b.cz) * b.vz;
  assert.ok(a < -b.hw - 2, 'east tip stays clear of the 한강대교 deck');
});

test('wooden footbridges run from the island to both banks so people can walk across the river', () => {
  for (const dz of [-1, 1]) {
    let z = L.z + dz * (L.hd + 0.25), planks = 0;
    while (tileAt(L.x - 0.5, z) === T.BRIDGE) { planks++; z += dz * 0.5; }
    assert.ok(planks > 10, `${dz < 0 ? 'north' : 'south'} footbridge has ${planks / 2} tiles`);
    assert.ok(!han(L.x - 0.5, z) && tileAt(L.x - 0.5, z) !== T.WATER, `${dz < 0 ? 'north' : 'south'} footbridge reaches land`);
  }
});
