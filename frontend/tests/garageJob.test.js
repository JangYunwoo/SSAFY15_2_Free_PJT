import test from 'node:test';
import assert from 'node:assert/strict';
import { createGarageJob } from '../src/game/garageJob.js';

// 브라우저 저장소를 건드리면 바로 실패한다 (작업 복구의 정본은 서버)
const forbidden = () => { throw new Error('localStorage must not be used'); };
globalThis.localStorage = { getItem: forbidden, setItem: forbidden, removeItem: forbidden };

const flush = () => new Promise((r) => setImmediate(r));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const apiError = (status, code, message, details) => Object.assign(new Error(message), { status, code, details });

/** 응답을 테스트가 정하는 가짜 API + 손으로 넘기는 폴링 시계 */
function setup({ recover = null, jobs = {} } = {}) {
  const calls = { recover: 0, getJob: [], cancel: [], retry: [] };
  const api = {
    recover: async () => { calls.recover++; return typeof recover === 'function' ? recover() : recover; },
    getJob: async (id) => { calls.getJob.push(id); const next = jobs[id]; return typeof next === 'function' ? next() : next; },
    cancel: async (id) => { calls.cancel.push(id); return api.onCancel?.(id); },
    retry: async (id) => { calls.retry.push(id); return api.onRetry?.(id); },
  };
  const ticks = [];
  const wait = () => new Promise((r) => ticks.push(r));
  const tick = async () => { await flush(); ticks.splice(0).forEach((r) => r()); await flush(); };
  const ctrl = createGarageJob(api, { wait, now: () => Date.parse('2026-10-20T00:00:00Z') });
  return { ctrl, api, calls, tick };
}

test('reopening the garage recovers the same job id from the server and restarts polling', async () => {
  const { ctrl, calls, tick } = setup({
    recover: { jobId: 'j1', status: 'GENERATING', progressPercent: 30 },
    jobs: { j1: { jobId: 'j1', status: 'GENERATING', progressPercent: 40 } },
  });
  ctrl.setAccount('A');
  await ctrl.attach(); await flush();
  assert.equal(ctrl.get().phase, 'working');
  assert.equal(ctrl.watching(), 'j1');
  assert.equal(calls.getJob.length, 1);

  ctrl.detach();
  assert.equal(ctrl.watching(), null);
  await tick(); await tick();
  assert.equal(calls.getJob.length, 1, 'closing stops polling');

  await ctrl.attach(); await flush();
  assert.equal(calls.recover, 2);
  assert.equal(ctrl.watching(), 'j1');
  assert.equal(calls.getJob.length, 2);
  assert.equal(ctrl.get().job.progressPercent, 40);
});

test('a recovered SUCCEEDED job restores the preview and fetches a fresh preview url before expiry', async () => {
  const artifact = (url) => ({ previewUrl: url, previewUrlExpiresAt: '2026-10-20T00:10:00Z', lengthM: 4.3 });
  const { ctrl, calls } = setup({
    recover: { jobId: 'j2', status: 'SUCCEEDED', artifact: artifact('https://s/old') },
    jobs: { j2: { jobId: 'j2', status: 'SUCCEEDED', artifact: artifact('https://s/new') } },
  });
  ctrl.setAccount('A');
  await ctrl.attach();
  assert.equal(ctrl.get().phase, 'ready');
  assert.equal(ctrl.get().job.artifact.previewUrl, 'https://s/old');
  assert.equal(ctrl.watching(), null, 'finished jobs are not polled');
  assert.equal(ctrl.previewRefreshIn(), 10 * 60_000 - 30_000);

  await ctrl.refreshPreview();
  assert.deepEqual(calls.getJob, ['j2']);
  assert.equal(ctrl.get().job.artifact.previewUrl, 'https://s/new');

  ctrl.markSaving(); ctrl.markSaved('내 차가 됐어요!');
  assert.equal(ctrl.get().phase, 'saved');
});

