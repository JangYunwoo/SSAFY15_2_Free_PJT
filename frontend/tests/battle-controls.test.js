import test from 'node:test';
import assert from 'node:assert/strict';
import {battleLook,normalizeBattleControls,loadBattleControls,saveBattleControls,rebindBattleAction,battleAction,battleMoveInput,battleAimState,CONTROL_KEY} from '../src/game/minigames/battleControls.js';
import * as graphics from '../src/game/minigames/battlePerformance.js';

test('mouse rotation is independent of event frequency and uses separate ADS gain',()=>{
  const settings=normalizeBattleControls();const one=battleLook(0,0,120,50,settings);
  let many={yaw:0,pitch:0};for(let i=0;i<12;i++)many=battleLook(many.yaw,many.pitch,10,50/12,settings);
  assert.ok(Math.abs(many.yaw-one.yaw)<1e-12);assert.ok(Math.abs(many.pitch-one.pitch)<1e-12);
  const ads=battleLook(0,0,120,50,settings,true);assert.ok(Math.abs(ads.yaw-one.yaw*settings.ads)<1e-12);
  assert.ok(Math.abs(ads.pitch-one.pitch*settings.ads)<1e-12);
  const inverted=battleLook(0,0,120,50,{...settings,invertY:true});assert.equal(inverted.yaw,one.yaw);assert.equal(inverted.pitch,-one.pitch);
});
test('invalid settings cannot create NaN rotation, extreme speed or ambiguous bindings',()=>{
  const settings=normalizeBattleControls({sensitivity:NaN,ads:99,crosshair:-5,bindings:{pickup:'KeyW'}});
  assert.equal(settings.sensitivity,.7);assert.equal(settings.ads,1.2);assert.equal(settings.crosshair,1);assert.equal(settings.bindings.pickup,'KeyE');
  const result=battleLook(0,0,Infinity,NaN,settings);assert.deepEqual(result,{yaw:0,pitch:0});
  const extreme=battleLook(0,0,50000,50000,settings);assert.ok(Math.abs(extreme.yaw)<=Math.PI);assert.equal(extreme.pitch,-1.1);
});
test('aim mode supports hold or toggle and rejects unknown saved values',()=>{
  assert.equal(normalizeBattleControls().aimMode,'toggle');
  assert.equal(normalizeBattleControls({aimMode:'hold'}).aimMode,'hold');
  assert.equal(normalizeBattleControls({aimMode:'once'}).aimMode,'toggle');
  assert.equal(battleAimState('hold',false,true),true);assert.equal(battleAimState('hold',true,false),false);
  assert.equal(battleAimState('toggle',false,true),true);assert.equal(battleAimState('toggle',true,false),true);assert.equal(battleAimState('toggle',true,true),false);
});
test('remaps apply to movement and actions while conflicts and menu escape remain protected',()=>{
  const settings=normalizeBattleControls();assert.match(rebindBattleAction(settings,'pickup','KeyW'),/사용 중/);
  assert.equal(rebindBattleAction(settings,'forward','KeyI'),'');assert.equal(rebindBattleAction(settings,'pickup','KeyW'),'');
  assert.equal(battleAction('KeyW',settings),'pickup');assert.equal(battleAction('KeyE',settings),undefined);
  assert.deepEqual(battleMoveInput(new Set(['KeyI']),settings,true),{x:0,z:-1});
  assert.deepEqual(battleMoveInput(new Set(['KeyI','KeyD']),settings,false),{x:0,z:0});
  assert.notEqual(rebindBattleAction(settings,'forward','Escape'),'');assert.notEqual(rebindBattleAction(settings,'forward','Digit1'),'');
});
test('settings persist, recover from corrupt storage, and tolerate storage denial',()=>{
  const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  const settings=normalizeBattleControls({sensitivity:.45,invertY:true});rebindBattleAction(settings,'reload','KeyT');
  assert.equal(saveBattleControls(storage,settings),true);assert.deepEqual(loadBattleControls(storage),settings);
  values.set(CONTROL_KEY,'{broken');assert.equal(loadBattleControls(storage).sensitivity,.7);
  const denied={getItem:()=>{throw Error('denied');},setItem:()=>{throw Error('full');}};
  assert.equal(saveBattleControls(denied,settings),false);assert.equal(loadBattleControls(denied).sensitivity,.7);
});
test('HUD defaults and legacy profiles use exploration; all three layouts survive reload',()=>{
  assert.equal(normalizeBattleControls().hudLayout,'explore');
  assert.equal(normalizeBattleControls({sensitivity:.45}).hudLayout,'explore');
  assert.equal(normalizeBattleControls({hudLayout:'unknown'}).hudLayout,'explore');
  const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  for(const hudLayout of ['spread','combat','explore']){
    const controls=normalizeBattleControls({hudLayout,sensitivity:.45});
    assert.equal(saveBattleControls(storage,controls),true);
    const loaded=loadBattleControls(storage);assert.equal(loaded.hudLayout,hudLayout);assert.equal(loaded.sensitivity,.45);
  }
});

