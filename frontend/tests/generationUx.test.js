import test from 'node:test';
import assert from 'node:assert/strict';
import { cancelView, failureView, plainMessage, progressNotes, progressView, refundRule, refundView, resultView, STEPS } from '../src/vehicle/generationUx.js';

const job = (over = {}) => ({ jobId: 'j1', status: 'GENERATING', progressPercent: 40, attemptCount: 1, cancelRequested: false, createdAt: '2026-10-26T00:00:00Z', ...over });

test('five user steps follow the real server status; progress is the server percent only', () => {
  assert.equal(STEPS.length, 5);
  const cases = { QUEUED: 1, PREPROCESSING: 1, GENERATING: 2, STYLING: 3, OPTIMIZING: 3, VALIDATING: 4, SUCCEEDED: 5 };
  for (const [status, step] of Object.entries(cases)) assert.equal(progressView(job({ status })).step, step, status);
  const v = progressView(job({ status: 'STYLING', progressPercent: 55 }));
  assert.deepEqual(v.steps.map((s) => s.state), ['done', 'done', 'now', 'todo', 'todo']);
  assert.equal(v.percent, 55);
  assert.equal(progressView(job({ progressPercent: undefined })).percent, null, 'no invented progress');
  assert.equal(progressView(job({ status: 'QUEUED' })).waiting, true);
});

test('user-facing text never exposes internal names', () => {
  const all = JSON.stringify([STEPS, progressNotes(job({ attemptCount: 3 }), Date.parse('2026-10-26T01:00:00Z')),
    ...['INPUT_DRAWING_EMPTY', 'GPU_OUT_OF_MEMORY', 'MESH_INVALID', 'OUTPUT_GLB_CORRUPT', 'WORKER_INTERNAL_ERROR'].map((c) => failureView(job({ status: 'FAILED', errorCode: c, errorMessage: '차를 만드는 중 문제가 생겼어요. [hunyuan worker glb quality gate]' })))]);
  for (const word of ['Hunyuan', 'hunyuan', 'GLB', 'glb', 'Worker', 'worker', 'mesh', 'quality gate', 'GPU']) assert.ok(!all.includes(word), word);
  assert.equal(plainMessage('그림을 읽지 못했어요. [decode failed: PIL]'), '그림을 읽지 못했어요.');
  assert.equal(plainMessage('internal error'), '', 'english-only diagnostics are dropped');
});

test('cancel windows: queued stops now, running stops after the step, validating cannot, requested waits', () => {
  assert.equal(cancelView(job({ status: 'QUEUED' })).can, true);
  assert.match(cancelView(job({ status: 'QUEUED' })).text, /바로/);
  assert.equal(cancelView(job({ status: 'GENERATING' })).can, true);
  assert.equal(cancelView(job({ status: 'VALIDATING' })).can, false);
  assert.equal(cancelView(job({ cancelRequested: true })).can, false);
});

test('system auto-retry and slow jobs get their own notes', () => {
  assert.deepEqual(progressNotes(job(), Date.parse('2026-10-26T00:00:30Z')), []);
  assert.match(progressNotes(job({ attemptCount: 2 }), Date.parse('2026-10-26T00:00:30Z'))[0], /자동으로 다시 시도/);
  assert.match(progressNotes(job(), Date.parse('2026-10-26T00:03:00Z'))[0], /오래 걸리고/);
});

test('failures split into input (fix the picture) and system (server), with the spec wording', () => {
  const f = (errorCode, extra = {}) => failureView(job({ status: 'FAILED', errorCode, ...extra }));
  assert.equal(f('IMAGE_QUALITY_TOO_LOW').title, '사진이 너무 흐려요. 밝은 곳에서 자동차 전체가 보이게 다시 찍어 주세요.');
  assert.equal(f('MULTIPLE_VEHICLES').title, '자동차가 두 대 이상 보여요. 한 대만 보이게 잘라 주세요.');
  assert.equal(f('VEHICLE_TOO_SMALL').title, '자동차가 너무 작게 보여요. 화면에 크게 나오게 찍어 주세요.');
  assert.equal(f('INPUT_UNSUPPORTED_FORMAT').title, '지원하지 않는 이미지예요. PNG, JPEG 또는 WebP를 사용해 주세요.');
  assert.equal(f('INPUT_IMAGE_CORRUPT').kind, 'input');
  assert.equal(f('INPUT_IMAGE_CORRUPT').canRetry, false, 'same picture would fail again');
  assert.equal(f('INPUT_TOO_LARGE', { errorMessage: '그림 파일이 너무 커요. 줄여서 올려 주세요. [12MB]' }).title, '그림 파일이 너무 커요. 줄여서 올려 주세요.');
  assert.equal(f('GPU_OUT_OF_MEMORY').kind, 'system');
  assert.equal(f('GPU_OUT_OF_MEMORY').canRetry, true);
  assert.equal(f('STORAGE_UNAVAILABLE').kind, 'system');
  assert.equal(f('BACKEND_UNAVAILABLE').kind, 'system');
  assert.equal(f('MESH_INVALID').kind, 'shape');
  assert.equal(failureView(job({ status: 'TIMEOUT', errorCode: 'TIMEOUT' })).kind, 'timeout');
  assert.equal(failureView(job({ status: 'CANCELLED' })).kind, 'cancelled');
});

test('refund text follows the server ledger: refunded / pending / none for success or free jobs', () => {
  const refunded = { amount: 100, status: 'REFUNDED', chargeSeq: 1 };
  assert.deepEqual(refundView(job({ charge: refunded })), { done: true, amount: 100, text: '사용한 100 벨을 돌려드렸어요.' });
  assert.equal(refundView(job({ charge: { amount: 100, status: 'HELD' } })).done, false);
  assert.equal(refundView(job({ charge: { amount: 100, status: 'CAPTURED' } })), null, 'a successful job is not refunded');
  assert.equal(refundView(job({ charge: null })), null, 'free job');
  assert.equal(failureView(job({ status: 'FAILED', errorCode: 'GENERATION_FAILED', charge: refunded })).title, '제작에 실패해 사용한 벨을 돌려드렸어요.');
  assert.equal(failureView(job({ status: 'FAILED', errorCode: 'GENERATION_FAILED', charge: { amount: 100, status: 'HELD' } })).title, '제작에 실패했어요.', 'do not claim a refund before it is settled');
  assert.match(failureView(job({ status: 'CANCELLED', charge: refunded })).refund.text, /돌려드렸어요/);
  assert.match(refundRule(100), /100 벨/);
  assert.match(refundRule(0), /무료/);
});

test('result: original picture from the server, template fallback note, size', () => {
  const done = job({ status: 'SUCCEEDED', inputs: [{ fileId: 'f', viewRole: 'FRONT', previewUrl: 'https://s/x.png?sig' }],
    artifact: { lengthM: 4.2, widthM: 1.8, heightM: 1.5, validationReport: { generation: { bodySource: 'template', fallbackUsed: true } } } });
  const r = resultView(done);
  assert.equal(r.original, 'https://s/x.png?sig');
  assert.equal(r.template, true);
  assert.equal(r.templateNote, '안정적인 기본 차체에 그림을 적용했어요.');
  assert.equal(resultView(job({ status: 'SUCCEEDED', artifact: { validationReport: { generation: { bodySource: 'model', fallbackUsed: false } } } })).template, false);
  assert.equal(resultView(job({ status: 'SUCCEEDED' })).original, null);
});