test('closing the window never calls the cancel API', async () => {
  const { ctrl, calls, tick } = setup({
    recover: { jobId: 'j1', status: 'QUEUED' },
    jobs: { j1: { jobId: 'j1', status: 'QUEUED' } },
  });
  ctrl.setAccount('A');
  await ctrl.attach(); await flush();
  ctrl.detach(); await tick();
  assert.deepEqual(calls.cancel, []);
  assert.equal(ctrl.get().phase, 'working', 'the job keeps running on the server');
});

test('cancel button calls the cancel API; QUEUED ends at once, RUNNING waits for the worker', async () => {
  // QUEUED: 서버가 바로 CANCELLED 로 끝낸다
  let queuedState = { jobId: 'q', status: 'QUEUED' };
  const queued = setup({ recover: queuedState, jobs: { q: () => queuedState } });
  queued.ctrl.setAccount('A');
  await queued.ctrl.attach(); await flush();
  queuedState = { jobId: 'q', status: 'CANCELLED' };
  await queued.ctrl.cancel();
  assert.deepEqual(queued.calls.cancel, ['q']);
  assert.equal(queued.ctrl.get().phase, 'cancelled');
  assert.equal(queued.ctrl.get().retryable, false, 'cancelled jobs offer no retry');
  assert.equal(queued.ctrl.watching(), null);

  // RUNNING: 취소 요청만 남고 worker 가 멈출 때까지 지켜본다
  let running = { jobId: 'r', status: 'GENERATING', progressPercent: 50, cancelRequested: false };
  const { ctrl, calls, tick } = setup({ recover: running, jobs: { r: () => running } });
  ctrl.setAccount('A');
  await ctrl.attach(); await flush();
  running = { ...running, cancelRequested: true };
  await ctrl.cancel();
  assert.deepEqual(calls.cancel, ['r']);
  assert.equal(ctrl.get().phase, 'working');
  assert.equal(ctrl.get().cancelling, true);
  assert.equal(ctrl.watching(), 'r');
  running = { ...running, status: 'CANCELLED' };
  await tick();
  assert.equal(ctrl.get().phase, 'cancelled');
  assert.equal(ctrl.watching(), null);
});

test('retrying a failed job calls retry and restarts polling; limit errors are shown and hide the button', async () => {
  let current = { jobId: 'f', status: 'FAILED', errorMessage: '생성 서버가 멈췄습니다.' };
  const { ctrl, api, calls } = setup({ recover: current, jobs: { f: () => current } });
  ctrl.setAccount('A');
  await ctrl.attach();
  assert.equal(ctrl.get().phase, 'error');
  assert.equal(ctrl.get().note, '생성 서버가 멈췄습니다.');
  assert.equal(ctrl.get().retryable, true);

  current = { jobId: 'f', status: 'PREPROCESSING', progressPercent: 5 };
  api.onRetry = (id) => ({ jobId: id, status: 'QUEUED', userRetryCount: 1 });
  await ctrl.retry(); await flush();
  assert.deepEqual(calls.retry, ['f']);
  assert.equal(ctrl.get().phase, 'working');
  assert.equal(ctrl.watching(), 'f');
  assert.deepEqual(calls.getJob, ['f']);
  assert.equal(ctrl.get().job.status, 'PREPROCESSING');

  // 다시 실패한 뒤 횟수를 다 쓰면 안내만 보이고 버튼은 거둔다
  ctrl.detach();
  const timeout = setup({ recover: { jobId: 't', status: 'TIMEOUT' } });
  timeout.ctrl.setAccount('A');
  await timeout.ctrl.attach();
  timeout.api.onRetry = () => { throw apiError(429, 'GENERATION_LIMIT_EXCEEDED', '다시 만들기 횟수를 모두 썼습니다.', { maxUserRetries: 3 }); };
  await timeout.ctrl.retry();
  assert.equal(timeout.ctrl.get().phase, 'error');
  assert.equal(timeout.ctrl.get().notice, '다시 만들기 횟수를 모두 썼습니다.');
  assert.equal(timeout.ctrl.get().retryable, false);
  await timeout.ctrl.retry();
  assert.equal(timeout.calls.retry.length, 1, 'no retry once exhausted');
});

