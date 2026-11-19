import { boatFishingDeck } from '../src/game/boatFishing.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { runInNewContext } from 'node:vm';
import * as THREE from 'three';
import { vehicleCamYaw } from '../src/game/vehicleCamera.js';
import { stickKeys } from '../src/game/joystick.js';
import { pierHit, sailStep } from '../src/game/boatSail.js';
import { WORLD_SCALE } from '../src/game/seoulMap.js';

const worldStub = `data:text/javascript,import { Group } from '${import.meta.resolve('three')}';
  export function box(w,h,d,m,x,y,z,g) { const o = new Group(); g.add(o); return o; }`;
registerHooks({ resolve: (specifier, context, next) => (
  specifier === './world.js' && context.parentURL?.endsWith('/watertaxi.js')
    ? { url: worldStub, shortCircuit: true } : next(specifier, context)
) });
const ctx = new Proxy({}, { get: (o, k) => o[k] ?? (() => ({ addColorStop() {} })) });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
const { WaterTaxi } = await import('../src/game/watertaxi.js');

function boat(nav = () => true, piers = []) {
  const b = new WaterTaxi({
    scene: new THREE.Scene(), boatNav: nav, bridgePiers: piers,
    groundY: () => 0, underLowBridge: () => false, piers: [],
  });
  b.board({ boatAt: [0, 0], dir: [0, 1], moored: { visible: true } });
  return b;
}

function drive(b, keys, frames = 1) {
  let pose;
  for (let i = 0; i < frames; i++) pose = b.update(1 / 60, i / 60, new Set(keys));
  return pose;
}

test('W accelerates along the hull and S brakes before reversing at a bounded speed', () => {
  const b = boat(), forward = drive(b, ['KeyW'], 60);
  assert.ok(forward.z > 0 && Math.abs(forward.x) < 1e-8 && forward.speed > 0);
  const braking = drive(b, ['KeyS']);
  assert.ok(braking.speed >= 0 && braking.speed < forward.speed);
  const reverse = drive(b, ['KeyS'], 240);
  assert.ok(reverse.speed < 0 && reverse.z < braking.z);
  assert.ok(Math.abs(reverse.speed) <= 4 * WORLD_SCALE);
  assert.ok(Math.abs(b.boat.rotation.x) <= 0.12);
});

test('steering needs speed and changes direction when reversing', () => {
  assert.equal(drive(boat(), ['KeyD'], 60).heading, 0);
  assert.ok(drive(boat(), ['KeyW', 'KeyD'], 60).heading < 0);
  assert.ok(drive(boat(), ['KeyW', 'KeyA'], 60).heading > 0);
  assert.ok(drive(boat(), ['KeyS', 'KeyD'], 60).heading > 0);
  assert.ok(drive(boat(), ['KeyS', 'KeyA'], 60).heading < 0);
});

test('arrows match WASD and either Shift key boosts within the existing boat speed limit', () => {
  assert.deepEqual(drive(boat(), ['ArrowUp', 'ArrowRight'], 60), drive(boat(), ['KeyW', 'KeyD'], 60));
  const normal = boat(), forward = drive(normal, ['KeyW'], 240);
  for (const shift of ['ShiftLeft', 'ShiftRight']) {
    const boosted = drive(boat(), ['KeyW', shift], 240);
    assert.ok(boosted.speed > forward.speed && boosted.speed <= 12.5 * WORLD_SCALE);
  }
  assert.ok(drive(normal, []).speed < forward.speed);
});

test('manual steering or opposing direction keys cancel click navigation', () => {
  for (const keys of [['KeyA'], ['KeyW', 'KeyS'], ['ArrowLeft', 'ArrowRight']]) {
    const b = boat();
    b.sailTo(0, 30);
    drive(b, keys);
    assert.equal(b.goal, null);
    assert.equal(b.v, 0);
  }
});

test('click navigation turns toward a target and ends near its destination', () => {
  const b = boat();
  b.sailTo(20, 20);
  for (let i = 0; i < 1800 && b.goal; i++) drive(b, []);
  assert.equal(b.goal, null);
  assert.ok(Math.hypot(b.pos.x - 20, b.pos.z - 20) < 1.2);
});

test('water boundaries and bridge piers block forward and reverse travel', () => {
  for (const direction of [1, -1]) {
    const keys = [direction > 0 ? 'KeyW' : 'KeyS'];
    const shore = boat((x, z) => Math.abs(z) < 4);
    drive(shore, keys, 300);
    assert.ok(Math.abs(shore.pos.z) < 4);
    const piers = [{ x: 0, z: direction * 4, r: 0.7 }], b = boat(() => true, piers);
    for (let i = 0; i < 300; i++) {
      const p = drive(b, keys);
      assert.equal(pierHit(piers, p.x, p.z, p.heading), null);
    }
    const state = { x: 0, z: 0, heading: 0, v: direction * 5 };
    assert.equal(sailStep(() => false, [], state, 1 / 60).bump, true);
    assert.equal(Math.sign(state.v), -direction);
  }
});

test('camera follows the shortest arc in forward and reverse, preserving drag and stationary views', () => {
  for (const speed of [0, 0.5, -0.5]) assert.equal(vehicleCamYaw(0, 0, speed, 1, false), 0);
  assert.equal(vehicleCamYaw(0, 0, 5, 1, true), 0);
  const yaw = vehicleCamYaw(0, 0, 5, 0.1, false);
  assert.ok(yaw > 0 && yaw < Math.PI);
  assert.equal(vehicleCamYaw(0, 0, -5, 0.1, false), yaw);
  assert.ok(Math.abs(vehicleCamYaw(3.1, 0.1, 5, 0.1, false) - 3.1) < 0.1);
});

