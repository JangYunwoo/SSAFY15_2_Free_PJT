import test from 'node:test';
import assert from 'node:assert/strict';
import field from '../../shared/battle-terrain.json' with {type:'json'};
import {setBattleTerrain,battleHeight} from '../src/game/minigames/battleTerrain.js';
import {traceBattleBody,battleBodySamples,battleCombatBounds,battleFootprint,battleHitVolumes} from '../src/game/minigames/battleHitboxes.js';
import {battlePostureBlocked,moveBattleMotion,battleEyeHeight,battleVaultPlan,resolveBattlePosture} from '../src/game/minigames/battleLocomotion.js';
import {BATTLE_OBSTACLES,obstacleHit,obstaclesAlong} from '../src/game/minigames/battleObstacles.js';
setBattleTerrain(field);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} != ${y}`);
const worldHit=(a,b)=>Math.min(Infinity,...[...obstaclesAlong(a,b)].map(c=>obstacleHit(a,b,c)));

test('authored resident head keeps old damage while body halves it independent of custom art',()=>{
 const p={x:100,z:0,yaw:0,art:{arbitrary:'drawn gun'}},floor=battleHeight(p.x,p.z);
 for(const [y,region,multiplier]of [[1.25,'head',1],[.6,'body',.5]]){const hit=traceBattleBody({x:100,y:floor+y,z:2},{x:100,y:floor+y,z:-2},p);assert.equal(hit.region,region);assert.equal(hit.multiplier,multiplier);assert.ok(hit.t>0&&hit.t<1);}
 assert.equal(traceBattleBody({x:100,y:floor+1.25,z:2},{x:100,y:floor+1.25,z:-2},{...p,crouched:true}),null);
 assert.equal(traceBattleBody({x:100,y:floor+.2,z:0},{x:100,y:floor+.2,z:0},p).t,0);
});
test('prone head and feet rotate with yaw instead of retaining a standing hit column',()=>{
 const p={x:100,z:0,yaw:Math.PI/2,prone:true},y=battleHeight(100,0);
 assert.equal(traceBattleBody({x:100.85,y:y+.5,z:-2},{x:100.85,y:y+.5,z:2},p).region,'head');
 assert.equal(traceBattleBody({x:99.5,y:y+.2,z:-2},{x:99.5,y:y+.2,z:2},p).region,'body');
 assert.equal(traceBattleBody({x:100,y:y+1.2,z:-2},{x:100,y:y+1.2,z:2},p),null);
 const bounds=battleCombatBounds(p);near(bounds.max.x,101.24);near(bounds.min.x,99.35);near(bounds.max.y-y,.95);assert.equal(battleFootprint(p).length,4);
});
test('side shoulders and forward armed hands are body hits without enlarging the leg region',()=>{
 const floor=battleHeight(100,0);
 for(const [crouched,y]of [[false,.75],[true,.25]]){const p={x:100,z:0,crouched};assert.equal(traceBattleBody({x:100.44,y:floor+y,z:2},{x:100.44,y:floor+y,z:-1},p).region,'body');assert.equal(traceBattleBody({x:99,y:floor+y,z:-.4},{x:101,y:floor+y,z:-.4},p).multiplier,.5);assert.ok(battleBodySamples(p).some(point=>Math.abs(point.x-p.x)>.4));}
 assert.equal(traceBattleBody({x:100.44,y:floor+.25,z:2},{x:100.44,y:floor+.25,z:-1},{x:100,z:0}),null);
});
test('bounded visibility samples reach the inward silhouette corners for each posture',()=>{
 for(const p of [{x:100,z:0},{x:100,z:0,crouched:true},{x:100,z:0,prone:true}]){const points=battleBodySamples(p),head=battleHitVolumes(p).head;assert.equal(points.length,40);assert.ok(points.some(v=>Math.abs(v.x-p.x-head.max[0])<.001&&Math.abs(v.y-battleHeight(p.x,p.z)-head.max[1])<.001));assert.ok(points.every(v=>traceBattleBody(v,v,p)));}
});
test('a window exposes an authored head sample when the old eye-only ray is blocked',()=>{
 const p={x:62.75,z:-15.2},origin={x:62.75,z:-12.8,y:battleHeight(62.75,-12.8)+.8},eye={x:p.x,z:p.z,y:battleHeight(p.x,p.z)+1.25};
 assert.ok(Number.isFinite(worldHit(origin,eye)));
 const sample=battleBodySamples(p).find(point=>!Number.isFinite(worldHit(origin,point)));assert.ok(sample);const hit=traceBattleBody(origin,sample,p);assert.equal(hit.region,'head');assert.ok(hit.t<worldHit(origin,sample));
 assert.equal(battleBodySamples({...p,crouched:true}).some(point=>!Number.isFinite(worldHit(origin,point))),false);
});
test('prone crawling and turning use the extended footprint; sprint and vault stay unavailable',()=>{
 const p={x:59.68,z:-9.65,yaw:Math.PI/2,prone:true,crouched:false};assert.equal(battlePostureBlocked(p),false);assert.equal(battlePostureBlocked({...p,yaw:0}),true);
 const turn=resolveBattlePosture(p,{prone:true,yaw:0});near(turn.yaw,Math.PI/2);assert.equal(turn.prone,true);assert.equal(battleVaultPlan(p),null);
 const moved=moveBattleMotion({x:100,z:0,prone:true},{x:0,z:-1,prone:true,yaw:0,sprint:true});near(moved.z,-.08);assert.equal(moved.sprinting,false);near(battleEyeHeight(moved),.5);
 assert.equal(resolveBattlePosture({x:59.68,z:-9.65,yaw:0},{prone:true,yaw:0}).prone,undefined);
 assert.equal(battlePostureBlocked({x:109,z:0,yaw:Math.PI/2,prone:true}),true);
});
test('prone release preserves the low stance under a ceiling and crouches when only crouch clearance opens',()=>{
 const ceiling=BATTLE_OBSTACLES.find(c=>Math.abs(c.x-59.68)<.01&&Math.abs(c.z+11)<.01),oldY=ceiling.baseY,oldH=ceiling.height,p={x:ceiling.x,z:ceiling.z,yaw:0,prone:true,crouched:false};
 try{ceiling.baseY=battleHeight(p.x,p.z)+1;ceiling.height=1;assert.equal(battlePostureBlocked(p),false);const held=resolveBattlePosture(p,{prone:false,yaw:0});assert.equal(held.prone,true);assert.equal(held.crouched,false);
  ceiling.baseY=battleHeight(p.x,p.z)+1.2;const released=resolveBattlePosture(p,{prone:false,yaw:0});assert.equal(released.prone,false);assert.equal(released.crouched,true);
 }finally{ceiling.baseY=oldY;ceiling.height=oldH;}
});
