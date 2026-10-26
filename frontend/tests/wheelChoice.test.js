import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyWheelChoice, releaseWheelChoice, resolveWheels, wheelInfo, WHEEL_ATTRIBUTE } from '../src/game/wheelChoice.js';
import { normalizeVehicleAppearance, readAppView, wheelsOf } from '../src/game/vehicleAppearance.js';

const AXLES = [{ z: 1.4, y: 0.35, r: 0.35 }, { z: -1.4, y: 0.35, r: 0.35 }];
// GLTFLoader 가 만드는 모양: 장면 userData.seoulislandVehicle · 메시 속성 _si_wheel_0 (소문자)
function model({ extras = { contract: 'seoulisland-vehicle-v3', wheels: 'embedded', body: 'model', wheelMask: { ok: true, attribute: WHEEL_ATTRIBUTE, runs: 2, axles: AXLES, trackHalf: 0.9 } }, mask = true } = {}) {
  // 삼각형 4개: 앞 2개는 바퀴(꼭짓점 0~3), 뒤 2개는 차체(4~7)
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Array(8 * 3).fill(0).map((_, i) => i * 0.01), 3));
  if (mask) g.setAttribute('_si_wheel_0', new THREE.Float32BufferAttribute([1, 1, 1, 1, 0, 0, 0, 0], 1));
  g.setIndex([0, 1, 2, 1, 2, 3, 4, 5, 6, 5, 6, 7]);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
  const root = new THREE.Group(); root.add(mesh);
  if (extras) root.userData.seoulislandVehicle = extras;
  return { root, mesh, g };
}
const wheelsIn = (root) => { let n = 0; root.traverse((o) => { if (o.userData?.seoulislandDefaultWheel) n++; }); return n; };

test('auto: a trusted generated wheel set is kept; an unsure one falls back to the default wheels', () => {
  const sure = resolveWheels(wheelInfo(model().root));
  assert.equal(sure.mode, 'generated');
  assert.equal(sure.reason, '생성된 바퀴가 안정적이어서 그대로 사용해요.');
  assert.deepEqual(sure.options, ['auto', 'generated', 'default']);
  const unsure = resolveWheels(wheelInfo(model({ extras: { body: 'model', wheels: 'embedded', wheelMask: { ok: true, attribute: WHEEL_ATTRIBUTE, runs: 3, axles: AXLES, trackHalf: 0.9 } } }).root));
  assert.equal(unsure.mode, 'default');
  assert.equal(unsure.reason, '바퀴 형태가 불안정해 기본 바퀴를 사용해요.');
});

test('manual choices are honoured when the wheels can be swapped', () => {
  const info = wheelInfo(model().root);
  assert.equal(resolveWheels(info, 'generated').mode, 'generated');
  assert.equal(resolveWheels(info, 'default').mode, 'default');
  assert.equal(resolveWheels(info, 'nonsense').mode, 'generated', 'unknown choice = auto');
});

test('template body, legacy GLB, broken metadata and no-wheel bodies never end up with two or zero wheel sets', () => {
  const template = resolveWheels(wheelInfo(model({ extras: { body: 'template', wheels: 'embedded' }, mask: false }).root), 'default');
  assert.equal(template.mode, 'generated', 'template body already carries the default wheels');
  assert.deepEqual(template.options, ['auto']);
  assert.equal(template.reason, '바퀴 형태가 불안정해 기본 바퀴를 사용해요.');
  const legacy = resolveWheels(wheelInfo(model({ extras: null, mask: false }).root), 'default');
  assert.equal(legacy.mode, 'generated');
  assert.match(legacy.reason, /이전에 만든 자동차/);
  const legacyBodyOnly = resolveWheels(wheelInfo(model({ extras: { wheels: 'template' }, mask: false }).root));
  assert.equal(legacyBodyOnly.mode, 'template', 'old body-only GLB shows the island template wheels');
  // 바퀴 표시가 깨짐 (속성 없음 · ok 아님 · 축 하나) → 생성된 바퀴 그대로, 기본 바퀴는 막고 이유
  for (const broken of [
    model({ mask: false }),
    model({ extras: { body: 'model', wheels: 'embedded', wheelMask: { ok: false, reason: 'NO_WHEEL_RUNS', runs: 1 } } }),
    model({ extras: { body: 'model', wheels: 'embedded', wheelMask: { ok: true, attribute: WHEEL_ATTRIBUTE, runs: 2, axles: [AXLES[0]], trackHalf: 0.9 } } }),
    model({ extras: { body: 'model', wheels: 'embedded', wheelMask: { ok: true, attribute: '_OTHER', runs: 2, axles: AXLES, trackHalf: 0.9 } } }),
  ]) {
    const r = resolveWheels(wheelInfo(broken.root), 'default');
    assert.equal(r.mode, 'generated');
    assert.ok(!r.options.includes('default'));
    assert.ok(r.blocked?.default);
  }
});

