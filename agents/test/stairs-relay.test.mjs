import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StairsInput, stairLayout, stairsRandom, STAIRS_INPUT } from '../core/stairs-layout.mjs';
import { StairsRelayResident } from '../stairs-relay.mjs';
const id='00000000-0000-4000-8000-000000000001';
const state=()=>({id,you:'ai',phase:'playing',seed:4,players:[{id:'ai',team:0,leg:0,connected:true,acceptedSteps:2}],race:[{floor:0,leg:0,baton:0,done:false}]});
test('visible layout stays bounded and deterministic; only legal acknowledged steps within reaction limit',()=>{
  assert.deepEqual(stairLayout(stairsRandom(4)),stairLayout(stairsRandom(4)));
  let now=0;const input=new StairsInput({now:()=>now,random:()=>.5}),room=state();
  assert.equal(input.observe(room),null);now=300;
  assert.deepEqual(input.observe(room),{t:'step',seq:1});
  now+=500;assert.equal(input.observe(room),null); // No rapid unacknowledged repeated input.
  room.race[0].floor=1;let sent=input.observe(room);if(!sent){now+=650;sent=input.observe(room);}assert.equal(sent?.seq,2);
  for(const mutate of [r=>r.phase='waiting',r=>r.players[0].bot=true,r=>r.players[0].leg=1,r=>r.race[0].baton=.4,r=>r.players[0].connected=false]){
    const r=state();mutate(r);now+=1000;assert.equal(new StairsInput({now:()=>now-1000}).observe(r),null);
  }
  assert.ok(1000/STAIRS_INPUT.maxPerSecond>=250);
});
test('lost input reconnect retries the same sequence; missing ACK has a finite failure',()=>{
  let now=0;const r=state(),input=new StairsInput({now:()=>now,random:()=>.5});now=300;
  const first=input.observe(r);assert.equal(first.seq,1);
  // The socket drops before delivery, then reconnects with the same authoritative floor.
  for(let retry=0;retry<3;retry++){now+=1000;assert.deepEqual(input.observe(r),first);}
  now+=1000;assert.equal(input.observe(r),null);assert.equal(input.failed,true);
  const recovered=new StairsInput({now:()=>0,random:()=>.5});now=300;
  recovered.now=()=>now;assert.equal(recovered.observe(r).seq,1);now+=1000;assert.equal(recovered.observe(r).seq,1);
  r.race[0].floor=1;now+=1000;let next=recovered.observe(r);if(!next){now+=1000;next=recovered.observe(r);}assert.equal(next.seq,2);
});
test('slips delay legal input rather than changing server floors',()=>{
  let now=0;const r=state(),input=new StairsInput({now:()=>now,random:()=>0});now=300;
  assert.equal(input.observe(r),null);assert.equal(r.race[0].floor,0);assert.equal(input.next,1100);
});
function fixture({cleanup=true,join=true}={}){
  let now=0,ws,place='world',room=null;const calls=[],logs=[],paths=[];
  const life={now:()=>now,wander:{x:1,z:2,place:'world',endTrip(){}},syncPlace:async()=>{place=life.wander.place;},shouldYield:()=>false,step(){},sleep:async ms=>{now+=ms;if(ws && now>400)ws.onmessage({data:JSON.stringify({t:'state',room:{...state(),phase:'finished',results:[]}})});}};
  const resident=new StairsRelayResident({api:async(method,path,body)=>{calls.push({method,path,body});if(path.endsWith('/join')){room={id};return{ok:join,json:{ws:`/ws/blue/stairs/${id}`}};}if(path.endsWith('/leave')){if(cleanup)room=null;return{ok:cleanup};}return{ok:true,json:{room,place}};},fencingToken:()=>3,active:()=>true,socket:(_room,_fence,path)=>{paths.push(path);return ws={readyState:1,send(){},close(){this.readyState=3;}};},log:m=>logs.push(JSON.parse(m))});
  return{resident,life,calls,logs,paths};
}
test('real socket task records participant inputs and confirms room plus world cleanup',async()=>{
  const {resident,life,calls,logs,paths}=fixture();const r=await resident.perform(life,id);
  assert.equal(r.ok,true);assert.equal(r.participantId,'ai');assert.equal(r.count,2);assert.equal(resident.blocked,false);
  assert.deepEqual([life.wander.x,life.wander.z,life.wander.place],[1,2,'world']);
  assert.equal(calls.find(c=>c.path.endsWith('/join')).body.fencingToken,3);
  assert.equal(calls.find(c=>c.path.endsWith('/leave')).body.fencingToken,3);
  assert.equal(logs.at(-1).cleared,true);
  assert.deepEqual(paths,[`/ws/blue/stairs/${id}`]);
});
test('unconfirmed cleanup blocks normal life and overrides an otherwise completed game',async()=>{
  const {resident,life}=fixture({cleanup:false});const r=await resident.perform(life,id);
  assert.equal(r.ok,false);assert.equal(r.failure,'CLEANUP_REQUIRED');assert.equal(resident.blocked,true);assert.equal(life.wander.rest,Infinity);
});
test('join failure still executes finite cleanup',async()=>{
  const {resident,life,calls}=fixture({join:false});assert.equal((await resident.perform(life,id)).failure,'JOIN_FAILED');
  assert.ok(calls.some(c=>c.path.endsWith('/leave')));
});
test('cleanup exception remains recoverable instead of retaining running forever',async()=>{
  const {resident,life}=fixture();let syncs=0;life.syncPlace=async()=>{if(++syncs>1)throw Error('offline');};
  const r=await resident.perform(life,id);assert.equal(r.ok,false);assert.equal(resident.running,false);assert.equal(resident.blocked,true);
});
test('coalesced recovery cannot leave a game that began during a delayed state response',async()=>{
  let resolve;const calls=[];
  const resident=new StairsRelayResident({api:async(method,path)=>{calls.push({method,path});return new Promise(r=>resolve=r);},fencingToken:()=>1,active:()=>true});
  const first=resident.reconcile({}),second=resident.reconcile({});assert.equal(first,second);
  resident.running=true;resolve({ok:true,json:{room:{id},place:'mini:stairsrelay'}});await first;
  assert.equal(calls.length,1);assert.equal(resident.blocked,true);
});
test('older server without the optional feature preserves ordinary life',async()=>{
  const resident=new StairsRelayResident({api:async()=>({ok:false,status:404}),fencingToken:()=>1,active:()=>true});
  await resident.reconcile({});assert.equal(resident.blocked,false);assert.equal(resident.unsupported,true);
});
