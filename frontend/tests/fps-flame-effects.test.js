import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FlameEffects, BurningEffects } from '../src/game/fps/flame-effects.js';
const shot = { weaponId: 'flamethrower', x: 0, y: 2, z: 0, dx: 0, dy: 0, dz: 1, distance: 2 };
const empty = { flames: [], sparks: [], smoke: [], contacts: [], pending: 0 };
const view = muzzle => ({ emissionPose: () => ({ muzzle }) });

test('burn flames persist from snapshots, follow victims, and disappear at death or expiry', () => {
  const scene = new THREE.Scene(), effects = new BurningEffects(scene);
  const victim = { id: 'victim', generation: 1, x: 0, y: 0, z: -3, height: 1.8, radius: .33, burn: { remainingSeconds: 3 } };
  effects.sync([victim]);
  effects.update(.5);
  assert.equal(effects.inspect().length, 1);
  assert.equal(scene.getObjectByName('fps-flame-burning').count, 8);
  effects.sync([{ ...victim, x: 4, burn: { remainingSeconds: 2.5 } }]);
  assert.deepEqual(effects.inspect()[0].position, [4, 0, -3]);
  const matrix = new THREE.Matrix4(); scene.children[0].getMatrixAt(0, matrix);
  assert.ok(new THREE.Vector3().setFromMatrixPosition(matrix).x > 3.5);
  for (const state of [{ ...victim, alive: false }, { ...victim, burn: null }, { ...victim, burn: { remainingSeconds: 0 } }, { ...victim, x: NaN }]) {
    effects.sync([state]); assert.deepEqual(effects.inspect(), []); assert.equal(scene.children[0].count, 0);
  }
  effects.sync([{ ...victim, generation: 2 }]);
  assert.equal(effects.inspect()[0].generation, 2);
  effects.clear(); assert.equal(scene.children.length, 0); assert.deepEqual(effects.inspect(), []);
  effects.sync([victim]); effects.dispose(); effects.sync([victim]);
  assert.equal(scene.children.length, 0);
});

test('burn cues respect reduced motion and bounded geometry under repeated snapshots', () => {
  const scene = new THREE.Scene(), effects = new BurningEffects(scene, { reducedMotion: true });
  const victims = Array.from({ length: 100 }, (_, id) => ({ id, x: id, y: 0, z: 0, height: 1.8, radius: .33, burn: { remainingSeconds: 3 } }));
  effects.sync(victims);
  const mesh = scene.children[0], initial = Array.from(mesh.instanceMatrix.array), phases = Array.from(mesh.geometry.getAttribute('instancePhase').array);
  for (let i = 0; i < 20; i++) { effects.sync(victims); effects.update(.1); }
  assert.equal(scene.children.length, 1);
  assert.equal(mesh.count, 256);
  assert.deepEqual(Array.from(mesh.instanceMatrix.array), initial);
  assert.deepEqual(Array.from(mesh.geometry.getAttribute('instancePhase').array), phases);
  effects.dispose();
});

test('sprites stay inside endpoint and expire', () => {
  const scene = new THREE.Scene(); const effects = new FlameEffects(scene);
  effects.emit({ ...shot, dy: .4, contact: { kind: 'surface', nx: 0, ny: 0, nz: -1 } });
  assert.ok(effects.inspect().contacts.length);
  for (const dt of [0, .1, .1]) {
    effects.update(dt);
    for (const p of [effects.inspect().flames, effects.inspect().sparks, effects.inspect().smoke].flat()) {
      const axis = new THREE.Vector3(0, 0, 1);
      assert.ok(new THREE.Vector3().fromArray(p.end).sub(new THREE.Vector3().fromArray(p.position)).dot(axis) + 1e-7 >= p.radius);
    }
  }
  effects.update(1); assert.deepEqual(effects.inspect(), empty);
  effects.dispose(); assert.equal(scene.children.length, 0);
});

test('only valid surface contacts leave soot', () => {
  const effects = new FlameEffects(new THREE.Scene());
  for (const contact of [{ kind: 'miss' }, { kind: 'victim', nx: 0, ny: 0, nz: -1 }, { kind: 'surface', nx: NaN, ny: 0, nz: -1 }, { kind: 'surface', nx: 0, ny: 0, nz: 0 }]) {
    effects.emit({ ...shot, contact }); assert.equal(effects.inspect().contacts.length, 0);
  }
  effects.emit({ ...shot, contact: { kind: 'surface', nx: 0, ny: 0, nz: -1 } }); assert.ok(effects.inspect().contacts.length);
  effects.dispose();
});

