import test from 'node:test';
import assert from 'node:assert/strict';
import { invalidateSession } from '../src/api/v1.js';
import * as api from '../src/vehicle/customizationApi.js';
import { decodePng, encodePng, sha256Hex } from '../src/vehicle/png.js';
import { loadUploadDecals } from '../src/vehicle/template.js';
import { defaultCustomization } from '../src/vehicle/customization.js';
import { VEHICLE } from './vehicleTestUtil.js';

const response = (data, status = 200) => new Response(data == null ? '' : JSON.stringify(data), { status });
function mockFetch(replies) {
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    requests.push({ url, method: options.method, headers: options.headers ?? {}, body });
    const r = typeof replies === 'function' ? replies(url, options) : replies.shift();
    return r instanceof Response ? r : response(r?.data ?? null, r?.status ?? 200);
  };
  return requests;
}
const doc = defaultCustomization(VEHICLE);

test('base-vehicle grant, create, clone and analyze send an Idempotency-Key', async () => {
  invalidateSession();
  const reqs = mockFetch(() => response({ ok: true }, 201));
  await api.grantBaseVehicle();
  await api.createCustomization({ vehicleAssetId: VEHICLE, name: '빨간 줄무늬', data: doc, activate: true }, 'key-1');
  await api.cloneCustomization('c-1', { name: '복사본' });
  await api.analyzeImage({ fileId: 'f-1', vehicleAssetId: VEHICLE, templateCode: 'seoul-car', templateVersion: 1 }, 'key-2');
  assert.deepEqual(reqs.map((r) => `${r.method} ${r.url}`), [
    'POST /api/v1/me/base-vehicle', 'POST /api/v1/customizations', 'POST /api/v1/customizations/c-1/clone', 'POST /api/v1/vehicle-images/analyze']);
  for (const r of reqs) assert.ok(r.headers['Idempotency-Key']?.length >= 1 && r.headers['Idempotency-Key'].length <= 100, r.url);
  assert.equal(reqs[1].headers['Idempotency-Key'], 'key-1');
  assert.deepEqual(reqs[1].body, { vehicleAssetId: VEHICLE, data: doc, activate: true, name: '빨간 줄무늬' });
  assert.deepEqual(reqs[2].body, { name: '복사본' });
  assert.deepEqual(reqs[3].body, { fileId: 'f-1', vehicleAssetId: VEHICLE, templateCode: 'seoul-car', templateVersion: 1, rightsConfirmed: false }); // 9단계: 권리 확인 (없으면 false → 서버 400)
  assert.notEqual(reqs[0].headers['Idempotency-Key'], reqs[2].headers['Idempotency-Key']);
});

test('PATCH / DELETE / active PUT carry the version in the body or ?version=', async () => {
  invalidateSession();
  const reqs = mockFetch(() => response({ ok: true }));
  await api.patchCustomization('c-1', { version: 3, data: doc });
  await api.patchCustomization('c-1', { version: 4, name: '새 이름' });
  await api.deleteCustomization('c-1', 5);
  await api.activateCustomization(VEHICLE, { customizationId: 'c-1', version: 5 });
  await api.putArtifact('c-1', 'left', { version: 5, fileId: 'f-9', rawRgbaSha256: 'ab' });
  await api.createDecal('f-2');
  await api.getTemplate(VEHICLE);
  await api.getCustomization('c-1');
  assert.deepEqual(reqs.map((r) => `${r.method} ${r.url}`), [
    'PATCH /api/v1/customizations/c-1', 'PATCH /api/v1/customizations/c-1', 'DELETE /api/v1/customizations/c-1?version=5',
    `PUT /api/v1/vehicles/${VEHICLE}/active-customization`, 'PUT /api/v1/customizations/c-1/artifacts/left', 'POST /api/v1/customization-decals',
    `GET /api/v1/vehicles/${VEHICLE}/template`, 'GET /api/v1/customizations/c-1']);
  assert.deepEqual(reqs[0].body, { version: 3, data: doc });
  assert.deepEqual(reqs[1].body, { version: 4, name: '새 이름' });
  assert.equal(reqs[2].body, undefined);
  assert.deepEqual(reqs[3].body, { customizationId: 'c-1', version: 5 });
  assert.deepEqual(reqs[4].body, { version: 5, fileId: 'f-9', rawRgbaSha256: 'ab', bodyClass: 'OPEN' }); // 7단계: 합성한 차종
  assert.deepEqual(reqs[5].body, { fileId: 'f-2' });
  for (const r of reqs.slice(0, 2)) assert.equal(r.headers['Idempotency-Key'], undefined);
  assert.throws(() => api.patchCustomization('c-1', { data: doc }), TypeError);
  assert.throws(() => api.patchCustomization('c-1', { version: 1 }), TypeError);
});

