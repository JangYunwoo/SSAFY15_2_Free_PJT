import test from 'node:test';
import assert from 'node:assert/strict';
import {BattleChat,battleChatMode} from '../src/game/minigames/battleChat.js';
import {BattleClient} from '../src/game/minigames/battleClient.js';

test('room chat is available only while waiting in either mode',()=>{
  const me={id:'a',team:1};
  assert.deepEqual(battleChatMode({phase:'waiting',gameMode:'team'},me),{enabled:true,scope:'all',label:'전체 채팅',hint:'같은 방 참가자 모두에게 보여요.'});
  assert.equal(battleChatMode({phase:'playing',gameMode:'team'},me).scope,'off');
  assert.equal(battleChatMode({phase:'countdown',gameMode:'team'},me).enabled,false);
  assert.equal(battleChatMode({phase:'playing',gameMode:'solo'},me).enabled,false);
  assert.equal(battleChatMode({phase:'finished',gameMode:'solo'},me).scope,'off');
  assert.equal(battleChatMode({phase:'playing',gameMode:'team',practice:true},me).enabled,false);
});

test('battle client forwards chat events separately and sends trimmed UI payloads unchanged',t=>{
  const events=[],sockets=[];
  class Socket{readyState=1;sent=[];constructor(){sockets.push(this);}send(value){this.sent.push(JSON.parse(value));}close(){this.readyState=3;}}
  const room={id:'room',you:'a',rosterVersion:1,players:[{id:'a',ack:0,art:{}}]};
  const client=new BattleClient({Socket,url:()=> 'ws://battle',epoch:()=>1,onMessage:event=>events.push(event)});client.connect(room);
  t.after(()=>client.close());
  sockets[0].onmessage({data:JSON.stringify({t:'welcome',room,chatMessages:[{id:1,text:'안녕'}]})});
  sockets[0].onmessage({data:JSON.stringify({t:'chat',message:{id:2,text:'같이 가요'}})});client.chat('준비됐어요');
  assert.deepEqual(events.map(event=>event.t),['chat-history','chat']);assert.deepEqual(sockets[0].sent.at(-1),{t:'chat',text:'준비됐어요'});
});

test('combat and result chat cannot be focused or submitted',()=>{
  const chat=Object.assign(Object.create(BattleChat.prototype),{mode:battleChatMode,root:{dataset:{}},title:{},hint:{},input:{},button:{},messages:new Map(),renderMessages(){}});
  const room={id:'same-room',gameMode:'solo',phase:'waiting'},me={id:'a',team:1};
  for(const [context,visible] of [[room,true],[{...room,phase:'playing'},false],[{...room,phase:'playing',gameMode:'team'},false],[{...room,phase:'playing',gameMode:'team',practice:true},false],[{...room,phase:'finished'},false]]){
    chat.setContext(context,me);
    assert.equal(chat.root.hidden,!visible);
    assert.equal(chat.input.disabled,!visible);
    assert.equal(chat.button.disabled,!visible);
    let focused=false;chat.input.focus=()=>{focused=true;};chat.root.isConnected=true;
    assert.equal(chat.focus(),visible);assert.equal(focused,visible);
  }
});
