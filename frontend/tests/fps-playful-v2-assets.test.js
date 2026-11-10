// @covers ../../assets/fps/playful-v2-manifest.json
// @covers ../public/fps-assets/dongle-bow-v2.glb
// @covers ../public/fps-assets/dongle-ricochet_disc-v2.glb
// @covers ../public/fps-assets/dongle-lob_bomb-v2.glb
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
async function load(id) {
 const b = await readFile(new URL(`../public/fps-assets/dongle-${id}-v2.glb`, import.meta.url));
 return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
}
for (const id of ['bow', 'ricochet_disc', 'lob_bomb']) test(`${id} exports shared hierarchy and clips`, async () => {
 const {scene, animations} = await load(id);
 for (const name of ['viewmodel','equip_pivot','reload_pivot','action_pivot','weapon','magazine','bolt','muzzle','sight_rear','sight_front']) assert.ok(scene.getObjectByName(name), name);
 const clips = Object.fromEntries(animations.map(c => [c.name,c]));
 assert.equal(clips.Reload.duration,1);
 for (const name of ['Equip','Holster']) { assert.equal(clips[name].duration,.25); assert.ok(clips[name].tracks.every(t => t.name.startsWith('equip_pivot.'))); }
 if (id !== 'bow') { assert.equal(clips.Throw.duration,1); assert.ok(clips.Throw.tracks.every(t => t.name.startsWith('action_pivot.'))); }
 const names=[]; scene.traverse(n => names.push(n.name));
 assert.ok(!names.some(n => /hand|finger|wrist|sleeve/i.test(n)));
});
test('bow draw keeps string ends attached across the full draw and reset', async () => {
 const {scene,animations}=await load('bow'); const draw=animations.find(c=>c.name==='Draw'); const release=animations.find(c=>c.name==='BowRelease');
 assert.equal(draw.duration,1); assert.equal(release.duration,.25); assert.ok(scene.getObjectByName('arrow_rest')); assert.ok(release.tracks.every(t=>t.name.startsWith('action_pivot.')));
 const mixer=new THREE.AnimationMixer(scene); const a=mixer.clipAction(draw); a.play(); a.paused=true;
 for (const time of [0,.25,.5,.75,1,0]) {
  a.time=time; mixer.update(0); scene.updateMatrixWorld(true);
  const nock=scene.getObjectByName('arrow_nock').getWorldPosition(new THREE.Vector3());
  for (const [name,tipName] of [['bowstring_top','bow_tip_upper'],['bowstring_bottom','bow_tip_lower']]) {
   const str=scene.getObjectByName(name); str.geometry.computeBoundingBox(); const box=str.geometry.boundingBox;
   const ends=[new THREE.Vector3(0,box.min.y,0),new THREE.Vector3(0,box.max.y,0)].map(v=>str.localToWorld(v));
   const tip=scene.getObjectByName(tipName).getWorldPosition(new THREE.Vector3());
   assert.ok(Math.min(...ends.map(v=>v.distanceTo(tip)))<.002,`${name} tip ${time}`);
   assert.ok(Math.min(...ends.map(v=>v.distanceTo(nock)))<.002,`${name} nock ${time}`);
  }
 }
});
test('bow rest supports the shaft without intersecting the shaft or grip', async () => {
 const {scene}=await load('bow'); scene.updateMatrixWorld(true);
 const bounds = name => new THREE.Box3().setFromObject(scene.getObjectByName(name));
 const shaft=bounds('single_arrow_shaft'), grip=bounds('compact_wrapped_grip'), rest=bounds('arrow_rest');
 assert.ok(grip.min.x > shaft.max.x, 'grip clears shaft');
 assert.ok(rest.max.y <= shaft.min.y + 0.0001, 'rest stays below shaft');
 assert.ok(shaft.min.y - rest.max.y < .003, 'rest supports shaft');
 assert.ok(rest.max.x >= grip.min.x, 'rest meets grip');
});

