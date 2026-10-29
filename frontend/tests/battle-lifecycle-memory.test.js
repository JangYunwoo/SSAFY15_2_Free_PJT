import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {disposeBattleLoot,recycleBattleBullet,recycleBattleBullets,BATTLE_BULLET_POOL_LIMIT} from '../src/game/minigames/battleLifecycle.js';
import {ReviewEffects} from '../src/review/effects.js';
import {BattleCombatFeedback} from '../src/game/minigames/battleCombatFeedback.js';
import {BattlePresentation} from '../src/game/minigames/battlePresentation.js';

test('battle loot releases owned weapon resources exactly once',()=>{
 const presentation=Object.create(BattlePresentation.prototype);let disposals=0;
 presentation.defaultWeapon=()=>true;presentation.world={arts:{rifle:{}}};
 presentation.createWeapon=()=>({mesh:new THREE.Mesh(new THREE.BoxGeometry(1,.2,.2),new THREE.MeshBasicMaterial()),dispose:()=>disposals++});
 const mesh=presentation.createLoot({type:'gun',category:'rifle',x:0,z:0});
 assert.equal(disposeBattleLoot(mesh),true);assert.equal(disposeBattleLoot(mesh),false);assert.equal(disposals,1);
});

test('battle bullets are reused across rounds and remain strictly bounded',()=>{
 const pool=[],active=new Map();
 for(let round=0;round<10;round++){
  for(let i=0;i<80;i++)active.set(`${round}:${i}`,new THREE.Object3D());
  recycleBattleBullets(active,pool);
  assert.equal(active.size,0);assert.equal(pool.length,BATTLE_BULLET_POOL_LIMIT);
  const reused=pool.pop();recycleBattleBullet(reused,pool);assert.equal(pool.length,BATTLE_BULLET_POOL_LIMIT);
 }
});

test('repeated battle effect teardown returns the scene to its baseline',()=>{
 const scene=new THREE.Scene(),texture=new THREE.Texture(),definitions={spark:{texture,columns:1,rows:1,frames:1,durationMs:20},bullet_streak:{texture}};
 for(let round=0;round<10;round++){
  const fx=new ReviewEffects(scene,definitions),combat=new BattleCombatFeedback(scene),position=new THREE.Vector3();
  for(let i=0;i<20;i++){fx.spawn('spark',position,{duration:1000});combat.impact(position,{ground:true});}
  fx.dispose();combat.dispose();assert.equal(scene.children.length,0);
 }
});
