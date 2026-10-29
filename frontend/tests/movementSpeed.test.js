import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { Car } from '../src/game/car.js';
import { ACTOR, EX, T } from '../src/game/seoulMap.js';
import {
  ADMIN_SPRINT_MULTIPLIER,
  QA_FAST_MOVEMENT_MULTIPLIER,
  QA_FAST_MOVEMENT_PLAYER_IDS,
  SPRINT_MULTIPLIER,
  CAR_TURBO_MULTIPLIER,
  EXPRESS_ROAD_MULTIPLIER,
  F1_AUTO_SPEED,
  F1_AUTO_TOP_SPEED_KMH,
  MAX_MOVEMENT_STEP,
  TRAVEL_SCALE,
  WALK_SPEED,
  TRAVEL_WALK_SPEED,
  SPEEDOMETER_KMH_PER_UNIT,
  adminSprint,
  automaticWalkSpeed,
  carSpeedLimit,
  isShiftHeld,
  movementSteps,
  qaFastMovement,
  walkSpeed,
} from '../src/game/movementSpeed.js';

const physics = { maxSpeed: 11, boostSpeed: 16, offroad: 0.5 };

function makeWorld() {
  return {
    scene: new THREE.Scene(),
    interactables: [],
    tileAt: () => T.ROAD,
    map: { expressAt: () => EX.NONE, tileAt: () => T.ROAD, roadSpeedAt: () => true },
    canDrive: () => true,
    clearOfColliders: () => true,
    groundY: () => 0,
  };
}

function makeCar() {
  const car = new Car(makeWorld());
  car.sync = () => {};
  return car;
}

test('either Shift sprints for residents and guests while admins retain their boost', () => {
  assert.equal(ADMIN_SPRINT_MULTIPLIER, 4);
  assert.equal(walkSpeed(new Set()), WALK_SPEED);
  assert.equal(walkSpeed(new Set(['ShiftLeft'])), WALK_SPEED * SPRINT_MULTIPLIER);
  assert.equal(walkSpeed(new Set(['ShiftRight']), 'USER'), WALK_SPEED * SPRINT_MULTIPLIER);
  assert.equal(walkSpeed(new Set(['ShiftLeft', 'ShiftRight']), 'USER'), WALK_SPEED * SPRINT_MULTIPLIER);
  assert.equal(walkSpeed(new Set(['ShiftLeft']), 'ADMIN'), WALK_SPEED * ADMIN_SPRINT_MULTIPLIER);
  assert.equal(walkSpeed(new Set(['ShiftRight']), 'ADMIN'), WALK_SPEED * ADMIN_SPRINT_MULTIPLIER);
  assert.equal(adminSprint(new Set(['ShiftLeft']), 'ADMIN'), true);
  assert.equal(adminSprint(new Set(['ShiftLeft']), 'USER'), false);
  assert.equal(isShiftHeld(new Set(['KeyW'])), false);
  assert.equal(walkSpeed(new Set(['KeyW']), 'ADMIN'), WALK_SPEED);
  assert.equal(walkSpeed(new Set(['KeyW']), 'USER'), WALK_SPEED);
  const held = new Set(['KeyW', 'ShiftRight']); held.delete('ShiftRight');
  assert.equal(walkSpeed(held, 'USER'), WALK_SPEED, 'releasing Shift restores walking speed');
});

test('the QA account gets fast sprinting and automatic walking without affecting other accounts', () => {
  const [qaPlayerId] = QA_FAST_MOVEMENT_PLAYER_IDS;
  const residentId = '11111111-1111-4111-8111-111111111111';

  assert.equal(qaPlayerId, 'a4285f9c-3af8-442d-9f83-5231513232e5');
  assert.equal(QA_FAST_MOVEMENT_MULTIPLIER, 8);
  assert.equal(qaFastMovement(qaPlayerId), true);
  assert.equal(qaFastMovement(residentId), false);
  assert.equal(walkSpeed(new Set(['KeyW']), 'USER', qaPlayerId), WALK_SPEED);
  assert.equal(walkSpeed(new Set(['KeyW', 'ShiftLeft']), 'USER', qaPlayerId), WALK_SPEED * QA_FAST_MOVEMENT_MULTIPLIER);
  assert.equal(automaticWalkSpeed(qaPlayerId), WALK_SPEED * QA_FAST_MOVEMENT_MULTIPLIER);
  assert.equal(walkSpeed(new Set(['KeyW', 'ShiftLeft']), 'USER', residentId), WALK_SPEED * SPRINT_MULTIPLIER);
  assert.equal(automaticWalkSpeed(residentId), WALK_SPEED);
});

