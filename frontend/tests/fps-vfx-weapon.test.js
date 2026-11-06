import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createMuzzleFlash, WeaponSwingTrail } from '../src/game/fps/weapon-vfx.js';
import { createRifleAsset } from '../src/game/fps/rifle-view.js';
import { WEAPONS } from '../src/game/fps/weapons.js';

test('muzzle petals share bounded resources and retain depth occlusion', () => {
  const effect = createMuzzleFlash();
  assert.equal(effect.root.visible, false);
  assert.equal(effect.root.children.length, 3);
  const geometry = new Set(), materials = new Set();
  effect.root.traverse(node => { if (node.isMesh) { geometry.add(node.geometry); materials.add(node.material); assert.equal(node.material.depthTest, true); assert.equal(node.material.depthWrite, false); } });
  assert.equal(geometry.size, 1); assert.equal(materials.size, 1);
  let disposed = 0;
  for (const resource of [...geometry, ...materials]) resource.addEventListener('dispose', () => disposed++);
  effect.dispose(); assert.equal(disposed, 2);
});

test('swing streak follows sampled tip positions, stays bounded, pauses and clears', () => {
  const root = new THREE.Group(), tip = new THREE.Group(); root.add(tip);
  const trail = new WeaponSwingTrail(root, tip, { weaponId: 'bat' });
  const rifle = {phase:'attacking', attackProgress:.4};
  for (let i = 0; i < 60; i++) { tip.position.x = i * .01; trail.update(rifle, .005); }
  assert.ok(trail.samples.length <= 8); assert.ok(trail.mesh.visible);
  assert.ok(trail.samples.at(-1).end.distanceTo(tip.position) < 1e-8);
  assert.ok(trail.geometry.drawRange.count <= 42);
  const alpha = trail.geometry.getAttribute('alpha');
  assert.ok(alpha.getX(0) < alpha.getX(trail.geometry.drawRange.count - 1));
  const samples = structuredClone(trail.samples);
  trail.update(rifle, .1, false); assert.deepEqual(structuredClone(trail.samples), samples);
  trail.update({phase:'attacking',attackProgress:.9},.1); assert.equal(trail.mesh.visible,false);
  trail.update(rifle,.01); trail.update({phase:'ready'},.01); assert.equal(trail.samples.length,0);
  let released = 0;
  trail.geometry.addEventListener('dispose',()=>released++); trail.material.addEventListener('dispose',()=>released++);
  trail.dispose(); trail.dispose(); assert.equal(released,2); assert.equal(root.children.length,1);
});

test('reduced motion has no swing streak', () => {
  const root = new THREE.Group(), tip = new THREE.Group(); root.add(tip);
  const trail = new WeaponSwingTrail(root, tip, { weaponId:'whip', reducedMotion:true });
  for(let i=0;i<10;i++){tip.position.x=i;trail.update({phase:'attacking',attackProgress:.4},.01);}
  assert.equal(trail.samples.length,0); assert.equal(trail.mesh.visible,false); trail.dispose();
});

test('flamethrower provides muzzle-only emission locally and remotely without changing sights', async () => {
  const bytes = await readFile(new URL(`../public${WEAPONS.flamethrower.assetUrl}`, import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const asset = createRifleAsset(gltf);
  const models = [false,true].map(world => asset.create({weaponId:'flamethrower',world}));
  for(const model of models) {
    const pose = model.emissionPose();
    assert.ok(pose.muzzle.toArray().every(Number.isFinite)); assert.equal(pose.eject,undefined);
    assert.equal(model.emissionPose('rifle'),null);
    model.root.visible=false; assert.equal(model.emissionPose(),null);
    model.dispose(); assert.equal(model.emissionPose(),null);
  }
});
