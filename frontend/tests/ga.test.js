import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gaEnabled, gaEvent, gaOnSuccess, initGa } from '../src/lib/ga.js';

// 측정 ID 가 없는 빌드(개발 · 테스트)는 GA4 를 불러오지도, 보내지도 않는다
test('측정 ID 가 없으면 GA4 는 아무것도 하지 않는다', () => {
  assert.equal(gaEnabled(), false);
  initGa();
  assert.equal(globalThis.gtag, undefined);
  assert.equal(gaEvent('game_start', {}, 'game_start'), false);
});

test('API 결과는 그대로 넘기고, 실패는 그대로 던진다', async () => {
  let called = 0;
  assert.deepEqual(await gaOnSuccess(Promise.resolve({ jobId: 'j1' }), () => { called++; }), { jobId: 'j1' });
  assert.equal(called, 1);
  // 통계 쪽 오류가 게임 동작을 깨지 않는다
  assert.equal(await gaOnSuccess(Promise.resolve(7), () => { throw new Error('ga'); }), 7);
  await assert.rejects(gaOnSuccess(Promise.reject(new Error('api')), () => { called++; }), /api/);
  assert.equal(called, 1);
});
