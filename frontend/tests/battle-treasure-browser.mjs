import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
// @covers frontend/src/game/fps/battle-field-view.js
// @covers frontend/src/game/fps/battle-pickup-prompt.js
// @covers frontend/src/styles/fps-battle-hud.css

const out=resolve('../tmp/battle-treasure-browser');
await mkdir(out,{recursive:true});
const port=9353;
const chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
  '--headless=new',`--remote-debugging-port=${port}`,`--user-data-dir=${out}/profile`,
  '--no-first-run','--no-default-browser-check','--no-proxy-server','--disable-background-networking',
  '--disable-component-update','--disable-sync','--use-angle=swiftshader','--enable-unsafe-swiftshader',
  '--disable-renderer-backgrounding','--disable-background-timer-throttling',
  '--window-size=1280,900','about:blank',
],{stdio:['ignore','ignore','pipe'],windowsHide:true});
let launchError;chrome.on('error',error=>{launchError=error;});
chrome.stderr.on('data',data=>{if(!String(data).includes('DevTools listening'))return;console.log(String(data).trim());});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(read,label,timeout=150000){const started=Date.now();while(Date.now()-started<timeout){if(launchError)throw launchError;const value=await read();if(value)return value;await delay(100);}throw Error(`Timed out: ${label}`);}
let socket,session,id=0;
const pending=new Map(),errors=[],checks=[];
function send(method,params={},browser=false){return new Promise((resolve,reject)=>{const request=++id;const timer=setTimeout(()=>{pending.delete(request);reject(Error(`CDP timeout: ${method}`));},30000);pending.set(request,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});socket.send(JSON.stringify({id:request,method,params,...(!browser&&session?{sessionId:session}:{})}));});}
async function evaluate(expression){const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text+': '+(result.exceptionDetails.exception?.description||''));return result.result.value;}
async function click(selector){const rect=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing '+${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...rect,button:'left',clickCount:1});}
async function button(text){const selector=await evaluate(`(()=>{const e=[...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(text)}&&!e.closest('[hidden]'));if(!e)throw Error('Missing button '+${JSON.stringify(text)});e.dataset.smokeTarget='yes';return '[data-smoke-target=yes]';})()`);await click(selector);await evaluate(`document.querySelector('[data-smoke-target=yes]')?.removeAttribute('data-smoke-target')`);}
async function key(code,down=true){await send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',code,key:code.startsWith('Digit')?code.slice(-1):code==='Escape'?'Escape':code.slice(-1).toLowerCase(),windowsVirtualKeyCode:code==='Escape'?27:code.startsWith('Digit')?48+Number(code.slice(-1)):code.charCodeAt(code.length-1)});}
async function tap(code){await key(code);await key(code,false);}
async function shot(){for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:640,y:450,button:'left',clickCount:1});}
async function screenshot(name){const result=await send('Page.captureScreenshot',{format:'png'});await writeFile(`${out}/${name}.png`,Buffer.from(result.data,'base64'));}
function checked(name){checks.push(name);console.log(`PASS ${name}`);}
try{
  const version=await until(async()=>{try{return await(await fetch(`http://127.0.0.1:${port}/json/version`)).json();}catch{return false;}},'browser launch',20000);
  socket=new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  console.log('Connected to local Chrome');
  socket.addEventListener('close',()=>{for(const waiting of pending.values())waiting.reject(Error('Chrome connection closed'));pending.clear();});
  socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id){const waiting=pending.get(message.id);pending.delete(message.id);if(message.error)waiting?.reject(Error(JSON.stringify(message.error)));else waiting?.resolve(message.result);}else if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text);});
  const target=await send('Target.createTarget',{url:'about:blank'},true);
  session=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},true)).sessionId;
  await send('Target.activateTarget',{targetId:target.targetId},true);
  console.log('Attached test page');
  await send('Page.enable');await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await send('Page.navigate',{url:'http://127.0.0.1:5199/tests/fixtures/battle-treasure.html'});
  await until(()=>evaluate('!!window.treasurePreview'),'treasure fixture');
  for(const [width,height] of [[1280,900],[390,844]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await evaluate('window.treasurePreview.show()');
    const view=await evaluate(`(()=>{const e=document.querySelector('.fps-battle-pickup-confirm'),[a,b]=e.querySelectorAll('button');return {background:getComputedStyle(e).backgroundColor,left:a.getBoundingClientRect().x,right:b.getBoundingClientRect().x,overflow:document.documentElement.scrollWidth-innerWidth,text:e.textContent};})()`);
    assert.equal(view.background,'rgba(0, 0, 0, 0)');assert.ok(view.left<view.right);assert.ok(view.overflow<=1);assert.ok(!view.text.includes('라이플'));
    await screenshot('treasure-'+width);
    await click('.fps-battle-pickup-confirm button:first-child');assert.equal(await evaluate('window.treasurePreview.choices.at(-1)'),true);
    await evaluate('window.treasurePreview.show()');await click('.fps-battle-pickup-confirm button:last-child');assert.equal(await evaluate('window.treasurePreview.choices.at(-1)'),false);
  }
  await evaluate('window.treasurePreview.show("gamepad")');assert.deepEqual(await evaluate('[...document.querySelectorAll(".fps-battle-pickup-confirm button")].map(e=>e.textContent)'),['A · 변경','B · 취소']);
  await evaluate('window.treasurePreview.show("touch")');assert.deepEqual(await evaluate('[...document.querySelectorAll(".fps-battle-pickup-confirm button")].map(e=>e.textContent)'),['변경','취소']);
  await evaluate('window.treasurePreview.prompt.dispose()');assert.equal(await evaluate('document.querySelector(".fps-battle-pickup-confirm")'),null);
  checked('real treasure model and transparent swap choices render on desktop/mobile; confirm/cancel/device labels and disposal work');
  assert.deepEqual(errors,[]);
}finally{
  await writeFile(`${out}/checks.json`,JSON.stringify({checks,errors},null,2));
  if(socket?.readyState===WebSocket.OPEN){await Promise.race([send('Browser.close',{},true).catch(()=>{}),delay(3000)]);socket.close();}
  chrome.kill();
}
