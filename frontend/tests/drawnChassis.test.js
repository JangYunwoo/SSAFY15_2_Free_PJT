import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Car, DEFAULT_TEMPLATE } from '../src/game/car.js';
import { EX, T } from '../src/game/seoulMap.js';
import { generateVehicle, fallbackModel } from '../src/vehicle/drawing3d/generate.js';
import { centroid, chassisFor, COLLIDER_LENGTH, COLLIDER_WIDTH, layout, MAX_TOP, mountBody, WHEELBASE, WHEEL_RADIUS } from '../src/vehicle/drawing3d/chassis.js';

function canvas(w, h) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const img = { width: w, height: h, data };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) data.set(c, (y * w + x) * 4); };
  return img;
}
const RED = [220, 60, 60, 255];
const inE = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const draw = async (w, h, ...shapes) => { const img = canvas(w, h); for (const s of shapes) img.fill(s, RED); return generateVehicle(img); };
const box = (o) => new THREE.Box3().setFromObject(o);

const SHAPES = {
  car: () => draw(600, 300, (x, y) => x > 60 && x < 540 && y > 140 && y < 240, (x, y) => x > 200 && x < 420 && y > 70 && y <= 140),
  ball: () => draw(400, 400, inE(200, 200, 150, 150)),
  toilet: () => draw(360, 520, (x, y) => x > 200 && x < 320 && y > 40 && y < 300, inE(180, 330, 150, 70), (x, y) => x > 120 && x < 230 && y > 330 && y < 480),
  // 앞쪽이 무거운 모양 (왼쪽에 큰 덩어리)
  frontHeavy: () => draw(600, 300, inE(170, 160, 140, 120), (x, y) => x > 170 && x < 560 && y > 230 && y < 270),
};

for (const [name, make] of Object.entries(SHAPES)) {
  test(`${name}: wheels, collider, seat and body all land inside the safe ranges`, async () => {
    const model = await make();
    assert.equal(model.fallback, false, `${name} should not fall back`);
    const tpl = chassisFor(model), g = tpl.layout;
    assert.equal(g.safe, true);
    assert.equal(tpl.size.width, COLLIDER_WIDTH);
    assert.ok(tpl.size.length >= COLLIDER_LENGTH[0] && tpl.size.length <= COLLIDER_LENGTH[1], `length ${tpl.size.length}`);
    assert.ok(g.wheelbase >= WHEELBASE[0] - 1e-9 && g.wheelbase <= WHEELBASE[1] + 1e-9);
    assert.ok(g.wheelRadius >= WHEEL_RADIUS[0] && g.wheelRadius <= WHEEL_RADIUS[1]);
    assert.equal(tpl.attachment.wheels.length, 4);
    for (const [x, z] of tpl.attachment.wheels) assert.ok(Math.abs(x) <= COLLIDER_WIDTH / 2 && Math.abs(z) <= tpl.size.length / 2);
    const [sx, sy, sz] = tpl.attachment.seat;
    assert.ok(sx === 0 && sy >= 0.3 && sy <= MAX_TOP && sz >= -0.6 && sz <= 0.4, `seat ${tpl.attachment.seat}`);
    const b = box(mountBody(model, tpl));
    assert.ok(b.max.y <= MAX_TOP + 1e-6, `top ${b.max.y}`);
    assert.ok(b.min.y >= -1e-6);
  });
}

test('the body is shifted so its centre of mass sits between the axles', async () => {
  const model = await SHAPES.frontHeavy();
  const tpl = chassisFor(model);
  assert.ok(tpl.layout.comZ > 0.1, `front-heavy drawing has its mass forward (${tpl.layout.comZ})`);
  const body = mountBody(model, tpl).children[0];
  assert.ok(Math.abs(body.position.z + tpl.layout.comZ) < 1e-9);
  // 옮긴 뒤 무게중심(넓이 중심)은 z≈0
  const c = centroid(model.parts);
  const L = model.size.length; // 대략적인 검산: 그림 u → z
  assert.ok(Math.abs((0.5 - c.u) * L - tpl.layout.comZ) < 0.1);
});

