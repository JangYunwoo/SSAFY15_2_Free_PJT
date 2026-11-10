import test from 'node:test';
import assert from 'node:assert/strict';
import {createFpsWorld,FIXED_DT,PLAYER_RULES} from '../src/game/fps/core.js';
import {createFpsBattle} from '../src/game/fps/battle-match.js';
import {battlePickupTarget} from '../src/game/fps/battle-play-state.js';

const arena={id:'test',solids:[{id:'floor',kind:'ground',x:0,y:-.5,z:0,width:320,height:1,depth:320}],spawns:[{x:0,y:0,z:0,yaw:0},{x:30,y:0,z:0,yaw:0}]};
const zones=[{start:0,end:600,from:150,to:100,damage:0}];
const roster=[{id:'a',name:'a',bot:false,team:0},{id:'b',name:'b',bot:false,team:0}];
async function fixture(t){const m=await createFpsBattle({code:'TEST',arena,roster,zones,gameMode:'solo',random:()=>.5});t.after(()=>m.dispose());roster.forEach(p=>m.setConnected(p.id,true));m.step();return m;}
const own=m=>m.snapshot('a').players.find(p=>p.id==='a');
const gun=(m,id)=>m.snapshot().loot.filter(l=>l.weaponId===id).sort((a,b)=>Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z))[0];

test('pickup target respects all four selected slots, occupancy and the melee slot',()=>{
  for(let selected=0;selected<4;selected++){
    assert.equal(battlePickupTarget([null,null,null],selected,'rifle').slot,selected<2?selected:1);
    assert.equal(battlePickupTarget(['rifle',null,'bat'],selected,'smg').slot,1);
    assert.equal(battlePickupTarget(['rifle','smg','bat'],selected,'shotgun').slot,1);
    assert.deepEqual(battlePickupTarget([null,null,null],selected,'bat'),{slot:2,message:null});
    assert.deepEqual(battlePickupTarget([null,null,'bat'],selected,'bat'),{slot:2,message:'동일한 무기입니다.'});
    assert.deepEqual(battlePickupTarget([null,null,'bat'],selected,'whip'),{slot:2,message:null});
  }
});

test('starts on empty slot one, keeps holes on drop, and rejects hidden gun actions',async t=>{
  const m=await fixture(t);assert.equal(own(m).selectedSlot,0);assert.equal(own(m).armed,false);
  assert.equal(m.action('a',{kind:'placeWall',aim:{x:0,y:0,z:-2,yaw:0,pitch:0}}),false);
  m.submitInput('a',{epoch:1,lifeId:1,seq:0,weaponSlot:1,fireHeld:true,reloadPressed:true});m.step();
  assert.equal(own(m).selectedSlot,1);assert.equal(own(m).actor.armed,false);assert.equal(own(m).actor.stats.shots,0);
  assert.ok(m.action('a',{kind:'pickup',id:gun(m,'lmg').id,slot:1}));
  assert.deepEqual(own(m).weaponSlots,[null,'lmg',null]);assert.equal(own(m).selectedSlot,1);
  assert.ok(m.action('a',{kind:'drop'}));assert.deepEqual(own(m).weaponSlots,[null,null,null]);assert.equal(own(m).selectedSlot,1);assert.equal(own(m).armed,false);
});

test('occupied gun routes into second slot and cancelling melee replacement preserves its crate',async t=>{
  const m=await fixture(t);
  for(const id of ['lmg','smg'])assert.ok(m.action('a',{kind:'pickup',id:gun(m,id).id,slot:0}));
  const chest=gun(m,'shotgun');assert.ok(m.action('a',{kind:'pickup',id:chest.id,slot:0}));
  assert.equal(own(m).pickupOffer.slot,1);const offer=own(m).pickupOffer.id;
  assert.ok(m.action('a',{kind:'cancelPickup',id:offer}));assert.ok(m.snapshot().loot.some(l=>l.id===chest.id));
  assert.ok(m.action('a',{kind:'pickup',id:gun(m,'bat').id,slot:0}));
  assert.ok(m.action('a',{kind:'drop'}));const bat=gun(m,'bat');
  assert.ok(m.action('a',{kind:'pickup',id:gun(m,'whip').id,slot:2}));
  m.action('a',{kind:'pickup',id:bat.id,slot:2});m.action('a',{kind:'confirmPickup',id:own(m).pickupOffer.id});
  const dropped=gun(m,'whip');m.action('a',{kind:'pickup',id:dropped.id,slot:2});m.action('a',{kind:'confirmPickup',id:own(m).pickupOffer.id});
  m.action('a',{kind:'pickup',id:gun(m,'bat').id,slot:2});const before=m.snapshot().loot.length;
  const existing=own(m).pickupOffer;assert.ok(existing);m.action('a',{kind:'cancelPickup',id:existing.id});assert.equal(m.snapshot().loot.length,before);
});

