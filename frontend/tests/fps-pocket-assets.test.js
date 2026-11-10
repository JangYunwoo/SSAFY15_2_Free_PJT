// @covers ../../assets/fps/pocket-v3-manifest.json
// @covers ../public/fps-assets/dongle-ricochet_disc-v3.glb
// @covers ../public/fps-assets/dongle-lob_bomb-v3.glb
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

async function load(id, version) {
 const b = await readFile(new URL(`../public/fps-assets/dongle-${id}-${version}.glb`, import.meta.url));
 return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
}
function sample(gltf, name, time) {
 const mixer = new THREE.AnimationMixer(gltf.scene);
 const clip = gltf.animations.find(c => c.name === name);
 const action = mixer.clipAction(clip); action.play(); action.paused = true; action.time = time;
 mixer.update(0); gltf.scene.updateMatrixWorld(true);
 return mixer;
}
function boundsInFrame(mesh, frame) {
 const transform = new THREE.Matrix4().copy(frame.matrixWorld).invert().multiply(mesh.matrixWorld);
 const positions = mesh.geometry.attributes.position;
 const bounds = new THREE.Box3().makeEmpty();
 for (let i = 0; i < positions.count; i++) bounds.expandByPoint(new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(transform));
 return bounds;
}
for (const id of ['ricochet_disc', 'lob_bomb']) test(`${id} pocket reload preserves other animations and makes contact`, async () => {
 const old = await load(id, 'v2'), current = await load(id, 'v3');
 const node = name => current.scene.getObjectByName(name);
 assert.equal(node('pouch_root').parent, node('equip_pivot'));
 assert.equal(node('pouch_mouth').parent, node('pouch_root'));
 assert.equal(node('pouch_flap').parent, node('pouch_root'));
 assert.equal(current.animations.find(c => c.name === 'Reload').duration, 1);
 for (const name of ['Throw', 'Equip', 'Holster']) {
  const a = old.animations.find(c => c.name === name), b = current.animations.find(c => c.name === name);
  assert.equal(a.duration, b.duration);
  assert.deepEqual(b.tracks.map(t => t.name), a.tracks.map(t => t.name));
  for (let i = 0; i < a.tracks.length; i++) {
   assert.deepEqual([...b.tracks[i].times], [...a.tracks[i].times]);
   assert.equal(b.tracks[i].values.length, a.tracks[i].values.length);
   for (let j = 0; j < a.tracks[i].values.length; j++) assert.ok(Math.abs(a.tracks[i].values[j] - b.tracks[i].values[j]) < 1e-5);
  }
 }
 for (const name of ['sight_rear', 'sight_front']) assert.deepEqual(node(name).position.toArray(), old.scene.getObjectByName(name).position.toArray());
 const mixer = sample(current, 'Reload', 0);
 const action = mixer.existingAction(current.animations.find(c => c.name === 'Reload'));
 for (let i = 0; i <= 100; i++) {
  action.time = i / 100; mixer.update(0); current.scene.updateMatrixWorld(true);
  for (const name of ['reload_pivot', 'pouch_root', 'pouch_flap']) assert.ok(node(name).position.toArray().every(Number.isFinite));
 }
 action.time = .58; mixer.update(0); current.scene.updateMatrixWorld(true);
 const center = node('weapon').localToWorld(new THREE.Vector3(0, 0, -.3));
 const mouth = node('pouch_mouth').getWorldPosition(new THREE.Vector3());
 assert.ok(center.distanceTo(mouth) < .01, `contact distance ${center.distanceTo(mouth)}`);
 const frame = node('pouch_mouth');
 const sides = ['pouch_rim_side', 'pouch_rim_side001'].map(name => boundsInFrame(node(name), frame)).sort((a, b) => a.min.x - b.min.x);
 const ends = ['pouch_rim', 'pouch_rim001'].map(name => boundsInFrame(node(name), frame)).sort((a, b) => a.min.z - b.min.z);
 const parts = id === 'ricochet_disc' ? ['jade_notched_chakram', 'brass_outer_edge'] : ['round_jade_grenade'];
 const item = new THREE.Box3().makeEmpty();
 for (const name of parts) item.union(boundsInFrame(node(name), frame));
 const clearances = [item.min.x - sides[0].max.x, sides[1].min.x - item.max.x, item.min.z - ends[0].max.z, ends[1].min.z - item.max.z];
 for (const clearance of clearances) assert.ok(clearance >= .005, `${id} mouth clearance ${clearance}; all ${clearances}`);
 action.time = 0; mixer.update(0);
 assert.ok(node('reload_pivot').position.length() < 1e-5);
});
