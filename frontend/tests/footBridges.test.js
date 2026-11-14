import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T, NX, HX, HZ } from '../src/game/seoulMap.js';
import { groundMasks, walkableSurface } from '../src/game/terrainSurface.js';
import { footBridges } from '../src/game/footBridges.js';

// 보행 다리: 칸 묶음마다 강둑 → 강둑 곧은 띠 하나 · 띠 위는 끝까지 걸어서 건너고 띠 밖 다리 칸(계단꼴 모서리)은 물
const map = new SeoulMap();
const { land, stream } = groundMasks(map);
const foot = footBridges(map);
const P = (f, s, a = 0) => [f.ax + f.ux * s + f.vx * a, f.az + f.uz * s + f.vz * a];

test('every foot bridge is one straight strip whose two ends rest on land', () => {
  assert.ok(foot.strips.length >= 4); // 강변도로가 지천을 건너는 자리 보행 다리는 차도 다리로 (올림픽대로 · 가양대교까지 이은 강변북로)
  for (const f of foot.strips) {
    for (const s of [0.1, f.len - 0.1]) assert.notEqual(map.tileAt(...P(f, s)), T.WATER, `strip end in the water at ${P(f, s)}`);
    for (const q of f.tiles) assert.equal(foot.of[q], foot.strips.indexOf(f));
  }
});

test('people walk the whole strip and not the stair-step tile corners outside it', () => {
  for (const f of foot.strips) {
    for (let s = 0; s <= f.len; s += 0.25) for (const a of [-f.hw + 0.3, 0, f.hw - 0.3]) {
      assert.ok(walkableSurface(map, land, stream, ...P(f, s, a)), `not walkable on the strip at ${P(f, s, a)}`);
    }
    // 띠 밖으로 0.3칸 넘게 벗어난 다리 칸 자리 (땅으로 보이는 곳 말고)는 못 걸음
    for (const q of f.tiles) for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const x = (q % NX) + (i + 0.5) / 4 - HX, z = ((q / NX) | 0) + (j + 0.5) / 4 - HZ, a = (x - f.ax) * f.vx + (z - f.az) * f.vz;
      if (Math.abs(a) > f.hw + 0.3 && map.tileAt(x, z) === T.BRIDGE) assert.equal(walkableSurface(map, land, stream, x, z), false, `walkable off the strip at ${x},${z}`);
    }
  }
});

// 중랑천 보행 다리 둘 (STREAM_FOOTBRIDGES · 서울숲 서쪽 하나는 예전 차도 다리 자리): 사람만 건너는 나무 다리 (차도·연결로 없음) · 양쪽 강둑을 잇는 곧은 띠로 끝까지 걸어서 건넘
test('Jungnangcheon, Cheonggyecheon and Songpa footbridges cross the stream on foot only', async () => {
  const { STREAM_FOOTBRIDGES } = await import('../src/game/seoulMap.js');
  assert.equal(STREAM_FOOTBRIDGES.length, 4); // 롯데월드 남쪽 송파 주거단지 앞 하천 보행교 추가 // 중랑천 둘 (동대문구 차도 다리 옆 하나는 2026-10-31 뺌) · 청계광장 남쪽 청계천 하나 (광장 안내소 ↔ 남쪽) · DDP 앞 다리는 뺌 (2026-10-30 2차 지도)
  for (const [x, z] of STREAM_FOOTBRIDGES) {
    const k = map.i(...map.t(x, z));
    assert.ok(map.tile[k] === T.BRIDGE && map.footOnly[k] === 1 && !map.roadClass[k], `footbridge at ${x}, ${z}`);
    const f = foot.strips[foot.of[k]];
    assert.ok(f, `strip at ${x}, ${z}`);
    for (let s = 0.1; s < f.len - 0.1; s += 0.2) assert.ok(walkableSurface(map, land, stream, ...P(f, s)), `walk across at ${x}, ${z}`);
  }
});
