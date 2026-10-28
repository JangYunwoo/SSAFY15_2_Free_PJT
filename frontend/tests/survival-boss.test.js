import test from 'node:test';
import assert from 'node:assert/strict';
import { SurvivalModel } from '../src/game/minigames/survivalModel.js';
import { BOSS_RULES, makeBoss, stepBoss, blastRadius, blastPower } from '../src/game/minigames/survivalBoss.js';
import { rollBossRewards, applyReward, availableRewards } from '../src/game/minigames/survivalRewards.js';
const enemy=(id,x,z,hp=10)=>({id,type:'chaser',x,z,r:.46,hp,maxHp:hp});
const shot=(overrides={})=>({id:100,x:0,y:.65,z:0,vx:0,vy:0,vz:-24,life:2,damage:2,...overrides});

test('first boss arrives at two minutes once, clears the old wave, and suppresses new adds',()=>{
  const m=new SurvivalModel({random:()=>0});m.elapsed=BOSS_RULES.interval-.01;m.spawnAt=Infinity;m.spawn('chaser');m.bullets.push(shot({enemy:true}));m.tick(.05);
  assert.equal(m.bossRound,1);assert.equal(m.enemies.length,1);assert.equal(m.enemies[0].type,'boss');assert.equal(m.bullets.filter(b=>b.enemy).length,0);
  assert.ok(Math.hypot(m.enemies[0].x-m.player.x,m.enemies[0].z-m.player.z)>=9.8);
  for(let i=0;i<60;i++)m.tick(.05);assert.equal(m.bossRound,1);assert.equal(m.enemies.length,1);
});
test('boss cycles telegraphed dash, radial volley, quake and vulnerable recoveries',()=>{
  const b=makeBoss(1,1,1,0), p={x:2,z:2};
  stepBoss(b,0,b.until,p);assert.equal(b.phase,'chargeWarn');assert.equal(b.aimX,2);
  const locked=b.dx;const actions=stepBoss(b,.05,b.until,{x:-3,z:0});assert.equal(b.phase,'charge');assert.equal(b.dx,locked);assert.ok(actions.some(a=>a.type==='move'));
  stepBoss(b,0,b.until,p);assert.equal(b.phase,'recover');stepBoss(b,0,b.until,p);stepBoss(b,0,b.until,p);assert.equal(b.phase,'novaWarn');
  const nova=stepBoss(b,0,b.until,p);assert.equal(nova.filter(a=>a.type==='nova').length,1);assert.equal(b.phase,'recover');assert.ok(!stepBoss(b,0,b.until-.1,p).some(a=>a.type==='nova'));
  stepBoss(b,0,b.until,p);stepBoss(b,0,b.until,p);assert.equal(b.phase,'quakeWarn');
  const quake=stepBoss(b,0,b.until,{x:9,z:9}).find(a=>a.type==='quake');assert.equal(quake.x,2);assert.equal(quake.radius,2.4);
});
test('boss armor and exposed weakness change damage; defeat grants one special reward and schedules next boss',()=>{
  const m=new SurvivalModel({spawning:false});m.startBoss();const b=m.enemies[0];
  m.damageEnemy(b,10);assert.equal(b.maxHp-b.hp,5.5);b.phase='recover';m.damageEnemy(b,10);assert.equal(b.maxHp-b.hp,23);
  m.damageEnemy(b,10000);assert.equal(m.bossKills,1);assert.equal(m.nextBossAt,m.elapsed+BOSS_RULES.interval);assert.ok(m.upgradeDue);
  assert.deepEqual(m.upgradeChoices().map(c=>c.kind),['pierce','ricochet','blast']);assert.ok(m.upgradeChoices().every(c=>c.source==='boss'));
  m.damageEnemy(b,10000);assert.equal(m.bossKills,1);assert.equal(m.rewardQueue.length,0);
  const id=m.upgradeChoices()[0].id;assert.equal(m.upgrade(id),true);assert.equal(m.pierce,1);assert.equal(m.upgrade(id),false);
});
test('piercing hits distinct enemies once and still stops at cover',()=>{
  const m=new SurvivalModel({spawning:false});m.enemies=[enemy(1,0,-1),enemy(2,0,-2)];const b=shot({pierceLeft:1});m.playerBullet(b,.2);
  assert.deepEqual(m.enemies.map(e=>e.hp),[8,8]);m.playerBullet(b,.2);assert.deepEqual(m.enemies.map(e=>e.hp),[8,8]);
  m.enemies=[enemy(3,-4,1),enemy(4,-4,5)];const covered=shot({x:-4,vz:24,pierceLeft:4,bouncesLeft:3,ricochet:3});m.playerBullet(covered,.3);
  assert.equal(m.enemies[0].hp,8);assert.equal(m.enemies[1].hp,10);assert.equal(covered.life,0);
});
test('ricochet redirects to a nearby target with reduced damage and no repeated target',()=>{
  const m=new SurvivalModel({spawning:false});m.enemies=[enemy(1,0,-1),enemy(2,1.6,-1)];const b=shot({bouncesLeft:1,ricochet:1});m.playerBullet(b,.2);
  assert.equal(m.enemies[0].hp,8);assert.ok(Math.abs(m.enemies[1].hp-8.6)<1e-9);assert.equal(b.hitIds.size,2);assert.equal(b.bouncesLeft,0);
});
test('explosion deals bounded non-recursive area damage and special ranks keep improving damage',()=>{
  const m=new SurvivalModel({spawning:false});m.enemies=[enemy(1,0,-1),enemy(2,1,-1),enemy(3,6,-1)];m.playerBullet(shot({blast:1}),.2);
  assert.deepEqual(m.enemies.map(e=>e.hp),[8,9,10]);assert.equal(m.events.filter(e=>e.type==='blast').length,1);
  for(let i=0;i<10;i++)for(const c of rollBossRewards(m))applyReward(m,c);
  m.shoot({x:0,y:1,z:0},{x:0,y:1,z:-10});const b=m.bullets[0];assert.equal(b.pierceLeft,4);assert.equal(b.bouncesLeft,3);assert.ok(b.damage>1.5);assert.equal(blastRadius(100),3.2);assert.equal(blastPower(100),1);
});
test('boss and normal level rewards queue without replacing each other',()=>{
  const m=new SurvivalModel({spawning:false,random:()=>0});m.queueReward([{id:'normal',kind:'power',rarity:'common',level:2}]);m.queueReward(rollBossRewards(m));
  assert.equal(m.upgrade('normal'),true);assert.ok(m.upgradeDue);assert.equal(m.upgradeChoices()[0].source,'boss');
  assert.equal(m.upgrade(m.upgradeChoices()[2].id),true);assert.equal(m.blast,1);assert.equal(m.upgradeDue,false);
});
test('unlocked special weapons remain in normal reward pool after all base stats are capped',()=>{
  const m=new SurvivalModel();m.crit=m.range=m.dash=m.sustain=5; m.burstCount=m.pellets=5;m.fireRate=2.5;m.speed=1.7;m.maxHp=10;m.hp=9;
  assert.deepEqual(availableRewards(m),['power','heal']);applyReward(m,rollBossRewards(m)[0]);assert.deepEqual(availableRewards(m),['power','heal','pierce']);
  applyReward(m,{kind:'pierce',rarity:'rare'});assert.equal(m.pierce,3);applyReward(m,{kind:'pierce',rarity:'legendary'});assert.equal(m.pierce,6);
});
