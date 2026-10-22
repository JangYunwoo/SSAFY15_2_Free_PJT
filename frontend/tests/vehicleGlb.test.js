import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { equipMyVehicle, fitBody, showTemplateWheels, templateWheels, toonify, wheelPolicy } from '../src/game/myVehicle.js';
import { ModelCache, RemoteCar } from '../src/game/remoteCars.js';
import { DEFAULT_TEMPLATE } from '../src/game/car.js';
import { soft } from '../src/game/toon.js';

// 픽스처는 Worker 의 GLB 내보내기(export_color_glb)로 만든 작은 상자 차 (tests/fixtures/README.md)
const fixture = (name) => {
  const b = readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const parse = async (name) => (await new GLTFLoader().parseAsync(fixture(name), '')).scene;
const firstMesh = (obj) => { let m = null; obj.traverse((o) => { if (!m && o.isMesh) m = o; }); return m; };
const hexAt = (attr, i) => new THREE.Color().setRGB(attr.getX(i), attr.getY(i), attr.getZ(i), THREE.LinearSRGBColorSpace).getHexString();

// 섬의 Car 와 같은 모양만 흉내: 템플릿 바퀴 · setTemplate · setBody
function fakeCar() {
  const car = { root: new THREE.Group(), body: new THREE.Group(), wheels: [] };
  car.setTemplate = (tpl) => { car.tpl = tpl; car.wheels = tpl.attachment.wheels.map(() => Object.assign(new THREE.Group(), { visible: true })); };
  car.setBody = (obj) => { car.body = obj; };
  car.setTemplate(DEFAULT_TEMPLATE);
  return car;
}
const api = (detail) => ({ findWorld: async () => ({ id: 'w1' }), activeVehicle: async () => detail });

test('Worker GLB keeps its COLOR_0 design through GLTFLoader and toonify', async () => {
  const scene = await parse('vehicle-v2-colored.glb');
  const mesh = firstMesh(scene);
  const color = mesh.geometry.attributes.color;
  assert.ok(color, 'COLOR_0 → geometry.attributes.color');
  const before = new Set(Array.from({ length: color.count }, (_, i) => hexAt(color, i)));
  assert.deepEqual([...before].sort(), ['5aa9e6', '2b2b33'].sort(), 'linear COLOR_0 reads back as the drawn crayons');

  toonify(scene);
  assert.equal(mesh.material.type, 'MeshToonMaterial');
  assert.equal(mesh.material.vertexColors, true);
  assert.equal(mesh.material.color.getHexString(), 'ffffff', 'material colour must not tint the design');
  const after = new Set(Array.from({ length: color.count }, (_, i) => hexAt(color, i)));
  assert.deepEqual([...after].sort(), [soft('#5aa9e6').getHexString(), soft('#2b2b33').getHexString()].sort());
});

test('wheel policy: the GLB declares its wheels; old GLBs keep their drawn wheels', async () => {
  assert.equal(wheelPolicy(await parse('vehicle-v2-colored.glb')), 'embedded');
  assert.equal(wheelPolicy(await parse('vehicle-v2-body-only.glb')), 'template');
  assert.equal(wheelPolicy(await parse('vehicle-legacy.glb')), 'embedded', 'saved before the contract → as before');
  assert.equal(wheelPolicy(fitBody(toonify(await parse('vehicle-v2-body-only.glb')))), 'template', 'read through fitBody wrapper');
  assert.equal(wheelPolicy(null), 'embedded');

  const wheels = [new THREE.Group(), new THREE.Group()];
  showTemplateWheels(wheels, 'embedded'); assert.ok(wheels.every((w) => !w.visible));
  showTemplateWheels(wheels, 'template'); assert.ok(wheels.every((w) => w.visible));
  assert.equal(templateWheels().children.length, DEFAULT_TEMPLATE.attachment.wheels.length);
});

test('my car shows exactly one set of wheels for every kind of GLB', async () => {
  for (const [name, visible] of [['vehicle-v2-colored.glb', false], ['vehicle-v2-body-only.glb', true], ['vehicle-legacy.glb', false]]) {
    const car = fakeCar();
    const r = await equipMyVehicle(car, { api: api({ glbUrl: name, vehicleTemplate: null }), load: () => parse(name) });
    assert.equal(r.applied, true, name);
    assert.ok(car.wheels.length === 4 && car.wheels.every((w) => w.visible === visible), name);
  }
});

test('a GLB that fails to load falls back to the default (OPEN) procedural car, wheels included', async () => {
  const car = fakeCar();
  const body = car.body;
  const r = await equipMyVehicle(car, { api: api({ glbUrl: 'x.glb' }), load: () => Promise.reject(new Error('404')) });
  assert.equal(r.applied, false);
  assert.equal(r.reason, '404');
  assert.notEqual(car.body, body, 'no stale body from before');
  assert.equal(car.body.userData.chassis.bodyClass, 'OPEN');
  assert.ok(car.wheels.every((w) => w.visible));
  const none = await equipMyVehicle(fakeCar(), { api: api({ glbUrl: null }) });
  assert.deepEqual([none.applied, none.reason], [false, 'no-glb']);
});

test('remote players use the same wheel policy as my car', async () => {
  const loads = { a: () => parse('vehicle-v2-colored.glb'), b: () => parse('vehicle-v2-body-only.glb') };
  const cache = new ModelCache((url) => loads[url]());
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const withWheels = new RemoteCar(new THREE.Scene(), cache);
  withWheels.setVehicle({ id: 'car-a', glb: 'a' });
  const bodyOnly = new RemoteCar(new THREE.Scene(), cache);
  bodyOnly.setVehicle({ id: 'car-b', glb: 'b' });
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(withWheels.modelId, 'car-a');
  assert.ok(withWheels.wheels.every((w) => !w.visible));
  assert.equal(bodyOnly.modelId, 'car-b');
  assert.ok(bodyOnly.wheels.every((w) => w.visible));
});
