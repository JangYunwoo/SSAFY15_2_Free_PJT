import test from 'node:test';
import assert from 'node:assert/strict';
import {BattleClient} from '../src/game/minigames/battleClient.js';
import {battleConnectionModel,battleRoundStatus} from '../src/game/minigames/battleSessionConnection.js';

test('custom rooms and invite codes use the protected battle REST namespace',async()=>{
  const requests=[],room={id:'room',you:'me',players:[],phase:'waiting'};
  const client=new BattleClient({request:async(...args)=>{requests.push(args);return room;},epoch:()=>1,Socket:class{}});client.connect=()=>{};
  await client.createRoom({name:'친구와 한 판',visibility:'private',gameMode:'team',look:{shirt:2}});
  await client.joinRoom('room',{look:{shirt:3}});await client.joinCode(' ａｂｃ２３４ ',{look:{shirt:4}});
  assert.deepEqual(requests,[['POST','/survival/battle/rooms',{mode:'create',name:'친구와 한 판',visibility:'private',gameMode:'team',look:{shirt:2}}],['POST','/survival/battle/rooms/room/join',{look:{shirt:3}}],['POST','/survival/battle/join',{code:'ABC234',look:{shirt:4}}]]);
});
test('ready, team, chat and start are explicit server requests rather than local state edits',()=>{
  const client=new BattleClient({request:async()=>{},epoch:()=>1,Socket:class{}}),sent=[];client.send=message=>sent.push(message);
  client.setReady(true);client.setReady(false);client.setTeam(2);client.chat('  안녕 '.repeat(50));client.startRound();
  assert.deepEqual(sent.slice(0,3),[{t:'ready',ready:true},{t:'ready',ready:false},{t:'team',team:2}]);assert.equal(sent[3].t,'chat');assert.equal(Array.from(sent[3].text).length,80);assert.equal(sent[4].t,'start');
});
test('battle chat packets bypass room snapshots and reach the lobby listener',()=>{
  const messages=[],client=new BattleClient({request:async()=>{},epoch:()=>1,Socket:class{},onMessage:message=>messages.push(message)}),packet={t:'chat',id:'peer',name:'지우',text:'안녕',at:12};
  client.net.onMessage(packet);assert.deepEqual(messages,[packet]);assert.equal(client.room,null);
});
test('leaving during a pending invite join releases the late reservation',async()=>{
  let finish;const requests=[];
  const client=new BattleClient({request:(method,path,body)=>{requests.push({method,path,body});return path==='/survival/battle/join'?new Promise(resolve=>{finish=resolve;}):Promise.resolve({ok:true});},epoch:()=>1,Socket:class{}});
  let connected=false;client.connect=()=>{connected=true;};
  const pending=client.joinCode('ABC234');await client.leave();finish({id:'late-room'});await pending;
  assert.equal(connected,false);assert.equal(requests.at(-1).path,'/survival/battle/rooms/late-room/leave');
});
test('reconnection countdown never changes the authoritative match clock',()=>{
  assert.equal(battleConnectionModel({connection:'online',lostAt:1000,now:90000}).visible,false);
  const retry=battleConnectionModel({connection:'offline',lostAt:1000,now:10500});assert.equal(retry.state,'reconnecting');assert.equal(retry.remaining,21);assert.equal(retry.canRetry,false);
  const expired=battleConnectionModel({connection:'offline',lostAt:1000,now:31000});assert.equal(expired.state,'failed');assert.equal(expired.remaining,0);assert.equal(expired.canRetry,true);
  assert.equal(battleConnectionModel({connection:'offline',wantsConnection:false}).state,'failed');assert.equal(battleConnectionModel({connection:'offline',finished:true}).visible,false);
  assert.equal(battleConnectionModel({connection:'connecting',lostAt:2000,now:1000}).remaining,30);
});
test('session header distinguishes a waiting roster from alive players and results',()=>{
  const players=[{alive:true},{alive:false}];
  assert.match(battleRoundStatus({phase:'waiting',roomName:'친구방',lobbyMode:'custom',players,readyCount:1}),/친구방 · 참가 2\/8명 · 준비 1\/2명/);
  assert.equal(battleRoundStatus({phase:'countdown',countdown:2.2}),'경기 시작까지 3초');
  assert.match(battleRoundStatus({phase:'playing',players,elapsed:15.3},{alive:false}),/멀티플레이 · 생존 1명 · 15초 · 관전/);
  assert.equal(battleRoundStatus({phase:'finished'},{placement:2}),'경기 종료 · 2위');
});
