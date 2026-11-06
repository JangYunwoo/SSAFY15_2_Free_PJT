import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LANDMARKS } from '../src/game/seoulMap.js';
import { LANDMARK_SITES } from '../src/data/landmarkSites.js';

const site = (id) => LANDMARKS.find((l) => l.id === id);

// 홍대 미용실만 기본 배율 1.5 (부지 8×7칸 · 건물 1.5배) 라 옷가게 · 가구점보다 훨씬 커 보였음 (2026-11-06)
test('Hongdae salon building is the same size as the Seongsu boutique and Nonhyeon furniture shop', () => {
  const salon = site('salon'), boutique = site('boutique'), furniture = site('furniture');
  for (const l of [salon, boutique, furniture]) assert.equal(l.scale, 1, `${l.id} 3D 모델 배율`);
  assert.deepEqual([salon.hw, salon.hd], [furniture.hw, furniture.hd], '미용실 부지 = 가구점 부지 (6×7칸)');
  assert.ok(Math.abs(salon.hw - boutique.hw) <= 0.5 && Math.abs(salon.hd - boutique.hd) <= 0.5, '옷가게 부지와 반 칸 안쪽 차이');
  assert.deepEqual(salon.door, furniture.door, '출입구도 가구점처럼 부지 앞 끝 바로 밖');
});

test('shrinking the salon keeps its centre, front edge and entrance tile where the roads already connect', () => {
  const salon = site('salon');
  assert.deepEqual(LANDMARK_SITES.salon.size, [3, 3.5]);
  // 반폭이 정수(3)라 칸 맞춤 뒤에도 가운데 x 는 그대로 · 반깊이 3.5 도 그대로라 앞 끝 · 출입구 z 도 그대로
  assert.ok(Number.isInteger(salon.x), `가운데 x ${salon.x}`);
  assert.ok(Number.isInteger(salon.z - 0.5), `가운데 z ${salon.z}`);
  assert.equal(salon.door[0], 0);
  assert.ok(Math.abs(salon.door[1] - (salon.hd + 0.4)) < 1e-9, '출입구 칸은 부지 앞 끝에서 0.4 밖');
});