test('JOB_NOT_RETRYABLE hides the retry button, other limit errors keep it', async () => {
  const { ctrl, api } = setup({ recover: { jobId: 'f', status: 'FAILED' } });
  ctrl.setAccount('A');
  await ctrl.attach();
  api.onRetry = () => { throw apiError(429, 'GENERATION_LIMIT_EXCEEDED', '진행 중인 생성 작업이 끝난 뒤에 다시 요청해 주세요.'); };
  await ctrl.retry();
  assert.equal(ctrl.get().notice, '진행 중인 생성 작업이 끝난 뒤에 다시 요청해 주세요.');
  assert.equal(ctrl.get().retryable, true);
  api.onRetry = () => { throw apiError(409, 'JOB_NOT_RETRYABLE', '시스템 오류로 끝난 작업만 다시 시도할 수 있습니다.'); };
  await ctrl.retry();
  assert.equal(ctrl.get().retryable, false);
});

test('after an account change, late responses from the previous account are ignored', async () => {
  const lateRecover = deferred();
  const answers = [lateRecover.promise, null];   // A 의 늦은 응답, B 는 작업 없음
  const { ctrl, calls } = setup({ recover: () => answers.shift() });
  ctrl.setAccount('A');
  const pending = ctrl.attach();
  ctrl.setAccount('B');                     // 응답이 오기 전에 다른 회원으로 바뀐다
  lateRecover.resolve({ jobId: 'a-job', status: 'SUCCEEDED', artifact: { previewUrl: 'https://s/a' } });
  await pending; await flush();
  assert.equal(ctrl.get().phase, 'idle');
  assert.equal(ctrl.get().job, null);
  assert.equal(calls.recover, 2, 'the new account asks the server for its own job');

  // 폴링 중 늦게 온 이전 회원의 상태 응답도 버린다
  const latePoll = deferred();
  const second = setup({ recover: { jobId: 'a-run', status: 'GENERATING' }, jobs: { 'a-run': () => latePoll.promise } });
  second.ctrl.setAccount('A');
  await second.ctrl.attach(); await flush();
  second.ctrl.setAccount(null);              // 로그아웃
  assert.equal(second.ctrl.get().job, null, 'logout clears the previous member job immediately');
  latePoll.resolve({ jobId: 'a-run', status: 'SUCCEEDED', artifact: { previewUrl: 'https://s/a' } });
  await flush();
  assert.equal(second.ctrl.get().phase, 'idle');
  assert.equal(second.ctrl.get().job, null);
  assert.equal(second.ctrl.watching(), null);
});

test('opening and closing repeatedly never runs two watchers for the same job', async () => {
  const { ctrl, calls, tick } = setup({
    recover: { jobId: 'j1', status: 'GENERATING' },
    jobs: { j1: { jobId: 'j1', status: 'GENERATING' } },
  });
  ctrl.setAccount('A');
  await Promise.all([ctrl.attach(), ctrl.attach()]);   // StrictMode 처럼 두 번 열림
  await flush();
  assert.equal(calls.getJob.length, 1);
  for (let i = 0; i < 3; i++) { ctrl.detach(); await ctrl.attach(); await flush(); }
  const before = calls.getJob.length;
  await tick();
  assert.equal(calls.getJob.length - before, 1, 'exactly one poll per interval');
});

test('guests never call the recovery API', async () => {
  const { ctrl, calls } = setup({ recover: { jobId: 'x', status: 'QUEUED' } });
  ctrl.setAccount(null);
  await ctrl.attach();
  assert.equal(calls.recover, 0);
  assert.equal(ctrl.get().phase, 'idle');
});

test('a dismissed finished result is not shown again in the same session', async () => {
  const { ctrl, calls } = setup({ recover: { jobId: 'f', status: 'FAILED' } });
  ctrl.setAccount('A');
  await ctrl.attach();
  ctrl.dismiss();
  ctrl.detach(); await ctrl.attach();
  assert.equal(calls.recover, 2);
  assert.equal(ctrl.get().phase, 'idle');
});
