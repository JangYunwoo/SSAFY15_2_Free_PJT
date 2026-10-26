import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Car } from '../src/game/car.js';

test('getting off then dismissing removes the car from the map; calling it again brings it back', () => {
  const world = { scene: new THREE.Scene(), interactables: [], canDrive: () => true, clearOfColliders: () => true, map: { tileAt: () => 1 }, groundY: () => 0, canWalk: () => true };
  const car = new Car(world);
  assert.ok(car.call(0, 0, 0));
  car.enter();
  car.leave(); car.dismiss();
  assert.equal(car.root.visible, false, 'not drawn');
  assert.equal(car.parked, false, 'not parked (no car state sent to others)');
  assert.equal(car.driving, false);
  assert.equal(car.it.hidden, true, 'no "get in" prompt');
  assert.ok(car.call(5, 5, 0), 'V calls it again');
  assert.equal(car.root.visible, true);
});
