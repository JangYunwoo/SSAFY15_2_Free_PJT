import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Car } from '../src/game/car.js';
import { DrawnCache, ModelCache, RemoteCar, lerpCar, usableModel } from '../src/game/remoteCars.js';
import { passengerSeat } from '../src/game/rideAlong.js';
import { makeChassisBody } from '../src/game/vehicleChassis.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const carMesh = () => new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 4.3));
const primaryPaints = (root) => {
  const colors = [];
  root.traverse((o) => {
    if (o.isMesh && o.userData?.seoulislandPaintSlot === 'primary') colors.push(`#${o.material.color.getHexString()}`);
  });
  return [...new Set(colors)];
};

test('local and remote default cars use the same colour and passenger-sized proportions', () => {
  const scene = new THREE.Scene();
  const world = { scene, interactables: [] };
  const local = new Car(world);
  const remote = new RemoteCar(scene, new ModelCache());

  assert.equal(local.root.scale.x, 1, 'car grows from map prop scale to a passenger-sized visual scale');
  assert.equal(remote.root.scale.x, local.root.scale.x, 'driver and passenger screens render the same car size');
  assert.deepEqual(primaryPaints(remote.body), primaryPaints(local.body), 'default car colour is identical on both screens');
  assert.deepEqual(passengerSeat({ x: 0, z: 0, h: 0 }), [-0.5 * local.root.scale.x, 0], 'passenger seat follows the larger car width');
});

// 받은 횟수를 세는 가짜 로더: url 마다 결과를 정해 둠
function fakeLoader(results) {
  const calls = [];
  const load = (url) => { calls.push(url); const r = results[url]; return r instanceof Error ? Promise.reject(r) : Promise.resolve(r?.()); };
  return { load, calls };
}

test('the same vehicle GLB is fetched once even when its signed URL changes', async () => {
  const { load, calls } = fakeLoader({ 'u1?sig=a': carMesh, 'u1?sig=b': carMesh });
  const cache = new ModelCache(load);
  const [a, b] = await Promise.all([cache.get('car-1', 'u1?sig=a'), cache.get('car-1', 'u1?sig=b')]);
  assert.equal(calls.length, 1);
  assert.equal(a, b);
  assert.ok(a.isObject3D);
});

test('broken, empty or absurd models resolve to null and are not re-requested', async () => {
  const huge = () => new THREE.Mesh(new THREE.BoxGeometry(500, 1, 1));
  const { load, calls } = fakeLoader({ bad: new Error('404'), empty: () => new THREE.Group(), huge });
  const cache = new ModelCache(load);
  assert.equal(await cache.get('x', 'bad'), null);
  assert.equal(await cache.get('x', 'bad'), null);
  assert.equal(await cache.get('y', 'empty'), null);
  assert.equal(await cache.get('z', 'huge'), null);
  assert.equal(calls.length, 3);
  assert.equal(await cache.get('w', null), null, 'no GLB (unverified model) → default car without a request');
  assert.equal(usableModel(carMesh()), true);
});

test('a remote car shows the default body until its model arrives, then hides the default wheels', async () => {
  const { load } = fakeLoader({ glb: carMesh });
  const scene = new THREE.Scene();
  const car = new RemoteCar(scene, new ModelCache(load));
  const defaultBody = car.body;
  assert.equal(car.wheels.length, 4);
  car.setVehicle({ id: 'car-1', glb: 'glb', tpl: { code: 'seoul-car' } });
  assert.equal(car.modelId, null);
  await tick(); await tick();
  assert.equal(car.modelId, 'car-1');
  assert.notEqual(car.body, defaultBody);
  assert.ok(car.wheels.every((w) => !w.visible));
  car.dispose();
  assert.ok(!scene.children.includes(car.root), 'leaving removes the car from the scene (no ghost car)');
});

