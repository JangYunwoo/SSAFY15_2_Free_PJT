import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentConversationClient, MAX_AWAITING } from '../src/game/agentConversation.js';
import { i18n } from '../src/i18n.js';

const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};

test('calling another given name routes before sending to the current partner and drops late replies',async()=>{
  const f=fixture();f.client.update({sessionId:'old',playerId:'a',name:'신예지',lines:[],awaiting:['old-request']});
  const pending=f.client.send('은혜야');await tick();
  assert.equal(f.requests[0].path,'/agent-conversations/address');
  f.requests[0].resolve({handled:true,sessionId:'new',playerId:'b',name:'김은혜'});await tick();
  assert.equal(f.requests[1].body.sessionId,'new');assert.equal(f.requests[1].body.text,'은혜야');
  assert.equal(f.client.observe({replyTo:'old-request',text:'네, 저도 그렇게 생각해요.'}),false);
  f.requests[1].resolve({sessionId:'new',reply:'네!'});assert.equal(await pending,true);assert.equal(f.client.state.name,'김은혜');
});
test('an absent vocative clears the selected partner without sending that partner a turn',async()=>{
  const f=fixture();f.client.update({sessionId:'old',playerId:'a',name:'신예지',lines:[]});
  const pending=f.client.send('은혜야');await tick();f.requests[0].resolve({handled:true,ended:true});
  assert.equal(await pending,true);assert.equal(f.client.state,null);assert.equal(f.requests.length,1);assert.deepEqual(f.notices,[]);
});
test('a bare known given name followed by a question also routes to that identity',async()=>{
  const f=fixture();f.client.update({sessionId:'old',playerId:'a',name:'신예지',addressNames:['신예지','예지','김은혜','은혜'],lines:[]});
  const pending=f.client.send('은혜 밥먹었어?');await tick();assert.equal(f.requests[0].path,'/agent-conversations/address');
  f.requests[0].resolve({handled:true,sessionId:'new',playerId:'b',name:'김은혜'});await tick();
  f.requests[1].resolve({sessionId:'new',reply:'먹었어요!'});assert.equal(await pending,true);assert.equal(f.client.state.playerId,'b');
});
test('silent answers immediately clear awaiting state and schedule no fake response',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'신예지',lines:[]});
  const pending=f.client.send('모르는 긴 문장입니다');f.requests[0].resolve({sessionId:'s',reply:'',silent:true});
  assert.equal(await pending,true);assert.deepEqual(f.client.state.awaiting,[]);assert.equal(f.client.state.lines.length,1);assert.deepEqual(f.timers,[]);assert.deepEqual(f.notices,[]);
});
test('failed name resolution never sends the new name to the old partner and requests follow release',async()=>{
  for(const status of [0,404,503,403]){
    const f=fixture();f.client.update({sessionId:'old',playerId:'a',name:'신예지',lines:[]});
    const pending=f.client.send('은혜야 밥먹었어?');await tick();
    f.requests[0].reject(Object.assign(new Error('lookup failed'),{status}));assert.equal(await pending,false);
    assert.equal(f.client.state,null);assert.ok(!f.requests.some(r=>r.path.endsWith('/turn')));
    assert.equal(f.requests.at(-1).path,'/agent-conversations/close');assert.equal(f.requests.at(-1).body.release,true);assert.deepEqual(f.notices,[]);
  }
});

