import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as THREE from 'three';
import { createFpsWorld } from '../src/game/fps/core.js';
import { createRifleAsset } from '../src/game/fps/rifle-view.js';
import { WEAPONS } from '../src/game/fps/weapons.js';
import { reloadLabel } from '../src/game/fps/rifle-motion.js';

test('bow fires beyond its former supply and ignores reload while charging', async t => {
 const world = await createFpsWorld({ spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [{ id: 'floor', x: 0, y: -.3, z: 0, width: 400, height: .6, depth: 400 }], targets: [] });
 t.after(() => world.dispose()); world.addPlayer('a'); world.resetPlayer('a', undefined, 'bow');
 for (let shot = 0; shot < 32; shot++) {
  for (let i = 0; i < (shot === 31 ? 108 : 1); i++) world.step({ a: { fireHeld: true, reloadPressed: i === 0 } });
  const result = world.step({ a: { fireHeld: false, reloadPressed: true } });
  assert.equal(result.events.filter(e => e.type === 'shot').length, 1);
  for (let i = 0; i < 70; i++) world.step({ a: { fireHeld: false } });
 }
 const rifle = world.player('a').rifle;
 assert.equal(world.player('a').stats.shots, 32); assert.equal(rifle.magazine, null); assert.equal(rifle.reserve, null);
 assert.deepEqual(JSON.parse(JSON.stringify(rifle)), rifle);
 assert.doesNotMatch(reloadLabel(rifle), /근접|보충|장전/);
 world.step({ a: { fireHeld: true } }); world.step({ a: { fireHeld: false, fireCancelled: true } });
 assert.equal(world.player('a').stats.shots, 32);
});

for (const id of ['ricochet_disc', 'lob_bomb']) test(`${id} pocket follows reload and resets independently`, async () => {
 const data = await readFile(new URL(`../public${WEAPONS[id].assetUrl}`, import.meta.url));
 const gltf = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
 const asset = createRifleAsset(gltf); const model = asset.create({ weaponId: id }); const other = asset.create({ weaponId: id, world: true });
 const quiet=asset.create({weaponId:id,world:true,reducedMotion:true});
 const actor = new THREE.Group(); const placement = new THREE.Group(); placement.position.set(.23, 1.05, -.28); actor.add(placement); placement.add(other.root);
 const frame = (progress, magazine = 1, phase = 'reloading', alive = true) => ({ player: { alive, vx: 0, vz: 0, yaw: 0, pitch: 0, grounded: true }, rifle: { weaponId: id, phase, reloadProgress: progress, magazine } });
 for (const [progress, magazine, visible, item] of [[.1,1,false,true],[.2,1,true,true],[.3,1,true,false],[.57,0,true,false],[.58,0,true,true],[.93,1,false,true],[.01,0,false,false]]) {
  model.update(frame(progress, magazine)); const pocket = model.inspect().pocket;
  assert.equal(pocket.visible, visible); assert.equal(pocket.weaponVisible, item); assert.equal(pocket.reloadProgress, progress);
  quiet.update(frame(progress,magazine));assert.equal(quiet.inspect().pocket.visible,false);assert.equal(quiet.inspect().pocket.weaponVisible,true);assert.deepEqual(quiet.root.position.toArray(),[0,0,0]);
 }
 other.update(frame(.58, 0)); model.update(frame(.4)); assert.equal(other.inspect().pocket.weaponVisible, true);
 actor.updateMatrixWorld(true);
 const mouth = other.root.getObjectByName('pouch_mouth').getWorldPosition(new THREE.Vector3());
 const weapon = other.root.getObjectByName('weapon').localToWorld(new THREE.Vector3(0, 0, -.3));
 assert.ok(Math.abs(mouth.x - .47) < .01 && Math.abs(mouth.z - (-.10)) < .01);
 assert.ok(mouth.distanceTo(weapon) < .01);
 assert.deepEqual(other.root.position.toArray(), [.12, 0, .48]);
 assert.notDeepEqual(model.root.position.toArray(), other.root.position.toArray());
 other.update(frame(.15)); assert.ok(other.root.position.x > 0 && other.root.position.x < .12);
 other.update(frame(.79)); assert.ok(other.root.position.z > 0 && other.root.position.z < .48);
 other.update(frame(.4, 1, 'ready')); assert.deepEqual(other.root.position.toArray(), [0, 0, 0]);
 other.update(frame(.4)); other.update(frame(.4, 1, 'reloading', false)); assert.deepEqual(other.root.position.toArray(), [0, 0, 0]);
 other.update(frame(.4)); other.cancelPreparedAnimation(); assert.deepEqual(other.root.position.toArray(), [0, 0, 0]);
 other.update(frame(.4));
 model.update(frame(.4, 1, 'ready')); assert.equal(model.inspect().pocket.visible, false); assert.equal(model.inspect().pocket.weaponVisible, true);
 model.update(frame(.4, 1, 'reloading', false)); assert.equal(model.inspect().pocket.visible, false);
 other.reset(); assert.equal(other.inspect().pocket.visible, false); assert.deepEqual(other.root.position.toArray(), [0, 0, 0]); model.dispose(); other.dispose();quiet.dispose();
});

test('world models without a pouch keep their position during reload', async () => {
 const data = await readFile(new URL(`../public${WEAPONS.ricochet_disc.assetUrl}`, import.meta.url));
 const gltf = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
 gltf.scene.getObjectByName('pouch_root').removeFromParent();
 for (const clip of gltf.animations) clip.tracks = clip.tracks.filter(track => !track.name.startsWith('pouch_root.') && !track.name.startsWith('pouch_flap.'));
 const model = createRifleAsset(gltf).create({ world: true, weaponId: 'ricochet_disc' });
 model.update({ player: { alive: true, vx: 0, vz: 0, yaw: 0, pitch: 0, grounded: true }, rifle: { weaponId: 'ricochet_disc', phase: 'reloading', reloadProgress: .58, magazine: 0 } });
 assert.deepEqual(model.root.position.toArray(), [0, 0, 0]);
 model.dispose();
});
