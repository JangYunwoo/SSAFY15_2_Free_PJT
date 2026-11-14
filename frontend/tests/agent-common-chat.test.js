import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const component = readFileSync(new URL('../src/components/AgentConversation.jsx', import.meta.url), 'utf8');
const chat = readFileSync(new URL('../src/components/ChatBox.jsx', import.meta.url), 'utf8');
const hook = component.slice(component.indexOf('export function useAgentConversationLifecycle'), component.indexOf('// ChatBox owns'))
  .replace('export function', 'function');

function lifecycle(state, owner = state.account?.id) {
  const calls=[], effects=[], timers=[], cleanups=[];
  const engine={closeAgentConversation:()=>calls.push('close'),validateAgentConversation:()=>calls.push('validate'),refreshAgentInteraction:()=>calls.push('poll')};
  runInNewContext(hook+'\nuseAgentConversationLifecycle(engine);', {
    engine, useUi:read=>read(state),useRef:()=>({current:owner}),useEffect:effect=>effects.push(effect),
    setInterval:(callback,ms)=>{timers.push({callback,ms});return timers.length;},clearInterval:id=>cleanups.push(id),
  });
  const dispose=effects.map(effect=>effect()).filter(Boolean);
  return {calls,timers,dispose,cleanups};
}

test('folding chat keeps the conversation lease and physical action alive',()=>{
  const f=lifecycle({account:{id:'a'},chatOpen:false,agentConversation:{sessionId:'s',interaction:{id:'p',state:'ACTIVE'}}});
  assert.deepEqual(f.calls,[]);
  for(const {callback} of f.timers)callback();assert.deepEqual(f.calls,['validate','poll']);
  for(const cleanup of f.dispose)cleanup();assert.deepEqual(f.cleanups,[1,2]);
});

test('account boundary still closes an open session while normal chat remains untouched',()=>{
  const active={account:{id:'new'},chatOpen:true,agentConversation:{sessionId:'s'}};
  assert.deepEqual(lifecycle(active,'old').calls,['close']);
  assert.deepEqual(lifecycle(active).calls,[]);
  const ordinary=lifecycle({account:{id:'a'},chatOpen:false,agentConversation:null});
  assert.deepEqual(ordinary.calls,[]);assert.deepEqual(ordinary.timers,[]);
});

test('ChatBox keeps lifecycle outside visibility branches and owns the only input',()=>{
  assert.ok(chat.indexOf('useAgentConversationLifecycle(engine);') < chat.indexOf('if (hidden)'));
  assert.doesNotMatch(component,/<input|<form|role="dialog"|AI와 대화/);
  assert.doesNotMatch(component,/선택 해제|다시 확인|대화 정지 종료/);
  assert.match(chat,/\{open && <AgentConversation engine=\{engine\} \/>\}/);
});

test('a called resident that has not started coming shows the server waiting notice',()=>{
  // The server sets interaction.waiting after 15 seconds; the notice is its reply, hidden once a pause error explains the outcome.
  assert.match(component,/conversation\.interaction\?\.waiting && !conversation\.pauseError && <p role="status">\{conversation\.interaction\.reply\}<\/p>/);
});
