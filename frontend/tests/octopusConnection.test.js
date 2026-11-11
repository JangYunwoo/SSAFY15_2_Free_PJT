import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildCaughtFish,animateCaughtFish,disposeCaughtFish} from '../src/game/caughtFishMesh.js';
import {fishPhotoUrl} from '../src/fishdex/fishPhoto.js';
const codes=['GIANT_PACIFIC_OCTOPUS','COMMON_OCTOPUS','LONGARM_OCTOPUS','WEBFOOT_OCTOPUS'];
test('all octopus bodies bridge their mantle and animated arm roots with a continuous crown',()=>{
 for(const speciesCode of codes){
  const fish=buildCaughtFish({speciesCode,shape:'octopus',color:'#aa7755',lengthCm:40});
  const web=fish.getObjectByName('arm-web');assert.ok(web,speciesCode);
  for(const t of [0,1,2,3,4]){
   animateCaughtFish(fish,t);fish.updateMatrixWorld(true);
   const crown=new THREE.Box3().setFromObject(web),body=new THREE.Box3().setFromObject(fish.getObjectByName('body')),arms=new THREE.Box3().setFromObject(fish.userData.tail);
   assert.ok(crown.intersectsBox(body),`${speciesCode} crown touches mantle`);
   assert.ok(crown.intersectsBox(arms),`${speciesCode} crown touches animated arms`);
  }
  disposeCaughtFish(fish);
 }
});
test('updated octopus images get a cache version while other fish retain their URLs',()=>{
 for(const code of codes)for(const view of ['side','front'])assert.match(fishPhotoUrl(code,view),/\.webp\?v=arm-web-1$/);
 assert.equal(fishPhotoUrl('MACKEREL'),'/fish/MACKEREL.webp');
});