test('consecutive messages are sent at once in order; replies join the transcript when broadcast',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'A',lines:[]});
  const first=f.client.send('내 이름은 다영이야'),second=f.client.send('내 이름 뭐야?');
  assert.deepEqual(f.requests.map(r=>r.body.text),['내 이름은 다영이야','내 이름 뭐야?'],'my second line does not wait for the first answer');
  assert.deepEqual(f.client.state.awaiting,[f.requests[0].body.requestId,f.requests[1].body.requestId]);
  f.requests[0].resolve({sessionId:'s',reply:'다영, 반가워!',replyDelayMs:6000});f.requests[1].resolve({sessionId:'s',reply:'다영이지!',replyDelayMs:7000});
  assert.equal(await first,true);assert.equal(await second,true);
  assert.equal(f.client.state.lines.length,2,'the HTTP reply is not shown before everyone sees it');
  assert.equal(f.client.observe({replyTo:f.requests[0].body.requestId,text:'다영, 반가워!'}),true);
  assert.equal(f.client.state.awaiting.length,1);
  f.client.observe({replyTo:f.requests[1].body.requestId,text:'다영이지!'});
  assert.deepEqual(f.client.state.lines.map(l=>l.text),['내 이름은 다영이야','내 이름 뭐야?','다영, 반가워!','다영이지!']);
  assert.deepEqual(f.client.state.awaiting,[]);
  assert.equal(f.client.observe({replyTo:'someone-else',text:'남의 답'}),false);
});

test('farewell releases selection without a reply and suppresses late answers from the ended session',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'A',lines:[]});
  const first=f.client.send('잘 가'),second=f.client.send('늦은 말');
  f.requests[0].resolve({sessionId:'s',reply:'',ended:true});
  assert.equal(await first,true);assert.equal(f.client.state,null);
  f.requests[1].resolve({sessionId:'s',reply:'늦은 답'});assert.equal(await second,false);assert.equal(f.client.state,null);
  assert.deepEqual(f.notices,[]);
});
function fixture() {
  const requests=[],states=[],notifications=[],notices=[],timers=[];let owner='user-a',seq=0;
  const client=new AgentConversationClient({call:(method,path,body)=>{const d=deferred();requests.push({method,path,body,...d});if(path.endsWith('/close'))d.resolve({});return d.promise;},
    emit:s=>states.push(s),notify:message=>notifications.push(message),notice:n=>notices.push(n),setTimer:(fn,ms)=>{timers.push({fn,ms});},id:()=>`request-${++seq}`,account:()=>owner});
  return {client,requests,states,notifications,notices,timers,owner:v=>{owner=v;}};
}

