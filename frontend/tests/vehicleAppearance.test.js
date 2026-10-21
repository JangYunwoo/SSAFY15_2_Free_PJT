import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { equipMyVehicle, fitBody, setMyVehicleAppearance, toonify } from '../src/game/myVehicle.js';
import { ModelCache, RemoteCar } from '../src/game/remoteCars.js';
import { DEFAULT_TEMPLATE, makeBody } from '../src/game/car.js';
import { soft } from '../src/game/toon.js';
import {
  applyVehicleAppearance, currentVehicleAppearance, disposeVehicleAppearance, getVehiclePaintCapability,
  instantiateVehicleModel, normalizeVehicleAppearance, ORIGINAL, readAppView, vehiclePaintKind,
} from '../src/game/vehicleAppearance.js';
import { createPaintSession, CONFLICT_NOTE, UNSUPPORTED_REASON } from '../src/game/paintDraft.js';

const fixture = (name) => {
  const b = readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const parse = async (name) => (await new GLTFLoader().parseAsync(fixture(name), '')).scene;
const meshes = (obj) => { const out = []; obj.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };
const paintUniforms = (root) => meshes(root).map((m) => m.material.userData?.seoulislandPaint).filter(Boolean);
const tick = () => new Promise((r) => setTimeout(r, 0));
const expected = (hex) => soft(hex);
const toonShader = () => ({ uniforms: {}, vertexShader: THREE.ShaderLib.toon.vertexShader, fragmentShader: THREE.ShaderLib.toon.fragmentShader });

// ---------- GLB 계약 ----------
test('GLTFLoader exposes _SI_PAINT_0 as geometry.attributes._si_paint_0 and the model is paintable', async () => {
  const scene = await parse('vehicle-v3-paint.glb');
  const mask = meshes(scene)[0].geometry.attributes._si_paint_0;
  assert.ok(mask, '_SI_PAINT_0 survives GLTFLoader (lower-cased)');
  assert.equal(mask.itemSize, 1);
  const values = Array.from({ length: mask.count }, (_, i) => mask.getX(i));
  assert.deepEqual([...new Set(values)].sort(), [0, 1]);
  assert.equal(getVehiclePaintCapability(scene), 'vertex-weight-v1');
  assert.equal(getVehiclePaintCapability(fitBody(toonify(scene))), 'vertex-weight-v1', 'contract read through the toon/fit wrapper');
});

test('legacy, v2 and raw GLBs are unsupported and render untouched', async () => {
  for (const name of ['vehicle-legacy.glb', 'vehicle-v2-colored.glb', 'vehicle-v2-body-only.glb']) {
    const base = fitBody(toonify(await parse(name)));
    assert.equal(getVehiclePaintCapability(base), 'unsupported', name);
    const inst = instantiateVehicleModel(base);
    assert.equal(vehiclePaintKind(inst), 'unsupported');
    assert.equal(applyVehicleAppearance(inst, { schemaVersion: 1, paint: { primary: '#FF0000' } }), false);
    assert.equal(paintUniforms(inst).length, 0, 'no material is cloned for an unsupported model');
    assert.equal(meshes(inst)[0].material, meshes(base)[0].material);
  }
});

test('a malformed or undeclared paint mask fails closed (no partial recolour)', async () => {
  const cases = {
    'out of range': (g) => g.attributes._si_paint_0.setX(0, 1.5),
    NaN: (g) => g.attributes._si_paint_0.setX(1, Number.NaN),
    'wrong count': (g) => g.setAttribute('_si_paint_0', new THREE.Float32BufferAttribute([1, 0, 1], 1)),
    'wrong width': (g) => g.setAttribute('_si_paint_0', new THREE.Float32BufferAttribute(new Array(16).fill(0.5), 2)),
    missing: (g) => g.deleteAttribute('_si_paint_0'),
  };
  for (const [label, breakIt] of Object.entries(cases)) {
    const scene = await parse('vehicle-v3-paint.glb');
    breakIt(meshes(scene)[0].geometry);
    assert.equal(getVehiclePaintCapability(scene), 'unsupported', label);
  }
  const unknown = await parse('vehicle-v3-paint.glb');
  unknown.userData.seoulislandVehicle.appearance.primaryPaint.kind = 'vertex-weight-v9';
  assert.equal(getVehiclePaintCapability(unknown), 'unsupported', 'unknown kind');
  const undeclared = await parse('vehicle-v3-paint.glb');
  delete undeclared.userData.seoulislandVehicle.appearance;
  assert.equal(getVehiclePaintCapability(undeclared), 'unsupported', 'attribute without the contract');
});

test('built-in car paints only its tagged body meshes with a uniform mask', () => {
  const body = makeBody('#ff8fa3');
  assert.equal(getVehiclePaintCapability(body), 'uniform');
  const tagged = meshes(body).filter((m) => m.userData.seoulislandPaintSlot === 'primary');
  assert.equal(tagged.length, 3, 'body, bonnet, boot');
  const inst = instantiateVehicleModel(body);
  const owned = meshes(inst).filter((m) => m.material.userData?.seoulislandOwnedMaterial);
  assert.equal(owned.length, 3, 'glass, stripe, lights and seat keep the shared material');
  const sh = toonShader();
  owned[0].material.onBeforeCompile(sh);
  assert.match(sh.fragmentShader, /mix\(diffuseColor\.rgb, uSiPrimary, clamp\(1\.0, 0\.0, 1\.0\) \* uSiPaintEnabled\)/);
  assert.doesNotMatch(sh.vertexShader, /_si_paint_0/);
  assert.equal(owned[0].material.customProgramCacheKey(), 'seoulisland-toon|paint-uniform');
});

// ---------- 셰이더 · 격리 ----------
test('the shader blends source and primary colour by _si_paint_0 after COLOR_0, with a stable program key', async () => {
  const base = fitBody(toonify(await parse('vehicle-v3-paint.glb')));
  const a = instantiateVehicleModel(base), b = instantiateVehicleModel(base);
  const [ma] = meshes(a), [mb] = meshes(b);
  const sh = toonShader();
  ma.material.onBeforeCompile(sh);
  assert.match(sh.vertexShader, /attribute float _si_paint_0;/);
  assert.match(sh.vertexShader, /vSiPaint = _si_paint_0;/);
  assert.match(sh.vertexShader, /uCurve/, 'the island toon patch still runs (curved horizon)');
  const colorAt = sh.fragmentShader.indexOf('#include <color_fragment>'), mixAt = sh.fragmentShader.indexOf('mix(diffuseColor.rgb, uSiPrimary, clamp(vSiPaint');
  assert.ok(colorAt >= 0 && mixAt > colorAt, 'mixed after vertex colour, before lighting');
  assert.equal(sh.uniforms.uSiPrimary, ma.material.userData.seoulislandPaint.uSiPrimary, 'uniform object is shared → no recompilation on colour change');
  assert.equal(ma.material.customProgramCacheKey(), 'seoulisland-toon|paint-vertex-v1');
  assert.equal(mb.material.customProgramCacheKey(), ma.material.customProgramCacheKey(), 'one program per paint mode, not per car');
  assert.equal(ma.material.vertexColors, true, 'COLOR_0 is kept');
});

test('recolouring one instance never changes another instance or the cached base; geometry stays shared', async () => {
  const base = fitBody(toonify(await parse('vehicle-v3-paint.glb')));
  const baseMaterial = meshes(base)[0].material;
  const a = instantiateVehicleModel(base), b = instantiateVehicleModel(base);
  assert.equal(meshes(a)[0].geometry, meshes(base)[0].geometry);
  assert.equal(meshes(b)[0].geometry, meshes(base)[0].geometry);
  assert.notEqual(meshes(a)[0].material, meshes(b)[0].material);

  assert.equal(applyVehicleAppearance(a, { schemaVersion: 1, paint: { primary: '#ff0000' } }), true);
  const [ua] = paintUniforms(a), [ub] = paintUniforms(b);
  assert.equal(ua.uSiPaintEnabled.value, 1);
  assert.ok(ua.uSiPrimary.value.equals(expected('#FF0000')));
  assert.equal(ub.uSiPaintEnabled.value, 0, 'the other car keeps its original colour');
  assert.equal(meshes(base)[0].material, baseMaterial);
  assert.equal(baseMaterial.userData.seoulislandPaint, undefined, 'cached base material is never patched');
  assert.equal(currentVehicleAppearance(a).paint.primary, '#FF0000');

  applyVehicleAppearance(a, { schemaVersion: 1, paint: { primary: null } });
  assert.equal(ua.uSiPaintEnabled.value, 0, 'null restores the source colour');
  assert.deepEqual(currentVehicleAppearance(a), ORIGINAL);
});

test('dispose releases only the materials the instance owns', async () => {
  const base = fitBody(toonify(await parse('vehicle-v3-paint.glb')));
  const a = instantiateVehicleModel(base), b = instantiateVehicleModel(base);
  const disposed = new Set();
  const spy = (m) => { m.addEventListener('dispose', () => disposed.add(m)); };
  [meshes(base)[0].material, meshes(a)[0].material, meshes(b)[0].material].forEach(spy);
  const geometry = meshes(base)[0].geometry;
  let geometryDisposed = false;
  geometry.addEventListener('dispose', () => { geometryDisposed = true; });

  assert.equal(disposeVehicleAppearance(a), 1);
  assert.ok(disposed.has(meshes(a)[0].material));
  assert.ok(!disposed.has(meshes(b)[0].material));
  assert.ok(!disposed.has(meshes(base)[0].material));
  assert.equal(geometryDisposed, false);
  assert.equal(disposeVehicleAppearance(a), 0, 'second dispose is a no-op');
  assert.equal(disposeVehicleAppearance(makeBody('#fff')), 0, 'a non-instance owns nothing');
});

test('appearance JSON reads tolerate future keys and fall back to the original colour', () => {
  assert.deepEqual(normalizeVehicleAppearance({ schemaVersion: 1, paint: { primary: '#5aa9e6', secondary: '#000000' }, decals: [] }),
    { schemaVersion: 1, paint: { primary: '#5AA9E6' } });
  assert.deepEqual(normalizeVehicleAppearance({ schemaVersion: 2, paint: { primary: '#5aa9e6' } }), ORIGINAL);
  assert.deepEqual(normalizeVehicleAppearance({ schemaVersion: 1, paint: { primary: 'red' } }), ORIGINAL);
  assert.deepEqual(normalizeVehicleAppearance(null), ORIGINAL);
  assert.deepEqual(readAppView({ v: 1, r: 4, p: '#5AA9E6' }), { revision: 4, appearance: { schemaVersion: 1, paint: { primary: '#5AA9E6' } } });
  assert.deepEqual(readAppView({ v: 1, r: 5, p: null }), { revision: 5, appearance: ORIGINAL });
  for (const bad of [null, { v: 2, r: 1, p: null }, { v: 1, r: -1, p: null }, { v: 1, r: 1.5, p: null }, { v: 1, r: 1, p: 'red' }]) {
    assert.equal(readAppView(bad), null);
  }
});

// ---------- 내 차 (로컬 주행) ----------
function fakeCar() {
  const car = { root: new THREE.Group(), body: new THREE.Group(), wheels: [] };
  car.setTemplate = (tpl) => { car.tpl = tpl; car.wheels = tpl.attachment.wheels.map(() => new THREE.Group()); };
  car.setBody = (obj) => { car.body = obj; };
  car.setTemplate(DEFAULT_TEMPLATE);
  return car;
}

test('my driven car wears the saved colour, updates in place, and the GLB is fetched once', async () => {
  let loads = 0;
  const load = async () => { loads++; return parse('vehicle-v3-paint.glb'); };
  const detail = (primary, revision) => ({
    vehicleAssetId: 'mine-1', glbUrl: `u?sig=${revision}`, appearanceRevision: revision,
    appearance: { schemaVersion: 1, paint: { primary } }, appearanceCapability: { schemaVersion: 1, primaryPaint: 'vertex-weight-v1' },
  });
  const car = fakeCar();
  const r = await equipMyVehicle(car, { api: { findWorld: async () => ({ id: 'w' }), activeVehicle: async () => detail('#5AA9E6', 1) }, load });
  assert.equal(r.applied, true);
  assert.equal(r.paint, 'vertex-weight-v1');
  const [u] = paintUniforms(car.body);
  assert.equal(u.uSiPaintEnabled.value, 1);
  assert.ok(u.uSiPrimary.value.equals(expected('#5AA9E6')));

  // 저장 직후: 같은 인스턴스 색만 바꿈
  const body = car.body;
  assert.equal(setMyVehicleAppearance(car, { schemaVersion: 1, paint: { primary: '#FF6B6B' } }), true);
  assert.equal(car.body, body);
  assert.ok(u.uSiPrimary.value.equals(expected('#FF6B6B')));

  // 다시 끼워도(재접속) GLB 는 다시 받지 않고, 예전 인스턴스 재질은 놓아 줌
  const oldMaterial = meshes(body)[0].material;
  let released = false;
  oldMaterial.addEventListener('dispose', () => { released = true; });
  await equipMyVehicle(car, { api: { findWorld: async () => ({ id: 'w' }), activeVehicle: async () => detail(null, 2) }, load });
  assert.equal(loads, 1);
  assert.ok(released);
  assert.equal(paintUniforms(car.body)[0].uSiPaintEnabled.value, 0, 'reset (null) restored after re-equip');
});

// ---------- 다른 주민 차 (멀티플레이) ----------
test('remote car applies only newer revisions for its current vehicle, never re-requests the GLB, and null restores the source colour', async () => {
  const calls = [];
  const cache = new ModelCache((url) => { calls.push(url); return parse('vehicle-v3-paint.glb'); });
  const car = new RemoteCar(new THREE.Scene(), cache);
  car.setVehicle({ id: 'car-1', vehicleAssetId: 'car-1', glb: 'glb?sig=a', tpl: {}, app: { v: 1, r: 1, p: '#FF0000' } });
  await tick(); await tick(); await tick();
  assert.equal(car.modelId, 'car-1');
  const [u] = paintUniforms(car.body);
  assert.equal(u.uSiPaintEnabled.value, 1, 'full view (welcome/join) carries the appearance');
  assert.ok(u.uSiPrimary.value.equals(expected('#FF0000')));

  assert.equal(car.setAppearance('car-1', { v: 1, r: 1, p: '#00FF00' }), false, 'duplicate revision ignored');
  assert.equal(car.setAppearance('car-1', { v: 1, r: 0, p: '#00FF00' }), false, 'stale revision ignored');
  assert.equal(car.setAppearance('other', { v: 1, r: 9, p: '#00FF00' }), false, 'another vehicle id ignored');
  assert.equal(car.setAppearance('car-1', { v: 1, r: 7, p: 'green' }), false, 'malformed event keeps prior appearance');
  assert.ok(u.uSiPrimary.value.equals(expected('#FF0000')));

  assert.equal(car.setAppearance('car-1', { v: 1, r: 3, p: '#00FF00' }), true, 'revision gap is fine (event carries full state)');
  assert.ok(u.uSiPrimary.value.equals(expected('#00FF00')));
  assert.equal(car.setAppearance('car-1', { v: 1, r: 2, p: '#0000FF' }), false, 'late older event ignored');

  assert.equal(car.setAppearance('car-1', { v: 1, r: 4, p: null }), true, 'newer reset applies');
  assert.equal(u.uSiPaintEnabled.value, 0);

  // 같은 차의 전체 정보(새 서명 주소)도 리비전 규칙만 따름 · 모델은 그대로
  const body = car.body;
  car.setVehicle({ id: 'car-1', vehicleAssetId: 'car-1', glb: 'glb?sig=b', tpl: {}, app: { v: 1, r: 3, p: '#123456' } });
  assert.equal(car.body, body);
  assert.equal(u.uSiPaintEnabled.value, 0, 'older full view does not undo the reset');
  assert.equal(calls.length, 1, 'appearance updates never fetch the GLB again');
  car.dispose();
});

test('remote cars sharing one cached model keep their own colours', async () => {
  const cache = new ModelCache(() => parse('vehicle-v3-paint.glb'));
  const scene = new THREE.Scene();
  const a = new RemoteCar(scene, cache), b = new RemoteCar(scene, cache);
  a.setVehicle({ id: 'same', glb: 'g', tpl: {}, app: { v: 1, r: 1, p: '#FF0000' } });
  b.setVehicle({ id: 'same', glb: 'g', tpl: {}, app: { v: 1, r: 0, p: null } });
  await tick(); await tick(); await tick();
  assert.equal(paintUniforms(a.body)[0].uSiPaintEnabled.value, 1);
  assert.equal(paintUniforms(b.body)[0].uSiPaintEnabled.value, 0);
  const shared = meshes(a.body)[0].geometry;
  assert.equal(meshes(b.body)[0].geometry, shared);
  let geometryDisposed = false;
  shared.addEventListener('dispose', () => { geometryDisposed = true; });
  a.dispose();
  assert.equal(geometryDisposed, false, 'disposing one remote car keeps the shared geometry');
  assert.equal(paintUniforms(b.body)[0].uSiPaintEnabled.value, 0);
  b.dispose();
});

// ---------- 차고 편집 상태 ----------
const supportedItem = (primary = null, revision = 0) => ({
  assetId: 'v1', appearanceRevision: revision, appearance: { schemaVersion: 1, paint: { primary } },
  appearanceCapability: { schemaVersion: 1, primaryPaint: 'vertex-weight-v1' },
});

test('paint session: pick and reset only change the draft; cancel restores the server state', () => {
  const s = createPaintSession(supportedItem('#5AA9E6', 2), async () => { throw new Error('not called'); });
  s.pick('#ff0000');
  assert.equal(s.get().draft.paint.primary, '#FF0000');
  assert.equal(s.dirty, true);
  s.reset();
  assert.equal(s.get().draft.paint.primary, null);
  s.cancel();
  assert.equal(s.get().draft.paint.primary, '#5AA9E6');
  assert.equal(s.dirty, false);
});

test('paint session: save blocks duplicates and adopts the canonical server answer', async () => {
  let calls = 0, release;
  const s = createPaintSession(supportedItem(null, 0), (id, rev, appearance) => {
    calls++;
    assert.deepEqual([id, rev, appearance.paint.primary], ['v1', 0, '#FF0000']);
    return new Promise((r) => { release = () => r({ vehicleAssetId: 'v1', appearanceRevision: 1, appearance: { schemaVersion: 1, paint: { primary: '#FF0000' } } }); });
  });
  s.pick('#ff0000');
  const first = s.save();
  assert.equal(s.get().saving, true);
  assert.equal(await s.save(), null, 'second submit while saving is ignored');
  s.pick('#00ff00');
  assert.equal(s.get().draft.paint.primary, '#FF0000', 'draft locked while saving');
  release();
  assert.deepEqual(await first, { revision: 1, appearance: { schemaVersion: 1, paint: { primary: '#FF0000' } } });
  assert.equal(calls, 1);
  assert.equal(s.get().saving, false);
  assert.equal(s.get().baseline.revision, 1);

  // null(처음 색) 저장도 같은 길
  const reset = createPaintSession(supportedItem('#FF0000', 1), async (id, rev, appearance) => {
    assert.equal(appearance.paint.primary, null);
    return { appearanceRevision: 2, appearance: { schemaVersion: 1, paint: { primary: null } } };
  });
  reset.reset();
  assert.equal((await reset.save()).revision, 2);
  assert.equal(reset.get().draft.paint.primary, null);
});

test('paint session: conflict adopts the server state; other failures discard the draft', async () => {
  const conflict = Object.assign(new Error('conflict'), {
    code: 'APPEARANCE_REVISION_CONFLICT', details: { appearanceRevision: 5, appearance: { schemaVersion: 1, paint: { primary: '#123456' } } },
  });
  const s = createPaintSession(supportedItem(null, 3), async () => { throw conflict; });
  s.pick('#ff0000');
  assert.equal(await s.save(), null);
  assert.equal(s.get().baseline.revision, 5);
  assert.equal(s.get().draft.paint.primary, '#123456');
  assert.equal(s.get().error, CONFLICT_NOTE);

  const f = createPaintSession(supportedItem('#5AA9E6', 1), async () => { throw Object.assign(new Error('서버 오류'), { code: 'NETWORK' }); });
  f.pick('#ff0000');
  assert.equal(await f.save(), null);
  assert.equal(f.get().draft.paint.primary, '#5AA9E6', 'draft discarded, canonical restored');
  assert.equal(f.get().error, '서버 오류');
  assert.equal(f.get().saving, false);
});

test('paint session: unsupported vehicles are locked with a reason', async () => {
  let called = false;
  const s = createPaintSession({ assetId: 'v', appearanceRevision: 0, appearanceCapability: { primaryPaint: 'unsupported' } }, async () => { called = true; });
  assert.equal(s.get().supported, false);
  assert.equal(s.get().reason, UNSUPPORTED_REASON);
  s.pick('#ff0000');
  assert.equal(s.get().draft.paint.primary, null);
  assert.equal(await s.save(), null);
  assert.equal(called, false);

  // 서버가 지원한다고 해도 모델 마스크가 깨졌으면 막음
  const m = createPaintSession(supportedItem(), async () => { called = true; });
  m.modelPaint('unsupported');
  assert.equal(m.get().supported, false);
  const unknown = createPaintSession({ ...supportedItem(), appearanceCapability: { primaryPaint: 'vertex-weight-v2' } }, async () => {});
  assert.equal(unknown.get().supported, false, 'unknown capability fails closed');
});
