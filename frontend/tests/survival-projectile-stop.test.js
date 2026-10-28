import test from 'node:test';import assert from 'node:assert/strict';
import {SurvivalModel,segmentSphere} from '../src/game/minigames/survivalModel.js';
function shotTest(pierce=0){
 const m=new SurvivalModel({spawning:false,random:()=>0});
 const a=m.spawn('chaser'),b=m.spawn('chaser');
 for(const [e,z]of [[a,-1.1],[b,-2.1]]){e.x=0;e.z=z;e.hp=e.maxHp=20;e.ai.position.set(0,0,z);e.ai.maxSpeed=0;}
 m.elapsed=(Math.PI/2-a.id)/6-.05;
 m.bullets.push({id:99,x:0,y:1.24,z:0,vx:0,vy:0,vz:-80,damage:2,life:2,enemy:false,pierceLeft:pierce,bouncesLeft:0});
 m.tick(.05);return {m,a,b};
}
test('basic projectile stops on visibly bobbing enemy edge and cannot damage the enemy behind',()=>{
 const {m,a,b}=shotTest();assert.equal(segmentSphere({x:0,y:1.24,z:0},{x:0,y:1.24,z:-4},{...a,y:.65},.08),null);assert.equal(a.hp,18);assert.equal(b.hp,20);assert.equal(m.bullets.length,0);
});
test('piercing rank one permits exactly one additional hit on the same line',()=>{
 const {m,a,b}=shotTest(1);assert.equal(a.hp,18);assert.equal(b.hp,18);assert.equal(m.bullets.length,0);
});
