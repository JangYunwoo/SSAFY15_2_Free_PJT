import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {galleryPose} from '../src/game/minigames/battleWeaponGallery.js';
import {releaseWeaponPreview} from '../src/game/minigames/battleWeaponPreview.js';

test('gallery neighbors follow a symmetric arc; inspection centers the selected model',()=>{
  assert.equal(galleryPose(0).x,0);
  const left=galleryPose(-2),right=galleryPose(2);
  assert.equal(left.x,-right.x);assert.equal(left.y,right.y);assert.equal(left.z,right.z);
  assert.ok(left.y<0&&left.z<0);
  assert.deepEqual(galleryPose(2,true),{x:0,y:0,z:0,rotation:0});
});
test('disposing a model releases shared geometry, materials and textures once',()=>{
  const root=new THREE.Group(),texture=new THREE.Texture(),material=new THREE.MeshStandardMaterial({map:texture}),geometry=new THREE.BoxGeometry();
  root.add(new THREE.Mesh(geometry,material),new THREE.Mesh(geometry,material));
  const calls=[0,0,0];[geometry,material,texture].forEach((r,i)=>r.addEventListener('dispose',()=>calls[i]++));
  releaseWeaponPreview(root);assert.deepEqual(calls,[1,1,1]);
});
