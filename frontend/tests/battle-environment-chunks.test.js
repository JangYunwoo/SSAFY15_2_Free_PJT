import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {scatterChunks,spatialChunks} from '../src/review/world.js';

test('battle environment placements split deterministically into spatial cells',()=>{
 const placements=[{x:-49,y:0,z:-1},{x:-1,y:0,z:-1},{x:1,y:0,z:1},{x:49,y:0,z:1}],chunks=spatialChunks(placements,48);
 assert.deepEqual(chunks.map(c=>[c.key,c.placements.length]),[['-2:-1',1],['-1:-1',1],['0:0',1],['1:0',1]]);
 assert.deepEqual(chunks[2].center,{x:24,z:24});
});

test('dense battle scatter cells share assets but own cullable instance bounds',()=>{
 const group=new THREE.Group(),geometry=new THREE.BoxGeometry(),material=new THREE.MeshBasicMaterial(),placements=[{x:0,y:0,z:0,scale:1},{x:2,y:0,z:2,scale:1},{x:60,y:0,z:0,scale:1}],meshes=scatterChunks(group,geometry,material,placements,'scatter');
 assert.equal(meshes.length,2);assert.equal(group.children.length,2);assert.deepEqual(meshes.map(m=>m.count),[2,1]);
 assert.ok(meshes.every(m=>m.geometry===geometry&&m.material===material&&m.boundingSphere));assert.notEqual(meshes[0].boundingSphere,meshes[1].boundingSphere);
});
