import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { equipMyVehicle, DEFAULT_BODY_COLOR } from '../src/game/myVehicle.js';
import { DEFAULT_TEMPLATE } from '../src/game/car.js';
import { toonMat } from '../src/game/toon.js';
import { CHASSIS, chassisTemplate } from '../src/game/vehicleChassis.js';
import { loadProceduralBody } from '../src/vehicle/proceduralVehicle.js';
import { defaultCustomization } from '../src/vehicle/customization.js';
import { ModelCache, RemoteCar } from '../src/game/remoteCars.js';
import { template, VEHICLE } from './vehicleTestUtil.js';

// 시스템 차(기본 차 · PROCEDURAL 기준 차)는 차종 외형과 성능이 함께 · GLB 실패는 같은 차종 절차형 차 · 원격 차도 같은 차종

function fakeCar() {
  const car = { body: new THREE.Group(), wheels: [] };
  car.setTemplate = (tpl) => { car.tpl = tpl; car.wheels = tpl.attachment.wheels.map(() => Object.assign(new THREE.Group(), { visible: false })); };
  car.setBody = (obj) => { car.body = obj; };
  car.setTemplate(DEFAULT_TEMPLATE);
  return car;
}
const api = (detail) => ({ findWorld: async () => ({ id: 'w1' }), activeVehicle: async () => detail });
const model = (bodyClass, grade, physics = {}) => ({ modelCode: `${bodyClass.toLowerCase()}-${grade.toLowerCase()}`, bodyClass, grade: { code: grade }, physics });
const tag = (obj, t) => { const out = []; obj.traverse((o) => o.isMesh && o.userData.meshTag === t && out.push(o)); return out; };
const tick = () => new Promise((r) => setTimeout(r, 0));

function proceduralDetail(m, data = defaultCustomization(VEHICLE)) {
  return {
    vehicleAssetId: VEHICLE, appearanceKind: 'PROCEDURAL', glbUrl: null,
    vehicleTemplate: { code: 'seoul-car', version: 1, physics: { ...DEFAULT_TEMPLATE.physics, ...(m?.physics ?? {}) }, model: m },
    activeCustomization: { customizationId: 'b1e0c9d8-0000-4000-8000-0000000000c1', vehicleAssetId: VEHICLE, templateCode: 'seoul-car', templateVersion: 1, data, version: 1, active: true, decalFiles: [] },
  };
}
const real = (detail) => loadProceduralBody(detail, { templateLoader: template });

test('a system (PROCEDURAL) vehicle with an SUV model gets the SUV body, wheels, seat, size and its physics together', async () => {
  const car = fakeCar();
  const data = { ...defaultCustomization(VEHICLE), bodyColor: '#2E6BD8', secondaryColor: '#F5F5F5' };
  const r = await equipMyVehicle(car, { api: api(proceduralDetail(model('SUV', 'RARE', { maxSpeed: 10.9, offroad: 0.8 }), data)), procedural: real });
  assert.equal(r.applied, true);
  assert.deepEqual(r.chassis, { bodyClass: 'SUV', grade: 'RARE' });
  assert.equal(car.tpl.bodyClass, 'SUV');
  assert.equal(car.tpl.size.length, CHASSIS.SUV.size.length);
  assert.equal(car.tpl.attachment.wheelRadius, CHASSIS.SUV.wheelRadius);
  assert.deepEqual(car.tpl.attachment.seat, CHASSIS.SUV.seat);
  assert.equal(car.tpl.physics.maxSpeed, 10.9, 'server physics kept');
  assert.equal(car.tpl.physics.offroad, 0.8);
  assert.equal(car.body.userData.chassis.bodyClass, 'SUV');
  // 꾸미기 색은 차종 차체에도 (보호 영역은 그대로)
  assert.equal(tag(car.body, 'body')[0].material.color.getHexString(), '2e6bd8');
  assert.equal(tag(car.body, 'secondary')[0].material.color.getHexString(), 'f5f5f5');
  assert.ok(tag(car.body, 'protected-glass').every((m) => m.material.color.getHexString() !== '2e6bd8'));
  assert.ok(car.wheels.every((w) => w.visible));
});

test('without a model the system vehicle stays the OPEN starter kart: colour only, no decal surfaces', async () => {
  const car = fakeCar();
  const r = await equipMyVehicle(car, { api: api(proceduralDetail(undefined)), procedural: real });
  assert.equal(r.applied, true);
  assert.equal(car.tpl.bodyClass, 'OPEN');
  assert.deepEqual(car.tpl.attachment.wheels, chassisTemplate('OPEN').attachment.wheels);
  assert.equal(car.body.userData.chassis?.kart, true);
  let decals = 0; car.body.traverse((o) => { if (/^decal-surface-/.test(o.userData.meshTag ?? '')) decals++; });
  assert.equal(decals, 0, 'stickers need the shop supercar');
});

test('the procedural cache keeps one body per look AND chassis: switching class never reuses the old shape', async () => {
  const a = await real(proceduralDetail(model('KEI', 'COMMON')));
  const b = await real(proceduralDetail(model('SPORTS', 'COMMON')));
  const c = await real(proceduralDetail(model('KEI', 'COMMON')));
  assert.notEqual(a, b);
  assert.equal(a, c);
  assert.equal(a.userData.chassis.bodyClass, 'KEI');
  assert.equal(b.userData.chassis.bodyClass, 'SPORTS');
});

