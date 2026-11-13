import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWeaponViews } from '../src/game/fps/rifle-view.js';

const asset = (id, created) => ({ create(options) { created.push([id, options.world ? 'world' : 'local']); const root = new THREE.Group(); root.name = id;
  return { root, flash: { visible: false }, setReducedMotion() {}, consume() {}, cancelPreparedAnimation() {}, handPose: () => null, emissionPose: () => null, update: () => .5, inspect: () => ({ id }), reset() {}, dispose() { root.removeFromParent(); } }; } });
const snapshot = weaponId => ({ player: { x: 0, y: 0, z: 0, vx: 0, vz: 0, alive: true }, rifle: { weaponId, phase: 'ready' } });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

test('lazy weapons show empty hands until the model arrives, then swap in', async () => {
  const created = [], loads = [];
  let release;
  const views = createWeaponViews({ rifle: asset('rifle', created) }, { load: id => { loads.push(id); return new Promise(resolve => { release = () => resolve(asset(id, created)); }); }, allowed: ['rifle', 'bow'] });
  const local = views.create(), remote = views.create({ world: true, loadoutOnly: true });
  local.update(snapshot('bow'));
  remote.update(snapshot('bow'));
  await flush();
  assert.deepEqual(loads, ['bow'], 'one download per weapon');
  assert.equal(local.flash.visible, false);
  assert.equal(local.handPose(), null);
  assert.equal(local.emissionPose('bow'), null);
  assert.ok(Number.isFinite(local.update(snapshot('bow'))));
  release(); await flush();
  // The local rig adopts every loaded weapon like eager loading did.
  assert.ok(created.some(([id, kind]) => id === 'bow' && kind === 'local'));
  assert.equal(local.update(snapshot('bow')), .5);
  assert.equal(remote.update(snapshot('bow')), .5);
  assert.ok(views.loaded('bow'));
  views.preload(['bow', 'laser_not_allowed']);
  assert.deepEqual(loads, ['bow']);
  local.dispose(); remote.dispose();
});

test('a failed weapon download keeps the placeholder and can retry later', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let attempts = 0;
  const views = createWeaponViews({ rifle: asset('rifle', []) }, { load: () => { attempts++; return Promise.reject(new Error('offline')); } });
  const view = views.create();
  view.update(snapshot('bow'));
  for (let i = 0; i < 10; i++) await Promise.resolve();
  views.preload(['bow']);
  assert.equal(attempts, 1);
  t.mock.timers.tick(5000);
  views.preload(['bow']);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(attempts, 2);
  assert.equal(view.update(snapshot('bow')) >= 0, true);
  view.dispose();
});
