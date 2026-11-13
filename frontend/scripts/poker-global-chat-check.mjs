import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const out=resolve(process.argv[2] || '../docs/evidence/poker-global-chat'); mkdirSync(out,{recursive:true});
const chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=9476',`--user-data-dir=${mkdtempSync(join(tmpdir(),'poker-global-chat-'))}`,'--no-first-run','about:blank'],{windowsHide:true,stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let socket, session, id=0; const pending=new Map(),errors=[];
try {
  let endpoint; for(let i=0;i<80;i++){try{endpoint=await(await fetch('http://127.0.0.1:9476/json/version')).json();break;}catch{await sleep(150);}} assert.ok(endpoint);
  socket=new WebSocket(endpoint.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  socket.onmessage=({data})=>{const m=JSON.parse(data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);};
  const send=(method,params={},target=session)=>new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>reject(Error(method+' timeout')),20000);pending.set(key,{resolve,reject,timer});socket.send(JSON.stringify({id:key,method,params,...(target?{sessionId:target}:{})}));});
  const run=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  const wait=async expression=>{for(let i=0;i<120;i++){if(await run(expression))return;await sleep(100);}throw Error('timeout: '+expression);};
  const key=async(name,shift=false)=>{await send('Input.dispatchKeyEvent',{type:'keyDown',key:name,code:name,windowsVirtualKeyCode:name==='Tab'?9:27,modifiers:shift?8:0});await send('Input.dispatchKeyEvent',{type:'keyUp',key:name,code:name,windowsVirtualKeyCode:name==='Tab'?9:27,modifiers:shift?8:0});};
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});session=(await send('Target.attachToTarget',{targetId,flatten:true})).sessionId;await send('Page.enable');await send('Runtime.enable');
  for(const [width,height] of [[1440,1040],[1024,768],[390,844]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:'http://127.0.0.1:5189/tests/fixtures/poker-friends.html?globalChat=1'});
    await wait('!!document.querySelector(".poker-my-dock")&&!!document.querySelector("#chatBox .chat-bar button")');
    const closedShot=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(out,`${width}x${height}-chat-closed.png`),Buffer.from(closedShot.data,'base64'));
    assert.equal(await run(`(()=>{const b=document.querySelector('#chatBox .chat-bar button'),r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})()`),true,'launcher above poker');
    await run(`document.querySelector('#chatBox .chat-bar button').click()`);await wait('!!document.querySelector("#chatBox.open input")');
    assert.equal(await run(`(()=>{const i=document.querySelector('#chatBox.open input'),r=i.getBoundingClientRect();return i===document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)})()`),true,'global input above poker');
    assert.ok(await run(`document.querySelector('#chatBox .chat-log').textContent.includes('전체 채팅입니다')`));
    assert.ok(await run(`document.querySelector('.poker-room-chat').textContent.includes('방 채팅')`));
    const shot=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(out,`${width}x${height}-global-chat.png`),Buffer.from(shot.data,'base64'));
    await run(`(()=>{const i=document.querySelector('#chatBox input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'섬 친구에게');i.dispatchEvent(new Event('input',{bubbles:true}));})()`);await run(`document.querySelector('#chatBox .chat-send-btn').click()`);await wait('window.pokerFixture.globalSent==="섬 친구에게"');await wait('!document.querySelector("#chatBox.open")');
    await wait(`document.activeElement.closest('#chatBox')!==null`);
    await run(`document.querySelector('.poker-friends-footer button').focus()`);await key('Tab');assert.ok(await run(`!!document.activeElement.closest('#chatBox')`),'Tab reaches global chat');
    await run(`Array.from(document.querySelectorAll('#chatBox button:not(:disabled),#chatBox input:not(:disabled),#chatBox [tabindex="0"]')).filter(e=>e.getClientRects().length).at(-1).focus()`);await key('Tab');assert.ok(await run(`!!document.activeElement.closest('.poker-friends')`),'Tab returns to poker');
  }
  assert.deepEqual(errors,[]);console.log('Global chat opens above poker, displays the island feed, sends and returns focus at three sizes.');
} finally {socket?.close();chrome.kill();}
