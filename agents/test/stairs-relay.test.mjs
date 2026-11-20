import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StairsInput, stairLayout, stairsRandom, initialStairDirection, STAIRS_INPUT } from '../core/stairs-layout.mjs';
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
test('opening climb faces the first generated stair so it needs no turn first',()=>{
  assert.equal(initialStairDirection([{dir:0},{dir:1}]),1);
  assert.equal(initialStairDirection([{dir:0},{dir:-1}]),-1);
  assert.equal(initialStairDirection(null),1);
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

// ---------- 4-1: 섬 어디서든 불러서 63빌딩까지 걸어와 참가 ----------
const room2='00000000-0000-4000-8000-000000000002';
function invited({travel=async()=>true,start={x:500,z:500},snapshots=null}={}){
  let now=0,ws;const calls=[],travels=[];
  const life={now:()=>now,deadline:Infinity,grid:{spots:[{id:'b63',x:10,z:10}]},wander:{...start,place:'world',endTrip(){}},
    syncPlace:async()=>{},shouldYield:()=>false,step(){},
    travelAndWait:async(target,why)=>{travels.push({target,why,deadline:life.deadline});const ok=await travel(life,target);if(ok){life.wander.x=target.x;life.wander.z=target.z;}return ok;},
    sleep:async ms=>{now+=ms;if(ws && now>400)ws.onmessage({data:JSON.stringify({t:'state',room:snapshots?.(now)??{...state(),phase:'finished',results:[]}})});}};
  const resident=new StairsRelayResident({api:async(method,path,body)=>{calls.push({method,path,body});
    if(path.endsWith('/join'))return{ok:true,json:{ws:`/ws/stairs/${id}`}};
    if(path.includes('/state'))return{ok:true,json:{room:null,place:'world'}};
    return{ok:true,json:{}};},
    fencingToken:()=>3,active:()=>true,socket:()=>ws={readyState:1,send(){},close(){this.readyState=3;}},log:()=>{}});
  return{resident,life,calls,travels,tick:ms=>{now+=ms;}};
}
test('far-away resident walks to the 63 building first, then joins (no distance limit); travel is bounded by the invitation',async()=>{
  const {resident,life,calls,travels}=invited();
  const r=await resident.perform(life,id,{point:{x:9,z:9},expiresAt:180_000});
  assert.equal(r.ok,true);
  assert.equal(travels.length,1);assert.deepEqual(travels[0].target,{id:'b63',x:10,z:10});assert.equal(travels[0].deadline,180_000);
  assert.equal(life.deadline,Infinity,'the game itself keeps the task deadline');
  const order=calls.map(c=>c.path.split('/').at(-1).split('?')[0]);
  assert.ok(order.indexOf('report')<order.indexOf('join'),'tells the room it is coming before it arrives');
  assert.deepEqual(calls.find(c=>c.path.endsWith('/report')).body,{fencingToken:3,state:'COMING',reason:null});
});
test('a resident already at the 63 building joins without walking',async()=>{
  const {resident,life,travels,calls}=invited({start:{x:12,z:11}});
  assert.equal((await resident.perform(life,id,{expiresAt:180_000})).ok,true);
  assert.equal(travels.length,0);assert.ok(calls.some(c=>c.path.endsWith('/join')));
});
test('no way to the 63 building or out of time: the reason goes to the room, no join, cleanup still runs',async()=>{
  for(const [travel,reason] of [[async()=>false,'PATH_FAILED'],[async l=>{l.now=()=>200_000;return false;},'TIMEOUT']]){
    const {resident,life,calls}=invited({travel});
    const r=await resident.perform(life,id,{expiresAt:180_000});
    assert.equal(r.ok,false);assert.equal(r.failure,'TRAVEL_FAILED');
    assert.deepEqual(calls.filter(c=>c.path.endsWith('/report')).at(-1).body,{fencingToken:3,state:'FAILED',reason});
    assert.equal(calls.some(c=>c.path.endsWith('/join')),false);
    assert.ok(calls.some(c=>c.path.endsWith('/leave')));assert.equal(resident.running,false);
  }
});
test('a seat given to another resident while waiting: the resident leaves the room and goes back',async()=>{
  const waiting=now=>({...state(),phase:'waiting',you:'ai',cohort:{agents:now>600?['other']:['ai']}});
  const {resident,life,calls}=invited({start:{x:10,z:10},snapshots:waiting});
  const r=await resident.perform(life,id,{expiresAt:180_000});
  assert.equal(r.failure,'SEAT_RELEASED');assert.ok(calls.some(c=>c.path.endsWith('/leave')));
});
test('invitation is queued and reported (with why it is slow); a refused one reports why it cannot come',async()=>{
  const calls=[];let refusal=null,queued=true;
  const life={wander:{place:'world',tripPhase:'riding'},get stairsRefusal(){return refusal;},
    forceStairs:(roomId,args)=>{calls.push({force:roomId,args});return queued;}};
  const resident=new StairsRelayResident({api:async(method,path,body)=>{calls.push({path,body});
    if(path.includes('/invitations'))return{ok:true,json:{items:[{roomId:room2,expiresAt:5,point:{x:1,z:2}}]}};
    return{ok:true,json:{room:null,place:'world'}};},fencingToken:()=>7,active:()=>true});
  await resident.reconcile(life);
  assert.deepEqual(calls.find(c=>c.force).args,{point:{x:1,z:2},expiresAt:5});
  assert.deepEqual(calls.find(c=>c.path?.endsWith('/report')).body,{fencingToken:7,state:'COMING',reason:'SUBWAY'});
  calls.length=0;queued=false;refusal='OTHER_GAME';await resident.reconcile(life);
  assert.deepEqual(calls.find(c=>c.path?.endsWith('/report')).body,{fencingToken:7,state:'FAILED',reason:'OTHER_GAME'});
  calls.length=0;refusal='already_queued';await resident.reconcile(life);
  assert.equal(calls.some(c=>c.path?.endsWith('/report')),false,'the same invitation twice is not a failure');
});
test('an invitation arriving during a check is checked again at once (not at the next 60 s heartbeat)',async()=>{
  let release;const seen=[];
  const resident=new StairsRelayResident({api:async(method,path)=>{
    if(path.includes('/invitations')){seen.push(path);if(seen.length===1)await new Promise(r=>release=r);return{ok:true,json:{items:[]}};}
    return{ok:true,json:{room:null,place:'world'}};},fencingToken:()=>1,active:()=>true});
  const life={forceStairs:()=>true,wander:{place:'world'}};
  const first=resident.reconcile(life);await new Promise(r=>setTimeout(r,0));
  resident.reconcile(life);release();await first;await new Promise(r=>setTimeout(r,10));
  assert.equal(seen.length,2);
});
