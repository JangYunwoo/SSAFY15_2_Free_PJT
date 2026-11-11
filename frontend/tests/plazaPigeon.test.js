import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makePigeon, posePigeon, updatePigeon } from '../src/game/plazaPigeon.js';
const make = () => { const p=makePigeon();p.position.y=2;p.userData={...p.userData,home:new THREE.Vector3(),target:new THREE.Vector3(1,2,0),wait:1,fly:0};return p; };
const context={groundY:()=>2,canWalk:()=>true,random:()=>.5};
test('pigeons have independently hinged wings and alternate their feet instead of rocking the entire bird',()=>{
 const p=make(),q=make();assert.equal(p.userData.wings.length,2);
 const folded=p.userData.wings[0].joint.rotation.y;
 posePigeon(p,.17,{flight:1,phase:.3});
 assert.notEqual(p.userData.wings[0].joint.rotation.y,folded);
 assert.ok(Math.abs(p.userData.wings[0].joint.rotation.z+p.userData.wings[1].joint.rotation.z)<1e-9);
 assert.equal(q.userData.wings[0].joint.rotation.y,folded);
 posePigeon(p,.17,{walking:true});
 assert.ok(Math.abs(p.userData.feet[0].rotation.x+p.userData.feet[1].rotation.x)<1e-9);
});
test('walking is continuous, follows terrain and does not enter blocked areas',()=>{
 const p=make();updatePigeon(p,.05,1,context);
 assert.ok(p.position.x>0 && p.position.x<=.05*.42+1e-9);assert.equal(p.position.y,2);
 const before=p.position.clone();updatePigeon(p,.05,1.05,{...context,canWalk:()=>false});assert.deepEqual(p.position,before);
});
test('takeoff and landing stay relative to raised ground and return feet and shadow to it',()=>{
 const p=make();p.userData.fly=p.userData.flightDuration=1.8;p.userData.flightStart=p.position.clone();p.userData.target.set(2,2,0);
 updatePigeon(p,.1,.1,context);assert.ok(p.position.y>2);
 assert.ok(Math.abs(p.position.y+p.userData.shadow.position.y-2.03)<1e-9);
 for(let i=0;i<20;i++)updatePigeon(p,.1,.2+i*.1,context);
 assert.equal(p.userData.fly,0);assert.equal(p.position.y,2);assert.ok(Math.abs(p.userData.wings[0].joint.rotation.y)>1);
});
test('approaching players triggers flight only toward a valid, distant landing point',()=>{
 const p=make();p.userData.target.copy(p.position);let i=0;const values=[.99,.99];
 updatePigeon(p,.05,0,{...context,playerPos:new THREE.Vector3(0,2,0),random:()=>values[i++%2]});assert.ok(p.userData.fly>0);
 const q=make();q.userData.target.copy(q.position);
 updatePigeon(q,.05,0,{...context,playerPos:new THREE.Vector3(0,2,0),canWalk:()=>false});assert.equal(q.userData.fly,0);
});

test('static feathers share merged geometry and keep each pigeon below ten draw meshes',()=>{
 const a=make(),b=make();let count=0;a.traverse(o=>{if(o.isMesh)count++;});
 assert.ok(count<=10,`${count} meshes`);
 assert.equal(a.userData.wings[0].joint.children[0].children[0].geometry,b.userData.wings[0].joint.children[0].children[0].geometry);
});
