import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createDraftSession, createResultSave, pendingEdits, resultEditCandidate, resultEdits } from '../src/game/resultEdit.js';
import { applyVehicleAppearance, getVehiclePaintCapability, instantiateVehicleModel, TINT_KIND, vehiclePaintKind } from '../src/game/vehicleAppearance.js';
import { visualCommandValue } from '../src/game/visualEdit.js';

// 1116 기능 2: 생성 결과 화면에서 저장 전 편집 → "내 차로 저장" 때 같이 저장

const seat = { schemaVersion: 1, position: [0, 1.2, 0], yawDegrees: 0, avatarScale: 0.7 };
const tint = { schemaVersion: 1, primaryPaint: 'vertex-tint-v1' };
const job = { jobId: 'job-1', mode: 'GAME_DESIGN', artifact: { previewUrl: 'blob:x' } };

function fakeApi({ saveSeatFails = 0, wheelsFail = false } = {}) {
  const calls = { saveJob: 0, saveAppearance: [], getSeat: 0, saveSeat: [] };
  let revision = 0, wheels;
  return {
    calls,
    async saveJob(jobId) { calls.saveJob++; await new Promise(r => setTimeout(r, 5)); return { assetId: `asset-${jobId}`, chargedCoins: 0, coinBalance: 1 }; },
    async saveAppearance(id, rev, appearance) { calls.saveAppearance.push([id, rev, appearance]); if (wheelsFail) throw new Error('wheels'); revision++; wheels = appearance.wheels; return {}; },
    async getSeat() { calls.getSeat++; return { appearanceRevision: revision, appearance: { schemaVersion: 1, paint: { primary: null }, ...(wheels ? { wheels } : {}) } }; },
    async saveSeat(id, rev, s, appearance) {
      calls.saveSeat.push([id, rev, s, appearance]);
      if (saveSeatFails-- > 0) throw Object.assign(new Error('relay down'), { code: 'BACKEND_UNAVAILABLE' });
      revision++;
      return { vehicleAssetId: id, appearanceRevision: revision, appearance: appearance ?? { schemaVersion: 1, paint: { primary: null }, seat: s } };
    },
  };
}
const edits = { seat, appearance: { schemaVersion: 1, paint: { primary: '#FFD400' }, seat } };

test.beforeEach(() => pendingEdits.clear());

test('result edit is offered only with both flags, an AI v2 mode and a preview', () => {
  const on = { enabled: true, resultEditEnabled: true };
  assert.equal(resultEditCandidate(on, job), true);
  assert.equal(resultEditCandidate({ ...on, resultEditEnabled: false }, job), false, 'feature flag off → old result screen');
  assert.equal(resultEditCandidate({ ...on, enabled: false }, job), false, 'seat editor off → old result screen');
  assert.equal(resultEditCandidate(on, { ...job, mode: 'LEGACY' }), false, 'LEGACY cannot be edited');
  assert.equal(resultEditCandidate(on, { ...job, artifact: {} }), false);
  assert.equal(resultEditCandidate(null, job), false);
});

test('save + edits: car saved once, seat and colour saved against the latest revision and wheels', async () => {
  const api = fakeApi();
  const flow = createResultSave(api);
  const [a, b] = await Promise.all([flow.save('job-1', { wheels: 'default', edits }), flow.save('job-1', { wheels: 'default', edits })]);
  assert.equal(a, b, 'double click shares one save');
  assert.equal(api.calls.saveJob, 1);
  assert.equal(a.edits, 'saved');
  assert.equal(api.calls.saveAppearance.length, 1, 'wheels first (revision 0 → 1)');
  const [id, revision, sentSeat, appearance] = api.calls.saveSeat[0];
  assert.equal(id, 'asset-job-1');
  assert.equal(revision, 1, 'edit save reads the revision after the wheel save');
  assert.deepEqual(sentSeat, seat);
  assert.equal(appearance.wheels, 'default', 'server requires unchanged wheels');
  assert.equal(appearance.paint.primary, '#FFD400');
  assert.equal(pendingEdits.all().length, 0);
  await flow.save('job-1', { wheels: 'default', edits: null });
  assert.equal(api.calls.saveJob, 1, 'a saved job is never saved again');
  assert.equal(api.calls.saveAppearance.length, 1, 'wheels are not saved twice');
});

