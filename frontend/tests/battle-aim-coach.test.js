import test from 'node:test';
import assert from 'node:assert/strict';
import {BattleAimCoach,BattleAimTraining,aimCandidates,aimSensitivityFields,loadAimProfile,saveAimProfile,AIM_PROFILE_KEY} from '../src/game/minigames/battleAimCoach.js';
import {normalizeBattleControls,battleRadiansPerCount} from '../src/game/minigames/battleControls.js';

test('candidate tests preserve saved settings and compare unique gains even at boundaries',()=>{
 for(const settings of [normalizeBattleControls(),normalizeBattleControls({sensitivity:.2}),normalizeBattleControls({sensitivity:2}),normalizeBattleControls({sensitivityMode:'cm360',targetCm360:5}),normalizeBattleControls({sensitivityMode:'cm360',targetCm360:200})]){
  const before=structuredClone(settings),profiles=aimCandidates(settings),coach=new BattleAimCoach(settings);
  assert.equal(profiles.length,3);assert.equal(new Set(profiles.map(p=>p.gain)).size,3);
  assert.equal(profiles[0].gain,battleRadiansPerCount(settings));assert.equal(coach.schedule.length,18);
  for(const p of profiles)assert.equal(coach.schedule.filter(t=>t.profile===p.id).length,6);
  assert.deepEqual(settings,before);
 }
});

test('paused time and rendering stalls cannot become false timeout or reaction-time scores',()=>{
 const coach=new BattleAimCoach(normalizeBattleControls());
 coach.observe(0,true,0,0);coach.observe(200,true,0,0);coach.observe(300,false,0,0);
 coach.observe(20000,true,0,0);assert.equal(coach.index,0);assert.equal(coach.clock,.2);
 coach.observe(21000,true,0,0);assert.equal(coach.interruptions,1);assert.equal(coach.index,0);
 assert.equal(coach.fire(coach.target.yaw,coach.target.pitch),false);
});

function complete(coach,secondsForProfile){
 let now=0;coach.observe(now,true,0,0);
 while(!coach.complete){
  const target={...coach.target},seconds=secondsForProfile(target.profile),steps=Math.round((seconds+.35)*1000/50);
  for(let i=0;i<steps;i++){now+=50;coach.observe(now,true,target.yaw,target.pitch);}
  assert.ok(coach.fire(target.yaw,target.pitch));
 }
 return coach.summary();
}

test('comparable results retain current sensitivity, while a repeatably better candidate is offered explicitly',()=>{
 const base=normalizeBattleControls();
 const tie=complete(new BattleAimCoach(base),()=>1);assert.equal(tie.recommendedId,0);assert.equal(tie.changed,false);assert.ok(tie.enough);
 const better=complete(new BattleAimCoach(base),id=>id===1?.55:1.3);assert.equal(better.recommendedId,1);assert.ok(better.changed);assert.ok(better.enough);
 assert.deepEqual(base,normalizeBattleControls());
});

test('repeated misses and poor completion cannot manufacture a confident recommendation',()=>{
 const coach=new BattleAimCoach(normalizeBattleControls());let now=0;
 while(!coach.complete){coach.observe(now,true,1,0);now+=100;}
 const summary=coach.summary();assert.equal(summary.enough,false);assert.equal(summary.recommendedId,0);
 assert.equal(summary.profiles.reduce((sum,p)=>sum+p.timeouts,0),18);
});

test('the actual local gun uses click aim, replenishes range ammo and requires release for the next target',()=>{
 const range=new BattleAimTraining(normalizeBattleControls(),{},{}),goal={...range.coach.target};
 const input={x:1,z:1,yaw:1,pitch:0,fire:true,fireAim:{yaw:goal.yaw,pitch:goal.pitch,aim:false},timeMs:0};
 range.tick(.05,input,()=>.5);
 for(let timeMs=50;timeMs<=400;timeMs+=50)range.tick(.05,{...input,timeMs},()=>.5);
 assert.equal(range.coach.index,1);assert.equal(range.room.players[0].weapon.magazine,8);
 assert.equal(range.room.players[0].x,0);assert.equal(range.room.players[0].z,100);
 for(let timeMs=450;timeMs<=1000;timeMs+=50)range.tick(.05,{...input,timeMs,fireAim:{...range.coach.target}},()=>.5);
 assert.equal(range.coach.index,1);
 range.tick(.05,{...input,fire:false,timeMs:1050},()=>.5);
 range.tick(.05,{...input,timeMs:1100,fireAim:{...range.coach.target}},()=>.5);
 assert.equal(range.coach.index,2);
});

test('rollback history stores only bounded sensitivity fields and tolerates corruption or unavailable storage',()=>{
 const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
 const before=normalizeBattleControls(),after=normalizeBattleControls({sensitivity:.56});
 assert.ok(saveAimProfile(storage,before,after));assert.deepEqual(loadAimProfile(storage),{version:1,before:aimSensitivityFields(before),after:aimSensitivityFields(after)});
 const corrupt=JSON.parse(values.get(AIM_PROFILE_KEY));corrupt.before.sensitivity=999;values.set(AIM_PROFILE_KEY,JSON.stringify(corrupt));assert.equal(loadAimProfile(storage),null);
 const denied={getItem(){throw Error('denied');},setItem(){throw Error('full');}};assert.equal(loadAimProfile(denied),null);assert.equal(saveAimProfile(denied,before,after),false);
});

test('an inactive coach cannot fire or advance simulation even with a held input',()=>{
 const range=new BattleAimTraining(normalizeBattleControls(),{},{});
 range.coach.observe(0,true,0,0);range.coach.observe(200,true,0,0);range.coach.observe(400,true,0,0);
 range.tick(.05,{x:0,z:0,yaw:0,pitch:0,fire:true,interactive:false,timeMs:1000},()=>.5);
 assert.equal(range.elapsed,0);assert.equal(range.room.events.length,0);assert.equal(range.coach.index,0);
});
