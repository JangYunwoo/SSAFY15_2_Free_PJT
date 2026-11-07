// @covers ../../assets/fps/playful-manifest.json
// @covers ../public/fps-assets/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRifleAsset } from '../src/game/fps/rifle-view.js';
async function load(id) {
 const bytes = await readFile(new URL(`../public/fps-assets/dongle-${id}-v1.glb`, import.meta.url));
 return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}
for (const id of ['bow', 'ricochet_disc', 'lob_bomb']) test(`archived V1 ${id} loads with shared clips`, async () => {
 const gltf = await load(id); const asset = createRifleAsset(gltf); const view = asset.create();
 assert.ok(view.root.getObjectByName('muzzle'));
 const clips = Object.fromEntries(gltf.animations.map(clip => [clip.name, clip]));
 assert.equal(clips.Reload.duration, 1);
 for (const name of ['Equip', 'Holster']) {
  assert.equal(clips[name].duration, .25);
  assert.ok(clips[name].tracks.every(track => track.name.startsWith('equip_pivot.')));
 }
 const names = []; gltf.scene.traverse(node => names.push(node.name.toLowerCase()));
 assert.ok(!names.some(name => /hand_right|hand_support|finger|wrist|sleeve/.test(name)));
 view.dispose();
});
test('archived V1 bow draw keeps both string tips anchored while the nock retreats', async () => {
 const gltf = await load('bow'); const clip = gltf.animations.find(item => item.name === 'Draw');
 assert.equal(clip.duration, 1);
 assert.deepEqual(new Set(clip.tracks.map(track => track.name.split('.')[0])), new Set(['bow_draw', 'bowstring_top', 'bowstring_bottom']));
 const mixer = new THREE.AnimationMixer(gltf.scene); const action = mixer.clipAction(clip); action.play(); action.paused = true;
 const nock = gltf.scene.getObjectByName('bow_draw');
 let ready;
 for (const time of [0, .5, 1, 0]) {
  action.time = time; mixer.update(0); gltf.scene.updateMatrixWorld(true);
  const targetNock = new THREE.Vector3(0, 0, -.12 + .16 * time);
  if (!ready) ready = nock.position.clone();
  assert.ok(Math.abs(nock.position.z - .16 * time) < 1e-5);
  for (const [name, side] of [['bowstring_top', 1], ['bowstring_bottom', -1]]) {
   const string = gltf.scene.getObjectByName(name); string.geometry.computeBoundingBox();
   const box = string.geometry.boundingBox;
   const endpoints = [new THREE.Vector3(0, box.min.y, 0), new THREE.Vector3(0, box.max.y, 0)].map(point => string.localToWorld(point));
   const tip = new THREE.Vector3(.035, side * .47, -.50);
   assert.ok(Math.min(...endpoints.map(point => point.distanceTo(tip))) < 1e-4, `${name} tip at ${time}`);
   assert.ok(Math.min(...endpoints.map(point => point.distanceTo(targetNock))) < 1e-4, `${name} nock at ${time}`);
  }
 }
 assert.ok(nock.position.distanceTo(ready) < 1e-5);
});

