import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Car } from '../src/game/car.js';
import { RideAlong } from '../src/game/rideAlong.js';
import { ui } from '../src/game/ui.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { canCallCar, NO_CAR_MESSAGE } from '../src/vehicle/ownership.js';

const makeWorld = () => ({ scene: new THREE.Scene(), interactables: [], canDrive: () => true, clearOfColliders: () => true, map: { tileAt: () => 1, roadSpeedAt: () => 1, t: () => [0, 0], inb: () => false }, groundY: () => 0, canWalk: () => true });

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

test('calling a car places it at the current position and heading', () => {
  const car = new Car(makeWorld());
  assert.ok(car.call(5, -3, 1.2));
  assert.equal(car.pos.x, 5);
  assert.equal(car.pos.z, -3);
  assert.equal(car.heading, 1.2);
});

test('a blocked footprint does not summon the car at a different nearby position', () => {
  const world = makeWorld();
  world.canDrive = (x, z) => Math.hypot(x - 5, z - 5) > 0.2;
  const car = new Car(world);
  assert.equal(car.call(5, 5, 0), false);
  assert.equal(car.root.visible, false);
  assert.equal(car.parked, false);
});

test('getting off prefers the car centre and still checks for a walkable exit', () => {
  const world = makeWorld(), car = new Car(world);
  car.call(5, 5, 0); car.enter();
  assert.deepEqual(car.exitSpot(), [5, 5]);
  world.canWalk = (x) => x < 5;
  assert.ok(car.exitSpot()[0] < 5);
  world.canWalk = () => false;
  assert.equal(car.exitSpot(), null);
});

// Run the engine's actual entry points with the real Car, without booting WebGL and networking.
const source = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const actions = source.slice(source.indexOf('  function enterCar() {'), source.indexOf('  // 서버에 저장해 둔 내 차(그려서 만든 GLB)'));
function fixture({ ownCarId = 'my-car' } = {}) {
  const world = makeWorld(), car = new Car(world);
  const player = new THREE.Group(); player.position.set(5, 0, -3);
  const state = {};
  const sent = [], poses = [];
  const net = { send: (m) => sent.push(m), forcePose: () => poses.push(car.driving) };
  const ride = new RideAlong({ net });
  const context = vm.createContext({
    world, car, player, mode: 'world', dialog: null, tour: null, trainRide: null,
    seaFishing: { active: false }, taxi: { riding: false }, ride, net,
    yaw: 1.2, seated: null, goal: {}, airborne: true, vy: 3, avatar: {}, myVehicleAssetId: null,
    hipOf() {}, canvas: { focus() {} }, sfx: { open() {}, miss() {} }, toast() {},
    tutorial: { near() {} }, ui: { set: (patch) => Object.assign(state, patch) },
    // 1101 #14: 걷기 안내 → 차 길 안내 전환 · 도로 끝에서 내리면 걷기로 이어 감 (여기서는 안내 없음)
    walkGuide: { current: null, stop() {} }, navigation: null, walkAfterCar: null,
    startCarNavigation: () => ({ ok: false }), startNavigationTo: () => ({ ok: false }),
    // 기본 차는 없다: 산 차가 있어야 부른다 (기본은 산 차가 있는 회원)
    canCallCar, NO_CAR_MESSAGE, ownCarId, drawnRide: null, licenseRentalCar: { active: false }, toasts: [],
  });
  context.toast = (m) => context.toasts.push(m);
  vm.runInContext(actions, context);
  return { world, car, player, state, context, ride, sent, poses, toggle: () => context.callCar() };
}

test('driver dismount clears the passenger banner and ends the ride before the next network tick', () => {
  const h = fixture();
  h.toggle();
  h.ride.receive({ t: 'ride', driver: 'me', riders: ['friend'] }, 'me', () => '친구');
  assert.deepEqual(ui.get().carRide.riderNames, ['친구']);

  h.toggle();
  assert.equal(h.ride.hasRiders, false);
  assert.equal(ui.get().carRide, null);
  assert.deepEqual(h.sent.at(-1), { t: 'ride.leave' });
  assert.equal(h.poses.at(-1), false, 'publish the dismount immediately');

  // A boarding announcement already in flight must not restore the banner after dismount.
  h.ride.receive({ t: 'ride', driver: 'me', riders: ['friend'] }, 'me', () => '친구');
  assert.equal(ui.get().carRide, null);
  h.ride.receive({ t: 'ride', driver: 'me', riders: [] }, 'me', () => '친구');
  h.toggle();
  assert.equal(h.ride.hasRiders, false, 'boarding again starts without the previous passengers');
});