const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const boatBranchStart = engine.indexOf('if (taxi.riding) {', engine.indexOf('function updateWorld('));
const boatBranch = engine.slice(boatBranchStart, engine.indexOf('} else if (ride.riding)', boatBranchStart) + 1);

function engineStep(b, { yaw = 0, keys = [], stick = null, dialog = null, tutorial = false, fishing = false, dragging = false, automatic = false, onManual = () => {}, onAuto = () => {}, onReset = () => {} } = {}) {
  const context = {
    taxi: b, cam: { yaw }, dt: 1 / 60, t: 0, keys: new Set(keys), stick, dialog,
    ui: { get: () => ({ tutorialDialogOpen: tutorial }) }, seaFishing: { active: fishing },
    drag: { on: dragging }, player: { position: new THREE.Vector3(), visible: false },
    stickKeys, vehicleCamYaw, boatFishingDeck,
    boatGuide: automatic ? { automatic: true } : null,
    boatAutoManual: () => { context.boatGuide.automatic = false; onManual(); },
    boatAutoSteer: (dt) => { b.sailTo(0, 30); onAuto(dt); },
    boatPilot: { reset: onReset },
    companionAfloat: () => {}, // 시연 동행 배 연출 (companionBoat.js) — 조종과 무관
  };
  runInNewContext(`let yaw; ${boatBranch}`, context);
  return context.cam.yaw;
}

test('engine drives forward independently of camera yaw and applies the car follow camera', () => {
  for (const yaw of [0, Math.PI / 2, Math.PI]) {
    const b = boat();
    b.v = 4;
    const nextYaw = engineStep(b, { yaw, keys: ['KeyW'] });
    assert.ok(b.pos.z > 0 && Math.abs(b.pos.x) < 1e-8);
    assert.equal(b.heading, 0);
    assert.equal(nextYaw, vehicleCamYaw(yaw, b.heading, b.v, 1 / 60, false));
    if (yaw !== Math.PI) assert.notEqual(nextYaw, yaw);
  }
});

test('engine maps mobile throttle and steering like car input and leaves camera dragging free', () => {
  const b = boat();
  assert.equal(engineStep(b, { yaw: 1, stick: { x: 1, y: 1 }, dragging: true }), 1);
  assert.ok(b.v > 0 && b.heading < 0);
});

test('dialogue, tutorial and fishing block both manual driving and pending click navigation', () => {
  for (const blocked of [{ dialog: {} }, { tutorial: true }, { fishing: true }]) {
    const b = boat();
    b.sailTo(0, 30);
    engineStep(b, { keys: ['KeyW'], stick: { x: 1, y: 1 }, ...blocked });
    assert.equal(b.goal, null);
    assert.equal(b.v, 0);
    assert.equal(b.pos.length(), 0);
  }
});


test('engine preserves guided automatic travel, pauses it for overlays, and yields to mobile steering', () => {
  const auto = boat();
  let steered = 0;
  engineStep(auto, { automatic: true, onAuto: () => steered++ });
  assert.equal(steered, 1);
  assert.ok(auto.goal && auto.v > 0);
  for (const blocked of [{ dialog: {} }, { tutorial: true }, { fishing: true }]) {
    const paused = boat();
    let reset = 0;
    paused.sailTo(0, 30);
    engineStep(paused, { automatic: true, ...blocked, onReset: () => reset++ });
    assert.equal(reset, 1);
    assert.equal(paused.goal, null);
    assert.equal(paused.v, 0);
  }
  const manual = boat();
  let switched = 0, automaticCalls = 0;
  engineStep(manual, { automatic: true, stick: { x: 1, y: 1 }, onManual: () => switched++, onAuto: () => automaticCalls++ });
  assert.equal(switched, 1);
  assert.equal(automaticCalls, 0);
  assert.ok(manual.v > 0 && manual.heading < 0);
});


test('Space brakes forward and reverse to a complete stop without reversing, even with throttle and boost held', () => {
  for (const throttle of ['KeyW', 'KeyS']) {
    const b = boat(); drive(b, [throttle, 'ShiftLeft'], 180);
    const start = b.v;
    const first = drive(b, ['Space', throttle, 'ShiftLeft']);
    assert.ok(Math.abs(first.speed) < Math.abs(start)); assert.ok(first.speed * start >= 0);
    drive(b, ['Space', throttle, 'ShiftRight'], 180); assert.equal(Math.abs(b.v), 0);
    const pos = b.pos.clone(); drive(b, ['Space', throttle], 60); assert.ok(b.pos.equals(pos));
    assert.ok(Math.abs(drive(b, [throttle], 60).speed) > 0, 'throttle resumes after brake release');
  }
});

test('Space cancels a pending sailing goal and takes over an automatic route before braking', () => {
  const b = boat(); drive(b, ['KeyW'], 60); b.sailTo(0, 30);
  const speed = b.v; drive(b, ['Space']); assert.equal(b.goal, null); assert.ok(b.v < speed);
  let manual = 0, auto = 0; b.sailTo(0, 30);
  engineStep(b, { keys: ['Space'], automatic: true, onManual: () => manual++, onAuto: () => auto++ });
  assert.equal(manual, 1); assert.equal(auto, 0); assert.equal(b.goal, null);
  assert.match(engine, /Space 제동/);
});
