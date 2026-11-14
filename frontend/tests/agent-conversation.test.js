import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentConversationClient } from '../src/game/agentConversation.js';
import { i18n } from '../src/i18n.js';

const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};

test('two consecutive messages are delivered in order with fresh conversation context',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'A',lines:[]});
  const first=f.client.send('내 이름은 다영이야'),second=f.client.send('내 이름 뭐야?');
  assert.equal(f.requests.length,1);
  f.requests[0].resolve({sessionId:'s',reply:'다영, 반가워!'});await first;await tick();
  assert.equal(f.requests.length,2);assert.equal(f.requests[1].body.text,'내 이름 뭐야?');
  f.requests[1].resolve({sessionId:'s',reply:'다영이지!'});await second;
  assert.deepEqual(f.client.state.lines.map(l=>l.text),['내 이름은 다영이야','다영, 반가워!','내 이름 뭐야?','다영이지!']);
});

test('farewell releases selection and suppresses queued messages from the ended session',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'A',lines:[]});
  const first=f.client.send('잘 가'),second=f.client.send('늦은 말');
  f.requests[0].resolve({sessionId:'s',reply:'또 보자!',ended:true});
  assert.equal(await first,true);assert.equal(await second,false);assert.equal(f.client.state,null);assert.equal(f.requests.length,1);
});
function fixture() {
  const requests=[],states=[],notifications=[];let owner='user-a',seq=0;
  const client=new AgentConversationClient({call:(method,path,body)=>{const d=deferred();requests.push({method,path,body,...d});if(path.endsWith('/close'))d.resolve({});return d.promise;},
    emit:s=>states.push(s),notify:message=>notifications.push(message),id:()=>`request-${++seq}`,account:()=>owner});
  return {client,requests,states,notifications,owner:v=>{owner=v;}};
}

test('pending uses localized friend names; failed opening clears selection and notifies; success keeps the actual name', async () => {
  const previous = i18n.get();
  try {
    for (const [locale, label] of [['ko', '친구'], ['en', 'Friend']]) {
      i18n.set(locale);
      const f = fixture(), failed = f.client.open('friend');
      assert.equal(f.client.state.name, label);
      await tick(); f.requests[0].reject(new Error('offline')); await failed;
      assert.equal(f.client.state, null);
      assert.deepEqual(f.notifications, ['offline']);
      const ready = f.client.open('friend');
      await tick(); f.requests[1].resolve({ sessionId: 's', name: '다영' }); await ready;
      assert.equal(f.client.state.name, '다영');
    }
  } finally { i18n.set(previous); }
});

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
  const first=f.client.send('안녕'),queued=f.client.send('다음 말');
  assert.equal(f.requests.filter(r=>r.path.endsWith('/turn')).length,1);
  const closing=f.client.close();f.requests.at(-1).resolve({});await closing;
  f.requests[1].resolve({sessionId:'sa',reply:'안녕'});assert.equal(await first,false);assert.equal(await queued,false);assert.equal(f.client.state,null);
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
  assert.equal(f.client.state,null);assert.equal(await f.client.send('다시'),false);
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
  assert.equal(f.client.state,null);await tick();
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

test('selected target uses only turn API, including timeout and retry', async () => {
  const f=fixture(), publicLines=[];
  f.client.update({sessionId:'s',name:'A',lines:[]});
  const first=f.client.say('hello',t=>publicLines.push(t));
  const requestId=f.requests[0].body.requestId;
  f.requests[0].reject(Object.assign(new Error('timeout'),{status:0}));
  assert.equal(await first,false);assert.deepEqual(publicLines,[]);
  const retry=f.client.say('hello',t=>publicLines.push(t));
  assert.equal(f.requests[1].body.requestId,requestId);
  f.requests[1].resolve({sessionId:'s',reply:'ok'});assert.equal(await retry,true);
  assert.deepEqual(publicLines,[]);assert.ok(f.requests.every(r=>r.path.endsWith('/turn')));
});