test('no edits keeps the old save path (no seat calls)', async () => {
  const api = fakeApi();
  const result = await createResultSave(api).save('job-2', { wheels: 'auto', edits: null });
  assert.equal(result.edits, 'none');
  assert.equal(api.calls.getSeat + api.calls.saveSeat.length, 0);
});

test('edit failure keeps the car, keeps the edits and retries only the edit save', async () => {
  const api = fakeApi({ saveSeatFails: 1 });
  const flow = createResultSave(api);
  const result = await flow.save('job-3', { edits });
  assert.equal(result.edits, 'failed');
  assert.equal(result.saved.assetId, 'asset-job-3', 'car is saved');
  const pending = pendingEdits.get('asset-job-3');
  assert.deepEqual(pending.edits, edits, 'failed edits are kept for retry');
  assert.match(pending.error, /relay down/);
  const retried = await flow.retryEdits('asset-job-3');
  assert.equal(retried.appearance.paint.primary, '#FFD400');
  assert.equal(api.calls.saveJob, 1, 'retry never calls the vehicle save API again');
  assert.equal(api.calls.saveSeat.length, 2);
  assert.equal(pendingEdits.get('asset-job-3'), null, 'cleared after success');
  assert.equal(await flow.retryEdits('asset-job-3'), null, 'nothing left to retry');
});

test('a failed retry keeps the edits; concurrent retries share one request', async () => {
  const api = fakeApi({ saveSeatFails: 3 });
  const flow = createResultSave(api);
  await flow.save('job-4', { edits });
  const [a, b] = [flow.retryEdits('asset-job-4'), flow.retryEdits('asset-job-4')];
  assert.equal(a, b);
  await assert.rejects(a);
  assert.ok(pendingEdits.get('asset-job-4'), 'still pending');
  assert.equal(api.calls.saveSeat.length, 2);
});

test('wheel failure is reported but the car and edits are still saved', async () => {
  const api = fakeApi({ wheelsFail: true });
  const result = await createResultSave(api).save('job-5', { wheels: 'generated', edits });
  assert.equal(result.wheelFailed, true);
  assert.equal(result.edits, 'saved');
  assert.equal(api.calls.saveSeat[0][1], 0);
});

test('seat-only edits (appearance edit off) send no appearance; auto seat sends null', async () => {
  const api = fakeApi();
  await createResultSave(api).save('job-6', { edits: { seat } });
  assert.equal(api.calls.saveSeat[0][3], undefined);
  const api2 = fakeApi();
  await createResultSave(api2).save('job-7', { edits: { seat: null, appearance: { schemaVersion: 1, paint: { primary: '#000000' } } } });
  const [, , sentSeat, appearance] = api2.calls.saveSeat[0];
  assert.equal(sentSeat, null);
  assert.equal(Object.hasOwn(appearance, 'seat'), false, 'appearance seat must match the null seat');
});

test('draft session edits only the preview; colour needs the appearance flag', () => {
  const session = createDraftSession('job-8', { appearanceEnabled: true, appearanceCapability: tint });
  assert.equal(resultEdits(session, true), null, 'nothing changed → nothing to save');
  session.change(seat);
  session.command({ type: 'bodyColor', value: '#ffd400' });
  assert.deepEqual(resultEdits(session, true), { seat, appearance: { schemaVersion: 1, paint: { primary: '#FFD400' }, seat } });
  session.undo();
  assert.equal(session.get().primaryDraft, null, 'undo');
  session.redo();
  assert.equal(session.get().primaryDraft, '#FFD400', 'redo');
  const seatOnly = createDraftSession('job-9', { appearanceEnabled: false, appearanceCapability: tint });
  assert.throws(() => seatOnly.command({ type: 'bodyColor', value: '#FFD400' }), /비활성화/);
});

