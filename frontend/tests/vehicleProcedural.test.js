import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { equipMyVehicle } from '../src/game/myVehicle.js';
import { DEFAULT_TEMPLATE } from '../src/game/car.js';
import { loadProceduralBody, composeLook } from '../src/vehicle/proceduralVehicle.js';
import { defaultCustomization } from '../src/vehicle/customization.js';
import { encodePng, sha256Hex } from '../src/vehicle/png.js';
import { template, VEHICLE } from './vehicleTestUtil.js';

function fakeCar() {
  const car = { body: new THREE.Group(), wheels: [] };
  car.setTemplate = (tpl) => { car.tpl = tpl; car.wheels = tpl.attachment.wheels.map(() => Object.assign(new THREE.Group(), { visible: false })); };
  car.setBody = (obj) => { car.body = obj; };
  car.setTemplate(DEFAULT_TEMPLATE);
  return car;
}
const api = (detail) => ({ findWorld: async () => ({ id: 'w1' }), activeVehicle: async () => detail });
const surfaces = (obj) => { const out = []; obj.traverse((o) => o.userData.meshTag?.startsWith('decal-surface-') && out.push(o.userData.meshTag)); return out; };
const bodyColor = (obj) => { let c = null; obj.traverse((o) => { if (!c && o.userData.meshTag === 'body') c = o.material.color; }); return c; };
const UPLOAD = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

// model 없음 = 기본 카트(OPEN · 색만). 스티커를 보려면 상점 슈퍼카(SUPERCAR)
const SUPERCAR = { bodyClass: 'SPORTS', grade: { code: 'ELITE' } };
async function detailWith(data, { version = 3, decalFiles = [], id = 'b1e0c9d8-0000-4000-8000-000000000001', model } = {}) {
  return {
    vehicleAssetId: VEHICLE, appearanceKind: 'PROCEDURAL', glbUrl: null, vehicleTemplate: { code: 'seoul-car', version: 1, ...(model ? { model } : {}) },
    activeCustomization: data && { customizationId: id, vehicleAssetId: VEHICLE, templateCode: 'seoul-car', templateVersion: 1, data, version, active: true, decalFiles },
  };
}
const real = (bytes = new Map()) => (detail) => loadProceduralBody(detail, { templateLoader: template, loadBytes: async (url) => bytes.get(url) });

test('GLB cars keep the old path: the customization adapter is never touched', async () => {
  const car = fakeCar(); let glb = 0, proc = 0;
  const detail = { vehicleAssetId: 'g1', appearanceKind: 'GLB', glbUrl: 'https://s/g1.glb', activeCustomization: null };
  const r = await equipMyVehicle(car, { api: api(detail), load: async () => { glb++; return new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 4.3)); }, procedural: async () => { proc++; } });
  assert.equal(r.applied, true); assert.equal(glb, 1); assert.equal(proc, 0);
  // appearanceKind 이 없는 예전 응답도 GLB 길 그대로
  const old = await equipMyVehicle(fakeCar(), { api: api({ vehicleAssetId: 'g2', glbUrl: null }), procedural: async () => { proc++; } });
  assert.equal(old.reason, 'no-glb'); assert.equal(proc, 0);
});

test('a PROCEDURAL car wears its active customization with template wheels', async () => {
  const data = { ...defaultCustomization(VEHICLE), bodyColor: '#2E6BD8', decals: [{ ref: { kind: 'stock', stockId: 'star-01' }, side: 'left', x: 0.5, y: 0.6, scale: 0.2, rotation: 0, flipX: false, opacity: 1 }] };
  const car = fakeCar();
  const r = await equipMyVehicle(car, { api: api(await detailWith(data, { model: SUPERCAR })), procedural: real() });
  assert.equal(r.applied, true); assert.equal(r.procedural, true);
  assert.deepEqual(surfaces(car.body), ['decal-surface-left', 'decal-surface-right']);
  assert.ok(bodyColor(car.body).equals(new THREE.Color('#2E6BD8')));
  assert.ok(car.wheels.every((w) => w.visible));
});

test('PROCEDURAL without an active customization shows the server default preset look', async () => {
  const car = fakeCar();
  const r = await equipMyVehicle(car, { api: api(await detailWith(null)), procedural: real() });
  assert.equal(r.applied, true);
  assert.ok(bodyColor(car.body).equals(new THREE.Color('#FF8FA3')));
});