test('pending or expired target never leaks input into public chat', async () => {
  for(const state of [{pending:true,lines:[]},{sessionId:null,error:'too far',lines:[]}]) {
    const f=fixture(),publicLines=[];f.client.update(state);
    assert.equal(await f.client.say('hello',t=>publicLines.push(t)),false);
    assert.deepEqual(publicLines,[]);assert.equal(f.requests.length,0);
  }
});

test('ordinary and name-addressed inputs each choose one transport', async () => {
  const f=fixture(),publicLines=[];
  const ordinary=f.client.say('hello',t=>publicLines.push(t));await tick();
  f.requests[0].resolve({handled:false});assert.equal(await ordinary,true);
  assert.deepEqual(publicLines,['hello']);
  const named=f.client.say('A hello',t=>publicLines.push(t));await tick();
  f.requests[1].resolve({handled:true,sessionId:'s',name:'A'});await tick();
  f.requests[2].resolve({sessionId:'s',reply:'ok'});assert.equal(await named,true);
  assert.deepEqual(publicLines,['hello']);
});

test('deselect closes conversation without cancelling active action or falling back after a late reply', async () => {
  const f=fixture(),publicLines=[];
  f.client.update({sessionId:'s',name:'A',lines:[],interaction:{id:'p',state:'ACTIVE'}});
  const pending=f.client.say('hello',t=>publicLines.push(t));
  await f.client.close();await tick();
  assert.equal(f.requests.filter(r=>r.path.endsWith('/close')).length,1);
  assert.ok(!f.requests.some(r=>r.path.endsWith('/cancel')));
  f.requests[0].resolve({sessionId:'s',reply:'late'});
  assert.equal(await pending,false);assert.equal(f.client.state,null);assert.deepEqual(publicLines,[]);
  const ordinary=f.client.say('public',t=>publicLines.push(t));await tick();
  f.requests.at(-1).resolve({handled:false});await ordinary;assert.deepEqual(publicLines,['public']);
});

test('unhandled lookup cannot publish an old account or selection input after close', async () => {
  for (const change of ['account','selection','close']) {
    const f=fixture(),publicLines=[];
    const pending=f.client.say('old text',t=>publicLines.push(t));await tick();
    if(change==='account')f.owner('new-user');
    else if(change==='selection'){f.client.epoch++;f.client.update({sessionId:'new',lines:[]});}
    else await f.client.close();
    f.requests[0].resolve({handled:false});
    assert.equal(await pending,false);assert.deepEqual(publicLines,[]);
  }
});

test('keepalive is single flight and an older response cannot undo newer action state',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',lines:[],interaction:{id:'p',revision:1,state:'ACTIVE'}});
  const pending=f.client.keepalive();await f.client.keepalive();assert.equal(f.requests.length,1);
  f.client.update({...f.client.state,interaction:{id:'p',revision:4,state:'CANCEL_REQUESTED'}});
  f.requests[0].resolve({sessionId:'s',interaction:{id:'p',targetId:'a',revision:2,state:'ACTIVE'}});await pending;
  assert.equal(f.client.state.interaction.revision,4);
  const fresh=f.client.keepalive();f.requests[1].resolve({sessionId:'s',interaction:{id:'new',targetId:'a',revision:0,state:'PROPOSED'}});await fresh;
  assert.equal(f.client.state.interaction.id,'new');
});

test('late keepalive errors cannot close a new selection or another account',async()=>{
  for(const change of ['selection','account']){
    const f=fixture();f.client.update({sessionId:'old',playerId:'a',lines:[]});const pending=f.client.keepalive();
    if(change==='selection'){f.client.epoch++;f.client.update({sessionId:'new',playerId:'b',lines:[]});}else f.owner('other');
    f.requests[0].reject(new Error('old failure'));await pending;
    assert.ok(f.client.state.sessionId);assert.equal(f.requests.length,1);
  }
});

