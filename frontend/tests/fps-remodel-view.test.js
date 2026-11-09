// @covers ../public/fps-assets/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRifleAsset, createWeaponViews } from '../src/game/fps/rifle-view.js';
import { createRifleMotion, reloadLabel } from '../src/game/fps/rifle-motion.js';
import { ProjectileViews } from '../src/game/fps/projectile-view.js';
import { WEAPONS, WEAPON_IDS } from '../src/game/fps/weapons.js';

const frame = (weaponId, phase = 'ready', extra = {}) => ({ player: { vx: 0, vz: 0, yaw: .37, pitch: -.15, grounded: true, alive: true }, rifle: { weaponId, phase, magazine: 3, reloadProgress: 0, ...extra } });
async function asset(id) {
 const bytes = await readFile(new URL(`../public${WEAPONS[id].assetUrl}`, import.meta.url));
 const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
 return createRifleAsset(gltf);
}
const shot = (charge, id = 'arrow-1') => ({ type: 'shot', weaponId: 'bow', projectileId: id, charge });

test('partial and full bow release start at the observed draw and relax continuously for local and remote views', async () => {
 for (const charge of [1 / 108, .35, 1]) {
  const factory = await asset('bow');
  const models = [factory.create({ weaponId: 'bow' }), factory.create({ weaponId: 'bow', world: true })];
  for (const view of models) {
   view.update(frame('bow', 'charging', { chargeProgress: charge }), {}, 0);
   const drawn = view.inspect().parts;
   view.consume([shot(charge)]); view.update(frame('bow'), {}, 0);
   let inspection = view.inspect();
   assert.equal(inspection.animation.drawProgress, charge); assert.equal(inspection.animation.bowRelease.charge, charge);
   assert.equal(inspection.animation.arrowVisible, false); assert.equal(inspection.motionPhase, 'releasing');
   for (const part of ['bow_draw', 'bow_limb_upper', 'bow_limb_lower', 'bowstring_top', 'bowstring_bottom']) assert.deepEqual(inspection.parts[part], drawn[part]);
   let previous = charge;
   for (let i = 0; i < 23; i++) {
    view.update(frame('bow'), {}, .01); inspection = view.inspect();
    assert.ok(inspection.animation.drawProgress < previous); assert.ok(inspection.animation.drawProgress > 0); previous = inspection.animation.drawProgress;
    assert.equal(inspection.animation.arrowVisible, false);
   }
   view.update(frame('bow'), {}, .011); inspection = view.inspect();
   assert.equal(inspection.animation.drawProgress, 0); assert.equal(inspection.animation.bowRelease, null); assert.equal(inspection.animation.arrowVisible, true);
   assert.ok(inspection.parts.action_pivot.position.every(value => Math.abs(value) < 1e-7));
  }
  for (const field of ['position', 'quaternion', 'scale']) assert.deepEqual(models[0].inspect().parts.bow_draw[field], models[1].inspect().parts.bow_draw[field]);
  for (const view of models) view.dispose();
 }
});

test('bow feedback latches raw charge without jumping past the rendered draw and bounds duplicate identities', async () => {
 const view = (await asset('bow')).create({ weaponId: 'bow' });
 view.update(frame('bow', 'charging', { chargeProgress: .2 }), {}, 0);
 view.consume([shot(.3)]); view.update(frame('bow'), {}, 0);
 assert.equal(view.inspect().animation.bowRelease.charge, .3); assert.equal(view.inspect().animation.drawProgress, .2);
 view.update(frame('bow'), {}, .04); const before = view.inspect().animation;
 view.consume([shot(.3)]); view.update(frame('bow'), {}, 0);
 assert.deepEqual(view.inspect().animation, before, 'duplicate event must not restart visual recovery');
 view.update(frame('bow'), {}, 10, false); assert.deepEqual(view.inspect().animation, before, 'inactive recovery stops its timer');
 for (let i = 0; i < 100; i++) view.consume([shot(.5, `arrow-${i + 2}`)]);
 assert.equal(view.inspect().animation.recentProjectiles, 64);
 view.reset(); assert.equal(view.inspect().animation.bowRelease, null); assert.equal(view.inspect().animation.recentProjectiles, 0); assert.equal(view.inspect().animation.arrowVisible, true);
 view.dispose();
});

