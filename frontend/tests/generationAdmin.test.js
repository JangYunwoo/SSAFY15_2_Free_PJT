import test from 'node:test';
import assert from 'node:assert/strict';
import {
  failureText, generationAdminApi, jobActions, jobQuery, kstDayStart, seconds, statusLabel,
} from '../admin/generationAdmin.js';

// 관리자 AI 생성 화면 (8번 3단계): 검색 쿼리 · 버튼 · 부르는 API

function recorder(reply = {}) {
  const calls = [];
  const fake = (method, path, body) => { calls.push({ method, path, body }); return Promise.resolve(reply); };
  return { calls, api: generationAdminApi(fake) };
}

test('검색 쿼리: 빈 값은 빼고, 날짜는 KST 하루 범위', () => {
  assert.equal(jobQuery({}), '');
  assert.equal(jobQuery({ player: '  ', profile: 'FISH', status: '' }), '?profile=FISH');
  const q = new URLSearchParams(jobQuery({ player: '민수', from: '2026-10-31', to: '2026-10-31' }).slice(1));
  assert.equal(q.get('player'), '민수');
  assert.equal(q.get('from'), '2026-10-30T15:00:00.000Z');
  assert.equal(q.get('to'), '2026-10-31T15:00:00.000Z');
  assert.equal(kstDayStart('nope'), '');
});

test('버튼: 끝난 실패만 다시 · 진행 중만 취소 · 저장된 자산만 끄기/켜기', () => {
  assert.deepEqual(jobActions({ status: 'FAILED' }), { retry: true, cancel: false, disable: false, enable: false });
  assert.deepEqual(jobActions({ status: 'GENERATING' }), { retry: false, cancel: true, disable: false, enable: false });
  assert.equal(jobActions({ status: 'GENERATING', cancelRequested: true }).cancel, false);
  assert.deepEqual(jobActions({ status: 'SUCCEEDED', assetId: 'a' }), { retry: false, cancel: false, disable: true, enable: false });
  assert.equal(jobActions({ status: 'SUCCEEDED', assetId: 'a', assetDisabled: true }).enable, true);
});

test('표시: 실패 이유 · 걸린 시간 · 상태 이름', () => {
  assert.equal(failureText({ errorCode: 'GLB_VALIDATION_FAILED', errorMessage: '너무 큼' }), 'GLB_VALIDATION_FAILED — 너무 큼');
  assert.equal(failureText({}), '');
  assert.equal(seconds(65), '1분 05초');
  assert.equal(seconds(null), '-');
  assert.equal(statusLabel('TIMEOUT'), '시간 초과');
});

test('API: 사유를 본문으로 보내고 경로가 맞다', async () => {
  const { calls, api } = recorder({ jobs: [] });
  await api.jobs({ profile: 'VEHICLE', status: 'FAILED' });
  await api.retry('j1', '다시');
  await api.cancel('j1', '그만');
  await api.disableAsset('a1', '신고');
  await api.approve('c1', '좋음');
  await api.disableContent('c1', '오류');
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), [
    'GET /admin/generation/jobs?profile=VEHICLE&status=FAILED',
    'POST /admin/generation/jobs/j1/retry',
    'POST /admin/generation/jobs/j1/cancel',
    'POST /admin/generation/assets/a1/disable',
    'POST /admin/generation/content-assets/c1/approve',
    'POST /admin/generation/content-assets/c1/disable',
  ]);
  assert.deepEqual(calls[1].body, { reason: '다시' });
});
