import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentConversationClient } from '../src/game/agentConversation.js';

const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
function fixture() {
  const requests=[],states=[];let owner='user-a',seq=0;
  const client=new AgentConversationClient({call:(method,path,body)=>{const d=deferred();requests.push({method,path,body,...d});if(path.endsWith('/close'))d.resolve({});return d.promise;},
    emit:s=>states.push(s),id:()=>`request-${++seq}`,account:()=>owner});
  return {client,requests,states,owner:v=>{owner=v;}};
}

test('interaction state waits for runner evidence; late active poll cannot undo acknowledged cancellation',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'A',lines:[],interaction:{id:'p',state:'PROPOSED',revision:0}});
  const poll=f.client.refreshInteraction();assert.equal(f.requests.length,1);
  const cancel=f.client.cancelInteraction();assert.equal(f.requests.length,2);
  f.requests[1].resolve({id:'p',targetId:'a',state:'CANCEL_REQUESTED',revision:2,reply:'정지 확인 중'});await cancel;
  f.requests[0].resolve({id:'p',targetId:'a',state:'ACTIVE',revision:1,reply:'같이 가자'});await poll;
  assert.equal(f.client.state.interaction.state,'CANCEL_REQUESTED');assert.equal(f.client.state.lines.length,0,'private state is not a public chat utterance');
  const stopped=f.client.refreshInteraction();f.requests.at(-1).resolve({id:'p',targetId:'a',state:'CANCELLED',revision:3,reply:'종료'});await stopped;
  assert.equal(f.client.state.interaction.state,'CANCELLED');
});
test('switching accounts/targets rejects old interaction replies and permits the new target to poll',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',lines:[],interaction:{id:'p',state:'ACTIVE',revision:1}});
  const old=f.client.refreshInteraction();f.client.epoch++;f.client.update({sessionId:'t',playerId:'b',lines:[],interaction:{id:'q',state:'PROPOSED',revision:0}});
  const next=f.client.refreshInteraction();assert.equal(f.requests.length,2);
  f.requests[0].resolve({id:'p',targetId:'a',state:'DONE',revision:9});await old;assert.equal(f.client.state.playerId,'b');assert.equal(f.client.state.interaction.id,'q');
  f.owner('user-b');f.requests[1].resolve({id:'q',targetId:'b',state:'ACTIVE',revision:1});await next;assert.equal(f.client.state.interaction.state,'PROPOSED');
});
test('interaction polling failures stay visible, retry once at a time, and cannot invent completion',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',lines:[],interaction:{id:'p',state:'ACTIVE',revision:1}});
  const pending=f.client.refreshInteraction();await f.client.refreshInteraction();assert.equal(f.requests.length,1);
  f.requests[0].reject(new Error('연결 확인 필요'));await pending;
  assert.equal(f.client.state.interaction.state,'ACTIVE');assert.equal(f.client.state.interactionError,'연결 확인 필요');
  const cancel=f.client.cancelInteraction();await f.client.cancelInteraction();assert.equal(f.requests.length,2);
  f.requests[1].reject(new Error('취소 확인 필요'));await cancel;assert.equal(f.client.state.interaction.state,'ACTIVE');
});
test('double activation keeps only the newest target and retires late sessions',async()=>{
  const f=fixture(),a=f.client.open('a'),b=f.client.open('b');
  await tick();assert.equal(f.requests.length,1);
  f.requests[0].resolve({sessionId:'sa',name:'A'});await a;await tick();
  assert.equal(f.requests.at(-1).body.targetId,'b');
  f.requests.at(-1).resolve({sessionId:'sb',name:'B'});await b;
  assert.equal(f.client.state.name,'B');assert.ok(f.requests.some(r=>r.path.endsWith('/close')&&r.body.sessionId==='sa'));
});
test('pending message sends once and late reply cannot appear after close',async()=>{
  const f=fixture(),o=f.client.open('a');await tick();f.requests[0].resolve({sessionId:'sa',name:'A'});await o;
  const first=f.client.send('안녕');assert.equal(await f.client.send('안녕'),false);
  assert.equal(f.requests.filter(r=>r.path.endsWith('/turn')).length,1);
  const closing=f.client.close();f.requests.at(-1).resolve({});await closing;
  f.requests[1].resolve({sessionId:'sa',reply:'안녕'});assert.equal(await first,false);assert.equal(f.client.state,null);
});
test('account boundary discards opening and model replies',async()=>{
  const f=fixture(),o=f.client.open('a');f.owner('user-b');await tick();f.requests[0].resolve({sessionId:'sa',name:'A'});await o;
  assert.notEqual(f.client.state?.sessionId,'sa');
});
test('failed model reports actual failure without fabricating an agent line',async()=>{
  const f=fixture(),o=f.client.open('a');await tick();f.requests[0].resolve({sessionId:'sa',name:'A'});await o;
  const sent=f.client.send('어떻게 생각해?');f.requests[1].reject(new Error('잠시 뒤 다시 말해 주세요.'));assert.equal(await sent,false);
  assert.equal(f.client.state.lines.length,1);assert.equal(f.client.state.lines[0].mine,true);assert.ok(f.client.state.error);assert.equal(f.client.state.pending,false);
});

