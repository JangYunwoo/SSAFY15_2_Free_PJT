import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TrajectoryView } from '../src/game/fps/trajectory-view.js';

test('moving trajectory reuses vertex and dash buffers and recomputes visible segment lengths',()=>{
 const scene=new THREE.Scene(),view=new TrajectoryView(scene);
 const position=view.geometry.getAttribute('position'),distance=view.geometry.getAttribute('lineDistance');
 for(let i=0;i<100;i++){
  view.update({weaponId:'lob_bomb',points:[{x:i,y:0,z:0},{x:i+3,y:4,z:0},{x:i+3,y:4,z:12}],firstContact:null});
  assert.equal(view.geometry.getAttribute('position'),position);
  assert.equal(view.geometry.getAttribute('lineDistance'),distance);
  assert.deepEqual([distance.getX(0),distance.getX(1),distance.getX(2)],[0,5,17]);
 }
 view.update({weaponId:'lob_bomb',points:[{x:0,y:0,z:0},{x:0,y:2,z:0}],firstContact:null});
 assert.equal(view.geometry.drawRange.count,2);
 assert.deepEqual([distance.getX(0),distance.getX(1)],[0,2]);
 view.update(null);assert.equal(view.line.visible,false);
 view.dispose();assert.equal(scene.children.length,0);
});
