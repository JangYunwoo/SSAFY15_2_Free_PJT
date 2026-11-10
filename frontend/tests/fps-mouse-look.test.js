import test from 'node:test';
import assert from 'node:assert/strict';
import { fpsMouseLook } from '../src/game/fps/mouse-look.js';
import { normalizeBattleControls } from '../src/game/minigames/battleControls.js';

const motion = {movementX:20, movementY:10}, sniper = {weaponId:'sniper',phase:'ready'};
test('battle mouse look applies the saved gain, ADS multiplier and inversion independently',()=>{
  const settings=normalizeBattleControls({sensitivity:1,ads:.4,invertY:true});
  const hip=fpsMouseLook(0,0,motion,false,sniper,settings);
  assert.equal(hip.yaw,-20*.0023);assert.equal(hip.pitch,10*.0023);
  const ads=fpsMouseLook(0,0,motion,true,sniper,{...settings,invertY:false});
  assert.ok(Math.abs(ads.yaw-hip.yaw*.4)<1e-12);
  assert.ok(Math.abs(ads.pitch+hip.pitch*.4)<1e-12);
});
test('calibrated battle settings turn one revolution per cm/360, standalone scope keeps its weapon gain',()=>{
  const settings=normalizeBattleControls({sensitivityMode:'cm360',dpiDeclared:800,targetCm360:40});
  assert.ok(Math.abs(fpsMouseLook(0,0,{movementX:40*800/2.54,movementY:0},false,sniper,settings).yaw+2*Math.PI)<1e-10);
  assert.equal(fpsMouseLook(0,0,motion,true,sniper).yaw,-20*.00055);
});
