import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BattleClient } from '../src/game/minigames/battleClient.js';
import { battleFpsOptions } from '../src/game/minigames/battleFpsMaps.js';
import { battleAllies, battleSpectators, cycleBattleChoice, closestBattleLoot } from '../src/game/fps/battle-play-state.js';
import { BattleFieldView } from '../src/game/fps/battle-field-view.js';
import { FpsBattleInterface } from '../src/game/fps/battle-interface.js';
import { createWeaponViews } from '../src/game/fps/rifle-view.js';

test('creating either FPS map reserves the selected game in the existing battle room', async()=>{
  const client=new BattleClient({Socket:class{},epoch:()=>1,request:async(method,path,payload)=>({id:'room',method,path,payload})});
  client.connect=()=>{};
  for(const mapId of ['garden','aurora','classic']){
    const response=await client.createRoom({name:'정원',gameMode:'team',...battleFpsOptions(mapId)});
    assert.equal(response.path,'/survival/battle/rooms');
    assert.deepEqual(response.payload,{name:'정원',gameMode:'team',mode:'create',look:undefined,visibility:'public',mapId,combatEngine:'fps'});
  }
  assert.deepEqual(battleFpsOptions('unknown'),{});
});

test('only teammates receive through-wall outlines and living teammates take priority for observation',()=>{
  const me={id:'red',team:2,hp:0},ally={id:'friend',team:2,hp:100},enemy={id:'opponent',team:1,hp:100};
  const room={gameMode:'team',phase:'playing',players:[me,ally,enemy]};
  assert.equal(battleAllies(room,me,ally),true);assert.equal(battleAllies(room,me,enemy),false);
  assert.equal(battleAllies(room,me,me),false);assert.equal(battleAllies({...room,gameMode:'solo'},me,ally),false);
  assert.deepEqual(battleSpectators(room,me),[ally]);
  ally.hp=0;assert.deepEqual(battleSpectators(room,me),[enemy]);
  ally.hp=100;room.gameMode='solo';assert.deepEqual(battleSpectators(room,me),[ally,enemy]);
  assert.deepEqual(battleSpectators(room,enemy),[]);enemy.left=true;ally.connected=false;assert.deepEqual(battleSpectators(room,me),[ally]);
  ally.left=true;assert.deepEqual(battleSpectators(room,me),[]);
  assert.equal(cycleBattleChoice(['a','b','c'],'a',-1),'c');assert.equal(cycleBattleChoice(['a','b','c'],'c',1),'a');
  assert.equal(cycleBattleChoice([],null,1),undefined);
});

test('pickup prompt uses distance from feet including height, and dropped items disappear from the rendered field',()=>{
  const position={x:2,y:0,z:3};
  const ammo={id:1,type:'ammo',x:2,y:0,z:4},kit={id:2,type:'heal',x:2,y:0,z:3.2},high={id:3,type:'gun',x:2,y:4,z:3};
  assert.equal(closestBattleLoot([ammo,high,kit],position),kit);
  assert.equal(closestBattleLoot([high],position),null);
  const scene=new THREE.Scene(),field=new BattleFieldView(scene),zone={x:-4,z:6,radius:20};
  field.sync({zone,loot:[ammo,kit]});
  const heal=scene.getObjectByName('battle-loot-heal'),ring=scene.getObjectByName('battle-safe-zone');
  assert.equal(heal.count,1);assert.equal(heal.visible,true);
  assert.equal(ring.position.x,-4);assert.equal(ring.scale.z,20);
  field.sync({zone:{...zone,radius:8},loot:[ammo]});
  assert.equal(heal.visible,false);assert.equal(ring.scale.x,8);
  field.dispose();assert.equal(scene.children.length,0);
});

