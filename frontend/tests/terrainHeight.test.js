import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, T, NX, NZ, HX, HZ } from '../src/game/seoulMap.js';
import { terrain, HILLS, MAX_SLOPE, STEP, GW, GH } from '../src/game/terrainHeight.js';
import { PROPERTY_LOTS, propertyLotBounds } from '../src/data/propertyLots.js';
import { RESIDENCES, residenceLotBounds } from '../src/data/residences.js';

// 언덕(남산·북악산): 칸 데이터와 따로 얹은 높이 · 평지로 지킬 곳은 0 · 비탈은 걸어서 오르내릴 만큼 · 꼭대기 랜드마크는 평평한 대지
const map = new SeoulMap();
const ter = terrain(map, LANDMARKS);
const L = (id) => LANDMARKS.find((l) => l.id === id);
const maxIn = (x0, x1, z0, z1) => { let m = 0; for (let z = z0; z <= z1; z += 0.25) for (let x = x0; x <= x1; x += 0.25) m = Math.max(m, ter.heightAt(x, z)); return m; };

test('남산 and 북악산 rise; their summit sites are flat terraces', () => {
  assert.deepEqual(ter.hills.map((h) => h.id), HILLS.map((h) => h.id));
  const n = L('namsan'), b = L('bugak');
  assert.ok(ter.heightAt(n.x, n.z) >= 3.35, 'N서울타워 stands on the hilltop');
  // N서울타워 기단(가운데 2칸) · 팔각정 부지 전체가 평평
  for (const [l, r] of [[n, 1.2], [b, null]]) {
    const hx = r ?? l.hw, hz = r ?? l.hd, top = ter.heightAt(l.x, l.z);
    for (let z = -hz; z <= hz; z += 0.25) for (let x = -hx; x <= hx; x += 0.25) assert.ok(Math.abs(ter.heightAt(l.x + x, l.z + z) - top) < 0.05, `${l.id} not flat at ${x}, ${z}`);
  }
  assert.ok(ter.heightAt(b.x, b.z) >= 0.95);
});

test('slopes stay walkable (no cliff where the hill meets kept-flat ground)', () => {
  let worst = 0;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const a = ter.vertexAt(i, j);
    worst = Math.max(worst, Math.abs(ter.vertexAt(i + 1, j) - a) / STEP, Math.abs(ter.vertexAt(i, j + 1) - a) / STEP);
  }
  assert.ok(worst <= Math.max(MAX_SLOPE, 0.6) + 1e-6, `steepest step ${worst.toFixed(3)}`); // 남산 비탈 π/2 · 3.4 / 9.5 ≈ 0.56
});

test('water, bridges, rail, stations, other landmarks, property lots and homes stay at height 0', () => {
  for (let k = 0; k < NX * NZ; k++) {
    if (map.tile[k] !== T.WATER && map.tile[k] !== T.BRIDGE) continue;
    const x = (k % NX) + 0.5 - HX, z = ((k / NX) | 0) + 0.5 - HZ;
    assert.equal(ter.heightAt(x, z), 0, `water/bridge raised at ${x}, ${z}`);
  }
  const tr = map.transport;
  for (const s of [...tr.railSamples, ...(tr.tram?.samples || [])]) assert.equal(ter.heightAt(s.x, s.z), 0, `rail raised at ${s.x}, ${s.z}`);
  for (const s of tr.stationAnchors) assert.equal(ter.heightAt(s.exitX, s.exitZ), 0, `${s.name} exit raised`);
  for (const l of LANDMARKS) if (!['namsan', 'bugak'].includes(l.id)) assert.equal(maxIn(l.x - l.hw, l.x + l.hw - 0.01, l.z - l.hd, l.z + l.hd - 0.01), 0, `${l.id} site raised`);
  for (const b of [...PROPERTY_LOTS.map(propertyLotBounds), ...RESIDENCES.map(residenceLotBounds)]) assert.equal(maxIn(b.x0, b.x1, b.z0, b.z1), 0, 'property/home lot raised');
});

test('heightAt matches the grid the ground mesh is built from', () => {
  for (const s of ter.hills) for (let d = -3; d <= 3; d++) {
    const i = Math.round((s.cx + HX) / STEP) + d, j = Math.round((s.cz + HZ) / STEP) + Math.round(d / 2);
    assert.ok(Math.abs(ter.heightAt(i * STEP - HX, j * STEP - HZ) - ter.vertexAt(i, j)) < 1e-6);
  }
  assert.equal(ter.heightAt(-HX + 1, -HZ + 1), 0); // 언덕 밖은 평지
});
