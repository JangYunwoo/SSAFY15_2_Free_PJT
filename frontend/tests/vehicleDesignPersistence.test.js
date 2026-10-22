// 11단계: 디자인 저장 · 장착 — 저장 기록 표시 · 옛 데이터 안전한 기본값 · 사진 출처 전송 · 같은 요청 재시도
import test from 'node:test';
import assert from 'node:assert/strict';
import { invalidateSession } from '../src/api/v1.js';
import * as api from '../src/vehicle/customizationApi.js';
import { safeCustomization, snapshotLabel, presetToOpen, markActive } from '../src/vehicle/presets.js';
import { defaultCustomization } from '../src/vehicle/customization.js';
import { validateCustomization } from '../src/vehicle/schema.js';
import { VEHICLE } from './vehicleTestUtil.js';

const base = () => defaultCustomization(VEHICLE);

test('snapshot label shows the chassis, grade, photo origin and version saved with the design', () => {
  assert.equal(snapshotLabel(null), '');
  assert.equal(snapshotLabel({ bodyClass: 'SUV', gradeCode: 'RARE', version: 3, photo: { jobId: 'j', candidateId: 'racing' } }), 'SUV 희귀 · 📷 · v3');
  assert.equal(snapshotLabel({ bodyClass: 'OPEN', gradeCode: 'COMMON', version: 1, photo: null }), '오픈카 일반 · v1');
});

test('old or broken designs open with safe defaults: readable colours kept, stickers and unknown fields dropped', () => {
  const ok = { ...base(), bodyColor: '#123456' };
  assert.deepEqual(safeCustomization(ok, validateCustomization, base()), { doc: ok, fallback: false, reason: null });
  const old = { ...base(), templateVersion: 0, bodyColor: '#ABCDEF', finish: 'glossy', decals: [{ junk: true }], extra: 1 };
  const r = safeCustomization(old, validateCustomization, base());
  assert.equal(r.fallback, true); assert.equal(r.reason, 'template');
  assert.equal(r.doc.bodyColor, '#ABCDEF'); assert.equal(r.doc.finish, 'glossy');
  assert.deepEqual(r.doc.decals, []); assert.equal(r.doc.extra, undefined);
  assert.ok(validateCustomization(r.doc).ok);
  const broken = safeCustomization({ ...base(), bodyColor: 'red', finish: 'chrome' }, validateCustomization, base());
  assert.equal(broken.reason, 'invalid');
  assert.equal(broken.doc.bodyColor, base().bodyColor); assert.equal(broken.doc.finish, base().finish);
  assert.equal(safeCustomization(null, validateCustomization, base()).reason, 'missing');
});

test('saving a photo design sends its origin; a manual design never does; a retry reuses the same key', async () => {
  invalidateSession();
  const reqs = [];
  globalThis.fetch = async (url, options = {}) => {
    reqs.push({ url, body: JSON.parse(options.body), key: options.headers?.['Idempotency-Key'] });
    return new Response(JSON.stringify({ customizationId: 'c1', version: 1 }), { status: 201 });
  };
  const image = { ...base(), source: 'image' };
  await api.createCustomization({ vehicleAssetId: VEHICLE, data: image, origin: { jobId: 'j1', candidateId: 'toy', extra: 'x' } }, 'k1');
  await api.createCustomization({ vehicleAssetId: VEHICLE, data: image, origin: { jobId: 'j1', candidateId: 'toy' } }, 'k1'); // 응답을 못 받아 다시
  await api.createCustomization({ vehicleAssetId: VEHICLE, data: base(), origin: { jobId: 'j1', candidateId: 'toy' } }, 'k2');
  assert.deepEqual(reqs[0].body.origin, { jobId: 'j1', candidateId: 'toy' });
  assert.equal(reqs[0].key, reqs[1].key);
  assert.deepEqual(reqs[0].body, reqs[1].body);
  assert.equal(reqs[2].body.origin, undefined, 'manual design has no photo origin');
});

test('after deleting the equipped design the re-read list opens the new safe default (the active one)', () => {
  const list = markActive([{ customizationId: 'a', name: '별' }, { customizationId: 'safe', name: '기본 꾸미기' }], 'safe');
  assert.equal(presetToOpen(list).customizationId, 'safe');
});
