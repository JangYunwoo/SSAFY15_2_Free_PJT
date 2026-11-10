import test from 'node:test';
import assert from 'node:assert/strict';
import { snowWeatherAt } from '../src/game/snowWeather.js';

test('겨울 날씨는 같은 시각에 모든 화면에서 같고 눈과 맑음이 번갈아 나온다', () => {
  const day = 24 * 60 * 60 * 1000;
  const samples = Array.from({ length: 24 * 60 }, (_, minute) => snowWeatherAt(day + minute * 60 * 1000));
  assert.ok(samples.some((value) => value === 0));
  assert.ok(samples.some((value) => value === 1));
  assert.equal(snowWeatherAt(day + 6 * 60 * 1000), snowWeatherAt(day + 6 * 60 * 1000));
});

test('3~5분 뒤 다시 뽑아서 눈이 이어지는 구간도 있다', () => {
  const minute = 60 * 1000;
  let snowyMinutes = 0;
  let longestSnow = 0;
  for (let i = 0; i < 24 * 60; i++) {
    snowyMinutes = snowWeatherAt(i * minute + 30 * 1000) > 0 ? snowyMinutes + 1 : 0;
    longestSnow = Math.max(longestSnow, snowyMinutes);
  }
  assert.ok(longestSnow >= 7, `가장 긴 눈 구간: ${longestSnow}분`);
});

test('눈이 시작하거나 그칠 때만 20초 동안 부드럽게 전환된다', () => {
  const samples = Array.from({ length: 24 * 60 * 60 + 1 }, (_, second) => snowWeatherAt(second * 1000));
  assert.ok(samples.some((value) => value > 0 && value < 1));
  for (let i = 1; i < samples.length; i++) assert.ok(Math.abs(samples[i] - samples[i - 1]) <= 0.051);
  assert.equal(snowWeatherAt(Number.NaN), 0);
});
