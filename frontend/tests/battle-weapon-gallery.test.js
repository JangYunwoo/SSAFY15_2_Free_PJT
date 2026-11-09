import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {galleryPose} from '../src/game/minigames/battleWeaponGallery.js';
import {releaseWeaponPreview,rotateWeaponPreview} from '../src/game/minigames/battleWeaponPreview.js';

test('gallery neighbors follow a symmetric arc; inspection centers the selected model',()=>{
  assert.equal(galleryPose(0).x,0);
  const left=galleryPose(-2),right=galleryPose(2);
  assert.equal(left.x,-right.x);assert.equal(left.y,right.y);assert.equal(left.z,right.z);
  assert.ok(left.y<0&&left.z<0);
  assert.deepEqual(galleryPose(2,true),{x:0,y:0,z:0,rotation:0});
});
test('inspection rotates around the centered weapon without flipping or drifting',()=>{
  const model=new THREE.Group();model.position.set(1,2,3);
  rotateWeaponPreview(model,.5,.3);
  assert.equal(model.rotation.y,.5);assert.equal(model.rotation.x,.3);
  rotateWeaponPreview(model,Math.PI*4,100);
  assert.ok(Math.abs(model.rotation.y-.5)<1e-10);assert.equal(model.rotation.x,1.45);
  rotateWeaponPreview(model,0,-100);assert.equal(model.rotation.x,-1.45);
  assert.deepEqual(model.position.toArray(),[1,2,3]);
});

test('disposing a model releases shared geometry, materials and textures once',()=>{
  const root=new THREE.Group(),texture=new THREE.Texture(),material=new THREE.MeshStandardMaterial({map:texture}),geometry=new THREE.BoxGeometry();
  root.add(new THREE.Mesh(geometry,material),new THREE.Mesh(geometry,material));
  const calls=[0,0,0];[geometry,material,texture].forEach((r,i)=>r.addEventListener('dispose',()=>calls[i]++));
  releaseWeaponPreview(root);assert.deepEqual(calls,[1,1,1]);
});
