import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Car } from '../src/game/car.js';

function vehicle(speed = 0) {
  const world = { scene: new THREE.Scene(), interactables: [], canDrive: () => true,
    clearOfColliders: () => true, groundY: () => 0, canWalk: () => true,
    map: { tileAt: () => 1, roadSpeedAt: () => 1, t: () => [0, 0], inb: () => false } };
  const car = new Car(world);
  car.place(0, 0, 0); car.enter(); car.v = speed;
  return car;
}

for (const speed of [11, -4, 0]) {
  test(`exam Space brake stops and holds without reversing from speed ${speed}`, () => {
    const car = vehicle(speed), keys = new Set(['Space']);
    for (let i = 0; i < 120; i++) {
      car.update(1 / 60, i / 60, keys, { spaceBrake: true });
      assert.ok(Math.abs(car.v) <= Math.abs(speed));
      assert.ok(speed >= 0 ? car.v >= 0 : car.v <= 0, 'braking never changes direction');
    }
    assert.equal(car.v, 0);
    const stopped = car.pos.clone();
    for (let i = 0; i < 60; i++) car.update(1 / 60, 2 + i / 60, keys, { spaceBrake: true });
    assert.deepEqual(car.pos, stopped, 'holding Space stays fully stopped for the exam stop check');
  });
}

test('exam Space brake takes priority over acceleration and reverse inputs', () => {
  const car = vehicle(3);
  for (let i = 0; i < 60; i++) car.update(1 / 60, i / 60,
    new Set(['KeyW', 'Space', 'ArrowDown']), { spaceBrake: true });
  assert.equal(car.v, 0);
});

test('down arrow still reverses during the exam and W starts driving after releasing the brake', () => {
  const car = vehicle();
  car.update(0.1, 0, new Set(['ArrowDown']), { spaceBrake: true });
  assert.ok(car.v < 0);
  car.update(0.3, 0.3, new Set(['Space']), { spaceBrake: true });
  assert.equal(car.v, 0);
  car.update(0.1, 0.4, new Set(['KeyW']), { spaceBrake: true });
  assert.ok(car.v > 0);
});

test('normal map driving preserves the existing S reverse control', () => {
  const car = vehicle();
  car.update(0.1, 0, new Set(['KeyS']));
  assert.ok(car.v < 0);
});

test('S reverses in the exam after moving the dedicated brake to Space', () => {
  const car = vehicle();
  car.update(0.1, 0, new Set(['KeyS']), { spaceBrake: true });
  assert.ok(car.v < 0);
});

test('Space does not introduce an exam brake into normal map driving', () => {
  const car = vehicle(3), coasting = vehicle(3);
  car.update(0.1, 0, new Set(['Space']));
  coasting.update(0.1, 0, new Set());
  assert.equal(car.v, coasting.v);
});