test('retry after transport failure reuses its request ID and a single user line',async()=>{
  const f=fixture(),o=f.client.open('a');await tick();f.requests[0].resolve({sessionId:'sa',name:'A'});await o;
  const first=f.client.send('hello');const requestId=f.requests[1].body.requestId;
  f.requests[1].reject(Object.assign(new Error('network down'),{status:0}));await first;
  const retry=f.client.send(f.client.state.retryText);
  assert.equal(f.requests[2].body.requestId,requestId);
  assert.equal(f.client.state.lines.length,1);
  f.requests[2].resolve({sessionId:'sa',reply:'cached reply'});await retry;
  assert.equal(f.client.state.lines.length,2);
  assert.equal(f.client.state.error,null);assert.equal(f.client.state.retryText,null);
});
test('addressed public input opens the resolved identity and unaddressed text remains ordinary chat',async()=>{
  const f=fixture(),plain=f.client.address('오늘 날씨 좋다');await tick();f.requests[0].resolve({handled:false});assert.equal(await plain,false);
  const addressed=f.client.address('새이름아 안녕');await tick();f.requests[1].resolve({handled:true,sessionId:'s',playerId:'uuid',name:'새이름'});
  await tick();f.requests[2].resolve({sessionId:'s',reply:'안녕'});assert.equal(await addressed,true);assert.equal(f.client.state.playerId,'uuid');
});
test('target session invalidation requires selecting again; no silent re-send',async()=>{
  const f=fixture(),o=f.client.open('a');await tick();f.requests[0].resolve({sessionId:'sa',name:'A'});await o;
  const sent=f.client.send('안녕');f.requests[1].reject(Object.assign(new Error('가까이 와 주세요.'),{code:'AGENT_NOT_NEAR'}));await sent;
  assert.equal(f.client.state.sessionId,null);assert.equal(await f.client.send('다시'),false);
});

test('concurrent public inputs are visibly rejected rather than silently marked handled',async()=>{
  const f=fixture(),pending=f.client.address('hello');await tick();
  await assert.rejects(f.client.address('second'),/잠시 뒤/);
  f.requests[0].resolve({handled:false});assert.equal(await pending,false);
});

test('ordinary public chat survives optional lookup outage but permission denials remain visible',async()=>{
  for(const status of [0,404,503]) {
    const f=fixture(),result=f.client.address('ordinary public chat');await tick();
    f.requests[0].reject(Object.assign(new Error('lookup down'),{status}));
    assert.equal(await result,false);assert.equal(f.client.state,null);
  }
  const f=fixture(),denied=f.client.address('target');await tick();
  f.requests[0].reject(Object.assign(new Error('ambiguous target'),{status:409}));
  await assert.rejects(denied,/ambiguous target/);
});

test('loss of target invalidates pending reply and closes its server session',async()=>{
  const f=fixture(),o=f.client.open('a');await tick();f.requests[0].resolve({sessionId:'sa',playerId:'a',name:'A'});await o;
  const sending=f.client.send('hello');f.client.invalidate('상대가 멀어졌어요.');
  f.requests[1].resolve({sessionId:'sa',reply:'late'});assert.equal(await sending,false);
  assert.equal(f.client.state.sessionId,null);assert.ok(f.client.state.error);await tick();
  assert.ok(f.requests.some(r=>r.path.endsWith('/close')&&r.body.sessionId==='sa'));
});

test('expired mutation attempt cannot be retried as an old request after correction or deletion',async()=>{
  const f=fixture(),o=f.client.open('a');await tick();f.requests[0].resolve({sessionId:'sa',name:'A'});await o;
  const sent=f.client.send('remember');const old=f.requests[1].body.requestId;
  f.requests[1].reject(Object.assign(new Error('enter again'),{code:'REQUEST_EXPIRED'}));await sent;
  assert.equal(f.client.state.retryText,null);
  const fresh=f.client.send('remember');assert.notEqual(f.requests[2].body.requestId,old);
  f.requests[2].resolve({sessionId:'sa',reply:'ok'});await fresh;
});

test('late model failure retains newer vehicle state and cleanup continues to poll',async()=>{
  const f=fixture(),o=f.client.open('a');await tick();f.requests[0].resolve({sessionId:'sa',playerId:'a',name:'A',interaction:{id:'plan',targetId:'a',state:'ACTIVE',mode:'ride_agent_driver',revision:1}});await o;
  const pending=f.client.send('hello');const refresh=f.client.refreshInteraction();
  f.requests[2].resolve({id:'plan',targetId:'a',state:'CLEANUP_REQUIRED',mode:'ride_agent_driver',revision:3});await refresh;
  f.requests[1].reject(new Error('model timeout'));await pending;
  assert.equal(f.client.state.interaction.state,'CLEANUP_REQUIRED');assert.equal(f.client.state.interaction.revision,3);
  const next=f.client.refreshInteraction();f.requests.at(-1).resolve({id:'plan',targetId:'a',state:'FAILED',revision:4});await next;
  assert.equal(f.client.state.interaction.state,'FAILED');
});