test('same-type guns have separate finite ammunition and dropped ammunition never refills',async t=>{
  const m=await fixture(t),rifles=m.snapshot().loot.filter(l=>l.weaponId==='rifle');assert.ok(rifles.length>=2);
  m.action('a',{kind:'pickup',id:rifles[0].id,slot:0});m.action('a',{kind:'pickup',id:rifles[1].id,slot:1});
  assert.deepEqual(own(m).weaponSlots,['rifle','rifle',null]);
  for(let seq=0;seq<80;seq++){m.submitInput('a',{epoch:1,lifeId:1,seq,weaponSlot:1,fireHeld:seq>60});m.step();}
  const ammo=own(m).actor.slotAmmo;assert.ok(ammo[1].magazine<ammo[0].magazine);
  m.action('a',{kind:'drop'});const dropped=m.snapshot().loot.find(l=>l.weaponId==='rifle');
  m.action('a',{kind:'pickup',id:dropped.id,slot:1});assert.equal(own(m).actor.slotAmmo[1].magazine,ammo[1].magazine);
  assert.equal(m.snapshot().loot.some(l=>l.type==='ammo'),false);
  for(let i=0;i<18010;i++)m.step();assert.equal(m.snapshot().loot.some(l=>l.type==='ammo'),false);
});

test('barrier pickup confirmation follows the selected slot rather than a stale held-kit flag',async t=>{
  const m=await fixture(t);m.action('a',{kind:'pickup',id:gun(m,'lmg').id,slot:0});m.action('a',{kind:'pickup',id:gun(m,'pistol').id,slot:1});
  m.action('a',{kind:'pickup',id:gun(m,'bow').id,slot:3});const offer=own(m).pickupOffer;
  assert.ok(offer);m.submitInput('a',{epoch:1,lifeId:1,seq:0,weaponSlot:3,kitHeld:true});m.step();
  assert.equal(own(m).pickupOffer?.id,offer.id);assert.ok(m.action('a',{kind:'confirmPickup',id:offer.id}));assert.deepEqual(own(m).weaponSlots,['lmg','bow',null]);
});

test('pickup identifies its equipped slot despite queued empty-slot input and the acquired gun fires',async t=>{
  const m=await fixture(t);
  m.submitInput('a',{epoch:1,lifeId:1,seq:0,weaponSlot:3,weaponId:'rifle'});
  assert.ok(m.action('a',{kind:'pickup',id:gun(m,'lmg').id,slot:3}));
  m.step();assert.equal(own(m).selectedSlot,3);assert.equal(own(m).armed,false);
  const equipped=m.snapshot('a').events.findLast(e=>e.type==='weapon-equipped'&&e.actorId==='a');
  assert.equal(equipped.weaponSlot,1);assert.equal(equipped.weaponId,'lmg');
  for(let seq=1;seq<100;seq++){m.submitInput('a',{epoch:1,lifeId:1,seq,weaponSlot:equipped.weaponSlot,fireHeld:seq>60});m.step();}
  assert.equal(own(m).armed,true);assert.ok(own(m).actor.stats.shots>0);
  assert.ok(m.action('a',{kind:'pickup',id:gun(m,'pistol').id,slot:0}));
  assert.ok(m.action('a',{kind:'pickup',id:gun(m,'bow').id,slot:3}));
  const offer=own(m).pickupOffer;
  m.submitInput('a',{epoch:1,lifeId:1,seq:101,weaponSlot:3,weaponId:'rifle'});m.step();
  assert.equal(own(m).pickupOffer?.id,offer.id);
  assert.ok(m.action('a',{kind:'confirmPickup',id:offer.id}));
  const last=m.snapshot('a').events.at(-1);assert.equal(last.weaponSlot,1);assert.equal(last.weaponId,'bow');
});

test('prone toggles and Ctrl transitions survive checkpoints and use a lower, slower capsule',async t=>{
  const w=await createFpsWorld(arena);t.after(()=>w.dispose());w.addPlayer('a',arena.spawns[0]);
  for(let i=0;i<15;i++)w.step();
  const step=input=>w.step({a:{moveX:0,moveZ:0,...input}}).players[0];
  assert.equal(step({pronePressed:true}).player.stance,'prone');
  assert.equal(w.player('a').player.eyeHeight,PLAYER_RULES.proneEye);
  const start=w.player('a').player.z;for(let i=0;i<60;i++)step({moveZ:1});
  assert.ok(Math.abs(w.player('a').player.z-start)<=PLAYER_RULES.proneSpeed*FIXED_DT*60+.02);
  const saved=w.checkpoint('a');w.restore('a',saved);assert.equal(w.player('a').player.stance,'prone');
  assert.equal(step({crouchHeld:true}).player.stance,'crouched');
  assert.equal(step({crouchHeld:true,pronePressed:true}).player.stance,'prone');
  assert.equal(step({crouchHeld:false}).player.stance,'prone');
  assert.equal(step({pronePressed:true}).player.stance,'standing');
});

test('prone may turn on open ground; a low ceiling blocks standing until a new input in open space',async t=>{
  const roof={id:'roof',kind:'ceiling',x:0,y:1.1,z:-2,width:6,height:.2,depth:2};
  const w=await createFpsWorld({...arena,solids:[...arena.solids,roof]});t.after(()=>w.dispose());w.addPlayer('a',arena.spawns[0]);
  for(let i=0;i<15;i++)w.step();w.step({a:{pronePressed:true}});
  w.step({a:{yaw:Math.PI/2}});assert.equal(w.player('a').player.yaw,Math.PI/2);w.step({a:{yaw:0}});
  for(let i=0;i<120;i++)w.step({a:{moveZ:1}});
  const result=w.step({a:{pronePressed:true}});assert.equal(w.player('a').player.stance,'prone');assert.ok(result.events.some(e=>e.type==='posture-blocked'));
  for(let i=0;i<200;i++)w.step({a:{moveZ:-1}});
  assert.equal(w.player('a').player.stance,'prone');w.step({a:{pronePressed:true}});assert.equal(w.player('a').player.stance,'standing');
});
