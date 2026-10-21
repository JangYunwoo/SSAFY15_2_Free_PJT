import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCustomization, validateWith, normalizeRotation, jsonBytes, LIMITS } from '../src/vehicle/schema.js';
import { canonicalize, canonicalRotation, defaultCustomization, meaningfulChange, nextSource, normalizeHex } from '../src/vehicle/customization.js';
import { sharedJson, VEHICLE } from './vehicleTestUtil.js';

const CASES = sharedJson('fixtures/schema-cases.v1.json').cases;

test('all 46 shared schema conformance cases get the same verdict', () => {
  assert.equal(CASES.length, 46);
  for (const c of CASES) {
    const r = validateCustomization(c.data);
    assert.equal(r.ok, c.valid, `${c.name}: ${JSON.stringify(r.errors)}`);
    if (!c.valid && c.errorPath !== undefined) {
      // errorPath 는 처음 실패한 JSON Pointer 의 접두사 (같거나 더 깊어도 됨)
      assert.ok(r.errors[0].path === c.errorPath || r.errors[0].path.startsWith(`${c.errorPath}/`) || c.errorPath === '',
        `${c.name}: ${r.errors[0].path} vs ${c.errorPath}`);
      assert.ok(r.errors.some((e) => e.path.startsWith(c.errorPath)));
    }
  }
});

test('unknown fields are rejected in every object (additionalProperties: false)', () => {
  const base = { ...defaultCustomization(VEHICLE), decals: [{ ref: { kind: 'stock', stockId: 'star-01' }, side: 'left', x: 0.5, y: 0.5, scale: 0.2, rotation: 0, flipX: false, opacity: 1 }] };
  assert.equal(validateCustomization(base).ok, true);
  const top = validateCustomization({ ...base, parts: [] });
  assert.deepEqual(top.errors.map((e) => e.path), ['/parts']);
  const decal = validateCustomization({ ...base, decals: [{ ...base.decals[0], blend: 'add' }] });
  assert.deepEqual(decal.errors.map((e) => e.path), ['/decals/0/blend']);
  const ref = validateCustomization({ ...base, decals: [{ ...base.decals[0], ref: { kind: 'stock', stockId: 'star-01', url: 'x' } }] });
  assert.equal(ref.errors[0].path, '/decals/0/ref');
  for (const k of ['wheelId', 'front', 'rear']) assert.equal(validateCustomization({ ...base, [k]: 1 }).ok, false, k);
});

test('serialized size limit is 16 KiB of UTF-8', () => {
  assert.equal(LIMITS.maxCustomizationJsonBytes, 16384);
  const doc = defaultCustomization(VEHICLE);
  assert.ok(jsonBytes(doc) < 16384);
  // v1 schema 안에서는 16 KiB 를 넘기 어려워서 한도를 낮춰 같은 길을 검사
  const bytes = jsonBytes(doc);
  assert.equal(validateCustomization(doc, { maxBytes: bytes }).ok, true);
  assert.deepEqual(validateCustomization(doc, { maxBytes: bytes - 1 }).errors.map((e) => e.path), ['']);
  assert.equal(jsonBytes({ s: '한' }), 11); // UTF-8 바이트로 센다 (글자 수가 아님)
  assert.equal(validateWith({ type: 'string', pattern: '^a+$' }, 'a'.repeat(20000)).ok, true);
});

test('rotation normalization follows ((r+180) mod 360 + 360) mod 360 − 180', () => {
  assert.equal(normalizeRotation(190), -170);
  assert.equal(normalizeRotation(180), -180);
  assert.equal(normalizeRotation(-180), -180);
  assert.equal(normalizeRotation(-190), 170);
  assert.equal(normalizeRotation(540), -180);
  assert.equal(normalizeRotation(0), 0);
  assert.equal(normalizeRotation(-0), 0);
  assert.equal(normalizeRotation(359.5), -0.5);
  assert.equal(canonicalRotation(179.999), -180);
  assert.throws(() => normalizeRotation(NaN), TypeError);
  assert.throws(() => normalizeRotation('15'), TypeError);
});

test('canonicalize uppercases colours, rounds numbers and produces a schema-valid document', () => {
  const doc = canonicalize({
    ...defaultCustomization(VEHICLE), bodyColor: '#c61e32', secondaryColor: 'fff',
    decals: [{ ref: { kind: 'stock', stockId: 'star-01' }, side: 'right', x: 0.123456, y: 1.2, scale: 0.000001, rotation: 190.126, flipX: 0, opacity: 0.55555 }],
  });
  assert.equal(doc.bodyColor, '#C61E32');
  assert.equal(doc.secondaryColor, '#FFFFFF');
  assert.deepEqual(doc.decals[0], { ref: { kind: 'stock', stockId: 'star-01' }, side: 'right', x: 0.1235, y: 1, scale: 0.0001, rotation: -169.87, flipX: false, opacity: 0.5556 });
  assert.equal(validateCustomization(doc).ok, true, JSON.stringify(validateCustomization(doc).errors));
  assert.equal(normalizeHex('red'), 'red'); // 알아볼 수 없는 값은 schema 가 거절하도록 그대로
});

test('default preset is #FF8FA3 / #FFFFFF / matte / no decals / manual', () => {
  const d = defaultCustomization(VEHICLE);
  assert.deepEqual(d, { version: 1, vehicleAssetId: VEHICLE, templateCode: 'seoul-car', templateVersion: 1, bodyColor: '#FF8FA3', secondaryColor: '#FFFFFF', finish: 'matte', decals: [], source: 'manual' });
  assert.equal(validateCustomization(d).ok, true);
});

test('source: image becomes mixed on the first meaningful edit and never goes back', () => {
  const a = { ...defaultCustomization(VEHICLE), source: 'image' };
  assert.equal(meaningfulChange(a, { ...a }), false);
  assert.equal(meaningfulChange(a, { ...a, finish: 'glossy' }), true);
  assert.equal(nextSource('image', false), 'image');
  assert.equal(nextSource('image', true), 'mixed');
  assert.equal(nextSource('mixed', true), 'mixed');
  assert.equal(nextSource('mixed', false), 'mixed');
  assert.equal(nextSource('manual', true), 'manual');
});
