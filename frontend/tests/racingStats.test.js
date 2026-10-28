import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustStat, balancedStats, drivingPreset, DRIVING_PRESETS, isValidStats, normalizeStats, recommendStats, shapeOfMesh, statMods, STAT_IDS } from '../src/racing/stats.ts';

const sum = (s) => STAT_IDS.reduce((a, id) => a + s[id], 0);

test('정규화: 정수 · 20~60 · 합계 200', () => {
  for (const raw of [{}, { topSpeed: 99, acceleration: 99 }, { topSpeed: 0, cornering: 0, braking: 0 }, { topSpeed: 47.6, control: 33.3 }]) {
    const s = normalizeStats(raw);
    assert.ok(isValidStats(s), JSON.stringify(s));
  }
  assert.deepEqual(normalizeStats({}), balancedStats());
});

test('배율: 40 = 1, 끝까지 올려도 ±8% 안', () => {
  for (const v of Object.values(statMods(balancedStats()))) assert.equal(v, 1);
  const hi = statMods(normalizeStats({ topSpeed: 60, acceleration: 60, cornering: 60, braking: 20 }));
  for (const v of Object.values(hi)) assert.ok(v >= 0.92 && v <= 1.08, String(v));
});

test('직접 조정: 합계 200 유지 · 범위 밖으로 안 감', () => {
  let s = balancedStats();
  s = adjustStat(s, 'topSpeed', 30);
  assert.equal(s.topSpeed, 60);
  assert.equal(sum(s), 200);
  s = adjustStat(s, 'braking', -40);
  assert.equal(s.braking, 20);
  assert.ok(isValidStats(s));
});

test('추천: 길고 낮은 그림은 최고속도, 짧고 높은 그림은 가속 · 코너링', () => {
  const box = () => [[0, 1], [0.3, 0], [0.7, 0], [1, 1]]; // 사다리꼴: 면적 0.7 (통통 · 날렵 규칙 밖)
  const long = shapeOfMesh({ aspect: 3.2, parts: [{ polygon: box() }] });
  const tall = shapeOfMesh({ aspect: 1.2, parts: [{ polygon: box() }] });
  const a = recommendStats(long).stats, b = recommendStats(tall).stats;
  assert.ok(isValidStats(a) && isValidStats(b));
  assert.ok(a.topSpeed > 40 && b.topSpeed < 40);
  assert.ok(b.acceleration > 40 && b.cornering > 40);
  assert.deepEqual(recommendStats(null).stats, balancedStats());
});

test('자동 배분은 모든 티어와 주행 성향에서 합계 200을 지킨다', () => {
  for (const tier of ['silver', 'gold', 'platinum', 'diamond']) {
    for (const preset of DRIVING_PRESETS) assert.ok(isValidStats(drivingPreset(tier, preset.id)), `${tier}:${preset.id}`);
  }
});

test('티어가 높을수록 균형형 최고속 배분이 커지고 F1 최고속형은 최대치다', () => {
  const speed = ['silver', 'gold', 'platinum', 'diamond'].map((tier) => drivingPreset(tier, 'balanced').topSpeed);
  assert.deepEqual(speed, [34, 42, 46, 52]);
  assert.equal(drivingPreset('diamond', 'speed').topSpeed, 60);
});
