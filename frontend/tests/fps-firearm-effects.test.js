import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FirearmEffects, projectLocalEmission, resolveShotPath } from '../src/game/fps/firearm-effects.js';
import { getFirearmAppearance } from '../src/game/fps/firearm-appearance.js';
import { FpsPresentation } from '../src/game/fps/presentation.js';
import { createRifleAsset } from '../src/game/fps/rifle-view.js';
import { WEAPONS } from '../src/game/fps/weapons.js';

const shot = { type: 'shot', weaponId: 'rifle', actorId: 'self', attackId: 1, x: 0, y: 1.6, z: 0, dx: 0, dy: 0, dz: -1, distance: 15, contact: { kind: 'miss' } };
const wall = { kind: 'surface', solidId: 'north', solidKind: 'wall', nx: 0, ny: 0, nz: 1 };
function cameras(fov = 78, aspect = 16 / 9) {
  const camera = new THREE.PerspectiveCamera(fov, aspect, .05, 140), weaponCamera = new THREE.PerspectiveCamera(62, aspect, .01, 10);
  camera.position.set(0, 1.6, 0);
  return { camera, weaponCamera };
}
function source(kind = 'local', pose = { muzzle: new THREE.Vector3(.15, -.1, -.6), eject: new THREE.Vector3(.2, -.15, -.4), rotation: new THREE.Quaternion() }) {
  return { kind, view: { emissionPose: () => pose } };
}
const near = (a, b, tolerance = 1e-8) => assert.ok(new THREE.Vector3(...a).distanceTo(new THREE.Vector3(...b)) < tolerance, `${a} != ${b}`);
function emit(effects, event = shot, emitter = source(), view = cameras()) { assert.equal(effects.emit(event, emitter), true); effects.update(0, view); return effects.inspect(); }

test('local sockets preserve their displayed screen position across both camera projections', () => {
  for (const fov of [78, 58, 28]) for (const aspect of [16 / 9, 4 / 3, 21 / 9, 390 / 844]) {
    const view = cameras(fov, aspect);
    view.camera.position.set(4, 2, -8); view.camera.rotation.set(.2, 1.4, 0, 'YXZ');
    view.weaponCamera.position.set(.3, .2, 1); view.weaponCamera.rotation.set(.05, -.2, 0);
    view.weaponCamera.updateWorldMatrix(true, false);
    const point = view.weaponCamera.localToWorld(new THREE.Vector3(.15, -.1, -.6));
    const projected = projectLocalEmission(point, view.weaponCamera, view.camera);
    const expected = point.clone().project(view.weaponCamera), actual = projected.clone().project(view.camera);
    assert.ok(Math.abs(expected.x - actual.x) < 1e-8 && Math.abs(expected.y - actual.y) < 1e-8);
    const local = projected.clone().applyMatrix4(view.camera.matrixWorldInverse);
    assert.ok(Math.abs(local.z + .35) < 1e-8);
  }
  const view = cameras();
  for (const point of [new THREE.Vector3(0, 0, 1), new THREE.Vector3(NaN, 0, -.5)]) assert.equal(projectLocalEmission(point, view.weaponCamera, view.camera), null);
  assert.equal(projectLocalEmission(new THREE.Vector3(0, 0, -.5), null, view.camera), null);
});

test('bridges join the authoritative ray within 0.8m and all short or blocked paths stay direct', () => {
  const muzzle = new THREE.Vector3(.2, 1.4, -.35);
  const path = resolveShotPath(shot, { muzzle });
  assert.equal(path.bridged, true); near(path.join.toArray(), [0, 1.6, -.8]); near(path.endpoint.toArray(), [0, 1.6, -15]);
  const short = resolveShotPath({ ...shot, distance: 1 }, { muzzle }); near(short.join.toArray(), [0, 1.6, -.5]);
  for (const distance of [0, .001, .5, .8]) for (const contact of [wall, { kind: 'miss' }, { kind: 'victim' }]) {
    assert.equal(resolveShotPath({ ...shot, distance, contact }, { muzzle }).bridged, false);
  }
  for (const options of [{ muzzle, blockedByMuzzle: true }, {}, { muzzle: new THREE.Vector3(NaN, 0, 0) }]) assert.equal(resolveShotPath(shot, options).bridged, false);
  assert.equal(resolveShotPath({ ...shot, blockedByMuzzle: true }, { muzzle }).bridged, false);
  for (const invalid of [null, { ...shot, distance: -1 }, { ...shot, distance: Infinity }, { ...shot, dz: 0 }, { ...shot, x: NaN }]) assert.equal(resolveShotPath(invalid), null);
});