test('applying "default" clips the generated wheels in this car’s own material and adds four default wheels on the axles; reversible', () => {
  const { root, mesh, g } = model();
  const shared = mesh.material;
  const r = applyWheelChoice(root, 'default');
  assert.equal(r.mode, 'default');
  assert.equal(r.templateWheels, 'embedded', 'the island template wheels stay hidden (the body carries them)');
  assert.equal(mesh.geometry, g, 'geometry untouched (shared cache)');
  assert.notEqual(mesh.material, shared, 'this car gets its own clipped material');
  assert.equal(mesh.material.userData.seoulislandWheelClip, true);
  assert.match(mesh.material.customProgramCacheKey(), /wheel-clip/);
  // the shader really cuts the wheel cylinders out
  const sh = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\nvoid main() {\n}' };
  mesh.material.onBeforeCompile(sh, null);
  assert.match(sh.fragmentShader, /discard/);
  assert.equal(sh.uniforms.uSiWheelA.value.x, 1.4);
  assert.equal(wheelsIn(root), 4);
  const zs = mesh.children.filter((c) => c.userData.seoulislandDefaultWheel).map((w) => w.position.z).sort();
  assert.deepEqual(zs, [-1.4, -1.4, 1.4, 1.4]);
  applyWheelChoice(root, 'default');
  assert.equal(wheelsIn(root), 4, 'applying twice does not double the wheels');
  applyWheelChoice(root, 'generated');
  assert.equal(mesh.material, shared, 'original material back');
  assert.equal(wheelsIn(root), 0);
});

test('the same cached model shared by two cars can show different wheels without touching the other', () => {
  const { root } = model();
  const a = root.clone(true), b = root.clone(true);
  const sharedB = b.children[0].material;
  applyWheelChoice(a, 'default');
  applyWheelChoice(b, 'generated');
  assert.equal(wheelsIn(a), 4);
  assert.equal(wheelsIn(b), 0);
  assert.equal(b.children[0].material, sharedB);
  releaseWheelChoice(a);
  assert.equal(wheelsIn(a), 0, 'releasing a body drops its default wheels and clipped material');
});

test('the wheel choice travels in the appearance: save shape, socket {w}, and unknown values read as auto', () => {
  assert.equal(wheelsOf(normalizeVehicleAppearance({ schemaVersion: 1, paint: { primary: null }, wheels: 'default' })), 'default');
  assert.deepEqual(normalizeVehicleAppearance({ schemaVersion: 1, paint: { primary: '#5aa9e6' }, wheels: 'default' }), { schemaVersion: 1, paint: { primary: '#5AA9E6' }, wheels: 'default' });
  assert.equal(wheelsOf(normalizeVehicleAppearance({ schemaVersion: 1, paint: { primary: null }, wheels: 'hover' })), 'auto');
  assert.equal(wheelsOf(readAppView({ v: 1, r: 3, p: null, w: 'generated' }).appearance), 'generated');
  assert.equal(wheelsOf(readAppView({ v: 1, r: 3, p: '#112233' }).appearance), 'auto');
});