test('upload decals are fetched from decalFiles and checked by raw RGBA hash; a mismatch falls back to the default car', async () => {
  const img = { width: 8, height: 8, data: new Uint8ClampedArray(256).fill(255) };
  const png = await encodePng(img), hash = await sha256Hex(img.data);
  const data = { ...defaultCustomization(VEHICLE), decals: [{ ref: { kind: 'upload', fileId: UPLOAD }, side: 'right', x: 0.5, y: 0.6, scale: 0.1, rotation: 0, flipX: false, opacity: 1 }] };
  const bytes = new Map([['https://s/d.png', png]]);
  const ok = await equipMyVehicle(fakeCar(), { api: api(await detailWith(data, { id: 'b1e0c9d8-0000-4000-8000-000000000002', decalFiles: [{ fileId: UPLOAD, url: 'https://s/d.png', rawRgbaSha256: hash, width: 8, height: 8 }], model: SUPERCAR })), procedural: real(bytes) });
  assert.equal(ok.applied, true);

  const car = fakeCar();
  const bad = await equipMyVehicle(car, { api: api(await detailWith(data, { id: 'b1e0c9d8-0000-4000-8000-000000000003', decalFiles: [{ fileId: UPLOAD, url: 'https://s/d.png', rawRgbaSha256: '0'.repeat(64), width: 8, height: 8 }], model: SUPERCAR })), procedural: real(bytes) });
  assert.equal(bad.applied, false); assert.equal(bad.reason, 'ASSET_INTEGRITY');
  assert.equal(surfaces(car.body).length, 0); // 기본 차체로
  assert.ok(car.wheels.every((w) => w.visible));
});

test('broken customization JSON or an unknown template version is read with safe defaults (11단계) and never crashes the game', async () => {
  const car = fakeCar();
  const r = await equipMyVehicle(car, { api: api(await detailWith({ ...defaultCustomization(VEHICLE), bodyColor: 'red', secondaryColor: '#123456' }, { id: 'b1e0c9d8-0000-4000-8000-000000000004' })), procedural: real() });
  assert.equal(r.applied, true);
  assert.equal(car.body.userData.lookFallback, 'invalid');
  assert.equal(car.body.userData.customization.bodyColor, defaultCustomization(VEHICLE).bodyColor); // 알아볼 수 없는 색은 기본값
  assert.equal(car.body.userData.customization.secondaryColor, '#123456'); // 알아볼 수 있는 색은 살림
  const v2car = fakeCar();
  const v2 = await equipMyVehicle(v2car, { api: api(await detailWith({ ...defaultCustomization(VEHICLE), templateVersion: 2, bodyColor: '#00AA44' }, { id: 'b1e0c9d8-0000-4000-8000-000000000005' })), procedural: real() });
  assert.equal(v2.applied, true);
  assert.equal(v2car.body.userData.lookFallback, 'template');
  assert.equal(v2car.body.userData.customization.bodyColor, '#00AA44');
  const thrown = await equipMyVehicle(fakeCar(), { api: api(await detailWith(null)), procedural: async () => { throw new Error('webgl lost'); } });
  assert.equal(thrown.applied, false); assert.equal(thrown.reason, 'webgl lost');
});

test('the customized body is built once per customizationId + version', async () => {
  const data = defaultCustomization(VEHICLE);
  const a = await real()(await detailWith(data, { id: 'b1e0c9d8-0000-4000-8000-000000000006', version: 1 }));
  const b = await real()(await detailWith(data, { id: 'b1e0c9d8-0000-4000-8000-000000000006', version: 1 }));
  const c = await real()(await detailWith(data, { id: 'b1e0c9d8-0000-4000-8000-000000000006', version: 2 }));
  assert.equal(a, b); assert.notEqual(a, c);
  // 같은 JSON 은 같은 합성 결과
  const one = await composeLook(await detailWith(data), { templateLoader: template });
  const two = await composeLook(await detailWith(structuredClone(data)), { templateLoader: template });
  assert.equal(await sha256Hex(one.sides.left), await sha256Hex(two.sides.left));
});