test('first and final streaks are nonzero and motion remains clipped and monotonic', () => {
  for (const distance of [.001, .4, 1, 15, 100]) {
    const effects = new FirearmEffects(new THREE.Scene());
    const first = emit(effects, { ...shot, distance }).tracers[0];
    assert.ok(first.headDistance > first.tailDistance);
    let previous = 0;
    for (let i = 0; i < 3; i++) {
      effects.update(first.duration / 3);
      const tracer = effects.inspect().tracers[0];
      assert.ok(tracer.headDistance >= previous && tracer.headDistance <= tracer.length);
      assert.ok(tracer.head.every(Number.isFinite)); previous = tracer.headDistance;
    }
    effects.update(100);
    if (effects.inspect().tracers.length) {
      const final = effects.inspect().tracers[0]; near(final.head, final.endpoint); assert.ok(final.headDistance > final.tailDistance);
      effects.update(.001);
    }
    assert.equal(effects.inspect().counts.tracers, 0); effects.dispose();
  }
  const effects = new FirearmEffects(new THREE.Scene());
  emit(effects); effects.update(100);
  const final = effects.inspect().tracers[0]; near(final.head, final.endpoint); assert.ok(final.headDistance > final.tailDistance);
  effects.update(.001); assert.equal(effects.inspect().counts.tracers, 0); effects.dispose();
});

test('the launch bridge stays readable for the first two frames before entering the accepted ray', () => {
  const effects = new FirearmEffects(new THREE.Scene());
  const first = emit(effects).tracers[0], bridgeLength = new THREE.Vector3(...first.start).distanceTo(new THREE.Vector3(...first.join));
  for (const dt of [.015, .015]) {
    effects.update(dt); const tracer = effects.inspect().tracers[0];
    assert.ok(tracer.headDistance < bridgeLength); assert.ok(tracer.headDistance > first.headDistance); assert.equal(tracer.tailDistance, 0);
  }
  effects.update(.01); const entered = effects.inspect().tracers[0];
  assert.ok(entered.headDistance > bridgeLength); assert.ok(Math.abs(entered.head[0]) < 1e-8); assert.ok(Math.abs(entered.head[1] - 1.6) < 1e-8);
  effects.dispose();
});

test('local casings preserve weapon-camera apparent size while world casings keep physical dimensions', () => {
  const profile = getFirearmAppearance('rifle');
  for (const fov of [78, 58, 28]) {
    const view = cameras(fov), emitter = source(), effects = new FirearmEffects(new THREE.Scene());
    const casing = emit(effects, shot, emitter, view).casings[0];
    const depth = -emitter.view.emissionPose().eject.z;
    const weaponScreenHeight = profile.casing[1] / depth * view.weaponCamera.projectionMatrix.elements[5];
    const worldScreenHeight = casing.size[1] / .35 * view.camera.projectionMatrix.elements[5];
    assert.ok(Math.abs(weaponScreenHeight - worldScreenHeight) < 1e-8); effects.dispose();
  }
  const effects = new FirearmEffects(new THREE.Scene());
  const remote = source('remote', { muzzle: new THREE.Vector3(.2, 1.5, -.4), eject: new THREE.Vector3(.2, 1.5, -.3), rotation: new THREE.Quaternion() });
  assert.deepEqual(emit(effects, shot, remote).casings[0].size, profile.casing); effects.dispose();
});

