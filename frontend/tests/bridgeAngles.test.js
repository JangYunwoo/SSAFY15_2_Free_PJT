import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, BRIDGES } from '../src/game/seoulMap.js';
import { planBridgeAngles, MAX_TILT } from '../src/game/bridgeAngles.js';
import { tramGeo } from '../src/game/tramPlan.js';
import SRC from '../../shared/seoul-han-bridges.src.json' with { type: 'json' };

// 한강 다리 방향: 실제 방향(OSM)을 강둑에 직각 ±15° 안으로 (src/game/bridgeAngles.js) · 가운데는 예전 남북 다리 자리
const map = new SeoulMap();
const plan = planBridgeAngles(map);
const at = (b, s) => [b.cx + b.ux * s, b.cz + b.uz * s];

test('the OSM source has both ends of the eight Han bridges and the two rail bridges', () => {
  assert.deepEqual(SRC.bridges.map((b) => b.name), ['양화대교', '마포대교', '한강대교', '반포대교', '성수대교', '잠실대교', '가양대교', '천호대교', '당산철교', '잠실철교']);
  for (const b of SRC.bridges) { assert.ok(b.lengthM > 150, `${b.name} ${b.lengthM}m`); assert.ok(b.a[1] > b.b[1], `${b.name}: a is the north end`); }
});

// 잠실철교는 따로 (아래): 강이 크게 굽는 곳이라 강둑 직각이 재는 자리마다 크게 달라짐 · 정한 방향 +35° (잠실대교와 4칸 넘게 띄우려고 동쪽으로 옮긴 자리)
test('every road bridge and 당산철교 cross the river within 15° of square to the bank', () => {
  assert.equal(plan.length, 10);
  for (const p of plan.filter((q) => q.name !== '잠실철교')) {
    const d = Math.abs(p.now - p.normal);
    assert.ok(d <= MAX_TILT + 1, `${p.name}: ${p.now.toFixed(1)}° vs bank square ${p.normal.toFixed(1)}° (${d.toFixed(1)}° off)`);
  }
});

test('road bridges keep their old middle, use the planned tilt, and the deck reaches both banks', () => {
  for (const [name, , , , tilt] of BRIDGES) {
    const b = map.bridgeInfo.find((q) => q.name === name);
    assert.ok(b, `${name} missing`);
    assert.equal(b.tilt, tilt);
    for (const s of [b.sA + 0.5, b.sB - 0.5]) { const [x, z] = at(b, s); assert.notEqual(map.tileAt(x, z), 0, `${name}: approach end in the water`); }
    assert.ok(map.hanDeckAt(...at(b, 0)), `${name}: middle is not on the deck`);
  }
});

test('잠실철교 crosses square to the bend and stays 4+ tiles clear of 잠실대교; 당산철교 follows its real angle', () => {
  const rail = plan.filter((p) => p.kind === 'rail'), jamsil = rail.find((p) => p.name === '잠실철교'), dangsan = rail.find((p) => p.name === '당산철교');
  assert.ok(jamsil.now > 30 && jamsil.now < 40, `잠실철교 ${jamsil.now.toFixed(1)}°`);
  assert.ok(Math.abs(dangsan.now - dangsan.real) < 3, `당산철교 ${dangsan.now.toFixed(1)}° vs real ${dangsan.real.toFixed(1)}°`);
  const jb = map.bridgeInfo.find((b) => b.name === '잠실대교');
  const strip = (x, z) => { const dx = x - jb.cx, dz = z - jb.cz, s = dx * jb.ux + dz * jb.uz, a = dx * jb.vx + dz * jb.vz; return Math.hypot(Math.max(jb.sA - s, 0, s - jb.sB), Math.max(Math.abs(a) - jb.hw, 0)); };
  const TRAM_HALF_W = 1.15; // 궤도 바닥 반폭
  for (const s of map.transport.railSamples) if (s.kind === 'bridge' && Math.hypot(s.x - jamsil.mid[0], s.z - jamsil.mid[1]) < 40) assert.ok(strip(s.x, s.z) - TRAM_HALF_W >= 4, `rail bridge at ${s.x.toFixed(1)},${s.z.toFixed(1)} is ${(strip(s.x, s.z) - TRAM_HALF_W).toFixed(2)} tiles from 잠실대교`);
  // 잠실 정류장은 그대로 실제 역 근처
  const st = map.transport.stationAnchors.find((a) => a.id === 'jamsil'), [rx, rz] = st.at || tramGeo(st.lon, st.lat);
  assert.ok(Math.hypot(st.platformX - rx, st.platformZ - rz) < 14);
});