test('reload, switch, cancellation, death and renewed draw clear a bow release without affecting the camera', async () => {
 const view = (await asset('bow')).create({ weaponId: 'bow' });
 const camera = new THREE.PerspectiveCamera(62, 16 / 9, .01, 100);
 camera.position.set(1, 2, 3); camera.rotation.set(-.15, .37, 0, 'YXZ'); camera.add(view.root); camera.updateMatrixWorld(true);
 const matrix = camera.matrixWorld.toArray(), projection = camera.projectionMatrix.toArray();
 for (const interruption of ['reloading', 'switching', 'cancel', 'pause', 'disconnect', 'death', 'charging']) {
  view.reset(); view.update(frame('bow', 'charging', { chargeProgress: .4 }), {}, 0); view.consume([shot(.4)]);
  const snapshot = frame('bow', ['cancel', 'pause', 'disconnect', 'death'].includes(interruption) ? 'ready' : interruption, { chargeProgress: .1 });
  if (interruption === 'switching') snapshot.rifle.transition = { fromId: 'bow', toId: 'rifle', progress: .2 };
  if (interruption === 'death') snapshot.player.alive = false;
  const cancelled = ['cancel', 'pause', 'disconnect'].includes(interruption);
  view.update(snapshot, { aimHeld: true, fireCancelled: cancelled }, .02, !['pause', 'disconnect'].includes(interruption));
  assert.equal(view.inspect().animation.bowRelease, null, interruption); assert.equal(view.inspect().animation.arrowVisible, true, interruption);
  camera.updateMatrixWorld(true); assert.deepEqual(camera.matrixWorld.toArray(), matrix); assert.deepEqual(camera.projectionMatrix.toArray(), projection); assert.equal(camera.fov, 62);
  view.consume([shot(.4)]); view.update(frame('bow'), {}, 0);
  assert.equal(view.inspect().animation.bowRelease, null, 'a duplicate cannot revive a cancelled release');
 }
 view.dispose();
});

test('throw samples the authoritative marker and shows its replacement during the low recovery pose', async () => {
 for (const id of ['ricochet_disc', 'lob_bomb']) {
  const factory = await asset(id), local = factory.create({ weaponId: id }), remote = factory.create({ weaponId: id, world: true }), reduced = factory.create({ weaponId: id, reducedMotion: true });
  for (const progress of [0, .2, .399, .4, .55, .719, .72, .85, 1]) {
   const snapshot = frame(id, 'throwing', { throwProgress: progress, throwReleased: progress >= .4 });
   for (const view of [local, remote, reduced]) {
    view.update(snapshot, {}, 0); const inspection = view.inspect();
    assert.ok(Math.abs(inspection.animation.throwTime - (view===reduced?0:progress)) < 1e-7);
    assert.equal(inspection.animation.weaponVisible, progress < .4 || progress >= .72);
   }
   for (const field of ['position', 'quaternion', 'scale']) assert.deepEqual(local.inspect().parts.action_pivot[field], remote.inspect().parts.action_pivot[field]);
   if (progress === .2) assert.ok(new THREE.Vector3(...reduced.inspect().parts.action_pivot.position).length() < new THREE.Vector3(...local.inspect().parts.action_pivot.position).length());
   if (progress === .72) assert.ok(local.inspect().parts.action_pivot.position[1] < -.3, 'return starts with the model below the view');
   const held = local.inspect().parts.action_pivot; local.update(snapshot, {}, 100, false); assert.deepEqual(local.inspect().parts.action_pivot, held);
  }
  for (const view of [local, remote, reduced]) {
   view.update(frame(id), {}, 0); assert.equal(view.inspect().animation.weaponVisible, true); assert.ok(view.inspect().parts.action_pivot.position.every(value => Math.abs(value) < 1e-7));
   view.reset(); view.dispose();
  }
 }
});