test('surface metadata alone controls normal-aligned marks and victims and legacy rays have no puff', () => {
  for (const contact of [wall, { ...wall, solidKind: 'ground', nx: 0, ny: 1, nz: 0 }, { kind: 'miss' }, { kind: 'victim', targetId: 'target' }, null]) {
    const scene = new THREE.Scene(), effects = new FirearmEffects(scene);
    const state = emit(effects, { ...shot, contact });
    assert.equal(state.impacts.length, contact?.kind === 'surface' ? 4 : 0);
    if (state.impacts.length) {
      const mark = state.impacts.find(p => p.kind === 'mark');
      const normal = new THREE.Vector3(contact.nx, contact.ny, contact.nz);
      near(new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...mark.quaternion)).toArray(), normal.toArray());
      near(mark.origin, new THREE.Vector3(0, 1.6, -15).addScaledVector(normal, .003).toArray());
      assert.equal(mark.contact.solidId, 'north');
    }
    assert.ok(scene.children.every(mesh => mesh.material.depthTest && !mesh.material.depthWrite)); effects.dispose();
  }
});

test('all eight shotgun paths retain separate contacts while a blocked shotgun emits one path', () => {
  const effects = new FirearmEffects(new THREE.Scene());
  const rays = Array.from({ length: 8 }, (_, i) => ({ ...shot, dx: (i - 3) * .01, distance: 2 + i, contact: i % 3 === 0 ? wall : i % 3 === 1 ? { kind: 'victim' } : { kind: 'miss' } }));
  const state = emit(effects, { ...shot, weaponId: 'shotgun', rays });
  assert.equal(state.tracers.length, 8); assert.equal(state.casings.length, 1); assert.equal(state.smoke.length, 3);
  assert.equal(state.impacts.filter(p => p.kind === 'mark').length, 3);
  for (let i = 0; i < 8; i++) near(state.tracers[i].endpoint, [rays[i].dx * rays[i].distance, 1.6, -rays[i].distance]);
  effects.clear();
  const blocked = emit(effects, { ...shot, weaponId: 'shotgun', distance: .3, contact: wall, blockedByMuzzle: true });
  assert.equal(blocked.tracers.length, 1); assert.equal(blocked.tracers[0].bridged, false); assert.equal(blocked.smoke.length, 0); assert.equal(blocked.impacts.filter(p => p.kind === 'mark').length, 1); effects.dispose();
});

test('remote bridge drift is bounded while valid socket details survive, and unavailable sockets retain only resolved effects', () => {
  const cases = [source('remote', { muzzle: new THREE.Vector3(.2, 1.5, -.4), eject: new THREE.Vector3(.2, 1.5, -.3), rotation: new THREE.Quaternion() }),
    source('remote', { muzzle: new THREE.Vector3(5, 1.5, -.4), eject: new THREE.Vector3(5, 1.5, -.3), rotation: new THREE.Quaternion() }),
    { kind: 'remote', view: null }, source('local', null), source('local', { muzzle: new THREE.Vector3(0, 0, 1), eject: new THREE.Vector3(0, 0, -.3), rotation: new THREE.Quaternion() })];
  for (const [index, emitter] of cases.entries()) {
    const effects = new FirearmEffects(new THREE.Scene());
    const state = emit(effects, { ...shot, contact: wall }, emitter);
    assert.equal(state.tracers[0].bridged, index === 0); assert.equal(state.casings.length, index <= 1 ? 1 : 0); assert.equal(state.smoke.length, index <= 1 ? 3 : 0);
    assert.equal(state.impacts.filter(p => p.kind === 'mark').length, 1); effects.dispose();
  }
});

