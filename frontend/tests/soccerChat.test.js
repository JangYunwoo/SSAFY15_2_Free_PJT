// @covers ../src/game/minigames/soccerMultiplayer.js
// @covers ../src/styles/soccerMultiplayer.css
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SoccerChat } from '../src/game/minigames/soccerChat.js';
import { soccerPlayerReadiness, soccerReadiness } from '../src/game/minigames/soccerLobby.js';

// Minimal DOM exercising the actual input, message, focus and room lifecycle handlers.
function dom(t) {
  const previous=globalThis.document;
  class Element {
    children=[]; dataset={}; attributes={}; value=''; disabled=false; hidden=false; parentElement=null; isConnected=true;
    classList={add(){}};
    setAttribute(k,v){this.attributes[k]=String(v);}
    addEventListener(){}
    append(...nodes){for(const n of nodes){n.parentElement?.removeChild(n);n.parentElement=this;this.children.push(n);}}
    removeChild(n){this.children=this.children.filter(c=>c!==n);n.parentElement=null;}
    replaceChildren(...nodes){for(const n of [...this.children])this.removeChild(n);this.append(...nodes);}
    remove(){this.parentElement?.removeChild(this);this.isConnected=false;}
    focus(){doc.activeElement=this;this.onfocus?.();}
    blur(){if(doc.activeElement===this)doc.activeElement=null;}
  }
  const doc={createElement:()=>new Element(),activeElement:null};
  globalThis.document=doc;
  t.after(()=>{globalThis.document=previous;});
  return new Element();
}
const room={id:'room',you:'a',players:[{id:'a',connected:true,ready:true},{id:'b',connected:true,ready:false}]};
const mode=()=>({enabled:true,scope:'all',label:'방 채팅',hint:'Enter로 입력'});

test('readiness counts only connected, ready humans and requires two participants',()=>{
  assert.deepEqual(soccerReadiness(room),{ready:1,total:2,canStart:false,hint:'팀을 고르고 준비하기를 눌러 주세요.'});
  assert.equal(soccerReadiness({players:[room.players[0]]}).canStart,false);
  assert.equal(soccerReadiness({players:[]}).canStart,false);
  assert.deepEqual(soccerPlayerReadiness(room.players[1]),{state:'waiting',label:'준비 전...',icon:''});
  assert.equal(soccerReadiness({players:room.players.map(p=>({...p,ready:true}))}).canStart,true);
  assert.equal(soccerReadiness({players:room.players.map(p=>({...p,ready:true,connected:false}))}).ready,0);
  assert.deepEqual(['ready','waiting','offline'],[soccerPlayerReadiness(room.players[0]).state,soccerPlayerReadiness(room.players[1]).state,soccerPlayerReadiness({connected:false,ready:true}).state]);
});
test('chat starts closed, opens on Enter/focus, sends once, closes and restores game focus',t=>{
  const host=dom(t),sent=[];let restored=0,stopped=0;
  const chat=new SoccerChat(text=>sent.push(text),{mode,onFocus:()=>stopped++,onDone:()=>restored++});t.after(()=>chat.reset());
  chat.mount(host,room,room.players[0]);
  assert.equal(chat.open,false);assert.equal(chat.form.hidden,true);assert.equal(chat.launcher.attributes['aria-expanded'],'false');
  assert.equal(chat.focus(),true);assert.equal(document.activeElement,chat.input);assert.ok(stopped>0);
  chat.input.value='  패스 주세요  ';chat.form.onsubmit({preventDefault(){}});
  assert.deepEqual(sent,['패스 주세요']);assert.equal(chat.open,false);assert.equal(chat.input.value,'');assert.equal(restored,1);
  chat.focus();chat.input.onkeydown({key:'Escape',preventDefault(){}});assert.equal(chat.open,false);assert.equal(restored,2);
  chat.focus();chat.input.value='';chat.form.onsubmit({preventDefault(){}});assert.equal(chat.open,false);assert.equal(sent.length,1);
});
test('passive feed shows at most three live lines, expires, deduplicates, keeps history in the opened chat',t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const host=dom(t),chat=new SoccerChat(()=>{},{mode});t.after(()=>chat.reset());chat.mount(host,room,room.players[0]);
  chat.accept({t:'chat-history',messages:[{id:'a',seq:0,text:'이전 메시지'}]});assert.equal(chat.list.children.length,0);
  for(let i=1;i<=4;i++)chat.accept({t:'chat',id:'a',seq:i,name:'친구',text:'메시지'+i});
  assert.equal(chat.list.children.length,3);assert.equal(chat.open,false);assert.equal(chat.messages.size,5);
  t.mock.timers.tick(6501);assert.equal(chat.list.children.length,0);
  chat.accept({t:'chat',id:'a',seq:4,text:'중복'});assert.equal(chat.list.children.length,0);
  chat.focus();assert.equal(chat.list.children.length,5);chat.close();assert.equal(chat.list.children.length,0);
});
test('IME composition does not submit, disconnection closes chat, another room and reset clear old messages',t=>{
  const host=dom(t),sent=[];let online=true;
  const chat=new SoccerChat(text=>sent.push(text),{mode:()=>({...mode(),enabled:online})});t.after(()=>chat.reset());chat.mount(host,room,room.players[0]);
  chat.focus();chat.input.value='한글';chat.input.oncompositionstart();chat.form.onsubmit({preventDefault(){}});assert.equal(sent.length,0);assert.equal(chat.open,true);chat.input.oncompositionend();
  chat.accept({t:'chat',id:'a',seq:1,text:'안녕'});
  online=false;chat.setContext(room,room.players[0]);assert.equal(chat.open,false);assert.equal(chat.focus(),false);assert.equal(chat.launcher.disabled,true);
  online=true;chat.setContext({...room,id:'next'},room.players[0]);assert.equal(chat.list.children.length,0);assert.equal(chat.messages.size,0);assert.equal(chat.input.value,'');
  chat.reset();assert.equal(chat.expiry,null);assert.equal(chat.recent.size,0);
});

test('room lobby exposes readiness and keeps participant controls in a compact responsive layout',()=>{
  const game=readFileSync(new URL('../src/game/minigames/soccerMultiplayer.js',import.meta.url),'utf8');
  const css=readFileSync(new URL('../src/styles/soccerMultiplayer.css',import.meta.url),'utf8');
  assert.match(game,/soccerReadiness\(room\)/);
  assert.match(game,/soccerPlayerReadiness\(p\)/);
  assert.match(game,/ready\.setAttribute\('aria-pressed'/);
  assert.match(game,/start\.disabled = this\.status !== 'online' \|\| !readiness\.canStart/);
  assert.match(css,/\.soccer-lobby\[data-room='true'\][\s\S]*?overflow-y:visible/);
  assert.match(css,/@media\(max-height:480px\) and \(min-width:700px\)/);
});