test('preset list follows the cursor', async () => {
  invalidateSession();
  const reqs = mockFetch([{ data: { items: [{ customizationId: 'a' }], nextCursor: 'n 1' } }, { data: { items: [{ customizationId: 'b' }], nextCursor: null } }]);
  const items = await api.listAllCustomizations(VEHICLE);
  assert.deepEqual(items.map((i) => i.customizationId), ['a', 'b']);
  assert.equal(reqs[0].url, `/api/v1/vehicles/${VEHICLE}/customizations?size=50`);
  assert.equal(reqs[1].url, `/api/v1/vehicles/${VEHICLE}/customizations?size=50&cursor=n+1`);
  mockFetch([{ data: { items: [], nextCursor: null } }]);
  const one = await api.listCustomizations(VEHICLE, { size: 999 });
  assert.deepEqual(one.items, []);
});

test('VERSION_CONFLICT, 404 and other contract errors surface with code, status and details', async () => {
  invalidateSession();
  mockFetch([{ status: 409, data: { code: 'VERSION_CONFLICT', message: 'stale', details: { currentVersion: 7 } } }]);
  await assert.rejects(api.patchCustomization('c-1', { version: 3, data: doc }), (e) => e.status === 409 && e.code === 'VERSION_CONFLICT' && e.details.currentVersion === 7);
  mockFetch([{ status: 404, data: { code: 'RESOURCE_NOT_FOUND', message: 'nope' } }]);
  await assert.rejects(api.getCustomization('other'), (e) => e.status === 404 && e.code === 'RESOURCE_NOT_FOUND');
  mockFetch([{ status: 409, data: { code: 'ACTIVE_CUSTOMIZATION', message: 'x' } }]);
  await assert.rejects(api.deleteCustomization('c-1', 1), (e) => e.code === 'ACTIVE_CUSTOMIZATION');
  mockFetch([{ status: 422, data: { code: 'INCOMPATIBLE_TEMPLATE', message: 'glb' } }]);
  await assert.rejects(api.getTemplate('glb-car'), (e) => e.code === 'INCOMPATIBLE_TEMPLATE');
  assert.match(api.errorText({ code: 'VERSION_CONFLICT' }), /다시 불러/);
  assert.match(api.errorText({ code: 'INVALID_CUSTOMIZATION', details: { path: '/decals/0/x', reason: 'maximum' } }), /\/decals\/0\/x/);
  assert.equal(api.errorText({ code: 'WHATEVER', message: '서버 말' }), '서버 말');
});