test('pending uses a localized resident name (never "friend"); failed opening clears selection and notifies; success keeps the actual name', async () => {
  const previous = i18n.get();
  try {
    for (const [locale, label] of [['ko', '주민'], ['en', 'Resident']]) {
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
  assert.equal(f.requests.filter(r=>r.path.endsWith('/turn')).length,2);
  const closing=f.client.close();f.requests.at(-1).resolve({});await closing;
  f.requests[1].resolve({sessionId:'sa',reply:'안녕'});f.requests[2].resolve({sessionId:'sa',reply:'다음'});
  assert.equal(await first,false);assert.equal(await queued,false);assert.equal(f.client.state,null);
});
test('account boundary discards opening and model replies',async()=>{
  const f=fixture(),o=f.client.open('a');f.owner('user-b');await tick();f.requests[0].resolve({sessionId:'sa',name:'A'});await o;
  assert.notEqual(f.client.state?.sessionId,'sa');
});
test('a technical failure is logged for developers, never posted as a "다시 말해 주세요" chat line, and the next message still goes',async()=>{
  const f=fixture(),o=f.client.open('a');await tick();f.requests[0].resolve({sessionId:'sa',name:'A'});await o;
  const warned=[],warn=console.warn;console.warn=(...a)=>warned.push(a.join(' '));
  try{
    const sent=f.client.send('어떻게 생각해?');f.requests[1].reject(Object.assign(new Error('잠시 뒤 다시 말해 주세요.'),{code:'MODEL_BUSY'}));assert.equal(await sent,false);
    assert.equal(f.client.state.lines.length,1);assert.equal(f.client.state.lines[0].mine,true);assert.ok(f.client.state.error);assert.equal(f.client.state.pending,false);
    assert.deepEqual(f.client.state.awaiting,[],'nothing left waiting after a failure');
    assert.deepEqual(f.notices,[],'no retry request in the chat');
    assert.ok(warned.some(w=>w.includes('MODEL_BUSY')),'the real cause stays in the developer console');
    const next=f.client.send('그럼 이건?');assert.equal(f.requests.at(-1).body.text,'그럼 이건?');
    f.requests.at(-1).resolve({sessionId:'sa',reply:'',replyDelayMs:5000});assert.equal(await next,true);
  }finally{console.warn=warn;}
});
test('"on my way" failures are said in the resident\'s voice',async()=>{
  const f=fixture(),o=f.client.open('a');await tick();f.requests[0].resolve({sessionId:'sa',name:'A'});await o;
  const sent=f.client.send('안녕');f.requests[1].reject(Object.assign(new Error('금방 갈게요. 만나면 이어서 얘기해요.'),{code:'AGENT_MOVING'}));assert.equal(await sent,false);
  assert.deepEqual(f.notices.map(n=>[n.name,n.text]),[['A','금방 갈게요. 만나면 이어서 얘기해요.']]);
});

test('retry after transport failure reuses its request ID and a single user line',async()=>{
  const f=fixture(),o=f.client.open('a');await tick();f.requests[0].resolve({sessionId:'sa',name:'A'});await o;
  const first=f.client.send('hello');const requestId=f.requests[1].body.requestId;
  f.requests[1].reject(Object.assign(new Error('network down'),{status:0}));await first;
  const retry=f.client.send(f.client.state.retryText);
  assert.equal(f.requests[2].body.requestId,requestId);
  assert.equal(f.client.state.lines.length,1);
  f.requests[2].resolve({sessionId:'sa',reply:'cached reply'});await retry;
  f.client.observe({replyTo:requestId,text:'cached reply'});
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

test('waiting limit posts one private notice without dispatching another request',async()=>{
  const f=fixture();f.client.update({sessionId:'s',name:'A',lines:[]});
  const pending=Array.from({length:MAX_AWAITING},(_,i)=>f.client.send('message '+i));
  assert.equal(await f.client.send('keep this draft'),false);assert.equal(await f.client.send('again'),false);
  assert.equal(f.notices.length,1,'the same notice is not repeated');
  for(let i=0;i<MAX_AWAITING;i++){f.requests[i].resolve({sessionId:'s',reply:'reply '+i});await pending[i];}
  assert.equal(f.requests.filter(r=>r.path.endsWith('/turn')).length,MAX_AWAITING);
  const next=f.client.send('fits again');assert.equal(f.requests.length,MAX_AWAITING+1);f.requests.at(-1).resolve({sessionId:'s'});assert.equal(await next,true);
});

test('notices are private, spoken as the agent and posted once per conversation',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'신일',lines:[],interaction:{id:'p',state:'PROPOSED',revision:0}});
  for(let i=0;i<2;i++){const k=f.client.keepalive();f.requests.at(-1).resolve({sessionId:'s',interaction:{id:'p',targetId:'a',state:'PROPOSED',revision:1,waiting:true,reply:'준비 중이에요. 하던 일을 마치면 바로 갈게요.'}});await k;}
  const k=f.client.keepalive();f.requests.at(-1).resolve({sessionId:'s',interaction:{id:'p',targetId:'a',state:'FAILED',revision:2},pauseError:'지금은 바로 올 수 없대요. 잠시 뒤 다시 불러 주세요.'});await k;
  const again=f.client.keepalive();f.requests.at(-1).resolve({sessionId:'s',interaction:{id:'p',targetId:'a',state:'FAILED',revision:2},pauseError:'지금은 바로 올 수 없대요. 잠시 뒤 다시 불러 주세요.'});await again;
  assert.deepEqual(f.notices.map(n=>[n.name,n.text]),[['신일','준비 중이에요. 하던 일을 마치면 바로 갈게요.'],['신일','지금은 바로 올 수 없대요. 잠시 뒤 다시 불러 주세요.']]);
  const warn=console.warn;console.warn=()=>{};
  try{const failed=f.client.keepalive();f.requests.at(-1).reject(new Error('연결을 확인하고 있어요.'));await failed;}finally{console.warn=warn;}
  assert.equal(f.notices.length,2,'a failed connection check is a developer log, not a chat line');
  f.client.announce('지금은 바로 올 수 없대요. 잠시 뒤 다시 불러 주세요.');assert.equal(f.notices.length,2,'once per conversation');
  f.client.epoch++;f.client.update({sessionId:'t',playerId:'a',name:'신일',lines:[]});f.client.announce('지금은 바로 올 수 없대요. 잠시 뒤 다시 불러 주세요.');
  assert.equal(f.notices.length,3,'a new conversation may show the notice again');
});

test('typing ends when the reply is broadcast, on a duplicate send it stays, and a lost reply times out',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'A',lines:[]});
  const sent=f.client.send('안녕?');const id=f.requests[0].body.requestId;
  assert.deepEqual(f.client.state.awaiting,[id]);
  f.requests[0].resolve({sessionId:'s',reply:'반가워요',replyDelayMs:7000});await sent;
  assert.deepEqual(f.client.state.awaiting,[id],'still typing until everyone sees the reply');
  assert.equal(f.timers.at(-1).ms,22000);
  f.timers.at(-1).fn();assert.deepEqual(f.client.state.awaiting,[]);
  const retry=f.client.send('또?');f.requests[1].reject(Object.assign(new Error('앞서 보낸 말에 답하는 중이에요.'),{code:'REQUEST_PENDING'}));
  assert.equal(await retry,true);assert.equal(f.client.state.awaiting.length,1);assert.equal(f.notices.length,0);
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

