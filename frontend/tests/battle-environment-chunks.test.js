import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {applyScatterDensity,applyTerrainDetail,scatterChunks,spatialChunks,treeLodChanges} from '../src/review/world.js';

test('battle environment placements split deterministically into spatial cells',()=>{
 const placements=[{x:-49,y:0,z:-1},{x:-1,y:0,z:-1},{x:1,y:0,z:1},{x:49,y:0,z:1}],chunks=spatialChunks(placements,48);
 assert.deepEqual(chunks.map(c=>[c.key,c.placements.length]),[['-2:-1',1],['-1:-1',1],['0:0',1],['1:0',1]]);
 assert.deepEqual(chunks[2].center,{x:24,z:24});
});

test('dense battle scatter cells share assets but own cullable instance bounds',()=>{
 const group=new THREE.Group(),geometry=new THREE.BoxGeometry(),material=new THREE.MeshBasicMaterial(),placements=[{x:0,y:0,z:0,scale:1},{x:2,y:0,z:2,scale:1},{x:60,y:0,z:0,scale:1}],meshes=scatterChunks(group,geometry,material,placements,'scatter');
 assert.equal(meshes.length,2);assert.equal(group.children.length,2);assert.deepEqual(meshes.map(m=>m.count),[2,1]);
 assert.ok(meshes.every(m=>m.geometry===geometry&&m.material===material&&m.boundingSphere));assert.notEqual(meshes[0].boundingSphere,meshes[1].boundingSphere);
 applyScatterDensity(meshes,.5);assert.deepEqual(meshes.map(m=>m.count),[1,1]);applyScatterDensity(meshes,1);assert.deepEqual(meshes.map(m=>m.count),[2,1]);
});

test('tree LOD reports only instances that cross the distance boundary',()=>{
 const placements=[{x:0,z:0},{x:50,z:0}],states=new Int8Array(2);states.fill(-1);const camera={position:{x:0,z:0}},changed=[];
 assert.deepEqual(treeLodChanges(placements,states,camera,38,changed),[0,1]);assert.deepEqual([...states],[0,1]);
 assert.equal(treeLodChanges(placements,states,camera,38,changed).length,0);
 camera.position.x=20;assert.deepEqual(treeLodChanges(placements,states,camera,38,changed),[1]);assert.deepEqual([...states],[0,0]);
});

test('low battle quality switches the terrain to its reduced texture sampling path',()=>{
 const uniform={value:1},material={userData:{terrainDetail:uniform}};
 applyTerrainDetail(material,0);assert.equal(uniform.value,0);applyTerrainDetail(material,1);assert.equal(uniform.value,1);
});