test('analysis job polling stops on a terminal state, retries transient errors and maps user errors', async () => {
  const states = ['QUEUED', 'ANALYZING', 'EXTRACTING_STYLE', 'COMPLETED'];
  let n = 0, fail = 1;
  const seen = [], waits = [];
  const get = async () => {
    if (n === 1 && fail-- > 0) throw Object.assign(new Error('down'), { status: 503 });
    return { jobId: 'j', status: states[n++], progressPercent: 0 };
  };
  const w = api.watchAnalysisJob('j', (job) => seen.push(job.status), { get, wait: async (ms) => { waits.push(ms); } });
  const done = await w.promise;
  assert.equal(done.status, 'COMPLETED');
  assert.deepEqual(seen, states);
  assert.equal(waits.length, 4);
  // 404 같은 영구 오류는 바로 넘김
  const gone = api.watchAnalysisJob('j', null, { get: async () => { throw Object.assign(new Error('x'), { status: 404, code: 'RESOURCE_NOT_FOUND' }); }, wait: async () => {} });
  await assert.rejects(gone.promise, (e) => e.code === 'RESOURCE_NOT_FOUND');
  // 메시지
  assert.match(api.analysisErrorText({ status: 'FAILED', error: { code: 'IMAGE_QUALITY_TOO_LOW', reason: 'dark' } }), /어두워요/);
  for (const code of ['MULTIPLE_VEHICLES', 'VEHICLE_TOO_SMALL', 'NO_VEHICLE_FOUND', 'UNSUPPORTED_IMAGE']) {
    assert.equal(api.analysisErrorText({ status: 'FAILED', error: { code } }), api.ANALYSIS_ERROR[code]);
  }
  assert.equal(api.analysisErrorText({ status: 'TIMEOUT', error: null }), api.ANALYSIS_ERROR.JOB_TIMEOUT);
  assert.equal(api.canRetryAnalysis({ status: 'TIMEOUT' }), true);
  assert.equal(api.canRetryAnalysis({ status: 'FAILED', retryable: false, attempt: 1 }), false);
  assert.equal(api.canRetryAnalysis({ status: 'FAILED', retryable: true, attempt: 3 }), false);
  assert.equal(api.canRetryAnalysis({ status: 'COMPLETED' }), false);
  for (const s of ['QUEUED', 'ANALYZING', 'REMOVING_BACKGROUND', 'EXTRACTING_STYLE', 'GENERATING', 'COMPLETED', 'FAILED', 'TIMEOUT', 'CANCELLED']) assert.ok(api.ANALYSIS_LABEL[s], s);
});

test('artifact sync uploads a PNG whose decoded raw RGBA hash is what it reports, and reports failures', async () => {
  const rgba = new Uint8ClampedArray(1024 * 512 * 4).fill(7);
  const uploaded = [], put = [];
  const upload = async (blob) => { uploaded.push(blob); return { fileId: `f-${uploaded.length}` }; };
  const res = await api.syncArtifacts({ customizationId: 'c', version: 2, sides: { left: rgba, right: rgba } }, {
    upload, put: async (id, side, body) => { put.push({ id, side, body }); if (side === 'right') throw Object.assign(new Error('bad'), { code: 'UNSUPPORTED_IMAGE' }); return { url: 'u' }; },
  });
  assert.equal(uploaded[0].type, 'image/png');
  const decoded = await decodePng(new Uint8Array(await uploaded[0].arrayBuffer()));
  assert.equal(await sha256Hex(decoded.data), put[0].body.rawRgbaSha256);
  assert.deepEqual(put.map((p) => [p.side, p.body.version, p.body.fileId]), [['left', 2, 'f-1'], ['right', 2, 'f-2']]);
  assert.equal(res[0].ok, true);
  assert.equal(res[1].ok, false); assert.equal(res[1].error.code, 'UNSUPPORTED_IMAGE');
});

test('upload decals are downloaded, decoded and hash-checked against decalFiles', async () => {
  const img = { width: 3, height: 2, data: new Uint8ClampedArray(24).fill(200) };
  const png = await encodePng(img), hash = await sha256Hex(img.data), id = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
  const d = { ...doc, decals: [{ ref: { kind: 'upload', fileId: id }, side: 'left', x: 0.5, y: 0.5, scale: 0.1, rotation: 0, flipX: false, opacity: 1 }] };
  const got = await loadUploadDecals(d, [{ fileId: id, url: 'https://s/d', rawRgbaSha256: hash }], { loadBytes: async () => png });
  assert.equal(got.get(id).width, 3);
  await assert.rejects(loadUploadDecals(d, [{ fileId: id, url: 'https://s/d', rawRgbaSha256: 'f'.repeat(64) }], { loadBytes: async () => png }), (e) => e.code === 'ASSET_INTEGRITY');
  await assert.rejects(loadUploadDecals(d, [], { loadBytes: async () => png }), (e) => e.code === 'DECAL_MISSING');
});