test('double-clicking the companion again ends it and it stops in place; another resident switches with its name shown at once',async()=>{
  const f=fixture(),first=f.client.open('a','세연');
  assert.equal(f.client.state.name,'세연','the input says "세연에게 할 말" while opening');
  await tick();f.requests[0].resolve({sessionId:'sa',playerId:'a',name:'세연'});await first;
  const before=f.requests.length;const dismissed=f.client.open('a','세연');
  assert.equal(f.client.state,null,'the conversation ends at once');
  assert.deepEqual(f.notifications,[],'no toast when the companion stops');
  await tick();
  const close=f.requests.slice(before).find(r=>r.path.endsWith('/close'));
  assert.deepEqual(close?.body,{sessionId:'sa',release:true,stay:true},'released and told to stay where it stands');
  close.resolve({});await dismissed;
  assert.ok(!f.requests.slice(before).some(r=>r.path.endsWith('/session')),'no new session for the same resident');
  const third=f.client.open('a','세연');await tick();
  assert.ok(f.requests.at(-1).path.endsWith('/session'),'a third double-click calls it again');
  f.requests.at(-1).resolve({sessionId:'sa2',playerId:'a',name:'세연'});await third;
  const second=f.client.open('b','신일');assert.equal(f.client.state.name,'신일');
  await tick();await tick();
  assert.ok(f.requests.some(r=>r.path.endsWith('/close')&&r.body.sessionId==='sa2'),'the previous resident is released');
  f.requests.at(-1).resolve({sessionId:'sb',playerId:'b',name:'신일'});await second;
  assert.equal(f.client.state.sessionId,'sb');
});

test('a resident already talking with someone else says so in the chat',async()=>{
  const f=fixture(),opening=f.client.open('a','세연');
  await tick();const busy=Object.assign(new Error('지금 다른 사람이랑 얘기 중이에요.'),{code:'AGENT_BUSY'});f.requests[0].reject(busy);await opening;
  assert.equal(f.client.state,null);
  assert.deepEqual(f.notices.map(n=>[n.name,n.text]),[['세연','지금 다른 사람이랑 얘기 중이에요.']]);
  const other=fixture(),failed=other.client.open('a','세연');await tick();other.requests[0].reject(new Error('offline'));await failed;
  assert.deepEqual(other.notices,[],'other failures stay a toast only');
});

