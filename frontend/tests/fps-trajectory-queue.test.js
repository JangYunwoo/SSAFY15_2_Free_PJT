import test from 'node:test';
import assert from 'node:assert/strict';
import { createFpsDuel } from '../src/game/fps/duel.js';
const arena={spawn:{x:0,y:0,z:13,yaw:0},solids:[{id:'floor',x:0,y:-.3,z:0,width:40,height:.6,depth:40}],targets:[]};
for(const weaponId of ['lob_bomb','bow','rifle'])for(const jumpIndex of [0,118])test(`${weaponId} compaction retains one jump at input ${jumpIndex}`,async t=>{
 const duel=await createFpsDuel({arena});t.after(()=>duel.dispose());duel.join('a','a');duel.join('b','b');let seq=0;
 const send=fields=>duel.submitInput('a',{epoch:duel.snapshot().epoch,lifeId:duel.snapshot().players.find(p=>p.id==='a').lifeId,seq:seq++,...fields});
 send({weaponId});for(let i=0;i<70;i++)duel.step();
 for(let i=0;i<120;i++)send({weaponId,fireHeld:false,jumpPressed:i===jumpIndex});
 for(let i=0;i<12;i++)duel.step();
 const state=duel.snapshot();assert.equal(state.players.find(p=>p.id==='a').ack,120);
 assert.equal(state.events.filter(e=>e.type==='jump').length,1);
 assert.equal(state.events.filter(e=>e.type==='shot').length,0);
});