test('duplicate vehicle messages do nothing and a late model for an old vehicle is dropped', async () => {
  let release;
  const slow = new Promise((r) => { release = r; });
  const calls = [];
  const cache = new ModelCache((url) => { calls.push(url); return url === 'old' ? slow : Promise.resolve(carMesh()); });
  const car = new RemoteCar(new THREE.Scene(), cache);
  car.setVehicle({ id: 'old', glb: 'old' });
  const body = car.body;
  car.setVehicle({ id: 'old', glb: 'old' });
  assert.equal(car.body, body, 'same vehicle again → nothing rebuilt');
  car.setVehicle(null); // 기본 차로 돌아감
  release(carMesh());
  await tick(); await tick();
  assert.equal(car.modelId, null, 'the old model arrived too late and was ignored');
  assert.equal(calls.length, 1);
});

test('a failed model keeps the default car', async () => {
  const car = new RemoteCar(new THREE.Scene(), new ModelCache(() => Promise.reject(new Error('net'))));
  const body = car.body;
  car.setVehicle({ id: 'car-9', glb: 'nope' });
  await tick(); await tick();
  assert.equal(car.modelId, null);
  assert.ok(car.body.isObject3D && car.body !== body, 'default body rebuilt for the new vehicle key');
  assert.ok(car.wheels.every((w) => w.visible));
});

test('bad template wheels fall back to the default wheel layout', () => {
  const car = new RemoteCar(new THREE.Scene(), new ModelCache(() => Promise.reject(new Error())));
  car.setVehicle({ id: 'c', glb: null, tpl: { attachment: { wheels: [['a', 1]], wheelRadius: -1 } } });
  assert.equal(car.wheels.length, 4);
});

test('car poses interpolate with the short way round and snap on teleports', () => {
  const m = lerpCar({ x: 0, z: 0, h: 3.0, d: false }, { x: 2, z: 0, h: -3.0, d: true }, 0.5);
  assert.equal(m.x, 1);
  assert.ok(Math.abs(Math.abs(m.h) - (3.0 + (2 * Math.PI - 6.0) / 2)) < 1e-9, 'turns through π, not through 0');
  assert.equal(m.d, true);
  const far = { x: 100, z: 0, h: 0, d: false };
  assert.equal(lerpCar({ x: 0, z: 0, h: 0 }, far, 0.5), far);
  assert.equal(lerpCar({ x: 0, z: 0, h: 0 }, null, 0.5), null, 'car put away → no car');
});

// 그린 탈것: 가짜 몸통 (layout 은 윤곽이 없으면 기본 차 배치로)
const drawnModel = () => ({ mesh: carMesh(), parts: [], aspect: 2 });
function fakeDrawn(results) {
  const calls = [], disposed = [];
  const cache = new DrawnCache(
    (id) => { calls.push(id); const r = results[id]; return r instanceof Error ? Promise.reject(r) : Promise.resolve({ id }); },
    async ({ id }) => results[id](),
    (m) => disposed.push(m));
  return { cache, calls, disposed };
}

test('a resident riding a saved drawn vehicle shows that body, fetched once per id@revision', async () => {
  const { cache, calls } = fakeDrawn({ d1: drawnModel });
  const a = new RemoteCar(new THREE.Scene(), new ModelCache(), undefined, cache);
  const b = new RemoteCar(new THREE.Scene(), new ModelCache(), undefined, cache);
  const before = a.body;
  a.setDrawn({ id: 'd1', r: 0 }); b.setDrawn({ id: 'd1', r: 0 }); a.setDrawn({ id: 'd1', r: 0 });
  await tick(); await tick(); await tick();
  assert.equal(calls.length, 1);
  assert.notEqual(a.body, before);
  assert.equal(a.body.name, 'drawn-vehicle-body');
  assert.ok(a.wheels.length && a.wheels.every((w) => w.visible));
});

