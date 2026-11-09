import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
// @covers frontend/src/fps-practice-session.js
// @covers frontend/src/game/minigames/battleWeaponCatalog.js
// @covers frontend/src/game/minigames/battleSettings.js

const out=resolve('../tmp/battle-practice-motion-design-20261108-7c42/browser');
await mkdir(out,{recursive:true});
const port=9348;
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
  const cleanSettings=await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.removeItem('seoul-island-battle-controls-v1')"});
  await send('Page.navigate',{url:process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5198/battle-play.html'});
  await until(()=>evaluate(`!!document.querySelector('.battle-multiplayer-entry')&&!document.querySelector('.battle-entry-loading')`),'battle entry');
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:cleanSettings.identifier});
  assert.equal(await evaluate(`document.querySelector('.battle-launcher')`),null);
  checked('guest lobby loads with OS reduced motion');
  await button('무기');
  await until(()=>evaluate(`document.querySelectorAll('.battle-practice-slot').length===4`),'practice loadout');
  await click('.battle-practice-slot[data-practice-slot="0"]');
  await click('.battle-catalog-list [data-weapon="flamethrower"]');await click('.battle-practice-slot[data-practice-slot="1"]');
  await click('.battle-catalog-list [data-weapon="bat"]');await click('.battle-practice-slot[data-practice-slot="2"]');
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.battle-practice-slot')].slice(0,3).map(e=>e.dataset.weapon)`),['','flamethrower','bat']);
  await screenshot('loadout');checked('loadout accepts an empty first gun and independent gun/melee choices');
  await evaluate(`window.welcomeFlashed=false;window.watchWelcome=true;function watch(){if(!window.watchWelcome)return;const menu=document.querySelector('.fps-practice-host .fps-menu');if(menu&&menu.getClientRects().length&&!menu.closest('[hidden]'))window.welcomeFlashed=true;requestAnimationFrame(watch);}requestAnimationFrame(watch);`);
  await button('이 무기로 연습하기');
  await until(()=>evaluate(`!!window.fpsPrototype`),'practice prepared');
  if(await evaluate(`window.fpsPrototype.mode!=='playing'`))await button('계속하기');
  await until(()=>evaluate(`window.fpsPrototype.mode==='playing'&&window.fpsPrototype.locked`),'pointer lock');
  assert.equal(await evaluate(`window.welcomeFlashed`),false);await evaluate(`window.watchWelcome=false`);
  assert.equal(await evaluate(`document.querySelector('#fps-ui').dataset.motion`),'on');
  checked('practice starts without the welcome screen and motion defaults on despite OS preference');
  await evaluate(`{const spawn=window.fpsPrototype.map().spawn;window.fpsPrototype.teleport({...spawn,pitch:0});}`);
  await delay(300);const start=await evaluate(`window.fpsPrototype.snapshot().player`);await key('KeyW');
  await until(async()=>{const p=await evaluate(`window.fpsPrototype.snapshot().player`);return Math.hypot(p.x-start.x,p.z-start.z)>.1;},'movement before selecting barrier',10000);
  await tap('Digit4');
  await until(()=>evaluate(`document.querySelector('[data-ammo]').textContent===String(window.fpsPrototype.snapshot().wallKits)`),'large barrier count');
  assert.equal(await evaluate(`document.querySelectorAll('.fps-battle-slot-count').length`),0);
  assert.equal(await evaluate(`document.querySelector('.fps-battle-selected span').textContent`),'베리어');
  checked('barrier count uses the large ammo number with no duplicate counts on equipment cards');
  const before=await evaluate(`window.fpsPrototype.snapshot().player`);
  await until(async()=>{const p=await evaluate(`window.fpsPrototype.snapshot().player`);return Math.hypot(p.x-before.x,p.z-before.z)>.1;},'movement after selecting barrier',10000);
  const after=await evaluate(`window.fpsPrototype.snapshot().player`);await key('KeyW',false);
  await screenshot('barrier-count');
  assert.ok(Math.hypot(after.x-before.x,after.z-before.z)>.1,'W must continue moving after pressing 4');
  checked('holding W and selecting the barrier preserves movement');
  await tap('Digit1');await until(()=>evaluate(`document.querySelector('[data-weapon-name]').textContent==='빈손'`),'empty hands rendered',10000);
  const shots=await evaluate(`window.fpsPrototype.snapshot().stats.shots`),tick=await evaluate(`window.fpsPrototype.snapshot().tick`);await shot();
  await until(()=>evaluate(`window.fpsPrototype.snapshot().tick>${tick}+10`),'empty slot simulation advances',10000);
  assert.equal(await evaluate(`window.fpsPrototype.snapshot().stats.shots`),shots);
  checked('an empty slot equips empty hands and cannot fire');
  for(const expected of [2,3,4,1]){
    await delay(150);await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:640,y:450,deltaX:0,deltaY:100});
    await until(()=>evaluate(`[...document.querySelectorAll('.fps-battle-slot')].findIndex(e=>e.dataset.active==='true')+1===${expected}`),'scroll slot '+expected,10000);
    const active=await evaluate(`[...document.querySelectorAll('.fps-battle-slot')].findIndex(e=>e.dataset.active==='true')+1`);
    assert.equal(active,expected);
  }
  checked('wheel cycles only slots 1-4, including empty hands and the barrier');
  await tap('Escape');await button('플레이 설정');await button('편의·접근성');
  const motion=await evaluate(`(()=>{const label=[...document.querySelectorAll('.battle-setting-check')].find(e=>e.textContent==='모션 재생');label.querySelector('input').dataset.smokeMotion='yes';return label.querySelector('input').checked;})()`);assert.equal(motion,true);
  await click('[data-smoke-motion=yes]');
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('seoul-island-battle-controls-v1')).motionEnabled`),false);
  await until(()=>evaluate(`document.querySelector('#fps-ui').dataset.motion==='off'`),'live motion off');
  checked('motion toggle saves and applies during the active practice');
  await screenshot('motion-off-settings');
  await evaluate(`document.querySelector('.battle-settings').close()`);
  await button('멀티플레이 메인으로');await until(()=>evaluate(`!!document.querySelector('.battle-multiplayer-entry')`),'return to lobby');
  await button('무기');assert.deepEqual(await evaluate(`[...document.querySelectorAll('.battle-practice-slot')].slice(0,3).map(e=>e.dataset.weapon)`),['','flamethrower','bat']);
  checked('practice loadout survives returning through the lobby');
  await button('플레이');await click('[data-request=open-create]');
  assert.equal(await evaluate(`[...document.querySelectorAll('dialog select')].find(e=>[...e.options].some(o=>o.value==='solo')).value`),'solo');
  await evaluate(`{const select=[...document.querySelectorAll('dialog select')].find(e=>[...e.options].some(o=>o.value==='solo'));select.value='team';select.dispatchEvent(new Event('change',{bubbles:true}));}`);
  assert.equal(await evaluate(`[...document.querySelectorAll('dialog select')].find(e=>[...e.options].some(o=>o.value==='solo')).value`),'team');
  checked('room creation defaults to solo and still allows team mode');
  await button('취소');await button('설정');await button('편의·접근성');
  assert.equal(await evaluate(`[...document.querySelectorAll('.battle-setting-check')].find(e=>e.textContent==='모션 재생').querySelector('input').checked`),false);
  checked('motion preference survives reopening settings');
  await evaluate(`{const input=[...document.querySelectorAll('.battle-setting-check')].find(e=>e.textContent==='모션 재생').querySelector('input');input.dataset.smokeMotion='yes';}`);
  await click('[data-smoke-motion=yes]');
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('seoul-island-battle-controls-v1')).motionEnabled`),true);
  await evaluate(`document.querySelector('.battle-settings').close()`);
  await button('무기');
  await click('.battle-catalog-list [data-weapon="bow"]');await click('.battle-practice-slot[data-practice-slot="0"]');
  await button('이 무기로 연습하기');
  await until(()=>evaluate(`!!window.fpsPrototype`),'bow practice prepared');
  if(await evaluate(`window.fpsPrototype.mode!=='playing'`))await button('계속하기');
  await until(()=>evaluate(`window.fpsPrototype.mode==='playing'&&window.fpsPrototype.locked`),'bow pointer lock');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:450,button:'left',clickCount:1});
  await until(()=>evaluate(`window.fpsPrototype.snapshot().rifle.phase==='charging'&&!document.querySelector('[data-charge-hud]').hidden`),'bow charge gauge',10000);
  const gauge=await evaluate(`(()=>{const e=document.querySelector('[data-charge-hud]'),r=e.getBoundingClientRect();return {center:r.x+r.width/2,background:getComputedStyle(e).backgroundColor,parent:e.parentElement.className,value:e.querySelector('progress').value};})()`);
  assert.ok(Math.abs(gauge.center-640)<2);assert.equal(gauge.background,'rgba(0, 0, 0, 0)');assert.equal(gauge.parent,'fps-hud');
  await screenshot('bow-charge');
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:450,button:'left',clickCount:1});
  await until(()=>evaluate(`document.querySelector('[data-charge-hud]').hidden`),'bow charge gauge hides after firing',10000);
  checked('motion turns back on and the bow gauge is centered, transparent and cleared after release');
  await send('Page.navigate',{url:new URL('/tests/fixtures/battle-hud-preview.html',process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5199').href});
  await until(()=>evaluate(`!!document.querySelector('[data-battle-heals]')`),'heal card fixture');
  for(const [width,height] of [[1280,900],[390,844]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    for(const count of [0,3]){
      await evaluate(`import('/src/game/fps/battle-hud.js').then(({updateBattleHud})=>updateBattleHud(document.querySelector('.fps-battle-ui'),{hp:76,heals:${count},weaponIds:['rifle'],active:'rifle'}))`);
      const view=await evaluate(`(()=>{const card=document.querySelector('.fps-battle-heals'),health=document.querySelector('.fps-battle-health'),a=health.getBoundingClientRect(),b=card.getBoundingClientRect();return {count:card.querySelector('strong').textContent,label:card.getAttribute('aria-label'),after:getComputedStyle(card,':after').zIndex,number:getComputedStyle(card.querySelector('strong')).zIndex,icon:getComputedStyle(card.querySelector('span')).backgroundImage,left:a.right,right:b.x,bottom:b.bottom,screen:innerHeight,overflow:document.documentElement.scrollWidth-innerWidth};})()`);
      assert.equal(view.count,String(count));assert.equal(view.label,`구급상자 ${count}개`);assert.ok(Number(view.number)>Number(view.after));assert.match(view.icon,/ranger-hud-v1/);assert.ok(view.right>view.left);assert.ok(view.bottom<=view.screen);assert.ok(view.overflow<=1);
      assert.equal(await evaluate(`document.querySelector('[data-battle-supplies]').hidden`),true);
      await screenshot(`heal-card-${width}-${count}`);
    }
  }
  checked('heal icon card layers dim below the count, preserves the health bar and handles zero/nonzero counts on desktop/mobile');
  assert.deepEqual(errors,[]);
}finally{
  await writeFile(`${out}/checks.json`,JSON.stringify({checks,errors},null,2));
  if(socket?.readyState===WebSocket.OPEN){await Promise.race([send('Browser.close',{},true).catch(()=>{}),delay(3000)]);socket.close();}
  chrome.kill();
}
