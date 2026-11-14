import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSeatSession, seatCommandValue } from '../src/game/seatEdit.js';

const seat = { schemaVersion: 1, position: [0,0,0], yawDegrees: 0, avatarScale: 1 };
const move = { type: 'move', axis: 'y', value: .05 };
const reply = (id,b,command=move) => ({ vehicleAssetId:id,requestId:b.requestId,status:'ok',command,provider:'relay' });
test('closed commands, zero, relative direction, model units and limits', () => {
  assert.deepEqual(seatCommandValue(move,seat).position,[0,.05,0]);
  assert.equal(seatCommandValue({type:'yaw',value:-30,relative:true},seat).yawDegrees,-30);
  assert.equal(seatCommandValue({type:'yaw',value:0,relative:false},seat).yawDegrees,0);
  assert.equal(seatCommandValue({type:'scale',value:-.05,relative:true},seat).avatarScale,.95);
  assert.deepEqual(seatCommandValue({type:'position',value:[0,0,0]},seat).position,[0,0,0]);
  assert.deepEqual(seatCommandValue({type:'select'},seat,seat),seat);
  assert.deepEqual(seatCommandValue({type:'select'},{...seat,yawDegrees:90,avatarScale:.5},{...seat,position:[.2,1,.1]}), {...seat,position:[.2,1,.1],yawDegrees:90,avatarScale:.5});
  for (const c of [{type:'paint'}, {...move,vehicleId:'other'}, {...move,value:NaN}, {...move,value:Infinity}, {...move,axis:'q'}, {...move,value:4.1}, {type:'yaw',value:0}, {type:'yaw',value:0,relative:'true'}, {type:'scale',value:0,relative:false}]) assert.throws(()=>seatCommandValue(c,seat));
  assert.throws(()=>seatCommandValue(move,null));
  assert.throws(()=>seatCommandValue({type:'select'},seat));
});
test('chat and controls share history; no server save before explicit save; cancel/reset',async()=>{
  let saves=0;
  const e=createSeatSession({assetId:'a',revision:0,seat},async(id,r,s)=>{saves++;return {vehicleAssetId:id,appearanceRevision:r+1,appearance:{seat:s}};});
  await e.chat('조금 높여줘',async(id,b)=>reply(id,b));
  assert.deepEqual(e.get().draft.position,[0,.05,0]); assert.equal(saves,0);
  await e.chat('조금 높여줘',async(id,b)=>reply(id,b)); assert.equal(e.get().draft.position[1],.1);
  e.command({type:'undo'}); assert.equal(e.get().draft.position[1],.05);
  e.command({type:'redo'}); assert.equal(e.get().draft.position[1],.1);
  e.command({type:'reset'}); assert.equal(e.get().draft,null);
  e.undo(); e.cancel(); assert.deepEqual(e.get().draft,seat);
  e.command(move); await e.save(); assert.equal(saves,1); assert.equal(e.get().past.length,0);
  assert.equal(e.get().chatNote,'');
  e.reset(); e.cancel(); assert.equal(e.get().draft.position[1],.05);
});
test('selected surface is session-owned and preserves later direction/size',async()=>{
  const e=createSeatSession({assetId:'a',revision:0,seat},async()=>{});
  e.select({...seat,position:[.2,1,.1]});
  e.change({...seat,yawDegrees:90,avatarScale:.5});
  await e.chat('지금 찍은 곳에 앉혀줘',async(id,b)=>{
    assert.deepEqual(b.selected.position,[.2,1,.1]);
    return reply(id,b,{type:'select'});
  });
  assert.deepEqual(e.get().draft,{...seat,position:[.2,1,.1],yawDegrees:90,avatarScale:.5});
});
test('late, duplicate, manual race, switch, logout, undo round trip and save invalidate pending answer',async()=>{
  for(const action of ['manual','selection','switch','logout','save','roundtrip','cancel']) {
    let release, calls=0, current=true;
    const e=createSeatSession({assetId:'a',revision:0,seat},async(id,r,s)=>({vehicleAssetId:id,appearanceRevision:r+1,appearance:{seat:s}}),()=>current);
    e.change({...seat,avatarScale:.9});
    const request=(id,b)=>{calls++;return new Promise(resolve=>release=()=>resolve(reply(id,b)));};
    const p=e.chat('높여',request);
    await e.chat('높여',request); assert.equal(calls,1);
    if(action==='manual') e.command({type:'move',axis:'x',value:.2});
    if(action==='selection') e.select(e.get().draft);
    if(action==='switch') e.dispose();
    if(action==='logout') current=false;
    if(action==='save') await e.save();
    if(action==='roundtrip') {e.undo();e.redo();}
    if(action==='cancel') e.cancel();
    const expected=e.get().draft;
    release(); assert.equal(await p,null); assert.deepEqual(e.get().draft,expected);
  }
});
test('provider error, malformed/wrong target, timeout preserve draft; manual/save remain available',async()=>{
  for(const response of [()=>null, ()=>{throw new Error('timeout');}, (id,b)=>({...reply(id,b),status:'unavailable'}), (id,b)=>reply('other',b), (id,b)=>reply(id,b,{type:'shell',value:'bad'})]) {
    const e=createSeatSession({assetId:'a',revision:0,seat},async()=>{throw Object.assign(new Error('conflict'),{code:'APPEARANCE_REVISION_CONFLICT'});});
    assert.equal(await e.chat('높여',response),null); assert.deepEqual(e.get().draft,seat);
    assert.ok(e.get().chatNote); e.command(move); await e.save(); assert.equal(e.get().draft.position[1],.05); assert.equal(e.get().conflict,true);
  }
});