test('chat on a draft keeps manual edits when the relay is offline', async () => {
  const session = createDraftSession('job-10', { appearanceEnabled: true, appearanceCapability: tint });
  session.change(seat);
  await session.chat('노란색으로 해줘', async (id, body) => ({ vehicleAssetId: id, requestId: body.requestId, status: 'unavailable', reason: 'RELAY_OFFLINE' }));
  assert.match(session.get().chatNote, /수동 편집은 계속/);
  assert.deepEqual(session.get().draft, seat);
  await session.chat('노란색으로 해줘', async (id, body) => ({ vehicleAssetId: id, requestId: body.requestId, status: 'ok', command: { type: 'bodyColor', value: '#FFFF00' } }));
  assert.equal(session.get().primaryDraft, '#FFFF00');
});

test('whole-body tint: AI model bodies only, stored colour still renders, shader keeps light/dark', async () => {
  assert.doesNotThrow(() => visualCommandValue({ type: 'bodyColor', value: '#FFD400' }, null, null, tint));
  const model = () => {
    const root = new THREE.Group();
    root.userData.seoulislandVehicle = { contract: 'seoulisland-vehicle-v3', wheels: 'embedded', body: 'model' };
    const geometry = new THREE.BoxGeometry();
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(geometry.attributes.position.count * 3).fill(0.5), 3));
    root.add(new THREE.Mesh(geometry, new THREE.MeshToonMaterial({ vertexColors: true })));
    return root;
  };
  assert.equal(getVehiclePaintCapability(model()), TINT_KIND);
  const photo = model(); photo.userData.seoulislandVehicle = { generationMode: 'REALISTIC_PHOTO' };
  assert.equal(getVehiclePaintCapability(photo), TINT_KIND, 'photo GLBs without body field');
  const template = model(); template.userData.seoulislandVehicle.body = 'template';
  assert.equal(getVehiclePaintCapability(template), 'unsupported', 'template car without mask stays unsupported');
  const plain = model(); plain.userData = {};
  assert.equal(getVehiclePaintCapability(plain), 'unsupported', 'no AI evidence → untouched');
  const car = instantiateVehicleModel(model());
  assert.equal(vehiclePaintKind(car), TINT_KIND);
  assert.equal(applyVehicleAppearance(car, { schemaVersion: 1, paint: { primary: '#FFD400' } }), true);
  const material = car.children[0].material;
  assert.equal(material.userData.seoulislandPaint.uSiPaintEnabled.value, 1);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.toon.vertexShader, fragmentShader: THREE.ShaderLib.toon.fragmentShader };
  material.onBeforeCompile(shader, {});
  assert.match(shader.fragmentShader, /uSiPrimary \* clamp\(pow\(max\(dot\(diffuseColor\.rgb/, 'brightness-scaled tint');
  assert.match(material.customProgramCacheKey(), /tint-v1/);
  applyVehicleAppearance(car, { schemaVersion: 1, paint: { primary: null } });
  assert.equal(material.userData.seoulislandPaint.uSiPaintEnabled.value, 0, 'original colour');
});

test('existing painted GLB keeps its vertex-weight contract', async () => {
  const b = readFileSync(new URL('./fixtures/vehicle-v3-paint.glb', import.meta.url));
  const scene = (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')).scene;
  assert.equal(getVehiclePaintCapability(scene), 'vertex-weight-v1');
});

test('result screen: edit button only with an edit-eligible draft; otherwise the old screen', async () => {
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { createServer } = await import('vite');
  const ko = (await import('../src/i18n/locales/ko.js')).default;
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { AiResult } = await vite.ssrLoadModule('/src/components/AiGenerationView.jsx');
    const base = { job: { ...job, artifact: { previewUrl: 'blob:x', lengthM: 4.3 } }, phase: 'ready', onRemake() {}, onSave() {} };
    const plain = renderToStaticMarkup(React.createElement(AiResult, base));
    assert.ok(!plain.includes(ko.aiGenEditOpen), 'old result screen without edit');
    assert.ok(plain.includes(ko.aiGenSaveMine));
    const edit = { draft: { jobId: 'job-1', appearanceEnabled: true, chatEnabled: true, appearanceCapability: tint } };
    const withEdit = renderToStaticMarkup(React.createElement(AiResult, { ...base, edit }));
    assert.ok(withEdit.includes(ko.aiGenEditOpen), 'edit button');
    assert.ok(!renderToStaticMarkup(React.createElement(AiResult, { ...base, edit, phase: 'saved' })).includes(ko.aiGenEditOpen), 'hidden after saving');
  } finally { await vite.close(); }
});