test('local and remote muzzle poses resolve on update, with safe fallbacks', () => {
  const effects = new FlameEffects(new THREE.Scene());
  const camera = new THREE.PerspectiveCamera(75, 1, .1, 100); const weaponCamera = camera.clone();
  camera.position.set(0, 2, 0); camera.rotation.y = Math.PI; camera.updateMatrixWorld(); weaponCamera.updateMatrixWorld();
  effects.emit(shot, { kind: 'local', view: view(new THREE.Vector3(.2, -.1, -.5)) });
  assert.equal(effects.inspect().pending, 1); effects.update(0, { camera, weaponCamera });
  assert.ok(Math.abs(effects.inspect().flames[0].origin[2] - .35) < .001);
  effects.clear(); effects.emit(shot, { kind: 'remote', view: view(new THREE.Vector3(.1, 2, .2)) }); effects.update(0, {});
  assert.deepEqual(effects.inspect().flames[0].origin, [.1, 2, .2]);
  effects.clear(); effects.emit(shot, { kind: 'remote', view: view(new THREE.Vector3(.2, 1.6, 1.2)) }); effects.update(0, {});
  assert.deepEqual(effects.inspect().flames[0].origin, [.2, 1.6, 1.2]);
  for (const [event, source] of [[shot, { kind: 'local', view: view(new THREE.Vector3(0, 0, 1)) }], [shot, { kind: 'remote', view: view(new THREE.Vector3(10, 2, 0)) }], [{ ...shot, blockedByMuzzle: true }, { kind: 'remote', view: view(new THREE.Vector3(.1, 2, .2)) }], [shot, { kind: 'remote', view: null }]]) {
    effects.clear(); effects.emit(event, source); effects.update(0, { camera, weaponCamera });
    assert.ok(Math.abs(effects.inspect().flames[0].origin[2] - .7) < 1e-9);
  }
  effects.dispose();
});

test('invalid events, overflow, clear and dispose', () => {
  const scene = new THREE.Scene(); const effects = new FlameEffects(scene);
  for (const pulse of [null, { ...shot, weaponId: 'rifle' }, { ...shot, x: NaN }, { ...shot, dz: 0 }, { ...shot, distance: .4 }, { ...shot, distance: Infinity }, { ...shot, dx: 1e308 }]) assert.equal(effects.emit(pulse), false);
  for (let i = 0; i < 100; i++) effects.emit(shot, { kind: 'remote', view: null });
  assert.ok(effects.inspect().pending <= 64); effects.update(0, {});
  const s = effects.inspect(); assert.ok(s.flames.length <= 160 && s.sparks.length <= 32 && s.smoke.length <= 48);
  effects.emit(shot, { kind: 'remote', view: null }); effects.clear(); assert.deepEqual(effects.inspect(), empty); assert.equal(scene.children.length, 0);
  assert.equal(effects.emit(shot), true); effects.dispose(); effects.dispose(); assert.equal(effects.emit(shot), false);
});

test('reduced motion cues stay static and omit moving smoke and sparks', () => {
  const effects = new FlameEffects(new THREE.Scene(), { reducedMotion: true }); effects.emit({ ...shot, distance: 100 });
  const initial = effects.inspect(); assert.equal(initial.flames.length, 3); assert.equal(initial.sparks.length, 0); assert.equal(initial.smoke.length, 0);
  const phases = Array.from(effects.pools.flames.mesh.geometry.getAttribute('instancePhase').array);
  effects.update(.1); assert.deepEqual(effects.inspect().flames.map(p => p.position), initial.flames.map(p => p.position));
  assert.deepEqual(Array.from(effects.pools.flames.mesh.geometry.getAttribute('instancePhase').array), phases);
  effects.update(.3); assert.deepEqual(effects.inspect(), empty); effects.dispose();
});


test('glancing particles respect the surface plane and soot lies on it', () => {
  const scene = new THREE.Scene(); const effects = new FlameEffects(scene);
  const normal = new THREE.Vector3(-1, 0, 0);
  effects.emit({ ...shot, dx: .2, contact: { kind: 'surface', nx: -1, ny: 0, nz: 0 } });
  for (const dt of [0, .1, .1]) {
    effects.update(dt);
    const state = effects.inspect();
    for (const p of [...state.flames, ...state.sparks, ...state.smoke]) {
      assert.ok(new THREE.Vector3().fromArray(p.position).sub(new THREE.Vector3().fromArray(p.end)).dot(normal) + 1e-7 >= p.radius);
    }
    const p = state.contacts[0];
    assert.ok(Math.abs(new THREE.Vector3().fromArray(p.position).sub(new THREE.Vector3().fromArray(p.end)).dot(normal) - .005) < 1e-7);
  }
  const mesh = scene.getObjectByName('fps-flame-contacts');
  const matrix = new THREE.Matrix4(); mesh.getMatrixAt(0, matrix);
  assert.ok(new THREE.Vector3(0, 0, 1).transformDirection(matrix).dot(normal) > .999);
  effects.clear();
  effects.emit({ ...shot, distance: 9, contact: { kind: 'surface', nx: 0, ny: 0, nz: -1 } });
  assert.equal(effects.inspect().contacts.length, 0);
  effects.dispose();
});
