import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createFpsBattle} from '../src/game/fps/battle-match.js';
import {createTreasureChest} from '../src/game/fps/battle-field-view.js';

const zones=JSON.parse(readFileSync(new URL('../../shared/battle-rules.json',import.meta.url))).zone;
const roster=Array.from({length:3},(_,i)=>({id:String(i),name:String(i),team:0,bot:false}));
async function fixture(t){
  const arena={id:'test',solids:[{id:'floor',kind:'ground',x:0,y:-.5,z:0,width:320,height:1,depth:320}],spawns:[{x:0,y:0,z:0,yaw:0},{x:1,y:0,z:0,yaw:0},{x:30,y:0,z:30,yaw:0}]};
  const m=await createFpsBattle({code:'TEST',arena,roster,gameMode:'solo',zones,random:()=>.5});t.after(()=>m.dispose());
  roster.forEach(p=>m.setConnected(p.id,true));m.step();return m;
}
const own=(m,id='0')=>m.snapshot(id).players.find(p=>p.id===id);
const item=(m,weapon)=>m.snapshot().loot.filter(l=>l.weaponId===weapon).sort((a,b)=>Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z))[0];
const take=(m,l,id='0',slot=0)=>m.action(id,{kind:'pickup',id:l.id,slot});

test('treasure loot conceals weapon identity in every personalized snapshot and offers',async t=>{
  const m=await fixture(t);for(const id of ['0','1','2'])for(const l of m.snapshot(id).loot){assert.ok(!Object.hasOwn(l,'weaponId'));assert.ok(!Object.hasOwn(l,'ammo'));}
  assert.ok(take(m,item(m,'lmg')));assert.ok(take(m,item(m,'bow')));const next=item(m,'sniper');assert.ok(take(m,next));
  assert.deepEqual(Object.keys(own(m).pickupOffer).sort(),['id','slot']);
  assert.equal(m.snapshot('1').players.find(p=>p.id==='0').pickupOffer,undefined);
  assert.deepEqual(own(m).weaponIds,['lmg','bow']);assert.ok(m.snapshot().loot.some(l=>l.id===next.id));
});

test('occupied selection fills slot two before asking to replace it; cancellation and duplicate confirmations are safe',async t=>{
  const m=await fixture(t);take(m,item(m,'lmg'));take(m,item(m,'bow'));const next=item(m,'sniper');take(m,next);
  const first=own(m).pickupOffer.id;assert.ok(m.action('0',{kind:'cancelPickup',id:first}));
  assert.deepEqual(own(m).weaponIds,['lmg','bow']);assert.equal(m.action('0',{kind:'confirmPickup',id:first}),false);
  take(m,next);const offer=own(m).pickupOffer.id;assert.equal(m.action('0',{kind:'confirmPickup',id:first}),false);assert.equal(own(m).pickupOffer.id,offer);
  assert.ok(m.action('0',{kind:'confirmPickup',id:offer}));assert.deepEqual(own(m).weaponIds,['lmg','sniper']);
  assert.ok(item(m,'bow'));assert.equal(m.action('0',{kind:'confirmPickup',id:offer}),false);
  assert.equal(m.snapshot().loot.filter(l=>l.weaponId==='bow').length,1);
});

test('gun and melee roles remain separate and an explicitly selected empty gun slot equips immediately',async t=>{
  const m=await fixture(t);take(m,item(m,'lmg'));take(m,item(m,'bow'),'0',1);assert.deepEqual(own(m).weaponIds,['lmg','bow']);
  take(m,item(m,'bat'));assert.deepEqual(own(m).weaponIds,['lmg','bow','bat']);
  take(m,item(m,'whip'));assert.equal(own(m).pickupOffer.slot,2);m.action('0',{kind:'confirmPickup',id:own(m).pickupOffer.id});
  assert.deepEqual(own(m).weaponIds,['lmg','bow','whip']);
});

test('concurrent claims cannot remove the losing player weapon',async t=>{
  const m=await fixture(t);take(m,item(m,'lmg'));take(m,item(m,'sniper'),'1');take(m,item(m,'pistol'),'0',1);take(m,item(m,'shotgun'),'1',1);const shared=item(m,'bow');take(m,shared);take(m,shared,'1');
  const a=own(m).pickupOffer.id,b=own(m,'1').pickupOffer.id;assert.ok(m.action('0',{kind:'confirmPickup',id:a}));
  assert.equal(m.action('1',{kind:'confirmPickup',id:b}),false);assert.deepEqual(own(m,'1').weaponIds,['sniper','shotgun']);
});

test('disconnect, switching equipment, distance and death invalidate outstanding offers',async t=>{
  const m=await fixture(t);take(m,item(m,'lmg'));take(m,item(m,'bow'));take(m,item(m,'sniper'));let offer=own(m).pickupOffer.id;
  m.setConnected('0',false);m.setConnected('0',true);assert.equal(m.action('0',{kind:'confirmPickup',id:offer}),false);
  take(m,item(m,'sniper'));offer=own(m).pickupOffer.id;
  m.submitInput('0',{epoch:1,lifeId:1,seq:0,weaponSlot:1,moveX:0,moveZ:0});m.step();assert.equal(m.action('0',{kind:'confirmPickup',id:offer}),false);
  take(m,item(m,'sniper'));offer=own(m).pickupOffer.id;
  for(let seq=1;seq<100;seq++){m.submitInput('0',{epoch:1,lifeId:1,seq,moveX:1,moveZ:0});m.step();}
  assert.equal(m.action('0',{kind:'confirmPickup',id:offer}),false);
  take(m,m.snapshot().loot.find(l=>l.id===1),'1');take(m,item(m,'smg'),'1');take(m,item(m,'shotgun'),'1');offer=own(m,'1').pickupOffer.id;m.leave('1');
  assert.equal(m.action('1',{kind:'confirmPickup',id:offer}),false);
});

test('treasure model uses common flat instanced parts and a rounded lid',()=>{
  const model=createTreasureChest();assert.equal(model.name,'battle-treasure-chest');assert.ok(model.children.some(p=>p.geometry.type==='CylinderGeometry'));
  assert.ok(model.children.length>=7);for(const part of model.children){assert.ok(part.isMesh);part.geometry.dispose();}
  for(const material of new Set(model.children.map(p=>p.material)))material.dispose();
});