test('the world engine applies the account boost to manual and automatic movement', () => {
  const source = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');

  assert.match(source, /walkingStep\([^\n]+automaticWalkSpeed\(save\.playerId\)/);
  assert.match(source, /walkSpeed\(keys, accountRole, save\.playerId\)/);
});

test('walking is moderately faster without changing taxi and NPC travel units', () => {
  assert.ok(Math.abs(WALK_SPEED / TRAVEL_WALK_SPEED - 6 / 4.2) < 1e-12);
  assert.ok(Math.abs(TRAVEL_WALK_SPEED - 6.3) < 1e-12);
});

test('Shift turbo raises car speed while preserving road surface modifiers', () => {
  assert.equal(carSpeedLimit(physics), 11);
  assert.equal(carSpeedLimit(physics, { turbo: true }), 16 * CAR_TURBO_MULTIPLIER);
  assert.equal(carSpeedLimit(physics, { turbo: true, express: true }), 16 * CAR_TURBO_MULTIPLIER * EXPRESS_ROAD_MULTIPLIER);
  assert.equal(carSpeedLimit(physics, { turbo: true, road: false }), 16 * CAR_TURBO_MULTIPLIER * 0.5);
});

test('high-speed movement is split into collision-safe steps', () => {
  assert.equal(movementSteps(0), 1);
  assert.equal(movementSteps(MAX_MOVEMENT_STEP), 1);
  assert.equal(movementSteps(MAX_MOVEMENT_STEP + 0.01), 2);
  assert.equal(movementSteps(-1), 4);
});

test('Car.update wires Shift turbo into the real driving speed limit', () => {
  const car = makeCar();
  car.fits = () => true;
  const pose = car.update(1, 0, new Set(['KeyW', 'ShiftRight']));
  assert.equal(pose.speed, physics.boostSpeed * CAR_TURBO_MULTIPLIER);
});

test('F1 automatic navigation is capped at 600 km/h without changing manual turbo', () => {
  const car = makeCar();
  car.tpl = { ...car.tpl, realModel: 'f1' };
  car.fits = () => true;
  const autoKeys = new Set(['KeyW', 'ShiftLeft', F1_AUTO_SPEED]);
  const automatic = car.update(1, 0, autoKeys);
  assert.equal(Math.round(automatic.speed * SPEEDOMETER_KMH_PER_UNIT), F1_AUTO_TOP_SPEED_KMH);

  const manual = makeCar();
  manual.tpl = { ...manual.tpl, realModel: 'f1' };
  manual.fits = () => true;
  const manualPose = manual.update(1, 0, new Set(['KeyW', 'ShiftLeft']));
  assert.equal(manualPose.speed, physics.boostSpeed * CAR_TURBO_MULTIPLIER);
});

test('Car.update subdivides turbo travel so collision probes stay within the safe step', () => {
  const car = makeCar();
  const probes = [];
  car.v = physics.boostSpeed * CAR_TURBO_MULTIPLIER;
  car.fits = (x, z) => { probes.push({ x, z }); return true; };

  const dt = 0.05;
  car.update(dt, 0, new Set(['KeyW', 'ShiftLeft']));

  const movementProbes = probes.slice(1); // first probe validates steering at the current position
  assert.equal(movementProbes.length, movementSteps(car.v * ACTOR * TRAVEL_SCALE * dt));
  for (let i = 1; i < movementProbes.length; i++) {
    assert.ok(Math.hypot(
      movementProbes[i].x - movementProbes[i - 1].x,
      movementProbes[i].z - movementProbes[i - 1].z,
    ) <= MAX_MOVEMENT_STEP + Number.EPSILON);
  }
  assert.ok(Math.abs(car.pos.z - car.v * ACTOR * TRAVEL_SCALE * dt) < 1e-9);
});

test('Car.update keeps axis sliding and stops substeps after a full collision', () => {
  const slideX = makeCar();
  slideX.heading = Math.PI / 4;
  let call = 0;
  slideX.fits = () => ++call === 1 || call === 3 || call > 3;
  slideX.v = physics.boostSpeed * CAR_TURBO_MULTIPLIER;
  slideX.update(0.05, 0, new Set());
  assert.ok(slideX.pos.x > 0 && slideX.pos.z >= 0);
  assert.ok(slideX.v > 0 && slideX.v < physics.boostSpeed * CAR_TURBO_MULTIPLIER);

  const slideZ = makeCar();
  slideZ.heading = Math.PI / 4;
  call = 0;
  slideZ.fits = () => ++call === 1 || call === 4 || call > 4;
  slideZ.v = physics.boostSpeed * CAR_TURBO_MULTIPLIER;
  slideZ.update(0.05, 0, new Set());
  assert.ok(slideZ.pos.z > 0 && slideZ.pos.x >= 0);
  assert.ok(slideZ.v > 0 && slideZ.v < physics.boostSpeed * CAR_TURBO_MULTIPLIER);

  const blocked = makeCar();
  call = 0;
  blocked.fits = () => ++call === 1;
  blocked.v = physics.boostSpeed * CAR_TURBO_MULTIPLIER;
  blocked.update(0.05, -9, new Set());
  assert.deepEqual(blocked.pos.toArray(), [0, 0, 0]);
  assert.ok(blocked.v < 0);
  assert.equal(call, 4, 'combined, x-only and z-only probes fail, then loop stops');
});
