import test from 'node:test';
import assert from 'node:assert/strict';
import {SurvivalModel} from '../src/game/minigames/survivalModel.js';
import {availableRewards,applyReward,rewardLabel} from '../src/game/minigames/survivalRewards.js';
import {makeBoss,stepBoss,bossProfile,BOSS_RULES} from '../src/game/minigames/survivalBoss.js';

test('four new growth branches have tier gains, caps and real labels',()=>{
 const m=new SurvivalModel();
 for(const kind of ['crit','range','dash','sustain']){
  assert.ok(availableRewards(m).includes(kind));
  applyReward(m,{kind,rarity:'legendary'});assert.equal(m[kind],3);assert.notEqual(rewardLabel({kind,rarity:'rare'},m),'강화');
  applyReward(m,{kind,rarity:'legendary'});assert.equal(m[kind],5);assert.ok(!availableRewards(m).includes(kind));
 }
});
test('critical and long-range upgrades change real projectiles; dash upgrade reduces cooldown',()=>{
 const m=new SurvivalModel({spawning:false,random:()=>0});m.crit=5;m.range=5;m.dash=5;
 m.shoot({x:0,z:0},{x:0,z:-10});const b=m.bullets[0];assert.equal(b.damage,3);assert.ok(Math.abs(b.vz)>24);assert.ok(b.life>1.8);
 m.tick(.01,{x:1,z:0,dash:true});assert.equal(m.dashCooldown,.75);
 const normal=new SurvivalModel({spawning:false,random:()=>.99});normal.crit=5;normal.shoot({x:0,z:0},{x:0,z:-10});assert.equal(normal.bullets[0].damage,1.5);
});
test('sustain heals living players only once per kill threshold',()=>{
 const m=new SurvivalModel({spawning:false});m.sustain=5;m.hp=1;
 for(let i=0;i<3;i++)m.damageEnemy({hp:1,type:'chaser',x:0,z:0},2);
 assert.equal(m.hp,2);m.hp=0;
 for(let i=0;i<3;i++)m.damageEnemy({hp:1,type:'chaser',x:0,z:0},2);
 assert.equal(m.hp,0);
});
test('four bosses rotate distinct opening attacks, volleys and quake sizes',()=>{
 assert.equal(BOSS_RULES.interval,120);assert.equal(new Set([1,2,3,4].map(r=>bossProfile(r).id)).size,4);assert.equal(bossProfile(5).id,bossProfile(1).id);
 const phases=[];
 for(let round=1;round<=4;round++){
  const b=makeBoss(round,round,1,0);stepBoss(b,0,b.until,{x:1,z:1});phases.push(b.phase);
  const action=stepBoss(b,0,b.until,{x:1,z:1});
  if(round===3)assert.equal(action.find(a=>a.type==='nova').count,24);
  if(round===4)assert.ok(action.find(a=>a.type==='quake').radius>BOSS_RULES.quakeRadius);
 }
 assert.deepEqual(phases,['chargeWarn','chargeWarn','novaWarn','quakeWarn']);
});

test('boss telegraphs use the actual stomper radius and sprinter travel distance',async()=>{
 const THREE=await import('three');const {SurvivalGame}=await import('../src/game/minigames/survival.js');
 const b=makeBoss(1,4,1,0,0,-5);b.phase='quakeWarn';b.aimX=0;b.aimZ=0;
 const g={model:{enemies:[b],elapsed:0},bossZone:new THREE.Object3D(),bossLane:new THREE.Object3D(),blastEffects:[]};
 SurvivalGame.prototype.renderBoss.call(g);assert.equal(g.bossZone.scale.x,1.5);
 b.round=2;b.phase='chargeWarn';SurvivalGame.prototype.renderBoss.call(g);
 const half=BOSS_RULES.chargeSpeed*BOSS_RULES.chargeDuration*1.35/2;
 assert.equal(g.bossLane.position.z,b.z+half);assert.ok(g.bossLane.scale.y>1);
});
