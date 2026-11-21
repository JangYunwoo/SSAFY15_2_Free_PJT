import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { buildCarBody, CAR_BODIES, carSlots } from '../src/vehicle/drawing3d/carBody.js';
import { chassisFor, MAX_TOP, mountBody } from '../src/vehicle/drawing3d/chassis.js';
import { checkMeshDoc, fromMeshDoc, toMeshDoc } from '../src/vehicle/drawing3d/meshDoc.js';
import { DONGLE, DONGLE_DIMS, DONGLE_RED, dongleTint, drawnBodyOptions, DRAWN_CAR_BODY, makeDongleBody } from '../src/vehicle/drawing3d/dongleCar.js';

// 흰 바탕에 빨간 테두리 세단 + 검은 바퀴 두 개 (차고에서 그린 그림과 같은 모양)
function sedanDrawing(stroke = [229, 115, 115]) {
  const w = 600, h = 300, data = new Uint8ClampedArray(w * h * 4).fill(255);
  const put = (x, y, c) => data.set([...c, 255], (y * w + x) * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const body = x > 60 && x < 540 && y > 140 && y < 230, cabin = x > 220 && x < 470 && y > 70 && y <= 140;
    const inner = (x > 75 && x < 525 && y > 155 && y < 215) || (x > 235 && x < 455 && y > 85 && y <= 155);
    if ((body || cabin) && !inner) put(x, y, stroke);
    for (const cx of [160, 440]) if ((x - cx) ** 2 + (y - 230) ** 2 < 35 ** 2) put(x, y, [40, 40, 48]);
  }
  return { width: w, height: h, data };
}

const garageCar = (image) => generateVehicle(image, { view: 'side', ...drawnBodyOptions({ target: 'car' }), symmetric: true });

test('car drawings in the garage always become the dongle sedan; rides and boats keep their own shape', () => {
  assert.equal(DRAWN_CAR_BODY, DONGLE);
  assert.ok(CAR_BODIES.includes(DONGLE));
  assert.deepEqual(drawnBodyOptions({ target: 'car' }), { category: 'car', chassisClass: DONGLE });
  assert.deepEqual(drawnBodyOptions({ target: 'ride' }), { category: 'character', chassisClass: 'OPEN' });
  assert.deepEqual(drawnBodyOptions({}), { category: 'character', chassisClass: 'OPEN' });
  assert.deepEqual(drawnBodyOptions({ target: 'car' }, null), { category: 'character', chassisClass: 'OPEN' });   // 스위치 끔 = 예전 그대로
});

test('the dongle sedan takes the drawing colour, softened, and keeps white bumpers', async () => {
  const model = await garageCar(sedanDrawing());
  assert.equal(model.kind, 'chassis');
  assert.equal(model.chassisClass, DONGLE);
  assert.equal(model.slots.secondary, null);
  const body = new THREE.Color(model.look.regions[String(model.slots.body)]), hsl = {};
  body.getHSL(hsl, THREE.SRGBColorSpace);
  assert.ok(hsl.h < 0.05 || hsl.h > 0.95, `red stays red: ${body.getHexString()}`);
  assert.ok(hsl.l >= 0.6 && hsl.s <= 0.8, `pastel: ${JSON.stringify(hsl)}`);
  assert.equal(model.mats.body.color.getHexString(), body.getHexString());
  assert.equal(model.mats.sec.color.getHexString(), 'ffffff');
});

test('a drawing with no usable colour still gives the strawberry dongle sedan', async () => {
  const model = await garageCar(sedanDrawing([30, 30, 36]));
  assert.equal(model.chassisClass, DONGLE);
  assert.equal(model.look.regions[String(model.slots.body)], DONGLE_RED);
  const empty = await garageCar({ width: 4, height: 4, data: new Uint8ClampedArray(64).fill(255) });   // 윤곽 없음 → 폴백도 동글 세단
  assert.equal(empty.kind, 'chassis');
  assert.equal(empty.chassisClass, DONGLE);
});

test('dongle tint lifts dark colours, leaves greys alone', () => {
  const lift = new THREE.Color(dongleTint('#8b0000')), hsl = {};
  lift.getHSL(hsl, THREE.SRGBColorSpace);
  assert.ok(hsl.l >= 0.6);
  assert.equal(dongleTint('#808080'), '#808080');
});

test('the dongle sedan rides on its own wheels and fits under bridges', async () => {
  const model = await garageCar(sedanDrawing());
  const tpl = chassisFor(model);
  const { wheelX, wheelZ: [zf, zb], wheelRadius, size, seat } = DONGLE_DIMS;
  assert.deepEqual(tpl.attachment.wheels, [[-wheelX, zf], [wheelX, zf], [-wheelX, zb], [wheelX, zb]]);
  assert.equal(tpl.attachment.wheelRadius, wheelRadius);
  assert.deepEqual(tpl.attachment.seat, seat);
  assert.deepEqual(tpl.size, size);
  const box = new THREE.Box3().setFromObject(mountBody(model, tpl));
  assert.ok(Math.abs(box.min.y - 0.25) < 0.02, `body sits above the wheels: ${box.min.y}`);
  assert.ok(box.max.y <= MAX_TOP, `under the bridge limit: ${box.max.y}`);
  assert.ok(box.max.z - box.min.z <= size.length + 0.1 && box.max.x - box.min.x <= size.width + 0.1);
  assert.ok(Math.abs(box.max.z + box.min.z) < 0.05, 'centred front to back');
});

test('only body and bumpers take paint; glass, lights and the smile stay', () => {
  const tags = new Set();
  const { body, mats } = buildCarBody(DONGLE, { regions: [{ id: 0, color: '#e57373', soft: '#e57373' }] }, { body: 0, secondary: null });
  body.traverse((o) => {
    if (!o.isMesh) return;
    tags.add(o.userData.meshTag);
    if (o.userData.meshTag === 'body') assert.equal(o.material, mats.body);
    else if (o.userData.meshTag === 'secondary') assert.equal(o.material, mats.sec);
    else assert.ok(o.material !== mats.body && o.material !== mats.sec);
  });
  assert.deepEqual([...tags].sort(), ['body', 'protected-glass', 'protected-light', 'protected-wheel', 'secondary']);
  // 지오메트리는 모든 동글 세단이 같이 쓴다 (버리지 않음)
  makeDongleBody().traverse((o) => { if (o.isMesh) assert.equal(o.geometry.userData.shared, true); });
});

test('saved dongle sedans round-trip and rebuild as the same car for other residents', async () => {
  const model = await garageCar(sedanDrawing());
  const doc = toMeshDoc(model);
  assert.equal(doc.kind, 'chassis');
  assert.equal(doc.chassisClass, DONGLE);
  assert.deepEqual(checkMeshDoc(doc), []);
  assert.deepEqual(fromMeshDoc(doc, { symmetric: true }).chassisClass, DONGLE);
  assert.deepEqual(checkMeshDoc({ ...doc, chassisClass: 'TANK' }).includes('chassisClass'), true);
});

test('other car bodies keep their two drawing colours', () => {
  const paint = { regions: [{ id: 0, color: '#e57373' }, { id: 1, color: '#6fa8dc' }] };
  assert.deepEqual(carSlots(paint), { body: 0, secondary: 1 });
  assert.deepEqual(carSlots(paint, DONGLE), { body: 0, secondary: null });
});
