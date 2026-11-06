import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createFpsWorld, FIXED_DT } from '../src/game/fps/core.js';
import { createFpsDuel } from '../src/game/fps/duel.js';
import { FpsDuelClient } from '../src/game/fps/duel-client.js';
import { createRifleAsset } from '../src/game/fps/rifle-view.js';
import { createProjectilePoseClock } from '../src/game/fps/projectile-pose.js';
import { TrajectoryView } from '../src/game/fps/trajectory-view.js';
import { FpsPresentation } from '../src/game/fps/presentation.js';
import { WEAPONS, lookSensitivity } from '../src/game/fps/weapons.js';

const floor = { id: 'floor', x: 0, y: -.3, z: 0, width: 40, height: .6, depth: 40 };
const wall = { id: 'thin-wall', x: 0, y: 2, z: -2, width: 8, height: 5, depth: .015 };
const arena = (solids = [floor]) => ({ spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids, targets: [] });
const releaseTicks = Math.ceil(WEAPONS.lob_bomb.projectile.throw.releaseSeconds / FIXED_DT);
async function world(t, map = arena()) {
  const w = await createFpsWorld(map); t.after(() => w.dispose()); w.addPlayer('a'); w.resetPlayer('a', undefined, 'lob_bomb');
  for (let i = 0; i < 30; i++) w.step();
  return w;
}
function advance(w, ticks, input) {
  const events = [];
  for (let i = 0; i < ticks; i++) events.push(...w.step(input === undefined ? {} : { a: input }).events);
  return events;
}
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-6, `${message || ''} ${a} != ${b}`);

test('bomb remains prepared through a long hold and missing frames and commits exactly once on release', async t => {
  const w = await world(t), initial = w.player('a').rifle.reserve;
  advance(w, 1200, { fireHeld: true }); advance(w, 240);
  assert.equal(w.player('a').rifle.phase, 'preparing'); assert.equal(w.player('a').rifle.throwProgress, .28);
  assert.equal(w.player('a').rifle.reserve, initial); assert.equal(w.player('a').stats.shots, 0);
  assert.deepEqual(w.snapshot().projectiles, []);
  const events = advance(w, releaseTicks, { fireHeld: false, yaw: .7, pitch: .4 });
  assert.equal(events.filter(e => e.type === 'shot').length, 1);
  assert.equal(w.player('a').rifle.throwReleased, true); assert.equal(w.player('a').rifle.throwProgress, .4);
  assert.equal(w.player('a').rifle.reserve, initial - 1);
  advance(w, 240, { fireHeld: false }); assert.equal(w.player('a').stats.shots, 1);
});

test('a short bomb click commits its release aim and ignores later aim changes during the forward swing', async t => {
  const w = await world(t);
  w.step({ a: { fireHeld: true, yaw: 0, pitch: 0 } });
  w.step({ a: { fireHeld: false, yaw: .8, pitch: .3 } });
  const events = advance(w, releaseTicks - 1, { fireHeld: false, yaw: -1, pitch: -.2 });
  const shot = events.find(e => e.type === 'shot'); assert.ok(shot);
  near(shot.dx, -Math.sin(.8) * Math.cos(.3)); near(shot.dy, Math.sin(.3));
  assert.equal(w.snapshot().projectiles[0].ageTicks, 0);
});

test('cancel, reload, switch, pause, death and reset cancel holding and committed bomb gestures without spending', async t => {
  for (const committed of [false, true]) for (const action of ['cancel', 'switch', 'pause', 'death', 'reset']) {
    const w = await world(t); advance(w, 30, { fireHeld: true });
    if (committed) advance(w, releaseTicks - 1, { fireHeld: false });
    const ammo = w.player('a').rifle.reserve;
    if (action === 'cancel') w.step({ a: { fireCancelled: true } });
    if (action === 'reload') w.step({ a: { reloadPressed: true } });
    if (action === 'switch') w.step({ a: { weaponId: 'rifle' } });
    if (action === 'pause') w.cancelPreparedAttacks();
    if (action === 'death') w.setAlive('a', false);
    if (action === 'reset') w.resetPlayer('a');
    advance(w, 90, { fireHeld: false });
    assert.equal(w.player('a').stats.shots, 0, `${action}/${committed}`);
    assert.equal(w.player('a').inventory.lob_bomb.reserve, ammo); assert.equal(w.snapshot().projectiles.length, 0);
  }
});

test('empty bomb inventory rejects preview and preparation and release rechecks depleted ammunition', async t => {
  const w = await world(t), empty = w.checkpoint('a'); empty.arsenal.inventory.lob_bomb.reserve = 0; w.restore('a', empty);
  assert.equal(w.previewTrajectory('a', { fireHeld: true }), null);
  assert.equal(w.step({ a: { fireHeld: true } }).events.find(e => e.type === 'empty')?.weaponId, 'lob_bomb');
  assert.equal(w.player('a').rifle.phase, 'ready');
  w.resetPlayer('a'); w.step({ a: { fireHeld: true } }); advance(w, releaseTicks - 1, { fireHeld: false });
  const depleted = w.checkpoint('a'); depleted.arsenal.inventory.lob_bomb.reserve = 0; w.restore('a', depleted);
  w.step(); assert.equal(w.player('a').stats.shots, 0); assert.equal(w.player('a').rifle.phase, 'ready');
});