test('the seat avoids a thin spike (ear, chimney) on top of the body', async () => {
  const model = await draw(600, 400, (x, y) => x > 60 && x < 540 && y > 220 && y < 330, (x, y) => x > 290 && x < 312 && y > 30 && y <= 220);
  const tpl = chassisFor(model);
  const top = box(mountBody(model, tpl)).max.y;
  assert.ok(tpl.attachment.seat[1] < top - 0.3, `seat ${tpl.attachment.seat[1]} vs spike top ${top}`);
});

test('a taller centre of mass leans more in turns; the default car keeps lean 1', async () => {
  const low = chassisFor(await SHAPES.car()), tall = chassisFor(await SHAPES.toilet());
  assert.ok(tall.lean > low.lean);
  assert.equal(DEFAULT_TEMPLATE.lean, undefined);
});

test('broken or empty silhouettes fall back to the default chassis instead of NaN', () => {
  for (const model of [null, {}, { parts: [] }, { parts: [{ polygon: [[0, 0], [1, 0]] }], aspect: 2 }, { parts: [{ polygon: [[0, 0], [0, 0], [0, 0]] }], aspect: NaN }]) {
    const g = layout(model);
    assert.equal(g.safe, false);
    assert.deepEqual(g.wheels, DEFAULT_TEMPLATE.attachment.wheels);
    const tpl = chassisFor(model);
    assert.ok([tpl.size.length, tpl.attachment.wheelRadius, ...tpl.attachment.seat].every(Number.isFinite));
  }
  // 폴백 몸통(기본 실루엣)도 정상 배치
  assert.equal(layout(fallbackModel('empty')).safe, true);
});

// ---------- 공통 주행 시스템 연결 ----------
function world() {
  return {
    scene: new THREE.Scene(), interactables: [],
    map: { expressAt: () => EX.NONE, tileAt: () => T.ROAD, roadSpeedAt: () => true },
    canDrive: () => true, clearOfColliders: () => true, canWalk: () => true, groundY: () => 0,
  };
}

test('a generated vehicle drives, steers and reports a seat through the shared Car', async () => {
  const model = await SHAPES.toilet();
  const car = new Car(world());
  const tpl = chassisFor(model);
  car.setTemplate(tpl);
  car.setBody(mountBody(model, tpl));
  car.place(0, 0, 0);
  car.enter();
  const keys = new Set(['KeyW']);
  let seat;
  for (let i = 0; i < 60; i++) seat = car.update(1 / 60, i / 60, keys);
  assert.ok(car.pos.z > 1, `moved forward (${car.pos.z})`);
  assert.ok(car.v > 0 && car.v <= tpl.physics.maxSpeed);
  keys.add('KeyD');
  const h0 = car.heading;
  for (let i = 0; i < 30; i++) seat = car.update(1 / 60, 1 + i / 60, keys);
  assert.ok(car.heading < h0, 'turned right');
  assert.ok([seat.x, seat.y, seat.z].every(Number.isFinite));
  assert.equal(car.wheels.length, 4);
  assert.ok(Math.abs(car.wheels[0].position.y - tpl.attachment.wheelRadius) < 1e-9);
});

test('a preset physics changes driving without touching the body', async () => {
  const model = await SHAPES.ball();
  const slow = chassisFor(model), fast = chassisFor(model, { physics: { maxSpeed: 13, accel: 1.6 } });
  const run = (tpl) => {
    const car = new Car(world()); car.setTemplate(tpl); car.setBody(mountBody(model, tpl)); car.place(0, 0, 0); car.enter();
    for (let i = 0; i < 120; i++) car.update(1 / 60, i / 60, new Set(['KeyW']));
    return car.pos.z;
  };
  assert.ok(run(fast) > run(slow));
  assert.deepEqual(fast.attachment, slow.attachment);
});

test('a drawn collider never exceeds the default car footprint (roads the default car uses stay open)', async () => {
  for (const make of Object.values(SHAPES)) {
    const tpl = chassisFor(await make());
    assert.ok(tpl.size.width <= DEFAULT_TEMPLATE.size.width && tpl.size.length <= DEFAULT_TEMPLATE.size.length);
  }
});
