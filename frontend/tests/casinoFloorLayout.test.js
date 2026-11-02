import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {buildCasinoAccents,createRouletteCloth,buildCasinoFloorLayout,CASINO_FLOOR_ASSETS} from '../src/design/casinoFloorLayout.js';

const fakeCanvas=()=>({getContext:()=>new Proxy({}, {get:(_,key)=>()=>{}})});
test('decorative roulette, planters and cocktail seats stay out of the central aisle',()=>{
  const {root,colliders}=buildCasinoAccents(new THREE.Texture(),new THREE.Texture());
  assert.equal(root.userData.visualOnly,true);
  assert.equal(root.children.filter(o=>o.name==='casino-gilded-planter').length,3);
  assert.ok(root.getObjectByName('casino-horizontal-roulette'));
  assert.ok(root.getObjectByName('casino-cocktail-table'));
  assert.ok(colliders.every(c=>(c.x0??c.x-c.radius)>3));
  assert.equal(CASINO_FLOOR_ASSETS.filter(o=>o.id==='slots').length,2);
});
test('roulette cloth includes each number exactly once, with no betting callbacks',()=>{
  const labels=[];const canvas={getContext:()=>new Proxy({fillText:text=>labels.push(text)},{get:(target,key)=>target[key]??(()=>{})})};
  const map=createRouletteCloth(canvas);
  assert.equal(map.colorSpace,THREE.SRGBColorSpace);
  assert.deepEqual(labels.filter(s=>/^\d+$/.test(s)).map(Number).sort((a,b)=>a-b),Array.from({length:37},(_,i)=>i));
});
test('floor loads decorated original assets atomically and reports model failures',async(t)=>{
  t.mock.method(THREE.TextureLoader.prototype,'loadAsync',async()=>new THREE.Texture());
  const loader=t.mock.method(GLTFLoader.prototype,'loadAsync',async()=>{const scene=new THREE.Group();scene.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()));return {scene};});
  const prior=globalThis.document;globalThis.document={createElement:fakeCanvas};
  t.after(()=>{if(prior===undefined)delete globalThis.document;else globalThis.document=prior;});
  const scene=new THREE.Scene();const layout=await buildCasinoFloorLayout(scene);
  assert.equal(layout.root.children.length,6);assert.equal(layout.colliders.length,12);
  CASINO_FLOOR_ASSETS.forEach((spec,i)=>assert.deepEqual(layout.root.children[i].position.toArray(),[spec.x,0,spec.z]));
  const tables=CASINO_FLOOR_ASSETS.map((spec,i)=>({spec,model:layout.root.children[i]})).filter(({spec})=>spec.id==='holdem');
  assert.equal(tables.length,2);
  assert.deepEqual(tables.map(({model})=>model.rotation.y),[Math.PI/2,-Math.PI/2]);
  assert.deepEqual(tables.map(({model})=>model.position.x),[14.8,7.2]);
  assert.equal((tables[0].model.position.x+tables[1].model.position.x)/2,11);
  assert.ok(tables.every(({model})=>model.position.z===-4));
  loader.mock.mockImplementation(async()=>{throw new Error('missing model');});
  const empty=new THREE.Scene();await assert.rejects(buildCasinoFloorLayout(empty),/missing model/);assert.equal(empty.children.length,0);
});