test('bomb hold ignores reload and never exposes a trajectory', async t => {
  const w = await world(t); advance(w, 240, { fireHeld: true });
  assert.equal(w.previewTrajectory('a', { fireHeld: true }), null);
  w.step({ a: { fireHeld: true, reloadPressed: true } });
  assert.equal(w.player('a').rifle.phase, 'preparing');
  assert.equal(w.player('a').rifle.reserve, 15);
  advance(w, releaseTicks, { fireHeld: false });
  assert.equal(w.player('a').rifle.reserve, 14);
});

test('checkpoint copies hold state and movement prediction never advances or commits it', async t => {
  const w = await world(t); advance(w, 20, { fireHeld: true });
  const checkpoint = w.checkpoint('a'); checkpoint.arsenal.pendingThrow.ticks = 999;
  assert.notEqual(w.checkpoint('a').arsenal.pendingThrow.ticks, 999);
  const expected = w.checkpoint('a').arsenal;
  for (let i = 0; i < 60; i++) w.step({ a: { fireHeld: false, reloadPressed: true, fireCancelled: true } }, { weapons: false });
  assert.deepEqual(w.checkpoint('a').arsenal, expected); assert.equal(w.player('a').stats.shots, 0);
});

async function duel(t) {
  const d = await createFpsDuel({ arena: arena() }); t.after(() => d.dispose()); d.join('a', 'a'); d.join('b', 'b'); let seq = 0;
  const send = input => d.submitInput('a', { epoch: 1, lifeId: d.snapshot().players[0].lifeId, seq: seq++, ...input });
  send({ weaponId: 'lob_bomb' }); for (let i = 0; i < 61; i++) d.step();
  return { d, send };
}

test('queued bomb taps retain the latest complete release and its aim without invented hold time', async t => {
  for (const heldFirst of [false, true]) {
    const { d, send } = await duel(t);
    if (heldFirst) { send({ fireHeld: true }); d.step(); for (let i = 0; i < 180; i++) d.step(); }
    for (let i = 0; i < 120; i++) send({ fireHeld: i % 2 === 0, yaw: i * .01, pitch: .2 });
    for (let i = 0; i < 24; i++) d.step();
    const state = d.snapshot(), shots = state.events.filter(e => e.type === 'shot');
    assert.equal(shots.length, 1); near(shots[0].dx, -Math.sin(1.19) * Math.cos(.2));
    assert.equal(state.players[0].actor.rifle.reserve, 14); assert.equal(state.players[0].ack, heldFirst ? 121 : 120);
  }
});

test('queued release of an authoritative bomb hold survives a long neutral tail and cancellation wins', async t => {
  for (const cancel of [false, true]) {
    const { d, send } = await duel(t); send({ fireHeld: true }); d.step();
    for (let i = 0; i < 120; i++) send({ fireHeld: false, yaw: i === 0 ? .7 : 1.2, fireCancelled: cancel && i === 0 });
    for (let i = 0; i < 24; i++) d.step();
    const shots = d.snapshot().events.filter(e => e.type === 'shot'); assert.equal(shots.length, cancel ? 0 : 1);
    if (!cancel) near(shots[0].dx, -Math.sin(.7));
  }
});

test('online bomb never exposes a trajectory preview', async t => {
  const w = await world(t); const client = new FpsDuelClient({ now: () => 100 });
  client.world = w; client.session = { playerId: 'a' }; client.connected = true;
  client.accept({ epoch: 1, tick: 1, phase: 'playing', projectiles: [], players: [{ id: 'a', connected: true, hp: 100, lifeId: 1, ack: 0, actor: w.player('a'), checkpoint: w.checkpoint('a') }] });
  client.advance({ fireHeld: true, weaponId: 'lob_bomb', yaw: .2, pitch: .1 });
  assert.equal(client.previewTrajectory({ fireHeld: true }), null);
  assert.deepEqual(w.snapshot().projectiles, []);
});

