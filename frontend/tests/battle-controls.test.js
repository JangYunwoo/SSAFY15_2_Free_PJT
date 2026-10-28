import test from 'node:test';
import assert from 'node:assert/strict';
import {battleLook,normalizeBattleControls,loadBattleControls,saveBattleControls,rebindBattleAction,battleAction,battleMoveInput,CONTROL_KEY} from '../src/game/minigames/battleControls.js';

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
