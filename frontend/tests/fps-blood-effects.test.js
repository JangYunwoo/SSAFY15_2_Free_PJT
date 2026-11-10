import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GreenHitEffects } from '../src/game/fps/blood-effects.js';

const hit = { targetType: 'player', x: 0, y: 2, z: 0, dx: 0, dy: 0, dz: 1, eventId: 'hit-1' };

test('emits directed droplets and clears them after their finite lifetime', () => {
  const scene = new THREE.Scene();
  const effects = new GreenHitEffects(scene);
  assert.ok(scene.children.every(mesh => mesh.instanceColor?.count === mesh.count));
  assert.equal(effects.emit(hit), true);
  const initial = effects.inspect();
  assert.ok(initial.droplets.length >= 12 && initial.droplets.length <= 22);
  assert.equal(initial.splats.length, 2);
  effects.update(0);
  assert.deepEqual(effects.inspect(), initial);
  effects.update(0.1);
  const moved = effects.inspect();
  assert.ok(moved.droplets.every(d => d.position[2] < 0));
  assert.ok(moved.droplets.some(d => d.position[1] < 2));
  effects.update(2);
  assert.deepEqual(effects.inspect(), { droplets: [], splats: [] });
  effects.dispose();
  assert.equal(scene.children.length, 0);
  effects.dispose();
});

test('rejects invalid hits and bounds repeated effects', () => {
  const effects = new GreenHitEffects(new THREE.Scene());
  for (const invalid of [null, { ...hit, x: NaN }, { ...hit, targetType: 'wall' }, { ...hit, dx: 0, dy: 0, dz: 0 }]) {
    assert.equal(effects.emit(invalid), false);
  }
  assert.deepEqual(effects.inspect(), { droplets: [], splats: [] });
  for (let i = 0; i < 100; i++) effects.emit({ ...hit, eventId: i });
  assert.ok(effects.inspect().droplets.length <= 96);
  assert.ok(effects.inspect().splats.length <= 24);
  effects.clear();
  assert.deepEqual(effects.inspect(), { droplets: [], splats: [] });
  effects.dispose();
  assert.equal(effects.emit(hit), false);
});

test('reduced motion keeps brief static impact marks', () => {
  const effects = new GreenHitEffects(new THREE.Scene(), { reducedMotion: true });
  effects.emit(hit);
  const initial = effects.inspect();
  assert.equal(initial.droplets.length, 0);
  assert.equal(initial.splats.length, 3);
  effects.update(0.1);
  assert.deepEqual(effects.inspect().splats.map(s => s.position), initial.splats.map(s => s.position));
  effects.update(0.4);
  assert.equal(effects.inspect().splats.length, 0);
  effects.dispose();
});
