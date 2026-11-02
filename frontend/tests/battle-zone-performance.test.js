import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createZones} from '../src/review/effects.js';

test('battle zone updates reuse the line geometry and position buffer',async()=>{
 const previousFetch=globalThis.fetch;
 globalThis.fetch=async()=>({ok:true,text:async()=>''});
 try{
  const zones=await createZones((x,z)=>x*.01+z*.02),line=zones.root.children[2],geometry=line.geometry,positions=geometry.attributes.position.array;
  zones.update(80,45,[4,-3],[8,9]);
  assert.equal(line.geometry,geometry);
  assert.equal(line.geometry.attributes.position.array,positions);
  assert.equal(line.geometry.attributes.position.count,512);
  assert.equal(line.geometry.attributes.position.usage,THREE.DynamicDrawUsage);
  assert.ok(positions.some(value=>value!==0));
  zones.update(35,20,[-9,12],[-4,3]);
  assert.equal(line.geometry,geometry);
  assert.equal(line.geometry.attributes.position.array,positions);
 }finally{globalThis.fetch=previousFetch;}
});
