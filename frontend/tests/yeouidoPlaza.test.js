import assert from 'node:assert/strict';
import test from 'node:test';
import { SeoulMap, LANDMARKS } from '../src/game/seoulMap.js';
import { T, ZN } from '../src/game/mapConst.js';
import { YEOUIDO_REST_SPOTS, PLANTER } from '../src/game/yeouidoRestSpot.js';
import { ASSEMBLY_SHIFT, ASSEMBLY_BUSHES } from '../src/game/assemblyYard.js';
import { LANDMARK_SITES } from '../src/data/landmarkSites.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

const m = new SeoulMap();
const lines = Object.values(ROADS).filter(Array.isArray).flat().filter((w) => w?.points);
const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)) : 0; return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
const roadGap = (x, z) => Math.min(...lines.map((w) => Math.min(...w.points.slice(1).map((p, i) => segD(x, z, w.points[i], p) - (w.halfWidth || 0.5)))));
const railGap = (x, z) => Math.min(...m.transport.railSamples.map((s) => Math.hypot(s.x - x, s.z - z)));
const assembly = LANDMARKS.find((l) => l.id === 'assembly');

test('여의도 쉼터는 보도블록 한가운데 · 차도 · 선로에서 떨어짐', () => {
  for (const { x, z } of YEOUIDO_REST_SPOTS) {
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const k = m.i(...m.t(x + dx, z + dz));
      assert.equal(m.plazaFloor[k], 1, `[${x + dx}, ${z + dz}] 여의도 보도블록`);
      assert.equal(m.zone[k], ZN.NONE, '랜드마크 부지 밖');
    }
    assert.ok(roadGap(x, z) > PLANTER / 2 + 2.6, '벤치 · 가로등까지 들어가도 차도 밖');
    assert.ok(railGap(x, z) > 6, '선로에서 떨어짐');
  }
});

test('국회의사당 모델은 2호선 고가와 마포대교 진입 차도 사이 가운데 · 출입구는 서버 목적지 그대로', () => {
  const cx = assembly.x + ASSEMBLY_SHIFT, half = 2.7; // 기단 반폭
  const west = railGap(cx - half, assembly.z), east = roadGap(cx + half, assembly.z);
  assert.ok(Math.abs(west - 1.8 - east) < 1.2, `서쪽 선로 녹지 폭을 뺀 여유 ${(west - 1.8).toFixed(2)} ≈ 동쪽 차도 여유 ${east.toFixed(2)}`);
  // 출입구(설명 E)는 그대로: 서버 퀘스트 목적지(마이그레이션)와 같은 자리 (landmarkQuestTargets.test.js) · 옮긴 모델 동쪽 옆
  const [dx] = LANDMARK_SITES.assembly.door;
  assert.ok(dx - ASSEMBLY_SHIFT > 2.7 + 0.5, '출입구가 옮긴 모델 기단 밖 (동쪽)');
});

test('국회의사당 뒤 · 옆 꽃 덤불은 앞 계단 쪽을 비우고 땅 위 · 차도 밖', () => {
  for (const [bx, bz, k] of ASSEMBLY_BUSHES) {
    assert.ok(bz < 0.8, '앞(남쪽) 계단 · 깃발 쪽은 비움');
    const x = assembly.x + ASSEMBLY_SHIFT + bx, z = assembly.z + bz, t = m.tile[m.i(...m.t(x, z))];
    assert.notEqual(t, T.WATER, `[${x.toFixed(1)}, ${z.toFixed(1)}] 물 위 아님`);
    assert.ok(roadGap(x, z) > 1.05 * k, `[${x.toFixed(1)}, ${z.toFixed(1)}] 차도 밖`);
  }
  const back = ASSEMBLY_BUSHES.filter(([, z]) => z < -2.4).map(([x]) => x), sides = ASSEMBLY_BUSHES.filter(([x]) => Math.abs(x) > 3);
  assert.ok(Math.min(...back) <= -2.6 && Math.max(...back) >= 2.6, '뒤는 기단 폭 전체');
  assert.ok(sides.some(([x]) => x < 0) && sides.some(([x]) => x > 0), '양옆');
});
