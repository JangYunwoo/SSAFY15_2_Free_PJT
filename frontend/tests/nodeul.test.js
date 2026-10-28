import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, T, WK, NODEUL_PIER } from '../src/game/seoulMap.js';
import { islandPierLayout } from '../src/game/islandPier.js';

// 노들섬: 넓힌 한강 가운데 · 예전(반지름 4.8×2.4)보다 크게 · 보행교 없이 북쪽 수상택시 선착장으로만 (NODEUL_PIER)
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

test('보행교 없음: 섬 남북 강 위에 다리 칸이 없음 (섬 가운데 줄 · 걸어서 못 건넘)', () => {
  for (const dz of [-1, 1]) for (const x of [L.x - 1.5, L.x - 0.5, L.x + 0.5]) {
    let z = L.z + dz * (L.hd + 0.5), bridge = 0, water = 0;
    while (water < 6) { const t = tileAt(x, z); if (t === T.BRIDGE) bridge++; if (han(x, z)) water++; z += dz * 0.5; }
    assert.equal(bridge, 0, `${dz < 0 ? '북' : '남'}쪽 x=${x}`);
  }
});

test('수상택시 선착장: 섬 북쪽 땅에서 한강으로 뻗고 배 대는 자리는 한강 물', () => {
  const P = islandPierLayout(NODEUL_PIER);
  assert.notEqual(tileAt(...P.land), T.WATER, '선착장 뒤는 섬 땅');
  assert.ok(han(NODEUL_PIER.x, P.deckEnd), '데크 끝은 한강 위');
  assert.ok(han(...P.boatAt), '배 대는 자리는 한강 물');
  assert.ok(P.deckEnd < L.z - L.hd, '섬 북쪽(강북 쪽)으로');
});
