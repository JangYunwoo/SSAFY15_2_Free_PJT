import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBattleJoinCode,validBattleJoinCode,battleRoomSummary,battleLobbyModel,battleConnectionCopy,battleLobbyPlayerStatus} from '../src/game/minigames/battleMultiplayerModel.js';

const room=()=>({id:'one',lobbyMode:'custom',roomName:'친구들과 한 판',visibility:'private',joinCode:'ABC234',you:'a',host:'a',phase:'waiting',capacity:8,minPlayers:2,players:['a','b'].map(id=>({id,name:id,ready:true,connected:true}))});
test('room codes normalize common pasted separators but reject malformed input',()=>{
  assert.equal(normalizeBattleJoinCode(' ab-c 234 '),'ABC234');assert.equal(validBattleJoinCode('ab-c 234'),true);
  assert.equal(normalizeBattleJoinCode(' ａｂｃ２３４ '),'ABC234');assert.equal(validBattleJoinCode('ａｂｃ２３４'),true);
  for(const code of ['','ABC23','ABC2345','가나2345','AB<>23','ABC123','IAB234','OAB234','0AB234'])assert.equal(validBattleJoinCode(code),false);
});
test('public summaries expose the server game mode without exposing an invite code',()=>{
  assert.deepEqual(battleRoomSummary({id:15,name:'테스트',count:3,capacity:8,minPlayers:2,lobbyMode:'custom',gameMode:'team',joinCode:'SECRET'}),{id:'15',name:'테스트',count:3,capacity:8,minPlayers:2,lobbyMode:'custom',visibility:'public',gameMode:'team'});
});
test('custom waiting room requires minimum players, connections, and readiness',()=>{
  const r=room();assert.equal(battleLobbyModel(r).canStart,true);assert.equal(battleLobbyModel(r).canReady,true);
  r.players[1].ready=false;assert.equal(battleLobbyModel(r).canStart,false);assert.match(battleLobbyModel(r).startReason,/준비/);
  r.players[1].ready=true;r.players[1].connected=false;assert.equal(battleLobbyModel(r).canStart,false);assert.match(battleLobbyModel(r).startReason,/연결/);
  r.players.pop();assert.equal(battleLobbyModel(r).canStart,false);assert.match(battleLobbyModel(r).startReason,/1명이 더/);
});
test('server start permissions are authoritative while disconnected or countdown states disable local actions',()=>{
  const r={...room(),canStart:false,startReason:'친구의 준비를 기다려 주세요.'};assert.equal(battleLobbyModel(r).canStart,false);assert.equal(battleLobbyModel(r).startReason,r.startReason);
  assert.equal(battleLobbyModel({...r,canStart:true},'offline').canStart,false);assert.equal(battleLobbyModel({...r,phase:'countdown',canStart:true}).canReady,false);assert.equal(battleLobbyModel({...r,phase:'countdown',canStart:true}).canStart,false);
});
test('quick queue also requires readiness and a manual host start',()=>{
  const r={...room(),lobbyMode:'queue',gameMode:'team',queueIn:14.1};r.players.forEach((p,index)=>{p.ready=false;p.team=index+1;});
  let m=battleLobbyModel(r);assert.equal(m.canStart,false);assert.equal(m.canReady,true);assert.match(m.startReason,/준비/);
  r.players.forEach(p=>p.ready=true);m=battleLobbyModel(r);assert.equal(m.canStart,true);assert.equal(m.gameMode,'team');assert.deepEqual(m.players.map(p=>p.team),[1,2]);assert.match(m.startReason,/방장이 시작/);
});
test('host handoff, local readiness and long participant names come from each snapshot',()=>{
  const r=room();r.host='b';r.players[0].name='이름이아주긴참가자'.repeat(8);r.players[0].ready=false;
  const m=battleLobbyModel(r);assert.equal(m.isHost,false);assert.equal(m.me.ready,false);assert.equal(m.me.name,r.players[0].name);assert.equal(m.code,'ABC234');assert.equal(m.ready,1);
});
test('connection state labels explain automatic recovery without technical jargon',()=>{
  assert.equal(battleConnectionCopy('online').label,'연결됨');assert.equal(battleConnectionCopy('connecting').kind,'connecting');assert.match(battleConnectionCopy('offline',30).detail,/30초/);assert.equal(battleConnectionCopy('finished').kind,'finished');
});
test('participant recovery countdown rounds up the server grace window and clears on reconnect',()=>{
  assert.equal(battleLobbyPlayerStatus({connected:false,reconnectMs:29100}),'다시 연결 중 · 30초');assert.equal(battleLobbyPlayerStatus({connected:false,reconnectMs:0}),'연결 확인 중');assert.equal(battleLobbyPlayerStatus({connected:true,ready:true,reconnectMs:1000}),'준비 완료');
});
test('AI 채우기 수는 0~7, 사람 수를 뺀 빈자리까지만 늘릴 수 있다',()=>{
  const r={id:'r',you:'a',host:'a',phase:'waiting',aiFill:3,players:[{id:'a',ready:true,connected:true},{id:'b',ready:true,connected:true},{id:'x',bot:true,ready:true,connected:true}]};
  let m=battleLobbyModel(r);assert.equal(m.aiFill,3);assert.equal(m.maxAiFill,6);assert.equal(m.isHost,true);
  m=battleLobbyModel({...r,aiFill:99,players:[r.players[0]]});assert.equal(m.aiFill,7);assert.equal(m.maxAiFill,7);
  assert.equal(battleLobbyModel({...r,aiFill:undefined}).aiFill,0);
});
