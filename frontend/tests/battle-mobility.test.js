import test from 'node:test';
import assert from 'node:assert/strict';
import {PLAYER_RULES,battleVaultPlan,battleMoveSpeed,battleEyeHeight,moveBattleMotion} from '../src/game/minigames/battleLocomotion.js';
import {reconcileBattle,battleWalkable} from '../src/game/minigames/battleModel.js';
import {weaponPickupComparison} from '../src/game/minigames/battlePlayerFeedback.js';
import {normalizeBattleControls,battleAction,rebindBattleAction,battleKeyLabel} from '../src/game/minigames/battleControls.js';
import {BattleTraining} from '../src/game/minigames/battleTraining.js';
import field from '../../shared/battle-terrain.json' with {type:'json'};
import {setBattleTerrain} from '../src/game/minigames/battleTerrain.js';
import * as THREE from 'three';
import {capturePresentationRig,applyPresentationStance,resetPresentationPose} from '../src/game/minigames/battlePresentationMotion.js';
setBattleTerrain(field);
test('predicted speeds are normalized and aiming, shooting, crouching and reloading limit sprint',()=>{
 const p={x:100,z:0},input={x:0,z:-1,yaw:0,sprint:true};assert.equal(battleMoveSpeed(p,input),7.6);assert.equal(moveBattleMotion(p,input).z,-.38);
 assert.equal(battleMoveSpeed({...p,crouched:true},input),2.8);assert.equal(battleMoveSpeed(p,{...input,aim:true}),5.2);assert.equal(battleMoveSpeed(p,{...input,fire:true}),5.2);assert.equal(battleMoveSpeed({...p,reloadMs:100},input),5.2);
 const d=moveBattleMotion(p,{...input,x:1});assert.ok(Math.abs(Math.hypot(d.x-p.x,d.z-p.z)-.38)<1e-9);assert.equal(battleEyeHeight({crouched:true}),.8);
});
test('acknowledged crouch posture and a pending sprint are reconciled without increasing speed',()=>{
 const p={x:100,z:0,ack:1,crouched:true,weapon:null};const pos=reconcileBattle(p,[{seq:1,dt:.05,input:{x:0,z:-1,yaw:0,sprint:true}},{seq:2,dt:.05,input:{x:0,z:-1,yaw:0,crouch:true,sprint:true}}]);assert.ok(Math.abs(pos.z+.14)<1e-9);assert.equal(pos.crouched,true);
});
test('actual low crate vault rises first, lands outside the collider and rejects tall cover',()=>{
 const p={x:59.68,z:-9.65,yaw:0};const plan=battleVaultPlan(p);assert.ok(plan);assert.ok(plan.tz<-12.0);let pos=moveBattleMotion({...p,vault:plan},{},.05);assert.equal(pos.z,p.z);assert.ok(pos.lift>0);for(let i=0;i<20;i++)pos=moveBattleMotion(pos,{},.05);assert.equal(pos.vault,null);assert.equal(pos.lift,0);assert.ok(battleWalkable(pos.x,pos.z));assert.equal(battleVaultPlan({x:-36,z:-42.7,yaw:0}),null);assert.equal(battleVaultPlan({x:100,z:0,yaw:0}),null);
});
test('new actions retain old custom C bindings and support shift, space, conflicts and opt-out',()=>{
 const s=normalizeBattleControls({bindings:{reload:'KeyC'}});assert.equal(s.bindings.reload,'KeyC');assert.notEqual(s.bindings.crouch,'KeyC');assert.equal(battleAction('ShiftLeft',s),'sprint');assert.equal(battleKeyLabel('ShiftLeft'),'Shift');assert.equal(battleAction('Space',s),'vault');assert.match(rebindBattleAction(s,'vault','ShiftLeft'),/사용 중/);assert.equal(normalizeBattleControls({autoAmmo:false,sprintToggle:true}).autoAmmo,false);
});
test('comparison uses the actual replacement slot and includes existing upgrades',()=>{
 const gun={category:'rifle',magazine:20,mods:{power:2,reload:1}},me={guns:[{category:'pistol'},gun],slot:1};const text=weaponPickupComparison({type:'gun',category:'shotgun',gun:{category:'shotgun',mods:{}}},me);assert.match(text,/2번 라이플 → 샷건/);assert.match(text,/피해 12 → 54/);assert.match(text,/탄창 24 → 4/);assert.match(text,/1.9 → 2.2초/);assert.match(text,/모든 탄환 적중/);assert.match(weaponPickupComparison({type:'gun',category:'pistol'},{guns:[null,null],slot:1}),/1번 빈 슬롯/);
});
test('local mobility range uses ordinary crouch and vault rules without a server result',()=>{
 const range=new BattleTraining('pistol',{},null,{mobility:true}),p=range.room.players[0];assert.equal(range.mobility,true);range.tick(.05,{x:0,z:-1,yaw:0,pitch:0,crouch:true});assert.equal(p.crouched,true);p.z=-9.65;range.action('vault');assert.ok(p.vault);const before=p.weapon.magazine;range.tick(.05,{x:0,z:0,yaw:0,pitch:0,fire:true});assert.equal(p.weapon.magazine,before);assert.equal(range.room.phase,'playing');
});
test('difficulty profiles only affect perception timing and aim, not firearm performance',()=>{
 assert.ok(PLAYER_RULES.difficulty.easy.reactionMs>PLAYER_RULES.difficulty.normal.reactionMs);assert.ok(PLAYER_RULES.difficulty.hard.aimError<PLAYER_RULES.difficulty.normal.aimError);for(const p of Object.values(PLAYER_RULES.difficulty)){assert.equal('damage' in p,false);assert.equal('hp' in p,false);assert.equal('visionThroughWalls' in p,false);}
});
test('mobility range reload spends reserve and automatically takes only the missing compatible ammo',()=>{
 const range=new BattleTraining('pistol',{},null,{mobility:true}),p=range.room.players[0],input={x:0,z:0,yaw:0,pitch:0,autoAmmo:true};p.weapon.magazine=6;range.action('reload');p.x=61.43;for(let i=0;i<31;i++)range.tick(.05,input);assert.equal(p.weapon.magazine,8);assert.equal(p.ammo.pistol,80);assert.equal(range.room.loot[0].amount,22);
});
test('crouch bends the legs while feet stay on the floor and restoring stance leaves no offset',()=>{
 const root=new THREE.Group(),torso=new THREE.Group(),joints={},feet=[];root.add(torso);for(const side of ['L','R']){const leg=new THREE.Group(),knee=new THREE.Group(),foot=new THREE.Object3D();leg.position.y=.6;knee.position.y=-.3;foot.position.y=-.3;root.add(leg);leg.add(knee);knee.add(foot);joints['leg'+side]=leg;joints['knee'+side]=knee;feet.push(foot);}const avatar={root,torso,joints};capturePresentationRig(avatar);applyPresentationStance(avatar,{crouched:true});root.updateMatrixWorld(true);for(const foot of feet)assert.ok(Math.abs(foot.getWorldPosition(new THREE.Vector3()).y)<1e-8);assert.ok(torso.position.y<0);resetPresentationPose(avatar);assert.equal(torso.position.y,0);assert.equal(joints.legL.position.y,.6);
});