test('all shipped remote firearms eject and smoke without a backward launch bridge', async () => {
  for (const id of ['rifle', 'smg', 'pistol', 'sniper', 'shotgun']) {
    const bytes = await readFile(new URL(`../public${WEAPONS[id].assetUrl}`, import.meta.url));
    const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const model = createRifleAsset(gltf).create({ world: true });
    model.root.position.set(.23, 1.05, -.28);
    model.update({ player: { vx: 0, vz: 0, yaw: 0, pitch: 0, grounded: true }, rifle: { weaponId: id, phase: 'ready' } }, {}, 0);
    const effects = new FirearmEffects(new THREE.Scene());
    const state = emit(effects, { ...shot, weaponId: id }, { kind: 'remote', view: model });
    assert.equal(state.casings.length, 1, `${id} casing`);
    assert.equal(state.smoke.length, 3, `${id} smoke`);
    const path = state.tracers[0];
    if (path.bridged) assert.ok(path.join[2] < path.start[2] - .01, `${id} bridge moves forward`);
    near(path.endpoint, [0, 1.6, -15]);
    effects.dispose(); model.dispose();
  }
  assert.equal(resolveShotPath(shot, { muzzle: new THREE.Vector3(.2, 1.4, -1.2) }).bridged, false);
});

test('emissions sample after pose updates and remain in world space under camera turns', () => {
  const view = cameras(), emitter = source(), effects = new FirearmEffects(new THREE.Scene());
  effects.emit(shot, emitter);
  const pose = emitter.view.emissionPose(); pose.muzzle.x = .3;
  effects.update(0, view);
  near(effects.inspect().tracers[0].start, projectLocalEmission(pose.muzzle, view.weaponCamera, view.camera).toArray());
  const before = effects.inspect();
  view.camera.rotation.set(.2, 2, 0); view.camera.position.set(4, 2, 1); pose.muzzle.x = -3; pose.eject.x = -3;
  effects.update(0, view);
  assert.deepEqual(effects.inspect(), before);
  effects.update(.05, view);
  assert.deepEqual(effects.inspect().tracers[0].start, before.tracers[0].start);
  assert.deepEqual(effects.inspect().casings[0].origin, before.casings[0].origin);
  assert.notDeepEqual(effects.inspect().casings[0].position, before.casings[0].position); effects.dispose();
});

test('pause freezes lifetimes and resumes from simulation delta without wall time', () => {
  const effects = new FirearmEffects(new THREE.Scene()); emit(effects, { ...shot, contact: wall }); effects.update(.01);
  const frozen = effects.inspect();
  for (const dt of [0, 0, NaN, -1]) effects.update(dt);
  assert.deepEqual(effects.inspect(), frozen);
  effects.update(.01); assert.ok(Math.abs(effects.inspect().tracers[0].age - .02) < 1e-8); effects.dispose();
});

test('reduced motion retains only restrained stationary confirmed marks and drains the queue', () => {
  const effects = new FirearmEffects(new THREE.Scene(), { reducedMotion: true });
  const state = emit(effects, { ...shot, contact: wall });
  assert.deepEqual(state.counts, { tracers: 0, casings: 0, smoke: 0, impacts: 1, beams: 0, energyImpacts: 0 }); assert.equal(state.pending, 0);
  effects.update(.2); assert.deepEqual(effects.inspect().impacts[0].position, state.impacts[0].position);
  effects.clear(); emit(effects); assert.equal(effects.inspect().counts.impacts, 0); effects.dispose();
});

test('queues and all pools stay bounded and overflow replaces oldest cosmetic work', () => {
  const effects = new FirearmEffects(new THREE.Scene()), view = cameras();
  for (let i = 0; i < 100; i++) effects.emit({ ...shot, attackId: i });
  assert.equal(effects.inspect().pending, 64); effects.update(0, view);
  assert.equal(effects.inspect().tracers[0].attackId, 36);
  for (let i = 0; i < 180; i++) {
    const rays = Array.from({ length: 8 }, () => ({ ...shot, contact: wall }));
    emit(effects, { ...shot, weaponId: 'shotgun', attackId: 100 + i, rays }, source(), view);
  }
  const state = effects.inspect();
  for (const name of ['tracers', 'casings', 'smoke', 'impacts']) assert.equal(state.counts[name], state.capacities[name]);
  assert.ok(state.tracers.every(p => p.attackId >= 264)); effects.dispose();
});