test('survival HUD reports the authoritative subject, inventory, disconnect and placement',()=>{
  const nodes=new Map(),root={querySelector(key){
    if(!nodes.has(key))nodes.set(key,{style:{},setAttribute(){},querySelectorAll(){return[];}});
    return nodes.get(key);
  }};
  const player={id:'me',name:'나',actor:{player:{x:0,y:0,z:0,yaw:0}},weaponIds:[],team:2,heals:1,hp:65,kills:2};
  const friend={...player,id:'peer',name:'서연',hp:31};
  const room={mapId:'garden',phase:'playing',players:[player,friend],zone:{x:0,z:0,radius:10},gameMode:'team',loot:[]};
  const ui=Object.assign(Object.create(FpsBattleInterface.prototype),{root,kitPanel:{hidden:true},stack:['connecting'],show(){},setMap(){},actions:{observed:()=>player.hp>0?null:friend,observerCount:()=>1}});
  ui.accept(room,'me',false,'online');assert.equal(ui.mode,'playing');
  ui.accept(room,'me',true,'online');assert.equal(ui.mode,'playing');
  assert.equal(nodes.get('[data-battle-hp]').textContent,'65 / 100');
  assert.match(nodes.get('[data-battle-slots]').innerHTML,/aria-label="3번 빈 슬롯".*aria-label="4번 베리어 0"/);
  ui.accept(room,'me',true,'reconnecting');assert.equal(ui.mode,'reconnecting');
  player.hp=0;ui.accept(room,'me',false,'online');assert.equal(ui.mode,'spectating');
  assert.equal(nodes.get('[data-observed]').textContent,'관전 중 · 서연');
  assert.equal(nodes.get('[data-battle-hp]').textContent,'31 / 100');
  room.phase='finished';room.winnerTeam=2;player.placement=1;
  ui.accept(room,'me',false,'online');assert.equal(ui.mode,'result');
  assert.equal(nodes.get('[data-result]').textContent,'레드팀 승리 · 내 순위 1위 · 2처치');
});

test('remote loadouts materialize only the weapons an actor equips and release them on exit',()=>{
  const built=[],released=[];
  const asset=id=>({create(){
    built.push(id);
    return {root:new THREE.Group(),flash:{},update(){},cancelPreparedAnimation(){},dispose(){released.push(id);}};
  }});
  const view=createWeaponViews({rifle:asset('rifle'),bow:asset('bow')}).create({world:true,loadoutOnly:true});
  assert.deepEqual(built,['rifle']);
  view.update({rifle:{weaponId:'bow',phase:'ready'}});
  view.update({rifle:{weaponId:'rifle',phase:'ready'}});
  assert.deepEqual(built,['rifle','bow']);assert.equal(view.root.children[1].visible,false);
  view.dispose();assert.deepEqual(released,['rifle','bow']);
});

test('battle results expose rematch while active combat and observation do not',()=>{
  const nodes=new Map(),root={dataset:{},querySelector(key){if(!nodes.has(key))nodes.set(key,{hidden:false,textContent:'',classList:{toggle(){}}});return nodes.get(key)}};
  const controls=Object.fromEntries(['enter','retry','rematch','leave'].map(key=>[key,{hidden:true,focus(){}}]));
  const ui=Object.assign(Object.create(FpsBattleInterface.prototype),{root,controls,screen:{hidden:false,setAttribute(){},removeAttribute(){}},menu:{},battlePause:{hidden:true},lobby:{},battleUiReady:true,stack:['result']});
  ui.show();assert.equal(controls.rematch.hidden,false);assert.equal(controls.rematch.textContent,'같은 참가자와 재경기');
  for(const mode of ['playing','spectating']){ui.stack=[mode];ui.show();assert.equal(ui.screen.hidden,true);}
  for(const mode of ['failed']){ui.stack=[mode];ui.show();assert.equal(controls.rematch.hidden,true);}
});

test('motion changes reach existing weapon views and weapons loaded on a later switch',()=>{
  const modes=new Map();
  const asset=id=>({create(options){modes.set(id,options.reducedMotion);return {root:new THREE.Group(),flash:{},setReducedMotion(value){modes.set(id,value);},update(){},cancelPreparedAnimation(){},dispose(){}};}});
  const view=createWeaponViews({rifle:asset('rifle'),bow:asset('bow')}).create({world:true,loadoutOnly:true,reducedMotion:false});
  view.setReducedMotion(true);
  assert.equal(modes.get('rifle'),true);
  view.update({rifle:{weaponId:'bow',phase:'ready'}});
  assert.equal(modes.get('bow'),true);
  view.setReducedMotion(false);
  assert.deepEqual([...modes.values()],[false,false]);
  view.dispose();
});

test('wall preview follows the candidate and cancellation keeps the held kit', async () => {
  const { FpsPresentation } = await import('../src/game/fps/presentation.js');
  const view = {scene:new THREE.Scene(), weaponCamera:new THREE.PerspectiveCamera()};
  const show = (held, wall) => FpsPresentation.prototype.showWallKit.call(view, held, wall);
  const wall = {x:3,y:.925,z:-4,width:2.8,height:1.85,depth:.32};
  show(true, wall);
  const ghost = view.ghostWall;
  assert.ok(ghost.visible && ghost.material.transparent && ghost.material.opacity < 1);
  assert.deepEqual(ghost.position.toArray(), [3,.925,-4]);
  show(true, {...wall, x:-1});
  assert.deepEqual(ghost.position.toArray(), [-1,.925,-4]);
  show(true, null);
  assert.equal(ghost.visible, false);
  assert.equal(view.heldKit.visible, true);
  show(false, null);
  assert.equal(view.heldKit.visible, false);
});
