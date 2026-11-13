import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applySeat, seatAnchor, seatFromPoint, seatBounds, readSeat, validateSeat, createSeatSession, driverNetworkPose, registerSeatAvatar } from '../src/game/seatEdit.js';
import { fitBody, equipMyVehicle, setMyVehicleAppearance } from '../src/game/myVehicle.js';
import { Car } from '../src/game/car.js';
import { RemoteCar, ModelCache } from '../src/game/remoteCars.js';
import { passengerSeat } from '../src/game/rideAlong.js';
import { registerHooks } from 'node:module';
// Isolate the unrelated water-taxi world module, as riderHidden.test.js does under Node.
const boat = `data:text/javascript,import { Group } from '${import.meta.resolve('three')}'; export const makeTaxiBoat = () => new Group();`;
registerHooks({ resolve: (spec, ctx, next) => spec === './watertaxi.js' && ctx.parentURL?.endsWith('/others.js') ? { url: boat, shortCircuit: true } : next(spec, ctx) });
const { Others } = await import('../src/game/others.js');
import { readAppView, normalizeVehicleAppearance } from '../src/game/vehicleAppearance.js';

const seat = { schemaVersion: 1, position: [0, 0, 0], yawDegrees: 0, avatarScale: 1 };
const result = (id, r, s) => ({ vehicleAssetId: id, appearanceRevision: r, appearance: { schemaVersion: 1, paint: { primary: null }, seat: s } });
test('zero values, safe legacy fallback, strict new writes and remote metadata', () => {
  assert.deepEqual(readSeat(seat), seat);
  for (const bad of [{ ...seat, schemaVersion: 2 }, { ...seat, position: [NaN, 0, 0] }, { ...seat, position: [0, Infinity, 0] }, { ...seat, position: [0, 0, 3] }, { ...seat, yawDegrees: -181 }, { ...seat, avatarScale: 3 }, { ...seat, url: 'x' }]) {
    assert.equal(readSeat(bad), null); assert.throws(() => validateSeat(bad));
  }
  assert.equal(readSeat(undefined), null);
  assert.deepEqual(readAppView({ v: 1, r: 2, p: null, s: seat }).appearance.seat, seat);
  assert.deepEqual(normalizeVehicleAppearance({ schemaVersion: 1, paint: { primary: null }, seat }).seat, seat);
});
test('hip anchor is shared across preview/local/remote, arbitrary rotation, scales and model sizes', () => {
  for (const dimensions of [[2, 1, 4], [20, 4, 2], [.1, .8, .3]]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...dimensions), new THREE.MeshBasicMaterial());
    const body = fitBody(mesh), root = new THREE.Group(); root.add(body);
    const s = { ...seat, position: [.25, 1.2, -.3], yawDegrees: 30, avatarScale: .5 };
    const local = seatAnchor(body, s);
    root.position.set(30, -4, 22); root.rotation.set(.2, 1.1, -.1); root.scale.setScalar(2.5); root.updateMatrixWorld(true);
    const point = root.localToWorld(local.clone());
    const picked = seatFromPoint(body, point, s);
    picked.position.forEach((n, i) => assert.ok(Math.abs(n - s.position[i]) < 1e-10));
    for (let i = 0; i < 3; i++) {
      const avatar = { root: new THREE.Group() };
      assert.equal(applySeat(avatar, { body, root }, s, { hip: .4, height: 1.7 }), true);
      assert.ok(Math.abs(avatar.root.position.y + .4 * avatar.root.scale.y - point.y) < 1e-9);
      assert.ok(Math.abs(avatar.root.position.x - point.x) < 1e-9);
      assert.ok(Math.abs(avatar.root.position.z - point.z) < 1e-9);
      const bounds = seatBounds(body);
      const modelSize = Math.max(bounds.size.x, bounds.size.y, bounds.size.z);
      assert.ok(Math.abs(avatar.root.scale.x * 1.7 - modelSize * .5 * s.avatarScale * 2.5) < 1e-9);
      const heading = new THREE.Euler().setFromQuaternion(root.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
      assert.ok(Math.abs(avatar.root.rotation.y - heading - Math.PI / 6) < 1e-9);
    }
    assert.equal(applySeat({ root: new THREE.Group() }, { body, root }, null, { hip: .4, height: 1.7 }), false);
  }
});
test('equipped local and remote models retain the same seat through revisions without changing passenger or physics', async () => {
  const scene = new THREE.Scene(), local = new Car({ scene, interactables: [] });
  const s = { ...seat, position: [.2, 1.4, -.1], yawDegrees: 60, avatarScale: .4 };
  const model = () => new THREE.Mesh(new THREE.BoxGeometry(2, 1, 4), new THREE.MeshBasicMaterial());
  const physics = local.tpl.physics;
  const passengerBefore = passengerSeat({ x: 4, z: 5, h: .6 });
  await equipMyVehicle(local, { api: { findWorld: async () => ({ id: 'world' }), activeVehicle: async () => ({ vehicleAssetId: 'seat-integration', glbUrl: 'fixture', appearance: { schemaVersion: 1, paint: { primary: null }, seat: s } }) }, load: async () => model() });
  assert.deepEqual(local.body.userData.driverSeat, s);
  const remote = new RemoteCar(scene, new ModelCache(async () => model()));
  remote.setVehicle({ id: 'seat-integration', glb: 'fixture', app: { v: 1, r: 1, p: null, s } });
  await new Promise(resolve => setTimeout(resolve, 0));
  const myAvatar = { root: new THREE.Group() }, otherAvatar = { root: new THREE.Group() };
  local.root.position.set(4, 0, 5); local.root.rotation.set(0, .6, 0); remote.place(4, 0, 5, .6);
  applySeat(myAvatar, local, local.body.userData.driverSeat, { hip: .5, height: 1.7 });
  applySeat(otherAvatar, remote, remote.app.appearance.seat, { hip: .5, height: 1.7 });
  assert.ok(myAvatar.root.position.distanceTo(otherAvatar.root.position) < 1e-9);
  assert.equal(myAvatar.root.rotation.y, otherAvatar.root.rotation.y);
  assert.equal(myAvatar.root.scale.x, otherAvatar.root.scale.x);
  assert.deepEqual(passengerSeat({ x: 4, z: 5, h: .6 }), passengerBefore);
  assert.deepEqual(local.tpl.physics, physics);
  remote.setAppearance('seat-integration', { v: 1, r: 2, p: null });
  setMyVehicleAppearance(local, { schemaVersion: 1, paint: { primary: null } });
  assert.equal(local.body.userData.driverSeat, null);
  assert.equal(remote.app.appearance.seat, undefined);
  assert.equal(remote.setAppearance('seat-integration', { v: 1, r: 1, p: null, s }), false);
});
test('draft/reset/cancel/undo/redo and successful save establishes new baseline', async () => {
  const calls = [];
  const editor = createSeatSession({ assetId: 'a', revision: 0, seat: null }, async (id, r, s) => { calls.push([id,r,s]); return result(id,r+1,s); });
  editor.change(seat); editor.change({ ...seat, yawDegrees: 90 }); editor.undo(); assert.equal(editor.get().draft.yawDegrees, 0);
  editor.redo(); assert.equal(editor.get().draft.yawDegrees, 90);
  editor.reset(); assert.equal(editor.get().draft, null); editor.undo(); assert.equal(editor.get().draft.yawDegrees, 90);
  editor.cancel(); assert.equal(editor.get().draft, null);
  editor.change(seat); await editor.save(); assert.equal(editor.get().past.length, 0); assert.equal(editor.get().revision, 1);
  editor.reset(); editor.cancel(); assert.deepEqual(editor.get().draft, seat);
  const reconnect = createSeatSession({ assetId: 'a', revision: 1, seat: calls[0][2] }, () => {});
  assert.deepEqual(reconnect.get().draft, seat); assert.equal(reconnect.get().past.length, 0);
});
test('failed/conflicting saves preserve draft; requery requires review; late responses are ignored', async () => {
  let current = true, fail = true, release;
  const editor = createSeatSession({ assetId: 'a', revision: 0, seat: null }, async (id,r,s) => {
    if (fail) throw Object.assign(new Error('conflict'), { code: 'APPEARANCE_REVISION_CONFLICT' });
    return new Promise(resolve => { release = () => resolve(result(id,r+1,s)); });
  }, () => current);
  editor.change(seat); await editor.save(); assert.deepEqual(editor.get().draft, seat); assert.equal(editor.get().revision, 0);
  assert.equal(editor.get().conflict, true);
  editor.rebase(result('a', 2, { ...seat, yawDegrees: 90 }));
  assert.equal(editor.get().revision, 2); assert.deepEqual(editor.get().draft, seat);
  editor.rebase(result('a', 1, null)); assert.equal(editor.get().revision, 2);
  fail = false; const pending = editor.save(); current = false; release(); assert.equal(await pending, null); assert.equal(editor.get().revision, 2);
  const broken = createSeatSession({ assetId: 'b', revision: 0 }, async () => { throw new Error('offline'); });
  broken.change(seat); assert.equal(await broken.save(), null); assert.equal(broken.get().error, 'offline'); assert.equal(broken.get().saving, false);
});
test('requery then retry succeeds, and disposed sessions ignore late saves', async () => {
  let release;
  const editor = createSeatSession({ assetId: 'a', revision: 0 }, async (id,r,s) => result(id,r+1,s));
  editor.change(seat); editor.rebase(result('a', 4, null));
  assert.equal((await editor.save()).appearanceRevision, 5);
  editor.rebase(result('a', 3, null)); assert.equal(editor.get().revision, 5);
  const closed = createSeatSession({ assetId: 'b', revision: 0 }, (id,r,s) => new Promise(resolve => { release = () => resolve(result(id,r+1,s)); }));
  closed.change(seat); const pending = closed.save(); closed.dispose(); release();
  assert.equal(await pending, null); assert.equal(closed.get().revision, 0);
});
test('visual seat extremes never move authoritative network or reconnect position', () => {
  const root = new THREE.Group(), fallback = { x: 100, y: 20, z: 30 };
  const car = { root, pos: { x: 4, z: 5 }, heading: Math.PI / 2, driving: true,
    tpl: { attachment: { seat: [0, .3, .1] } }, body: { userData: { driverSeat: { ...seat, position: [2, 3, 2] } } } };
  const before = driverNetworkPose(car, fallback);
  assert.ok(Math.abs(before.x - 4.1) < 1e-9); assert.equal(before.z, 5);
  car.body.userData.driverSeat = { ...seat, position: [-2, -1, -2] };
  assert.deepEqual(driverNetworkPose(car, fallback), before);
  car.driving = false; assert.equal(driverNetworkPose(car, fallback), fallback);
  car.driving = true; car.body.userData.driverSeat = null;
  assert.equal(driverNetworkPose(car, fallback), fallback);
});
test('a saved owned-car appearance cannot change a borrowed, rental or drawn body', () => {
  const car = new Car({ scene: new THREE.Scene(), interactables: [] });
  const appearance = { schemaVersion: 1, paint: { primary: null }, seat };
  for (const overlay of [{ isBorrowed: true }, { isRental: true }, { isDrawn: true }]) {
    assert.equal(setMyVehicleAppearance(car, appearance, overlay), false);
    assert.equal(car.body.userData.driverSeat, undefined);
  }
  setMyVehicleAppearance(car, appearance);
  assert.deepEqual(car.body.userData.driverSeat, seat);
});
test('late-joining seated avatars use captured standing hip and height instead of fallback estimates', () => {
  const avatar = { root: new THREE.Group(), lodProxy: new THREE.Group(), hipHeight: () => .8 };
  const shape = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1)); shape.position.y = 1; avatar.root.add(shape);
  registerSeatAvatar(avatar);
  shape.scale.y = .5; // a sit pose or LOD change must not change the stored standing measurement
  const root = new THREE.Group(), body = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 4)); root.add(body);
  applySeat(avatar, { root, body }, seat, { hip: .2, height: 1.7 });
  assert.equal(avatar.root.scale.y, 1); // model max 4 / 2 / captured avatar height 2
  assert.equal(avatar.root.position.y + .8, -.5); // bottom anchor, measured hip .8
  assert.deepEqual(avatar.lodProxy.position.toArray(), avatar.root.position.toArray());
  assert.deepEqual(avatar.lodProxy.scale.toArray(), avatar.root.scale.toArray());
});
test('the actual remote update applies a distant driver seat to its FAR proxy, leaving passengers unchanged', () => {
  const scene = new THREE.Scene(), world = { scene, groundY: () => 0 };
  const others = new Others(world, null, { where: () => '' });
  const root = new THREE.Group(), proxy = new THREE.Group(); root.position.x = 70;
  const shape = new THREE.Mesh(new THREE.BoxGeometry(1, 1.7, 1)); shape.position.y = .85; root.add(shape); scene.add(root, proxy);
  const av = { root, lodProxy: proxy, lodParts: [shape], lodPartVisibility: [true], setRiderHidden() {}, headTopY: () => 1.7, hipHeight: () => .5 };
  registerSeatAvatar(av);
  const car = new RemoteCar(scene, new ModelCache());
  car.modelId = 'far-seat'; car.body = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 4)); car.root.add(car.body);
  car.app = { appearance: { seat: { ...seat, position: [.3, 1.2, .2], avatarScale: .5 } } };
  const resident = { id: 'far', av, car, place: 'world', anim: 'sit', name: 'fixture', tag: { label: {}, zzz: {} } };
  others.list.set('far', resident); others.listT = 1;
  const pose = { x: 70, y: 0, z: 0, yaw: .5, c: { x: 70, z: 0, h: .5, d: true } };
  others.sample = () => pose;
  for (const method of ['renderNameTag', 'styleTitle', 'placeTag', 'fishFor', 'boatFor']) others[method] = () => {};
  others.update(.016, 0, new THREE.PerspectiveCamera(), { show: true, me: { x: 0, y: 0, z: 0 } });
  const expected = car.root.localToWorld(seatAnchor(car.body, car.app.appearance.seat));
  assert.equal(proxy.visible, true);
  assert.ok(Math.abs(proxy.position.x - expected.x) < 1e-9);
  assert.ok(Math.abs(proxy.position.z - expected.z) < 1e-9);
  assert.ok(Math.abs(proxy.position.y + .5 * proxy.scale.y - expected.y) < 1e-9);
  resident.on = 'another-driver';
  others.update(.016, 0, new THREE.PerspectiveCamera(), { show: true, me: { x: 0, y: 0, z: 0 } });
  assert.equal(proxy.visible, false);
  assert.equal(root.position.x, pose.x);
  assert.equal(root.position.z, pose.z);
});