test('clear removes pending and live work and dispose detaches owned resources exactly once', () => {
  const scene = new THREE.Scene(), unrelated = new THREE.Group(); scene.add(unrelated);
  const effects = new FirearmEffects(scene); emit(effects, { ...shot, contact: wall }); effects.emit(shot);
  const resources = scene.children.filter(node => node !== unrelated).flatMap(mesh => [mesh, mesh.geometry, mesh.material]);
  let disposals = 0; resources.forEach(resource => resource.addEventListener('dispose', () => disposals++));
  effects.clear(); effects.clear(); assert.equal(effects.inspect().pending, 0); assert.ok(Object.values(effects.inspect().counts).every(count => count === 0));
  effects.update(1); assert.ok(Object.values(effects.inspect().counts).every(count => count === 0));
  emit(effects); effects.dispose(); effects.dispose(); effects.update(1); assert.equal(effects.emit(shot), false);
  assert.equal(disposals, resources.length); assert.deepEqual(scene.children, [unrelated]);
});

test('invalid input allocates nothing, zero distance stays finite and nonfirearms remain separate', () => {
  const scene = new THREE.Scene(), effects = new FirearmEffects(scene);
  for (const event of [null, { ...shot, type: 'hit' }, ...['bat', 'whip', 'flamethrower', 'unknown'].map(weaponId => ({ ...shot, weaponId })), { ...shot, x: NaN }, { ...shot, dz: 0 }]) assert.equal(effects.emit(event), false);
  assert.equal(scene.children.length, 0);
  const state = emit(effects, { ...shot, distance: 0, contact: wall }, { kind: 'remote', view: null });
  assert.equal(state.tracers.length, 0); assert.ok(state.impacts.every(p => p.position.every(Number.isFinite))); effects.dispose();
});

test('seeded casing and smoke motion is repeatable and five appearances preserve distinct shells and audio', () => {
  const a = new FirearmEffects(new THREE.Scene()), b = new FirearmEffects(new THREE.Scene());
  emit(a); emit(b); a.update(.05); b.update(.05); assert.deepEqual(a.inspect(), b.inspect()); a.dispose(); b.dispose();
  assert.equal(getFirearmAppearance('bat'), null);
  assert.notEqual(getFirearmAppearance('shotgun').casingColor, getFirearmAppearance('rifle').casingColor);
  assert.ok(getFirearmAppearance('sniper').casing[1] > getFirearmAppearance('smg').casing[1]);
  assert.equal(new Set(['rifle', 'smg', 'pistol', 'sniper', 'shotgun'].map(id => getFirearmAppearance(id).sound[1])).size, 5);
});

test('local and remote presentation route accepted firearm events through one effects owner', () => {
  const received = [], local = { consume() {} }, remote = { consume() {} };
  const presentation = { penetrations: { consume() {} }, projectiles: { consume() {} }, rifleView: local, shots: { emit: (event, source) => received.push({ event, source }) }, blood: { emit() {} }, flames: { emit() {} },
    targets: new Map(), duelActors: new Map([['other', { rifleView: remote }]]), tone() {}, shotSound() {} };
  presentation.consume = events => FpsPresentation.prototype.consume.call(presentation, events);
  FpsPresentation.prototype.consumeDuel.call(presentation, [shot, { ...shot, actorId: 'other' }, { ...shot, actorId: 'missing' }, { ...shot, weaponId: 'bat' }], 'self');
  assert.equal(received.length, 3); assert.equal(received[0].source.kind, 'local'); assert.equal(received[0].source.view, local);
  assert.equal(received[1].source.kind, 'remote'); assert.equal(received[1].source.view, remote); assert.equal(received[2].source.view, null);
});

test('revolver emits tracer and smoke without ejecting a casing', () => {
  const effects = new FirearmEffects(new THREE.Scene());
  const result = emit(effects, { ...shot, weaponId: 'revolver' });
  assert.equal(result.casings.length, 0);
  assert.equal(result.tracers.length, 1);
  assert.ok(result.smoke.length > 0);
  effects.dispose();
});