test('vehicle cards that arrive while a drawn vehicle is shown are kept for when it is put away', async () => {
  const { cache } = fakeDrawn({ d1: drawnModel });
  const { load } = fakeLoader({ glb: carMesh });
  const car = new RemoteCar(new THREE.Scene(), new ModelCache(load), undefined, cache);
  car.setDrawn({ id: 'd1', r: 0 });
  await tick(); await tick(); await tick();
  car.setVehicle({ id: 'car-1', glb: 'glb', tpl: { code: 'seoul-car' } });
  assert.equal(car.body.name, 'drawn-vehicle-body', 'still the drawn body');
  car.setDrawn(null);
  await tick(); await tick();
  assert.equal(car.modelId, 'car-1', 'back to the AI car card');
});

test('a drawn vehicle that cannot be fetched falls back to the normal car, and unused bodies are freed past the limit', async () => {
  const results = { gone: new Error('404') };
  for (let i = 0; i < 18; i++) results[`d${i}`] = drawnModel;
  const { cache, disposed } = fakeDrawn(results);
  const car = new RemoteCar(new THREE.Scene(), new ModelCache(), undefined, cache);
  const base = car.body;
  car.setDrawn({ id: 'gone', r: 0 });
  await tick(); await tick(); await tick();
  assert.equal(car.drawn, null);
  assert.notEqual(car.body?.name, 'drawn-vehicle-body');
  assert.ok(base);
  for (let i = 0; i < 18; i++) { car.setDrawn({ id: `d${i}`, r: 0 }); await tick(); await tick(); await tick(); }
  assert.ok(disposed.length >= 1, 'old unused drawn bodies release GPU resources');
  car.dispose();
});

test('F1 is always white · black · red regardless of the chosen paint', async () => {
  const { makeChassisBody } = await import('../src/game/vehicleChassis.js');
  const { F1_LIVERY } = await import('../src/game/realCars.js');
  const { toonMat } = await import('../src/game/toon.js');
  const hex = (c) => `#${toonMat(c).color.getHexString()}`;
  const body = makeChassisBody('SPORTS', '#ff8fa3', { secondary: '#00ff00', realModel: 'f1' });
  const paints = (tag) => {
    const out = new Set();
    body.traverse((o) => { if (o.isMesh && o.userData.meshTag === tag) out.add(`#${o.material.color.getHexString()}`); });
    return [...out];
  };
  assert.deepEqual(paints('body'), [hex(F1_LIVERY.body)]);
  assert.deepEqual(paints('secondary'), [hex(F1_LIVERY.secondary)]);
});

// 면허시험 노란 연습차: 시험 보는 사람의 차는 다른 주민 화면에도 노란색, 반납하면 원래 차로
test('a remote car shows the yellow license rental car while renting and goes back after', () => {
  const scene = new THREE.Scene();
  const remote = new RemoteCar(scene, new ModelCache());
  const before = primaryPaints(remote.body);
  remote.setRental(true);
  assert.deepEqual(primaryPaints(remote.body), ['#ffd21f']);
  remote.setVehicle(null); // 연습차를 타는 동안 온 차 알림은 기억만
  assert.deepEqual(primaryPaints(remote.body), ['#ffd21f']);
  remote.setRental(false);
  assert.deepEqual(primaryPaints(remote.body), before);
});

test('purchased procedural cars use saved paint, update it and restore it after an exam rental', () => {
  const remote = new RemoteCar(new THREE.Scene(), new ModelCache());
  remote.setVehicle({ id: 'bought', tpl: { bodyClass: 'KEI', grade: 'COMMON' }, app: { v: 1, r: 0, p: '#4B83C4' } });
  assert.deepEqual(primaryPaints(remote.body), primaryPaints(makeChassisBody('KEI', '#4B83C4')));
  remote.setAppearance('bought', { v: 1, r: 1, p: '#65A477' });
  assert.deepEqual(primaryPaints(remote.body), primaryPaints(makeChassisBody('KEI', '#65A477')));
  remote.setRental(true);
  assert.deepEqual(primaryPaints(remote.body), ['#ffd21f']);
  remote.setRental(false);
  assert.deepEqual(primaryPaints(remote.body), primaryPaints(makeChassisBody('KEI', '#65A477')));
  remote.dispose();
});
