import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const component = readFileSync(new URL('../src/components/AgentConversation.jsx', import.meta.url), 'utf8');
const chat = readFileSync(new URL('../src/components/ChatBox.jsx', import.meta.url), 'utf8');
const hook = component.slice(component.indexOf('export function useAgentConversationLifecycle'), component.indexOf('// The status box above the chat is gone'))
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
});

test('no status box above the chat: the placeholder names the partner and no "typing" line is shown while a reply is pending',()=>{
  assert.doesNotMatch(chat,/<AgentConversation\b/);
  assert.doesNotMatch(component,/export default|chat-agent-status|role="status"|role="alert"/);
  assert.match(chat,/t\('chatFriendPlaceholder', \{ name: agentConversation\.name \}\)/);
  assert.doesNotMatch(chat,/chatTyping|chat-typing|agent-typing/);
  const ko=readFileSync(new URL('../src/i18n/locales/ko.js',import.meta.url),'utf8');
  assert.match(ko,/chatFriendPlaceholder: "\{name\}에게 할 말"/);
});

test('every double-click on a resident opens the chat, even after it was closed with X',()=>{
  const engine=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  const fn=engine.slice(engine.indexOf('async function openAgentConversation'),engine.indexOf('const nearbyAgents'));
  assert.match(fn,/openChat\(\);\s*\n\s*await agentConversation\.open\(targetId, name\)/);
  // 더블클릭은 이제 말 없는 동행이 먼저. 서버에서 동행이 꺼져 있으면(FOLLOW_DISABLED · 권한 없음) 예전 AI 대화로.
  assert.match(engine,/await startScriptedFollow\(targetId,target\?\.name \?\? null\)/);
  assert.match(engine,/\['SCRIPTED_COMPANION_FORBIDDEN','FOLLOW_DISABLED'\]\.includes\(error\?\.code\)\) await openAgentConversation\(targetId,target\?\.name \?\? null\)/);
  // X only folds the window: it never closes the conversation, so the resident keeps following.
  assert.match(engine,/closeChat\(\) \{ ui\.set\(\{ chatOpen: false \}\); canvas\.focus\(\{ preventScroll: true \}\); \}/);
});

test('double-click starts the silent follow with the clicked resident instead of opening AI chat',()=>{
  const engine=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  const client=readFileSync(new URL('../src/game/agentConversation.js',import.meta.url),'utf8');
  assert.match(engine,/await agentConversation\.startScriptedFollow\(targetId\)/);
  assert.match(client,/targetId\?\{targetId\}:\{\}/);
  assert.match(engine,/!state\.silent\) openChat\(\)/);
  assert.match(client,/POST','\/agent-conversations\/scripted-follow'/);
  assert.match(client,/silent:true/);
});

test('silent scripted companion upgrades to the car and home protocols without opening chat',()=>{
  const engine=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  const client=readFileSync(new URL('../src/game/agentConversation.js',import.meta.url),'utf8');
  assert.match(engine,/bringScriptedCompanionIntoCar\(\);/);
  assert.match(engine,/startScriptedHome\(spaceId\)\.catch/);
  assert.match(client,/scripted-ride/);
  assert.match(client,/scripted-home/);
});

test('silent scripted companion can join the 63-building and arcade racing rooms',()=>{
  const engine=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  const client=readFileSync(new URL('../src/game/agentConversation.js',import.meta.url),'utf8');
  const stairs=readFileSync(new URL('../src/game/minigames/stairsRelay.js',import.meta.url),'utf8');
  const racing=readFileSync(new URL('../src/racing/center/RacingCenter.ts',import.meta.url),'utf8');
  assert.match(engine,/followingStairs: \(\) => agentConversation\?\.startFollowingStairs\(\)/);
  assert.match(engine,/scriptedRace: \(\) => agentConversation\?\.startScriptedRace\(\)/);
  assert.match(client,/follow-stairs/);assert.match(client,/scripted-stairs/);assert.match(client,/scripted-race/);
  assert.match(stairs,/const updated=await this\.ctx\.followingStairs\?\.\(\)/);
  assert.match(racing,/opts\.scriptedRace\?\.\(\)\.catch/);
});

test('quiet follow: the resident never answers, chat stays public and the placeholder is the island one',async()=>{
  const client=readFileSync(new URL('../src/game/agentConversation.js',import.meta.url),'utf8');
  const chat=readFileSync(new URL('../src/components/ChatBox.jsx',import.meta.url),'utf8');
  assert.match(client,/if \(this\.state\?\.quiet\) \{ publicSay\(text\); return true; \}/);
  assert.match(chat,/s\.agentConversation\?\.quiet \? null : s\.agentConversation/);
});

test('quiet follow: double-clicking the same resident again lets it stop where it stands',()=>{
  const engine=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  // 2026-11-20: 나현은 알림 없이 인사하고 걸어서 돌아간다. 다른 주민은 "동행을 마쳤어요" 그대로
  assert.match(engine,/await agentConversation\.dismiss\(\);[\s\S]{0,120}if\(!current\.demoCompanion\) toast\(`\$\{companionName\(current\.name\)\}과 동행을 마쳤어요\.`\)/);
});
