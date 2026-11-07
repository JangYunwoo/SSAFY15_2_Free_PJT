import test from 'node:test';
import assert from 'node:assert/strict';
import { SoccerClient, soccerSocketUrl, soccerChatMode } from '../src/game/minigames/soccerClient.js';
import { readFileSync } from 'node:fs';
import { call, invalidateSession } from '../src/api/v1.js';
import { PITCH, BALL_RADIUS } from '../src/game/minigames/soccerPhysics.js';
import rules from '../../shared/soccer-multiplayer.json' with { type: 'json' };

test('soccer uses its own REST and secure socket routes, keeps looks and sequences only control messages', async () => {
  const requests=[],sockets=[],updates=[];
  const room={id:'match',you:'a',phase:'waiting',rosterVersion:1,players:[{id:'a',look:{type:'cat'}}]};
  class Socket { readyState=1;sent=[];constructor(url){this.url=url;sockets.push(this);}send(text){this.sent.push(JSON.parse(text));}close(){} }
  const c=new SoccerClient({Socket,url:id=>'ws://test/ws/soccer/'+id,epoch:()=>1,request:async(method,path,body)=>{requests.push([method,path,body]);return path.endsWith('/rooms')&&method==='GET'?{items:[room]}:room;},onRoom:r=>updates.push(r)});
  await c.list();await c.mine();await c.create({capacity:2});const s=sockets[0];
  s.onmessage({data:JSON.stringify({t:'state',room:{...room,players:[{id:'a',slot:'B-fw'}]}})});
  assert.deepEqual(updates.at(-1).players[0].look,{type:'cat'});
  c.input({x:1,z:0,sprint:true});c.input({x:0,z:0,action:'shoot'});
  assert.deepEqual(s.sent.map(m=>m.seq),[1,2]);assert.equal(s.sent[1].action,'shoot');
  await c.leave();assert.ok(requests.every(r=>r[1].startsWith('/soccer/')));assert.deepEqual(requests.at(-1),['POST','/soccer/rooms/match/leave',{}]);
  assert.equal(soccerSocketUrl('abc',{}, {protocol:'https:',host:'island.test'}),'wss://island.test/ws/soccer/abc');
  assert.equal(soccerSocketUrl('abc',{VITE_API_BASE:'https://api.test'},{}),'wss://api.test/ws/soccer/abc');
});
test('soccer REST writes send CSRF and the pitch matches the shared server rules', async () => {
  assert.deepEqual(PITCH,rules.pitch);assert.equal(BALL_RADIUS,rules.ballRadius);
  const previous=globalThis.fetch,requests=[];invalidateSession();
  globalThis.fetch=async(url,options)=>{requests.push({url,...options});return {ok:true,text:async()=>JSON.stringify(url.endsWith('/auth/csrf')?{headerName:'X-CSRF-TOKEN',token:'soccer-token'}:{id:'match'})};};
  try {await call('POST','/soccer/rooms',{capacity:2});assert.equal(requests[1].headers['X-CSRF-TOKEN'],'soccer-token');assert.equal(requests[1].credentials,'include');}
  finally{globalThis.fetch=previous;invalidateSession();}
});

test('soccer room chat sends trimmed text, hands history and lines to the chat window and only works when connected', async () => {
  const sockets=[],events=[];
  const room={id:'match',you:'a',phase:'waiting',rosterVersion:1,players:[{id:'a',name:'나'}]};
  class Socket { readyState=1;sent=[];constructor(url){this.url=url;sockets.push(this);}send(text){this.sent.push(JSON.parse(text));}close(){} }
  const c=new SoccerClient({Socket,url:id=>'ws://test/ws/soccer/'+id,epoch:()=>1,request:async()=>room,onMessage:m=>events.push(m)});
  await c.create({capacity:2});const s=sockets[0];
  const line={t:'chat',id:'b',seq:1,name:'친구',text:'안녕',at:1};
  s.onmessage({data:JSON.stringify({t:'welcome',room,chatMessages:[{...line,t:undefined}]})});
  s.onmessage({data:JSON.stringify(line)});
  s.onmessage({data:JSON.stringify({t:'muted',message:'채팅 제한 중'})});
  assert.deepEqual(events.map(e=>e.t),['chat-history','chat','muted']);
  assert.equal(events[0].messages[0].text,'안녕');
  c.chat('   ');c.chat('  '+'가'.repeat(90)+'  ');
  const chats=s.sent.filter(m=>m.t==='chat');assert.equal(chats.length,1);assert.equal(Array.from(chats[0].text).length,80);
  const me=room.players[0];
  assert.equal(soccerChatMode(room,me,true).enabled,true);assert.equal(soccerChatMode(room,me,false).enabled,false);assert.equal(soccerChatMode(null,null).enabled,false);
});

test('soccer game mounts the room chat, opens it with Enter and stops moving while typing', () => {
  const game=readFileSync(new URL('../src/game/minigames/soccerMultiplayer.js',import.meta.url),'utf8');
  const chat=readFileSync(new URL('../src/game/minigames/battleChat.js',import.meta.url),'utf8');
  assert.match(game,/new SoccerChat\(text => this\.client\?\.chat\(text\)/);
  assert.match(game,/passKeyUp: true/);
  assert.match(game,/keyDown\(code, event\) \{ if \(code === 'Enter' && this\.chat\?\.focus\(\)\) \{ event\?\.preventDefault\(\); return; \}if \(this\.typing/);
  const engine=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  assert.match(engine,/mini\.keyDown\(e\.code, e\)/);
  assert.match(game,/&& !this\.typing \? \{/);
  assert.match(chat,/passKeyUp\?\['keydown','pointerdown'\]/);
});
