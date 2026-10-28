import test from 'node:test';import assert from 'node:assert/strict';
import {SurvivalModel,COVER,ARENA_HALF} from '../src/game/minigames/survivalModel.js';
import {makeBoss,BOSS_RULES} from '../src/game/minigames/survivalBoss.js';
test('normal waves stay suppressed throughout boss fight and resume after victory',()=>{
 const m=new SurvivalModel({random:()=>0});m.spawn('chaser');m.spawn('shooter');m.bullets.push({id:99,enemy:true,life:3});m.startBoss();assert.equal(m.enemies.length,1);assert.equal(m.bullets.length,0);assert.equal(m.kills,0);const boss=m.enemies[0];boss.phase='recover';boss.until=Infinity;m.spawnAt=0;
 for(let i=0;i<300;i++)m.tick(.05);assert.deepEqual(m.enemies,[boss]);
 m.damageEnemy(boss,100000);m.upgradeDue=false;m.rewardChoices=null;m.rewardQueue=[];m.tick(.05);
 assert.ok(m.enemies.some(e=>e.type!=='boss'));assert.ok(!m.enemies.includes(boss));
});
test('charge crosses solid cover while normal approach is blocked; arena boundary still stops boss',()=>{
 const m=new SurvivalModel({spawning:false}),c=COVER[0];
 const b=makeBoss(1,1,1,0,c.x-3,c.z);b.phase='charge';b.dx=1;b.dz=0;b.until=10;m.enemies=[b];
 for(let i=0;i<10;i++)m.tick(.05);assert.ok(b.x>c.x+2);
 b.x=c.x-3;b.z=c.z;for(let i=0;i<60;i++)m.move(b,.12,0);assert.ok(b.x<c.x);
 b.x=c.x;b.z=c.z;m.move(b,.12,0);assert.ok(b.x>c.x); // escape after charge ends in cover
 b.x=ARENA_HALF-b.r-.01;b.z=0;b.phase='charge';b.until=10;
 for(let i=0;i<100;i++)m.tick(.05);assert.ok(b.x<=ARENA_HALF-b.r);
});

test('boss start removes stale enemy meshes, bullets and directional warnings immediately',async()=>{
 const THREE=await import('three');const {SurvivalGame}=await import('../src/game/minigames/survival.js');
 const scene=new THREE.Scene(),enemy=new THREE.Group(),bullet=new THREE.Group();scene.add(enemy,bullet);
 const g={scene,enemyMeshes:new Map([[1,enemy]]),bulletMeshes:new Map([[2,bullet]]),flash:{visible:true},aimMarker:{visible:true},blastEffects:[],threatMarkers:[{source:{x:1,z:1}}],threatLayer:{replaceChildren(){this.cleared=true;}},threatNodes:new Map([[1,{}]]),clearCombat:SurvivalGame.prototype.clearCombat};
 SurvivalGame.prototype.clearBossWave.call(g);
 assert.equal(enemy.parent,null);assert.equal(bullet.parent,null);assert.equal(g.enemyMeshes.size,0);assert.equal(g.bulletMeshes.size,0);assert.deepEqual(g.threatMarkers,[]);assert.equal(g.threatLayer.cleared,true);assert.equal(g.threatNodes.size,0);
});
