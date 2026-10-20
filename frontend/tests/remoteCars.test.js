import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ModelCache, RemoteCar, lerpCar, usableModel } from '../src/game/remoteCars.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const carMesh = () => new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 4.3));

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
