import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {BATTLE_RULES as RULES,nearbyBattleLoot} from '../src/game/minigames/battleModel.js';
import {setBattleTerrain} from '../src/game/minigames/battleTerrain.js';
import {BattlePlayerFeedback,selectBattleLoot,lootCapacityReason,battleMovementPermission,nearbyAimBlock} from '../src/game/minigames/battlePlayerFeedback.js';
import {normalizeBattleControls} from '../src/game/minigames/battleControls.js';
setBattleTerrain(JSON.parse(fs.readFileSync(new URL('../../shared/battle-terrain.json',import.meta.url))));
const local=(p,x,z)=>({x:p.x+x*Math.cos(p.rotationY)+z*Math.sin(p.rotationY),z:p.z-x*Math.sin(p.rotationY)+z*Math.cos(p.rotationY)});
test('nearby pickup respects the actual building wall and permits its open doorway',()=>{
 const p=RULES.map.environment.pois[0],d=p.localDepth;
 const outside={...local(p,3,d/2+.8),alive:true},inside={...local(p,3,d/2-.8),id:1,type:'heal'};
 assert.equal(nearbyBattleLoot({loot:[inside]},outside).length,0);
 const door={...local(p,0,d/2+.8),alive:true},throughDoor={...local(p,0,d/2-.8),id:2,type:'heal'};
 assert.equal(nearbyBattleLoot({loot:[throughDoor]},door)[0]?.id,2);
});
test('explicit loot selection is stable, disappeared loot recovers, full inventory gets actionable advice',()=>{
 const items=[{id:1,type:'heal'},{id:2,type:'gun',category:'rifle'},{id:3,type:'chip'}],me={heals:2,chips:6,ammo:{pistol:RULES.categories.pistol.maxAmmo}};
 assert.equal(selectBattleLoot(items,null,me).id,2);assert.equal(selectBattleLoot(items,3,me).id,3);assert.equal(selectBattleLoot(items,99,me).id,2);
 assert.match(lootCapacityReason(items[0],me),/2개/);assert.match(lootCapacityReason({type:'ammo',category:'pistol'},me),/가득/);
});
test('adding loot cycle preserves an older custom Z binding',()=>{
 const old=normalizeBattleControls();delete old.bindings.cycleLoot;old.bindings.reload='KeyZ';
 const migrated=normalizeBattleControls(old);assert.equal(migrated.bindings.reload,'KeyZ');assert.notEqual(migrated.bindings.cycleLoot,'KeyZ');
 assert.equal(new Set(Object.values(migrated.bindings)).size,Object.keys(migrated.bindings).length);
});
test('countdown does not eat a held movement key, menu/lock/disconnect do block it',()=>{
 const state={alive:true,locked:true,menu:false,connected:true,phase:'countdown'};
 assert.deepEqual(battleMovementPermission(state),{canMove:false,blockHeld:false});
 assert.deepEqual(battleMovementPermission({...state,phase:'playing'}),{canMove:true,blockHeld:false});
 for(const patch of [{menu:true},{locked:false},{connected:false},{alive:false}])assert.equal(battleMovementPermission({...state,...patch}).blockHeld,true);
});
const player=()=>({id:'me',alive:true,hp:100,heals:0,chips:0,ammo:{pistol:8},weapon:{id:'p',category:'pistol',magazine:5},reloadMs:0,healMs:0});
test('reload completion and cancellation are distinguished from weapon switching',()=>{
 const f=new BattlePlayerFeedback(),me=player(),r={id:'a',events:[]};me.reloadMs=1000;f.consume(r,me,0);
 me.reloadMs=0;me.weapon.magazine=8;f.consume(r,me,1000);assert.match(f.notice.text,/장전 완료.*8발/);
 me.reloadMs=500;f.consume(r,me,2000);me.reloadMs=0;f.consume(r,me,2500);assert.match(f.notice.text,/취소/);
 f.notice=null;me.reloadMs=100;f.consume(r,me,2600);me.weapon={id:'other',category:'rifle',magazine:24};me.reloadMs=0;f.consume(r,me,2800);assert.equal(f.notice,null);
});
test('pickup receipt uses authoritative inventory changes and supports in-place training snapshots',()=>{
 const f=new BattlePlayerFeedback(),me=player(),r={id:'a',events:[]};f.consume(r,me,0);
 me.ammo.pistol=28;r.events=[{type:'pickup',text:'ammo'}];f.consume(r,me,100);assert.match(f.notice.text,/탄약 \+20발/);
 r.id='b';me.heals=1;f.consume(r,me,200);assert.equal(f.notice,null);
});
test('zone damage clears the previous combat direction and old packets have an honest unknown direction',()=>{
 const f=new BattlePlayerFeedback(),me=player(),r={id:'a',events:[]};f.consume(r,me,0);
 me.hp=80;r.events=[{type:'hurt',cause:'combat',damage:20,bearing:Math.PI/2}];f.consume(r,me,100);assert.equal(f.hit.bearing,Math.PI/2);
 me.hp=79;r.events=[{type:'hurt',cause:'zone',damage:1}];f.consume(r,me,200);assert.equal(f.hit.kind,'zone');assert.equal(f.hit.bearing,null);
 me.hp=69;r.events=[{type:'hurt',text:'공격받았어요'}];f.consume(r,me,1500);assert.equal(f.hit.damage,10);assert.equal(f.hit.bearing,null);
});
test('near-wall aiming warning agrees with the wall while an open doorway is clear',()=>{
 const p=RULES.map.environment.pois[0],d=p.localDepth,wall=local(p,3,d/2+.8),door=local(p,0,d/2+.8);
 assert.notEqual(nearbyAimBlock(wall,-p.rotationY,0),null);assert.equal(nearbyAimBlock(door,-p.rotationY,0),null);
});
