import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_HUD_SCALE, HUD_SCALE_STEPS, loadHudScale, normalizeHudScale } from '../src/game/hudScale.js';

test('기본 UI 크기는 110%이고 고를 수 있는 단계에 들어 있다', () => {
  assert.equal(DEFAULT_HUD_SCALE, 1.1);
  assert.ok(HUD_SCALE_STEPS.includes(DEFAULT_HUD_SCALE));
});

test('저장값이 없으면 기본 크기를 쓴다', () => {
  assert.equal(loadHudScale(), DEFAULT_HUD_SCALE);
});

test('단계 사이 값은 가장 가까운 단계로, 이상한 값은 기본으로', () => {
  assert.equal(normalizeHudScale(1.12), 1.1);
  assert.equal(normalizeHudScale(1.4), 1.5);
  assert.equal(normalizeHudScale(9), 2);
  assert.equal(normalizeHudScale(Number.NaN), DEFAULT_HUD_SCALE);
});
