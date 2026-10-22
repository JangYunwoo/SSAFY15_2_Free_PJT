// 9단계: 자동차 사진 업로드 안정화 (프런트) — 올리기 전 검사 · 권리 확인 · 새로고침 복구 · 원본 지우기 · 오류 문구 · 계정 전환
import test from 'node:test';
import assert from 'node:assert/strict';
import { invalidateSession } from '../src/api/v1.js';
import * as api from '../src/vehicle/customizationApi.js';
import { photoProblem, UPLOAD_MAX_PIXELS } from '../src/components/vehicleCustomization/imageFiles.js';
import { sharedJson } from './vehicleTestUtil.js';

const response = (data, status = 200) => new Response(data == null ? null : JSON.stringify(data), { status });
function mockFetch(reply) {
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : undefined });
    return reply(url, options);
  };
  return requests;
}
const PHOTO = sharedJson('contract.v1.json').limits.photoAnalysis;

test('photo checks before upload: format, extension, bytes, short side, pixel count', () => {
  const ok = { type: 'image/jpeg', name: 'car.jpg', size: 1000, width: 960, height: 640 };
  assert.equal(photoProblem(ok), null);
  assert.equal(photoProblem({ ...ok, name: 'car.JPEG' }), null);
  assert.equal(photoProblem({ ...ok, type: 'image/gif', name: 'car.gif' }).reason, 'unsupported-format');
  assert.equal(photoProblem({ ...ok, type: 'image/heic', name: 'car.heic' }).reason, 'unsupported-format');
  assert.equal(photoProblem({ ...ok, type: 'image/png', name: 'car.jpg' }).reason, 'mime-mismatch');
  assert.equal(photoProblem({ ...ok, size: PHOTO.maxBytes + 1 }).reason, 'too-large');
  assert.equal(photoProblem({ ...ok, width: 960, height: PHOTO.minSidePx - 1 }).reason, 'too-small');
  assert.equal(photoProblem({ ...ok, width: PHOTO.minSidePx, height: PHOTO.minSidePx }), null);
  assert.equal(photoProblem({ ...ok, width: 5000, height: 4000 }).reason, 'too-many-pixels'); // 2000만 > 업로드 상한 1600만
  assert.ok(UPLOAD_MAX_PIXELS <= PHOTO.maxPixels);
  for (const t of PHOTO.mimeTypes) assert.equal(photoProblem({ ...ok, type: t, name: '' }), null, t);
});

test('analysis errors explain the cause: occluded (cropped/blocked), size problems, unclear background', () => {
  const text = (code, reason) => api.analysisErrorText({ status: 'FAILED', error: { code, reason } });
  assert.match(text('VEHICLE_OCCLUDED', 'cropped'), /잘렸어요/);
  assert.match(text('VEHICLE_OCCLUDED', 'blocked'), /가리고/);
  assert.match(text('VEHICLE_OCCLUDED'), /가려졌어요/);
  assert.match(text('UNSUPPORTED_IMAGE', 'too-small'), /256px/);
  assert.match(text('UNSUPPORTED_IMAGE', 'mime-mismatch'), /형식/);
  assert.match(text('MULTIPLE_VEHICLES'), /여러 대/);
  assert.match(text('IMAGE_QUALITY_TOO_LOW', 'dark'), /어두워요/);
  assert.match(text('NO_VEHICLE_FOUND', 'foreground-unclear'), /배경/);
  // 계약의 user 오류 코드는 모두 프런트 문구가 있다
  const codes = Object.entries(sharedJson('contract.v1.json').errorCodes).filter(([, v]) => v.worker === 'user').map(([k]) => k);
  for (const c of codes) assert.ok(api.ANALYSIS_ERROR[c], c);
});

test('analyze carries the rights confirmation; latest job (refresh recovery) and photo deletion use their endpoints', async () => {
  invalidateSession();
  const reqs = mockFetch((url) => (url.endsWith('/jobs/latest') ? response(null, 204) : url.includes('/source') ? response(null, 204) : response({ jobId: 'j1', status: 'QUEUED', attempt: 1 }, 202)));
  await api.analyzeImage({ fileId: 'f', vehicleAssetId: 'v', templateCode: 'seoul-car', templateVersion: 1, rightsConfirmed: true }, 'k');
  assert.equal(reqs[0].body.rightsConfirmed, true);
  assert.equal(await api.latestAnalysisJob(), null); // 204 = 없음
  await api.deleteAnalysisSource('j1');
  assert.deepEqual(reqs.map((r) => `${r.method} ${r.url}`), [
    'POST /api/v1/vehicle-images/analyze', 'GET /api/v1/vehicle-images/jobs/latest', 'DELETE /api/v1/vehicle-images/jobs/j1/source']);
  mockFetch(() => response({ jobId: 'j9', vehicleAssetId: 'v', status: 'ANALYZING', progressPercent: 35, attempt: 1 }));
  assert.equal((await api.latestAnalysisJob()).jobId, 'j9');
});

test('watching a job stops quietly when the account changes (no stale progress applied)', async () => {
  invalidateSession();
  let calls = 0;
  mockFetch(async () => {
    calls++;
    if (calls === 2) invalidateSession(); // 다른 계정으로 바뀜 (응답이 오기 전에)
    return response({ jobId: 'j', status: 'ANALYZING', progressPercent: 10 * calls, attempt: 1 });
  });
  const seen = [];
  const w = api.watchAnalysisJob('j', (j) => seen.push(j.progressPercent), { wait: async () => {} });
  await assert.rejects(w.promise, (e) => e.code === 'SESSION_CHANGED');
  assert.deepEqual(seen, [10], 'the response that crossed the account change was not applied');
});
