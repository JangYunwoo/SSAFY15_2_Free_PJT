import test from 'node:test';
import assert from 'node:assert/strict';
import { GANGWON_LAKE, inGangwonLake, showJet, SHOW_LEN, CYCLE } from '../src/game/gangwonFountainShow.js';
import { GANGWON_ISLAND, GANGWON_PIER, onGangwonIsland } from '../src/game/seoulMap.js';
import { CASINO_INTERACTION } from '../src/game/gangwonCasino.js';
import { islandPierLayout } from '../src/game/islandPier.js';

test('the fountain lake sits on the island between the arrival pier and the casino door', () => {
  const { x, z, rx, rz } = GANGWON_LAKE;
  const { land } = islandPierLayout(GANGWON_PIER);
  for (const [px, pz] of [[x - rx, z], [x + rx, z], [x, z - rz]]) assert.ok(onGangwonIsland(px, pz), `${px},${pz}`);
  assert.ok(land[1] - z >= 4, 'arrival plaza in front of the railing');
  assert.ok(CASINO_INTERACTION.area.z1 <= z - rz - 2, 'a promenade between the lake and the casino door');
  assert.ok(inGangwonLake(x, z - rz / 2) && !inGangwonLake(x, z + 1) && !inGangwonLake(x + rx + 1, z - 1));
  assert.ok(!inGangwonLake(x - rx - 2.5, z - 5) && !inGangwonLake(x + rx + 2.5, z - 5), 'paths around both sides');
});

test('the show choreography stays in range and calms down between shows', () => {
  assert.ok(SHOW_LEN < CYCLE);
  for (let s = 0; s < SHOW_LEN; s += 0.25) for (const row of [0, 1, 2, 3]) for (const u of [0.05, 0.5, 0.95]) {
    const { h, tilt } = showJet(u, row, s, s + 100);
    assert.ok(h >= 0 && h <= 1.25 && Number.isFinite(tilt), `s=${s} row=${row} h=${h}`);
  }
  const idle = showJet(0.5, 0, SHOW_LEN + 5, 999);
  assert.ok(idle.h < 0.1 && idle.tilt === 0);
  assert.equal(showJet(0.5, 3, -1, 0).h, 0);
  const finale = Math.max(...[0.1, 0.5, 0.9].map((u) => showJet(u, 0, SHOW_LEN - 6, 0).h));
  assert.ok(finale > 0.8, 'finale goes high');
});

test('fireworks are big showy bursts only (no cute shapes) with unit directions', async () => {
  const THREE = await import('three');
  const { buildGangwonFireworks, burstDirs, FIREWORK_TYPES } = await import('../src/game/gangwonFireworks.js');
  assert.deepEqual([...new Set(FIREWORK_TYPES)].sort(), ['chrys', 'palm', 'peony', 'willow']);
  for (const type of new Set(FIREWORK_TYPES)) {
    const d = burstDirs(type, 60, () => 0.5);
    assert.equal(d.length, 60);
    assert.ok(d.every((v) => Math.abs(v.length() - 1) < 1e-6), type);
  }
  assert.ok(burstDirs('palm', 30, () => 0.5).every((v) => v.y > 0), 'palm arms shoot upward first');

  const world = { scene: new THREE.Scene() };
  buildGangwonFireworks(world);
  assert.equal(world.distanceCullExempt.length, 2, 'dynamic sparks and cores bypass the static 80-unit horizon cache');
  assert.ok(world.distanceCullExempt.every((object) => object.isInstancedMesh && object.parent === world.scene));
});