test('a broken customization falls back to the same class body, not to OPEN', async () => {
  const car = fakeCar();
  const r = await equipMyVehicle(car, { api: api(proceduralDetail(model('SEDAN', 'PREMIUM'))), procedural: async () => { throw Object.assign(new Error('x'), { code: 'INVALID_CUSTOMIZATION' }); } });
  assert.equal(r.applied, false);
  assert.equal(r.reason, 'INVALID_CUSTOMIZATION');
  assert.equal(car.body.userData.chassis.bodyClass, 'SEDAN');
  assert.equal(car.tpl.bodyClass, 'SEDAN');
});

test('GLB failure (load error or no URL) falls back to that class procedural car and keeps the physics', async () => {
  for (const glbUrl of ['https://s/broken.glb', null]) {
    const car = fakeCar();
    const detail = { vehicleAssetId: `g-${glbUrl}`, appearanceKind: 'GLB', glbUrl, vehicleTemplate: { code: 'seoul-car', physics: { ...DEFAULT_TEMPLATE.physics, maxSpeed: 12.9 }, model: model('SPORTS', 'ELITE') } };
    const r = await equipMyVehicle(car, { api: api(detail), load: async () => { throw new Error('404'); } });
    assert.equal(r.applied, false);
    assert.equal(r.fallback, true);
    assert.equal(car.body.userData.chassis.bodyClass, 'SPORTS');
    assert.equal(car.tpl.bodyClass, 'SPORTS');
    assert.equal(car.tpl.physics.maxSpeed, 12.9);
    assert.ok(car.wheels.every((w) => w.visible));
    assert.equal(tag(car.body, 'body')[0].material, toonMat(DEFAULT_BODY_COLOR), 'default body colour');
  }
});

test('an AI GLB keeps its own body (only wheel hub follows the grade)', async () => {
  const car = fakeCar();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 4.3));
  const detail = { vehicleAssetId: 'glb-keep', appearanceKind: 'GLB', glbUrl: 'https://s/ok.glb', vehicleTemplate: { code: 'seoul-car', model: model('KEI', 'RARE') } };
  const r = await equipMyVehicle(car, { api: api(detail), load: async () => mesh });
  assert.equal(r.applied, true);
  assert.equal(car.body.userData.chassis, undefined, 'not replaced by a chassis');
  assert.equal(car.tpl.attachment.hub.shape, 'spoke');
  assert.deepEqual(car.tpl.attachment.wheels, DEFAULT_TEMPLATE.attachment.wheels, 'GLB wheel layout kept');
});

test('remote cars draw the class chassis from the island card and redraw only when class/grade changes', async () => {
  const calls = [];
  const cache = new ModelCache((url) => { calls.push(url); return Promise.resolve(new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 4.3))); });
  const scene = new THREE.Scene();
  const a = new RemoteCar(scene, cache), b = new RemoteCar(scene, cache);
  a.setVehicle({ id: 'p1', glb: null, tpl: { code: 'seoul-car', bodyClass: 'SPORTS', grade: 'RARE' } });
  b.setVehicle({ id: 'p2', glb: null, tpl: { code: 'seoul-car', bodyClass: 'SPORTS', grade: 'RARE' } });
  assert.equal(a.body.userData.chassis.bodyClass, 'SPORTS');
  assert.equal(a.wheels[0].position.z, CHASSIS.SPORTS.wheelZ[0]);
  const same = a.body;
  a.setVehicle({ id: 'p1', glb: null, tpl: { code: 'seoul-car', bodyClass: 'SPORTS', grade: 'RARE' }, app: { v: 1, r: 1, p: null } });
  assert.equal(a.body, same, 'same class → nothing rebuilt');
  a.setVehicle({ id: 'p1', glb: null, tpl: { code: 'seoul-car', bodyClass: 'SUV', grade: 'RARE' } });
  assert.equal(a.body.userData.chassis.bodyClass, 'SUV');
  // 한 차를 버려도 같은 차종을 쓰는 다른 차의 geometry 는 그대로 (공유 캐시는 dispose 안 함)
  const geos = []; b.body.traverse((o) => o.isMesh && geos.push(o.geometry));
  const disposed = new Set(); for (const g of geos) g.addEventListener('dispose', () => disposed.add(g));
  a.dispose();
  assert.equal(disposed.size, 0);
  // GLB 차: 차종이 바뀌어도 같은 GLB 는 다시 받지 않는다 · 바퀴는 서버 템플릿 자리
  const c = new RemoteCar(scene, cache);
  c.setVehicle({ id: 'g1', glb: 'g1?sig=a', tpl: { code: 'seoul-car', bodyClass: 'OPEN', grade: 'COMMON' } });
  await tick(); await tick();
  c.setVehicle({ id: 'g1', glb: 'g1?sig=b', tpl: { code: 'seoul-car', bodyClass: 'KEI', grade: 'ELITE' } });
  await tick(); await tick();
  assert.equal(calls.length, 1);
  assert.equal(c.modelId, 'g1');
  assert.equal(c.wheels[0].position.z, DEFAULT_TEMPLATE.attachment.wheels[0][1]);
});