test('calling a busy resident by name says so in the chat in its own name, and the typed words are not sent anywhere',async()=>{
  const f=fixture(),publicLines=[],called=f.client.say('세연아 안녕',t=>publicLines.push(t));await tick();
  f.requests[0].reject(Object.assign(new Error('지금 다른 사람이랑 얘기 중이에요.'),{status:409,code:'AGENT_BUSY',details:{playerId:'b',name:'세연'}}));
  await assert.rejects(called,/다른 사람이랑 얘기 중/,'the caller still shows its toast and keeps the draft');
  assert.deepEqual(f.notices.map(n=>[n.name,n.text,n.playerId]),[['세연','지금 다른 사람이랑 얘기 중이에요.','b']]);
  assert.deepEqual(publicLines,[]);assert.equal(f.client.state,null);
  assert.equal(f.requests.filter(r=>r.path.endsWith('/turn')).length,0);
  const unnamed=f.client.say('세연아 안녕',()=>{});await tick();
  f.requests.at(-1).reject(Object.assign(new Error('지금 63빌딩 경기에 가는 중이에요.'),{status:409,code:'AGENT_BUSY'}));
  await assert.rejects(unnamed);assert.equal(f.notices.at(-1).name,i18n.t('agentChatFallbackName'));
  const denied=f.client.say('세연아 안녕',()=>{});await tick();
  f.requests.at(-1).reject(Object.assign(new Error('대화할 AI 한 명을 선택해 주세요.'),{status:409,code:'AMBIGUOUS_AGENT'}));
  await assert.rejects(denied);assert.equal(f.notices.length,2,'other refusals stay a toast only');
});


test('quiet follow: chat goes to the public island chat and never to the resident',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'연우',silent:true,quiet:true,lines:[]});
  const said=[];assert.equal(await f.client.say('연우야 안녕',text=>said.push(text)),true);
  assert.deepEqual(said,['연우야 안녕']);assert.equal(f.requests.length,0);
});
test('demo (2026-11-20): Nahyun ride wish is the driver accept card, not a keepalive toast',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'나현',lines:[]});
  const k=f.client.keepalive();f.requests[0].resolve({sessionId:'s',notice:'나현이 함께 타고 싶어 해요!'});await k;
  assert.deepEqual(f.notifications,[],'keepalive no longer turns into a toast');
  assert.deepEqual(f.notices,[]);
});
test('demo interview: calling another participant keeps the partner and never sends the words to them as a turn',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'나현',lines:[]});
  const pending=f.client.send('주현아 이름이 뭐야?');await tick();
  assert.equal(f.requests[0].path,'/agent-conversations/address');
  f.requests[0].resolve({handled:true,spoken:true,sessionId:'s'});
  assert.equal(await pending,true);assert.equal(f.client.state.sessionId,'s');assert.equal(f.client.state.playerId,'a');
  assert.ok(!f.requests.some(r=>r.path.endsWith('/turn')));assert.ok(!f.requests.some(r=>r.path.endsWith('/close')));
});
test('demo interview: when the server could not show that aside it goes to the public chat instead',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'나현',lines:[]});
  const said=[];const pending=f.client.say('주현아 이름이 뭐야?',text=>said.push(text));await tick();
  f.requests[0].resolve({handled:true,publicSay:true,sessionId:'s'});
  assert.equal(await pending,true);assert.deepEqual(said,['주현아 이름이 뭐야?']);
  assert.ok(!f.requests.some(r=>r.path.endsWith('/turn')));assert.equal(f.client.state.sessionId,'s');
});
test('demo (2026-11-20): after a minigame the server ends Nahyun’s follow and the client clears it without any notice',async()=>{
  const f=fixture();f.client.update({sessionId:'s',playerId:'a',name:'나현',lines:[]});
  const k=f.client.keepalive();const e=new Error('');e.code='DEMO_ENDED';f.requests[0].reject(e);await k;
  assert.equal(f.client.state,null);
  assert.deepEqual(f.notifications,[]);
  assert.deepEqual(f.notices,[]);
});