test('late keepalive cannot replace a new plan created by a turn in the same session',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',lines:[],interaction:{id:'old',revision:3,state:'CANCELLED'}});
  const pending=f.client.keepalive();
  f.client.update({...f.client.state,interaction:{id:'new',revision:1,state:'PROPOSED'}});
  f.requests[0].resolve({sessionId:'s',interaction:{id:'old',targetId:'a',revision:9,state:'CANCELLED'}});await pending;
  assert.equal(f.client.state.interaction.id,'new');
});

test('turn response cannot undo a newer poll revision',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',lines:[],interaction:{id:'p',revision:1,state:'ACTIVE'}});
  const pending=f.client.send('hello');
  f.client.update({...f.client.state,interaction:{id:'p',revision:4,state:'CLEANUP_REQUIRED'}});
  f.requests[0].resolve({sessionId:'s',reply:'hello',interaction:{id:'p',revision:2,state:'ACTIVE'}});await pending;
  assert.equal(f.client.state.interaction.revision,4);
});


test('failed selection releases input so ordinary chat and a fresh name call can recover',async()=>{
  const f=fixture(),opening=f.client.open('busy');await tick();
  f.requests[0].reject(Object.assign(new Error('already talking'),{code:'AGENT_BUSY'}));await opening;
  assert.equal(f.client.state,null);
  const publicLines=[],normal=f.client.say('hello',t=>publicLines.push(t));await tick();
  f.requests.at(-1).resolve({handled:false});assert.equal(await normal,true);assert.deepEqual(publicLines,['hello']);
  const named=f.client.say('A hello',t=>publicLines.push(t));await tick();
  f.requests.at(-1).resolve({handled:true,sessionId:'fresh',name:'A'});await tick();
  f.requests.at(-1).resolve({sessionId:'fresh',reply:'hi'});assert.equal(await named,true);
});

test('queue limit reports rejection without dispatching a fifth request',async()=>{
  const f=fixture();f.client.update({sessionId:'s',name:'A',lines:[]});
  const pending=Array.from({length:4},(_,i)=>f.client.send('message '+i));
  assert.equal(await f.client.send('keep this draft'),false);assert.ok(f.client.state.error);
  for(let i=0;i<4;i++){f.requests.at(-1).resolve({sessionId:'s',reply:'reply '+i});await pending[i];await tick();}
  assert.equal(f.requests.filter(r=>r.path.endsWith('/turn')).length,4);
});

test('a new target sends immediately while the old model response is still pending',async()=>{
  const f=fixture();f.client.update({sessionId:'old',name:'A',lines:[]});
  const old=f.client.send('slow answer');
  const opening=f.client.open('b');await tick();
  f.requests.at(-1).resolve({sessionId:'new',name:'B'});await opening;
  const next=f.client.send('hello B');assert.equal(f.requests.at(-1).body.sessionId,'new');
  f.requests.at(-1).resolve({sessionId:'new',reply:'hello'});assert.equal(await next,true);
  f.requests[0].resolve({sessionId:'old',reply:'late A'});assert.equal(await old,false);assert.equal(f.client.state.name,'B');
});

test('an old name-call model request cannot lock a later name lookup',async()=>{
  const f=fixture(),old=f.client.address('A hello');await tick();
  f.requests[0].resolve({handled:true,sessionId:'old',name:'A'});await tick();
  const oldTurn=f.requests.at(-1);await f.client.close();
  const next=f.client.address('B hello');await tick();
  assert.ok(f.requests.at(-1).path.endsWith('/address'));
  f.requests.at(-1).resolve({handled:true,sessionId:'new',name:'B'});await tick();
  f.requests.at(-1).resolve({sessionId:'new',reply:'hello B'});assert.equal(await next,true);
  oldTurn.resolve({sessionId:'old',reply:'late A'});await old;assert.equal(f.client.state.name,'B');
});
