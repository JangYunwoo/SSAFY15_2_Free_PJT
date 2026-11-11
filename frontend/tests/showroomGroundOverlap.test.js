import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {BUILDING_ASSETS} from '../src/game/buildingAssets.js';
import {useMapBuildingGround} from '../src/game/seoulBuildingModels.js';

test('showroom hides only its coplanar outdoor slab and preserves the building and display floors', async()=>{
  const asset=BUILDING_ASSETS.cardealer;
  const data=readFileSync(new URL('../public/models/vovol_car_showroom.glb',import.meta.url));
  const {scene}=await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
  const paving=scene.getObjectByName('GEO-SITE-paving');
  assert.ok(paving?.isMesh);
  const bounds=new THREE.Box3().setFromObject(paving);
  assert.ok(Math.abs(bounds.max.y)<1e-6,'the original slab top coincides with map ground');
  const visible=[];scene.traverse(o=>{if(o.isMesh && o!==paving)visible.push([o,o.visible]);});
  const position=scene.position.clone(), scale=scene.scale.clone();
  assert.equal(useMapBuildingGround(scene,asset),scene);
  assert.equal(paving.visible,false);
  assert.ok(visible.length>20);
  for(const [mesh,wasVisible] of visible)assert.equal(mesh.visible,wasVisible,mesh.name);
  assert.deepEqual(scene.position,position);assert.deepEqual(scene.scale,scale);
  assert.equal(scene.clone(true).getObjectByName(paving.name).visible,false);
});
test('other building surfaces are retained unless explicitly listed',()=>{
  const scene=new THREE.Group();const mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());mesh.name='GEO-SITE-paving';scene.add(mesh);
  useMapBuildingGround(scene,BUILDING_ASSETS.noryangjin);
  assert.equal(mesh.visible,true);
});