test('a blocked driver dismount keeps passengers and their banner', () => {
  const h = fixture();
  h.toggle();
  h.ride.receive({ t: 'ride', driver: 'me', riders: ['friend'] }, 'me', () => '친구');
  h.world.canWalk = () => false;
  h.toggle();
  assert.equal(h.ride.hasRiders, true);
  assert.deepEqual(ui.get().carRide.riderNames, ['친구']);
  assert.equal(h.sent.length, 0);
});

test('dismounting and boarding again before a network tick does not retain passengers', () => {
  const h = fixture();
  h.toggle();
  h.ride.receive({ t: 'ride', driver: 'me', riders: ['friend'] }, 'me', () => '친구');
  h.toggle();
  h.toggle();
  assert.equal(h.car.driving, true);
  assert.equal(h.ride.hasRiders, false);
  assert.equal(ui.get().carRide, null);
  assert.deepEqual(h.sent, [{ t: 'ride.leave' }], 'ride end is sent even when movement ticks miss the dismount');
});

test('leaving the world clears the driver banner and pending requests immediately', () => {
  const h = fixture();
  h.toggle();
  h.ride.receive({ t: 'ride', driver: 'me', riders: ['friend'] }, 'me', () => '친구');
  h.ride.receive({ t: 'ride.req', req: 'q1', from: 'other', ttl: 15 }, 'me', () => '다른 친구');
  const departure = source.slice(source.indexOf("    if (m !== 'world' && car.driving)"), source.indexOf("    if (m === 'make' || m === 'title')"));
  h.context.m = 'interior';
  vm.runInContext(departure, h.context);
  assert.equal(h.car.driving, false);
  assert.equal(h.ride.hasRiders, false);
  assert.equal(ui.get().carRide, null);
  assert.deepEqual(h.sent, [{ t: 'ride.leave' }, { t: 'ride.answer', req: 'q1', ok: false }]);
});

test('one call immediately boards; a second call gets off in place and removes the vehicle', () => {
  const h = fixture();
  for (let i = 0; i < 3; i++) {
    h.toggle();
    assert.equal(h.car.driving, true);
    assert.equal(h.car.it.hidden, true);
    assert.equal(h.state.driving, true);
    assert.equal(h.context.airborne, false);
    assert.equal(h.context.vy, 0);
    assert.equal(h.context.goal, null);
    h.toggle(); // no animation frame or E interaction required
    assert.equal(h.car.driving, false);
    assert.equal(h.car.parked, false);
    assert.equal(h.car.root.visible, false);
    assert.equal(h.state.driving, false);
    assert.deepEqual(h.player.position.toArray(), [5, 0, -3]);
  }
});

test('boarding and getting off retain the current elevated road level', () => {
  const h = fixture();
  h.player.position.y = 8;
  h.world.levelY = (x, z, y) => y > 4 ? 8 : 0;
  h.toggle();
  assert.equal(h.car.root.position.y, 8);
  h.toggle();
  assert.deepEqual(h.player.position.toArray(), [5, 8, -3]);
});

test('blocked boarding and dismounting preserve the current state', () => {
  const h = fixture();
  h.world.canDrive = () => false;
  h.toggle();
  assert.equal(h.car.driving, false);
  assert.deepEqual(h.player.position.toArray(), [5, 0, -3]);
  h.world.canDrive = () => true;
  h.toggle();
  h.world.canWalk = () => false;
  h.toggle();
  assert.equal(h.car.driving, true);
  assert.equal(h.car.root.visible, true);
});

test('vehicle toggles are ignored in other modes, activities, and passenger rides', () => {
  for (const patch of [{ mode: 'interior' }, { mode: 'mini' }, { dialog: {} }, { tour: {} }, { trainRide: {} },
    { seaFishing: { active: true } }, { taxi: { riding: true } }, { ride: { riding: true } }]) {
    const h = fixture(); Object.assign(h.context, patch);
    h.toggle();
    assert.equal(h.car.driving, false, JSON.stringify(patch));
    assert.equal(h.car.root.visible, false);
  }
});

test('no car of my own: V does not summon a default car and points to the car dealer', () => {
  const h = fixture({ ownCarId: null });
  h.toggle();
  assert.equal(h.car.driving, false);
  assert.equal(h.car.root.visible, false, 'no pink default car appears');
  assert.match(h.context.toasts.at(-1), /자동차 매장/);
});