test('legacy controls enable frame priority without losing the selected quality or an explicit opt-out',()=>{
  assert.equal(normalizeBattleControls({graphics:'high',sensitivity:.45}).adaptiveGraphics,true);
  const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  const controls=normalizeBattleControls({graphics:'high',adaptiveGraphics:false,sensitivity:.45});
  assert.equal(saveBattleControls(storage,controls),true);assert.equal(loadBattleControls(storage).adaptiveGraphics,false);
  assert.equal(loadBattleControls(storage).graphics,'high');assert.equal(loadBattleControls(storage).sensitivity,.45);
});

test('adaptive rendering starts within the chosen ceiling and fixed mode restores full quality and the shared renderer',()=>{
  const r={ratio:2,shadowMap:{enabled:true},getPixelRatio(){return this.ratio;},setPixelRatio(v){this.ratio=v;},getSize:v=>v.set(1280,720),setSize(){}};
  const shadow={map:null,mapSize:{x:2048,set(x){this.x=x;}},needsUpdate:false};
  const workloads=[],shadowRates=[],g={controls:normalizeBattleControls({graphics:'high'}),daylight:{sun:{castShadow:true,shadow},setShadowRate:v=>shadowRates.push(v)},presentation:{setQuality:p=>workloads.push(p)}};
  graphics.applyBattleQuality(g,r);assert.equal(r.ratio,1);assert.equal(shadow.mapSize.x,1024);assert.equal(shadowRates.at(-1),20);assert.deepEqual(workloads.at(-1),{scatter:.75,effects:.75,terrain:1});
  g.qualityBudget.tier=0;graphics.applyBattleQuality(g,r);assert.equal(r.ratio,.75);assert.equal(shadow.mapSize.x,512);assert.equal(shadowRates.at(-1),15);assert.deepEqual(workloads.at(-1),{scatter:.45,effects:.5,terrain:0});
  g.controls.adaptiveGraphics=false;graphics.applyBattleQuality(g,r);assert.equal(r.ratio,1);assert.equal(shadow.mapSize.x,2048);assert.equal(shadowRates.at(-1),30);assert.deepEqual(workloads.at(-1),{scatter:1,effects:1,terrain:1});
  graphics.restoreBattleQuality(g);assert.equal(r.ratio,2);assert.equal(r.shadowMap.enabled,true);assert.equal(shadowRates.at(-1),null);assert.equal(g.qualityBudget,null);assert.deepEqual(workloads.at(-1),{scatter:1,effects:1,terrain:1});
});

test('sustained slow frames reduce work; a single pause and menu time do not change quality',()=>{
  const budget=new graphics.BattleGraphicsBudget();let now=0;budget.update(now,true);
  budget.update(now+=1000,true);assert.equal(budget.tier,1,'A tab or debugger pause is not a rendering budget sample');
  for(let i=0;i<80;i++)budget.update(now+=25,true);assert.equal(budget.tier,0);
  for(let i=0;i<3000;i++)budget.update(now+=8,false);assert.equal(budget.tier,0,'Menus must not restore quality from artificially light frames');
  for(let i=0;i<7000;i++)budget.update(now+=8,true);assert.equal(budget.tier,1);
  assert.equal(new graphics.BattleGraphicsBudget(1).maxTier,1);
});

test('quality recovery has hysteresis and quickly backs off when a higher tier overloads recording',()=>{
  const budget=new graphics.BattleGraphicsBudget();let now=0;
  for(let i=0;i<2400;i++)budget.update(now+=8,true);assert.equal(budget.tier,2);
  for(let i=0;i<150;i++)budget.update(now+=25,true);assert.equal(budget.tier,1);
  for(let i=0;i<150;i++)budget.update(now+=25,true);assert.equal(budget.tier,0);
  for(let i=0;i<1000;i++)budget.update(now+=8,true);assert.equal(budget.tier,0,'Do not bounce resolution back during a brief recovery');
});
test('game motion defaults on independently of OS preferences and persists an explicit off choice',()=>{
  assert.equal(normalizeBattleControls().motionEnabled,true);
  assert.equal(normalizeBattleControls({sensitivity:.5}).motionEnabled,true);
  assert.equal(normalizeBattleControls({motionEnabled:'false'}).motionEnabled,true);
  const values=new Map(),storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
  for(const motionEnabled of [false,true]){
    assert.equal(saveBattleControls(storage,{motionEnabled}),true);
    assert.equal(loadBattleControls(storage).motionEnabled,motionEnabled);
  }
  assert.equal(loadBattleControls({getItem(){throw Error('denied');}}).motionEnabled,true);
  assert.equal(saveBattleControls({setItem(){throw Error('full');}},{motionEnabled:false}),false);
});
