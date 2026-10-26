import test from 'node:test';
import assert from 'node:assert/strict';
import {battleLook,battleRadiansPerCount,normalizeBattleControls,loadBattleControls,saveBattleControls} from '../src/game/minigames/battleControls.js';
import {BattleFireIntent,nextBattleFireAt} from '../src/game/minigames/battleFireInput.js';
import {BattleTraining} from '../src/game/minigames/battleTraining.js';

test('legacy saved gains remain unchanged; calibrated cm/360 survives storage',()=>{
  const legacy=normalizeBattleControls({sensitivity:.45,ads:.6});
  assert.equal(legacy.sensitivityMode,'relative');assert.equal(battleRadiansPerCount(legacy),.0023*.45);
  const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  const physical=normalizeBattleControls({...legacy,sensitivityMode:'cm360',dpiDeclared:1600,targetCm360:35,calibrationScale:1.2});
  assert.ok(saveBattleControls(storage,physical));assert.deepEqual(loadBattleControls(storage),physical);
  assert.equal(normalizeBattleControls({dpiDeclared:0,targetCm360:Infinity,calibrationScale:NaN}).dpiDeclared,100);
});

test('40 cm at declared 800 DPI is one revolution at 30 through 240 FPS',()=>{
  const settings=normalizeBattleControls({sensitivityMode:'cm360',dpiDeclared:800,targetCm360:40});
  const counts=800*40/2.54;
  for(const fps of [30,60,120,144,240]){
    let pose={yaw:0,pitch:0};for(let i=0;i<fps;i++)pose=battleLook(pose.yaw,pose.pitch,counts/fps,0,settings);
    assert.ok(Math.abs(pose.yaw)<1e-10,`${fps} FPS`);
  }
  const hip=battleLook(0,0,100,20,settings),ads=battleLook(0,0,100,20,settings,true);
  assert.ok(Math.abs(ads.yaw-hip.yaw*settings.ads)<1e-12);
  const corrected=battleLook(0,0,100,20,{...settings,calibrationScale:1.2});
  assert.ok(Math.abs(corrected.yaw-hip.yaw*1.2)<1e-12);
});

test('a short click retains its original aim once; pause discards it without delayed fire',()=>{
  const clicks=new BattleFireIntent(),range=new BattleTraining('rifle',{},{});
  clicks.capture(0,0,true);clicks.capture(1.4,.3,false);
  // The button was released and view rotated before the next render update.
  const aim=clicks.consume(true);
  range.tick(1/120,{x:0,z:0,yaw:1.4,pitch:.3,fire:!!aim,fireAim:aim},()=>.5);
  const shot=range.room.effects.find(e=>e.type==='shot');
  assert.equal(shot.yaw,0);assert.equal(shot.pitch,0);assert.equal(range.room.players[0].yaw,1.4);
  assert.equal(range.room.players[0].weapon.magazine,23);assert.equal(clicks.consume(true),null);
  clicks.capture(0,0,false);assert.equal(clicks.consume(false),null);assert.equal(clicks.consume(true),null);
});

test('sustained fire cadence does not slow at different render rates or burst after stalls',()=>{
  const counts=[];
  for(const fps of [30,60,120,144,240]){
    const range=new BattleTraining('rifle',{},{}),p=range.room.players[0];p.weapon.magazine=1000;
    for(let i=0;i<fps*3;i++)range.tick(1/fps,{x:0,z:0,yaw:1,pitch:0,fire:true},()=>.5);
    counts.push(1000-p.weapon.magazine);
  }
  assert.deepEqual(counts,[17,17,17,17,17]);
  assert.equal(nextBattleFireAt(.18,1,.18),1.18);
  assert.ok(Math.abs(nextBattleFireAt(.18,.2,.18)-.36)<1e-12);
});