test('shared motion consumes a firearm shot once while bow private state follows the selected weapon', async () => {
 const assets = Object.fromEntries(await Promise.all(WEAPON_IDS.map(async id => [id, await asset(id)])));
 const view = createWeaponViews(assets).create(), motion = createRifleMotion();
 const rifle = frame('rifle'); view.update(rifle, {}, 0); motion.update({ ...rifle, input: {} }, 0);
 const events = [{ type: 'shot', weaponId: 'rifle' }]; view.consume(events); motion.consume(events);
 const expected = motion.update({ ...rifle, input: {} }, .01); view.update(rifle, {}, .01);
 assert.deepEqual(view.inspect().root, expected.position); assert.equal(view.inspect().parts.bolt_recoil.position[2], expected.bolt);
 view.update(frame('bow', 'charging', { chargeProgress: .5 }), {}, 0); view.consume([shot(.5)]); view.update(frame('bow'), {}, 0);
 assert.ok(view.inspect().animation.bowRelease);
 view.update(frame('ricochet_disc'), {}, 0); view.update(frame('bow'), {}, 0);
 assert.equal(view.inspect().animation.bowRelease, null); assert.equal(view.inspect().animation.arrowVisible, true);
 view.update(frame('rifle'), {}, 0); view.consume([shot(.5, 'late-arrow')]); view.update(frame('rifle'), {}, 0); view.update(frame('bow'), {}, 0);
 assert.equal(view.inspect().animation.bowRelease, null, 'hidden models discard late recovery poses');
 view.dispose();
});

test('newborn throws grow only visually while a hollow disc, compact bomb and instant impacts retain depth testing', () => {
 const scene = new THREE.Scene(), view = new ProjectileViews(scene);
 const shots = ['arrow', 'disc', 'bomb'].map(kind => ({ id: kind, kind, ageTicks: 0, fuseRemaining: 1.35, position: { x: 0, y: 1.5, z: 0 }, velocity: { x: 0, y: 0, z: -10 } }));
 for (const ageTicks of [0, 1, 6, 12, 100]) {
  shots.forEach(shot => { shot.ageTicks = ageTicks; }); const before = structuredClone(shots); view.sync(shots, 1);
  assert.deepEqual(shots, before);
  for (const object of view.inspect().objects) assert.deepEqual(object.scale, Array(3).fill(object.kind === 'arrow' ? 1 : Math.min(1, ageTicks / 12)));
 }
 const disc = scene.getObjectByName('fps-projectile-disc');
 const ray = new THREE.Raycaster(new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, -1, 0)); scene.updateMatrixWorld(true);
 assert.equal(ray.intersectObject(disc, true).length, 0, 'disc center stays open without a handle');
 const bomb = scene.getObjectByName('fps-projectile-bomb'); bomb.scale.setScalar(1); const box = new THREE.Box3().setFromObject(bomb);
 assert.ok(box.max.x - box.min.x < .23); assert.equal(bomb.children.length, 4);
 scene.traverse(node => { if (node.material) assert.equal(node.material.depthTest, true); });
 shots.forEach(shot => { shot.ageTicks = 0; }); view.sync(shots, 1);
 view.consume([{ type: 'projectile-impact', x: 0, y: 1.5, z: -.01 }]); view.sync([], 1); view.update(.05);
 assert.equal(view.inspect().activeEffects, 1); assert.ok(view.effects[0].mesh.scale.x > .08); assert.ok(view.effects[0].layers.every(layer => layer.material.depthTest && !layer.material.depthWrite));
 view.dispose();
});

test('throw labels distinguish preparation and recovery', () => {
 assert.match(reloadLabel(frame('lob_bomb', 'throwing').rifle), /던질 준비/);
 assert.match(reloadLabel(frame('lob_bomb', 'throwing', { throwReleased: true }).rifle), /다음 투척/);
});
