import test from 'node:test';
import assert from 'node:assert/strict';
import {battleLocalPresentation,BattleLocalCorrection,BattleRemoteTimeline} from '../src/game/minigames/battleRealtime.js';
import {moveBattle} from '../src/game/minigames/battleModel.js';

const input={x:0,z:-1,yaw:0},player={id:'peer',visible:true,alive:true,x:0,z:100,yaw:0,pitch:0};
const room=(elapsed,p=player,id='room')=>({id,elapsed,players:[p]});
test('sub-tick presentation travels at render cadence without changing fixed prediction or weapon stats',()=>{
 let fixed={...player,weapon:{magazine:8}},clock=0,previous=fixed.z,changed=0,sent=0;
 for(let i=0;i<60;i++){
  clock+=1/60;if(clock>=.05){clock%=.05;fixed=moveBattle(fixed,input,.05);sent++;}
  const before=JSON.stringify(fixed),render=battleLocalPresentation(fixed,input,clock);
  assert.equal(JSON.stringify(fixed),before);assert.equal(render.weapon.magazine,8);
  if(Math.abs(render.z-previous)>.0001)changed++;previous=render.z;
 }
 assert.equal(changed,60);assert.equal(sent,20);assert.ok(Math.abs(previous-(100-5.2))<1e-8);
});
test('sub-tick prediction cannot accumulate excess movement, advance a paused input or exceed one fixed tick',()=>{
 const p={...player};assert.equal(battleLocalPresentation(p,input,.03,false),p);assert.equal(battleLocalPresentation(p,input,0),p);
 assert.deepEqual(battleLocalPresentation(p,input,5),moveBattle(p,input,.05));
 assert.deepEqual(battleLocalPresentation(p,input,.02),battleLocalPresentation(p,input,.02));
});
test('correction keeps the old visual position at reconciliation, decays, and snaps large teleports',()=>{
 const c=new BattleLocalCorrection({blocked:()=>false});c.reconcile({x:1,z:2},{x:.7,z:2});assert.equal(c.sample({x:.7,z:2}).x,1);
 assert.ok(c.sample({x:.7,z:2},.045).x<1);for(let i=0;i<50;i++)c.sample({x:.7,z:2},.02);
 assert.ok(Math.abs(c.sample({x:.7,z:2}).x-.7)<.001);c.reconcile({x:10,z:2},{x:0,z:2});assert.equal(c.sample({x:0,z:2}).x,0);
});
test('local corrections reject cover crossings and reset when crouch or prone posture changes',()=>{
 const c=new BattleLocalCorrection({blocked:x=>x>.25});c.reconcile({x:.5,z:100},{x:0,z:100});
 assert.equal(c.sample({x:0,z:100}).x,0);assert.equal(c.x,0);
 for(const change of [{crouched:true},{prone:true}]){
  const next={x:0,z:100,...change};c.reconcile({x:.2,z:100},next);assert.equal(c.sample(next).x,0);
 }
});
test('full prone silhouette prevents extrapolation through the arena edge while crouching remains legal',()=>{
 const prone=new BattleRemoteTimeline(),crouch=new BattleRemoteTimeline();
 for(const [timeline,posture]of [[prone,{prone:true}],[crouch,{crouched:true}]]){
  timeline.push(room(0,{...player,x:0,z:108,yaw:0,...posture}),0);
  timeline.push(room(.1,{...player,x:0,z:108.5,yaw:0,...posture}),100);
 }
 assert.equal(prone.sample('peer',240).z,108.5);assert.equal(crouch.sample('peer',240).z,109);
});
test('remote timeline interpolates short gaps and extrapolates at most 100ms with a bounded spatial offset',()=>{
 const timeline=new BattleRemoteTimeline({blocked:()=>false});timeline.push(room(0),0);timeline.push(room(.1,{...player,x:.5}),100);
 assert.ok(Math.abs(timeline.sample('peer',100).x-.3)<1e-9);assert.ok(Math.abs(timeline.sample('peer',190).x-.75)<1e-9);
 assert.equal(timeline.sample('peer',10000).x,1);assert.equal(timeline.sample('peer',300).x,1);
});
test('hidden, removed, dead, new-room, posture and teleport snapshots never use stale visible motion',()=>{
 const timeline=new BattleRemoteTimeline({blocked:()=>false});timeline.push(room(0),0);timeline.push(room(.1,{...player,x:.5}),100);
 timeline.push(room(.2,{id:'peer',alive:true,visible:false}),200);assert.equal(timeline.sample('peer',201),null);
 timeline.push(room(.3,{...player,x:1}),300);assert.equal(timeline.sample('peer',301).x,1);
 timeline.push(room(.4,{...player,x:1.5,prone:true}),400);assert.equal(timeline.sample('peer',401).x,1.5);assert.equal(timeline.sample('peer',401).prone,true);
 timeline.push(room(.5,{...player,x:10,prone:true}),500);assert.equal(timeline.sample('peer',501).x,10);
 timeline.push({id:'room',elapsed:.6,players:[]},600);assert.equal(timeline.sample('peer',600),null);
 timeline.push(room(0,player,'next'),700);assert.equal(timeline.sample('peer',700).x,0);
 timeline.push(room(.1,{...player,alive:false},'next'),800);assert.equal(timeline.sample('peer',800),null);
});
test('duplicate roster packets preserve velocity and out-of-order frames are ignored',()=>{
 const timeline=new BattleRemoteTimeline({blocked:()=>false});timeline.push(room(0),0);timeline.push(room(.1,{...player,x:.5}),100);
 timeline.push(room(.1,{...player,x:.5}),105);assert.equal(timeline.sample('peer',240).x,1);
 timeline.push(room(.05,{...player,x:.1}),110);assert.equal(timeline.sample('peer',240).x,1);
 timeline.push(room(.05,{...player,x:.1,prone:true}),111);assert.equal(timeline.sample('peer',240).x,1);assert.equal(timeline.sample('peer',240).prone,false);
});
test('remote yaw takes the short arc and predicted motion stops before cover and arena boundaries',()=>{
 const timeline=new BattleRemoteTimeline({blocked:x=>x>.6});timeline.push(room(0,{...player,yaw:Math.PI-.1}),0);timeline.push(room(.1,{...player,x:.5,yaw:-Math.PI+.1}),100);
 assert.ok(Math.abs(Math.abs(timeline.sample('peer',90).yaw)-Math.PI)<.001);assert.equal(timeline.sample('peer',240).x,.5);
 const edge=new BattleRemoteTimeline({blocked:()=>false});edge.push(room(0,{...player,x:109}),0);edge.push(room(.1,{...player,x:109.4}),100);assert.equal(edge.sample('peer',240).x,109.4);
});
