import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CLASS_DEFAULT, REAL_CAR_MODELS, preloadRealCars, readRealCar, realChassis, registerRealCar, resetRealCars } from '../src/game/realCars.js';
import { CHASSIS, chassisOf, chassisTemplate, makeChassisBody, makeChassisModel } from '../src/game/vehicleChassis.js';
import { instantiateVehicleModel, applyVehicleAppearance } from '../src/game/vehicleAppearance.js';

const GLB = (name = 'italia') => new URL(`../public/models/vehicles/${name}.glb`, import.meta.url);
const parse = (name) => {
  const buf = fs.readFileSync(GLB(name));
  return new Promise((resolve, reject) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', (g) => resolve(g.scene), reject));
};
const meshes = (obj) => { const out = []; obj.traverse((o) => o.isMesh && out.push(o)); return out; };

test('built supercar GLB reads as a chassis body with dimensions under the global max', async () => {
  const { parts, chassis } = readRealCar(await parse());
  assert.deepEqual(new Set(parts.map((p) => p.slot)), new Set(['body', 'secondary', 'trim', 'glass', 'light-head', 'light-tail']));
  assert.ok(chassis.look.length <= 2.70 && chassis.look.width <= 1.74 && chassis.look.height <= 1.36, JSON.stringify(chassis.look));
  assert.ok(chassis.wheelRadius > 0.2 && chassis.wheelRadius < 0.35);
  assert.ok(chassis.wheelZ[0] > 0 && chassis.wheelZ[1] < 0, 'front wheels on +z');
});

test('SPORTS uses the real model body and its wheel spots once registered; procedural before', async () => {
  resetRealCars();
  try {
    const before = chassisTemplate('SPORTS');
    assert.equal(before.attachment.wheelRadius, CHASSIS.SPORTS.wheelRadius);
    assert.ok(!makeChassisBody('SPORTS', '#ff0000').userData.chassis.real);

    registerRealCar('italia', await parse());
    const c = realChassis('SPORTS'), tpl = chassisTemplate('SPORTS', undefined, 'RARE');
    assert.equal(tpl.attachment.wheelRadius, c.wheelRadius);
    assert.deepEqual(tpl.attachment.wheels, [[-c.wheelX, c.wheelZ[0]], [c.wheelX, c.wheelZ[0]], [-c.wheelX, c.wheelZ[1]], [c.wheelX, c.wheelZ[1]]]);
    assert.deepEqual(tpl.size, CHASSIS.SPORTS.size, 'collision size stays the class value');
    assert.deepEqual(tpl.attachment.seat, CHASSIS.SPORTS.seat);

    const body = makeChassisBody('SPORTS', '#ff0000', { secondary: '#00ff00' });
    assert.equal(body.userData.chassis.real, true);
    const tags = new Set(meshes(body).map((m) => m.userData.meshTag));
    assert.ok(tags.has('body') && tags.has('secondary') && tags.has('protected-glass') && tags.has('protected-light'));
    // 차체색 자리 = 칠할 수 있는 차 (꾸미기 · 색 바꾸기가 절차형 차와 같은 길로)
    const inst = instantiateVehicleModel(body);
    assert.equal(applyVehicleAppearance(inst, { schemaVersion: 1, paint: { primary: '#3366FF' } }), true);
    // 기본 카트는 그대로
    assert.ok(!makeChassisBody('OPEN', '#ff0000').userData.chassis.real);
    // 바닥 y=0 · 전체 상자가 공통 상한 안
    const b = new THREE.Box3().setFromObject(makeChassisModel('SPORTS', '#ff0000')), s = b.getSize(new THREE.Vector3());
    assert.ok(Math.abs(b.min.y) < 0.02 && s.z <= 2.70 + 1e-6 && s.x <= 1.74 + 1e-6 && s.y <= 1.36 + 1e-6, JSON.stringify(s));
  } finally { resetRealCars(); }
});

test('preload gives up after the timeout and ignores a late model', async () => {
  resetRealCars();
  try {
    let finish;
    const late = new Promise((r) => { finish = r; });
    const got = await preloadRealCars({ timeoutMs: 10, load: () => late });
    assert.deepEqual(got, []);
    finish(await parse());
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(realChassis('SPORTS'), null);
  } finally { resetRealCars(); }
});

test('every real car GLB in REAL_CAR_MODELS builds a chassis under the global max with four template wheel spots', async () => {
  for (const name of Object.keys(REAL_CAR_MODELS)) {
    const { parts, chassis } = readRealCar(await parse(name));
    assert.ok(parts.some((p) => p.slot === 'body'), `${name} body`);
    const { look } = chassis;
    assert.ok(look.length <= 2.70 && look.width <= 1.74 && look.height <= 1.36, `${name} ${JSON.stringify(look)}`);
    assert.ok(chassis.wheelZ[0] > 0 && chassis.wheelZ[1] < 0 && chassis.wheelX > 0.3, `${name} wheels`);
  }
});

test('the shop supercar + the racing reward F1 are the real models; unknown keys fall back to the supercar', async () => {
  assert.deepEqual(Object.keys(REAL_CAR_MODELS), ['italia', 'f1']);
  resetRealCars();
  try {
    registerRealCar('italia', await parse('italia'));
    assert.equal(makeChassisBody('SPORTS', '#ff0000', { realModel: 'italia' }).userData.chassis.realModel, 'italia');
    assert.equal(makeChassisBody('SPORTS', '#ff0000', { realModel: 'rosso-v12' }).userData.chassis.realModel, 'italia', 'retired supercar key');
    // 서버 모델 view(appearance.realModel) · 섬 카드(tpl.realModel) 둘 다 읽음
    assert.equal(chassisOf({ bodyClass: 'SPORTS', grade: { code: 'ELITE' }, appearance: { realModel: 'italia' } }).realModel, 'italia');
    assert.equal(chassisOf({ bodyClass: 'SPORTS', grade: 'ELITE', realModel: 'italia' }).realModel, 'italia');
  } finally { resetRealCars(); }
});

test('retired classes show the supercar body; OPEN stays the starter kart even after preload', async () => {
  assert.deepEqual(Object.keys(CLASS_DEFAULT).sort(), ['KEI', 'SEDAN', 'SPORTS', 'SUV']);
  for (const key of Object.values(CLASS_DEFAULT)) assert.ok(REAL_CAR_MODELS[key], key);
  resetRealCars();
  try {
    registerRealCar('italia', await parse('italia'));
    for (const cls of ['KEI', 'SEDAN', 'SUV', 'SPORTS']) assert.equal(makeChassisBody(cls, '#ff0000').userData.chassis.realModel, 'italia', cls);
    const kart = makeChassisBody('OPEN', '#ff0000');
    assert.ok(!kart.userData.chassis.real && kart.userData.chassis.kart);
    assert.equal(chassisTemplate('OPEN').attachment.wheelRadius, CHASSIS.OPEN.wheelRadius);
  } finally { resetRealCars(); }
});