test('presentation clocks fill the 20 Hz gaps but never invent bomb release, and reset for a new gesture', () => {
  const clock = createProjectilePoseClock();
  const hold = { weaponId: 'lob_bomb', phase: 'preparing', gestureId: '1:10', throwProgress: .1, throwReleased: false };
  clock.sample(hold, 0); const one = clock.sample(hold, 1 / 60), two = clock.sample(hold, 1 / 60);
  assert.ok(one.throwProgress > .1 && two.throwProgress > one.throwProgress);
  for (let i = 0; i < 200; i++) assert.ok(clock.sample(hold, 1 / 60).throwProgress <= .28);
  const forward = { ...hold, phase: 'throwing', throwProgress: .38 };
  clock.sample(forward, 0); for (let i = 0; i < 20; i++) { const pose = clock.sample(forward, .05); assert.ok(pose.throwProgress < .4); assert.equal(pose.throwReleased, false); }
  const release = clock.sample({ ...forward, throwReleased: true, throwProgress: .4 }, 1 / 60);
  assert.equal(release.throwReleased, true); assert.equal(release.throwProgress, .4);
  const recovery = clock.sample({ ...forward, throwReleased: true, throwProgress: .4 }, 1 / 60); assert.ok(recovery.throwProgress > .4);
  assert.equal(clock.sample({ ...hold, gestureId: '2:10', throwProgress: 0 }, 1 / 60).throwProgress, 0);
  const bow = { weaponId: 'bow', phase: 'charging', gestureId: '1:20', chargeProgress: .3 };
  clock.sample(bow, 0); assert.ok(clock.sample(bow, 1 / 60).chargeProgress > .3);
  clock.sample({ ...bow, phase: 'ready' }, 0); assert.equal(clock.sample(bow, 1 / 60).chargeProgress, .3);
});

test('bomb-v4 hold and bow-v2 draw animate smoothly in both views and authoritative release controls visibility', async () => {
  for (const id of ['lob_bomb', 'bow']) {
    const bytes = await readFile(new URL(`../public${WEAPONS[id].assetUrl}`, import.meta.url));
    const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const asset = createRifleAsset(gltf), models = [asset.create({ weaponId: id }), asset.create({ weaponId: id, world: true })];
    for (const model of models) {
      const frame = { player: { yaw: 0, pitch: .4, vx: 0, vz: 0, grounded: true, alive: true }, rifle: { weaponId: id, phase: id === 'bow' ? 'charging' : 'preparing', gestureId: '1:1', throwProgress: .1, chargeProgress: .2, throwReleased: false } };
      model.update(frame, {}, 0); const initial = model.inspect().animation;
      model.update(frame, {}, 1 / 60); const next = model.inspect().animation;
      assert.ok(id === 'bow' ? next.drawProgress > initial.drawProgress : next.throwTime > initial.throwTime);
      if (id === 'lob_bomb') {
        frame.rifle = { ...frame.rifle, phase: 'throwing', throwProgress: .4, throwReleased: true };
        model.update(frame, {}, 1 / 60); assert.equal(model.inspect().animation.weaponVisible, false);
      }
      model.update(frame, { fireCancelled: true }, 1 / 60); assert.equal(model.inspect().animation.weaponVisible, true);
      model.dispose();
    }
  }
});

test('trajectory renderer uses depth, draws only sampled segments, clears on cancellation and releases resources', () => {
  const scene = new THREE.Scene(), view = new TrajectoryView(scene);
  const trajectory = { weaponId: 'lob_bomb', points: [{ x: 0, y: 1.6, z: 0, time: 0 }, { x: 0, y: 1, z: -2, time: .2 }], firstContact: { position: { x: 0, y: 1, z: -2 }, normal: { x: 0, y: 0, z: 1 }, solidId: 'wall', time: .2 } };
  view.update(trajectory); assert.equal(view.inspect().pointCount, 2); assert.equal(view.marker.visible, true);
  assert.ok(view.line.material.depthTest && view.marker.material.depthTest); assert.deepEqual(view.inspect().points, trajectory.points);
  view.update(null); assert.equal(view.inspect().visible, false); assert.equal(view.marker.visible, false); assert.equal(view.inspect().pointCount, 0);
  view.dispose(); assert.equal(scene.children.length, 0);
});

test('positive aim pitch points the remote weapon upward and bomb aiming keeps the existing sensitivity and FOV', () => {
  const model = { root: new THREE.Group(), torso: new THREE.Group(), head: new THREE.Group(), hat: new THREE.Group(), legs: [], hands: [], weapon: new THREE.Group(), target: new THREE.Vector3(), life: 1,
    rifleView: { update() {}, flash: { visible: false } } };
  const presentation = { duelActors: new Map([['remote', model]]), reducedMotion: false };
  FpsPresentation.prototype.syncDuelPlayers.call(presentation, [{ id: 'remote', hp: 100, connected: true, lifeId: 1,
    actor: { player: { x: 0, y: 0, z: 0, yaw: 0, pitch: .5, stance: 'standing' }, rifle: { weaponId: 'bow', phase: 'charging', chargeProgress: .5 } } }], 'self', 1 / 60);
  const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(model.weapon.quaternion);
  assert.ok(direction.y > 0); near(direction.y, Math.sin(.5));
  assert.equal(lookSensitivity({ weaponId: 'lob_bomb', phase: 'preparing' }, false), .002);
  assert.equal(lookSensitivity({ weaponId: 'lob_bomb', phase: 'preparing' }, true), .002);
  assert.equal(WEAPONS.lob_bomb.aimFov, 78);
});
