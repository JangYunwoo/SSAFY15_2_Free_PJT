import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, T, WK } from '../src/game/seoulMap.js';
import { bridgePierRows, pierColumns, floatingBoatBlocks, PIER_CLEAR } from '../src/game/bridgePiers.js';
import { fountainJets } from '../src/game/glowSpots.js';
import { sailStep } from '../src/game/boatSail.js';
import { boatWater } from '../src/game/gangwonNav.js';

// 세빛섬: 반포대교 남단 바로 서쪽 강가 물 위에 떠 있음 · 짧은 보행 다리로 강둑 · 다리 기둥·분수 물줄기와 떨어짐 · 배가 부딪힘
//  섬 칸은 물 그대로라 분수 노을 빛(물 칸 위만)도 그대로
const map = new SeoulMap();
const L = LANDMARKS.find((l) => l.id === 'sebitseom'), s = L.scale;
const banpo = map.bridgeInfo.find((b) => b.name === '반포대교');
const tileAt = (x, z) => { const [tx, tz] = map.t(x, z); return map.i(tx, tz); };
const water = (x, z) => map.tile[tileAt(x, z)] === T.WATER && map.wk[tileAt(x, z)] === WK.HAN;
// landmarks.js 세빛섬과 같은 보행 다리 (판 남쪽 끝 → 강둑 앞)
const walk = { x: L.x + L.door[0], z0: L.z + L.hd, z1: L.z + L.door[1] - 0.45 * s, hw: 0.5 * s };
const rectDist = (x, z) => Math.hypot(Math.max(L.x - L.hw - x, 0, x - L.x - L.hw), Math.max(L.z - L.hd - z, 0, z - L.z - L.hd));

test('Sebitseom floats on the Han just west of the Banpo Bridge south end', () => {
  assert.ok(L.x + L.hw <= banpo.x0 - 4, `east edge ${L.x + L.hw} vs bridge ${banpo.x0}`);
  assert.ok(L.x + L.hw >= banpo.x0 - 8, 'right next to the bridge, not far downstream');
  assert.ok(L.z > (banpo.z0 + banpo.z1) / 2 && L.z + L.hd <= banpo.z1, 'south half of the river, before the south bank');
  for (let z = L.z - L.hd + 0.5; z < L.z + L.hd; z++) for (let x = L.x - L.hw + 0.5; x < L.x + L.hw; x++) assert.ok(water(x, z), `(${x}, ${z}) under the island is not river water`);
});

test('a short footbridge reaches the south bank 1–2 tiles away and the door sits on the bank by a road', () => {
  let gap = 0;
  for (let z = L.z + L.hd + 0.5; water(walk.x, z); z++) gap++;
  assert.ok(gap >= 1 && gap <= 2, `footbridge spans ${gap} tiles of water`);
  const [dx, dz] = [L.x + L.door[0], L.z + L.door[1]];
  assert.ok(map.isLand(tileAt(dx, dz)), 'door on land');
  assert.ok(dz - walk.z1 < 1.2, 'door right at the footbridge end');
  assert.ok(map.doors.some((d) => d.id === 'sebitseom'), 'door is a road-network terminus');
});

test('boats keep 8 tiles of open water from the Banpo piers, and the fountain jets stay clear of the island', () => {
  for (const p of bridgePierRows(map).flatMap(pierColumns)) {
    const open = rectDist(p.x, p.z) - p.r;
    assert.ok(open >= PIER_CLEAR, `pier (${p.x}, ${p.z.toFixed(1)}) is ${open.toFixed(2)} tiles from the island`);
  }
  const jets = fountainJets(map, banpo);
  for (const j of jets) for (const [x, , z] of [j.ctrl, j.end]) assert.ok(rectDist(x, z) > 1, `jet at (${x.toFixed(1)}, ${z.toFixed(1)}) touches the island`);
});

test('the water taxi bumps into the island and footbridge but still sails between the island and the bridge', () => {
  const nav = (x, z) => boatWater(map, x, z), piers = floatingBoatBlocks(L, walk);
  // 서쪽에서 섬 가운데로: 섬 판 앞에서 막힘
  const b = { x: L.x - L.hw - 6, z: L.z, heading: Math.PI / 2, v: 8 };
  for (let i = 0; i < 200; i++) { sailStep(nav, piers, b, 1 / 30); b.v = Math.max(b.v, 4); }
  assert.ok(b.x < L.x - L.hw, `boat got onto the island (${b.x.toFixed(2)})`);
  // 섬 동쪽 끝과 반포대교 사이를 북쪽으로: 막히지 않음
  const c = { x: (L.x + L.hw + banpo.x0) / 2, z: L.z + L.hd, heading: Math.PI, v: 8 };
  for (let i = 0; i < 90; i++) { sailStep(nav, piers, c, 1 / 30); c.v = 8; }
  assert.ok(c.z < L.z - L.hd - 8, `blocked at ${c.z.toFixed(2)}`);
  // 보행 다리 밑으로도 못 빠져나감 (섬과 강둑 사이)
  assert.ok(piers.some((p) => Math.abs(p.x - walk.x) < 0.01 && p.z > walk.z0 && p.z < walk.z1 + 0.6), 'footbridge blocks boats');
});
