import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
// @covers frontend/src/game/minigames/battleWeaponCatalog.js
// @covers frontend/src/styles/battle-weapon-catalog.css

const out=resolve('../tmp/battle-catalog-implementation-20261109/browser');
await mkdir(out,{recursive:true});
const port=9349;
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
async function screenshot(name){const result=await send('Page.captureScreenshot',{format:'png'});await writeFile(`${out}/${name}.png`,Buffer.from(result.data,'base64'));}
function checked(name){checks.push(name);console.log(`PASS ${name}`);}
try{
  const version=await until(async()=>{try{return await(await fetch(`http://127.0.0.1:${port}/json/version`)).json();}catch{return false;}},'browser launch',20000);
  socket=new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  socket.addEventListener('close',()=>{for(const waiting of pending.values())waiting.reject(Error('Chrome connection closed'));pending.clear();});
  socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id){const waiting=pending.get(message.id);pending.delete(message.id);if(message.error)waiting?.reject(Error(JSON.stringify(message.error)));else waiting?.resolve(message.result);}else if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text);});
  const target=await send('Target.createTarget',{url:'about:blank'},true);
  session=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},true)).sessionId;
  await send('Target.activateTarget',{targetId:target.targetId},true);await send('Page.enable');await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1600,height:1100,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:(process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5199')+'/tests/fixtures/battle-ui-gallery.html'});
  await until(()=>evaluate(`!!document.querySelector('.battle-multiplayer-entry')`),'gallery entry');
  const selected=()=>evaluate(`[...document.querySelectorAll('.battle-practice-slot')].map(e=>e.dataset.weapon)`);
  const slot=index=>click(`.battle-practice-slot[data-practice-slot="${index}"]`);
  const choose=id=>click(`.battle-catalog-list [data-weapon="${id}"]`);
  const ready=()=>until(()=>evaluate(`document.querySelector('.battle-catalog-status')?.hidden`),'model ready');
  const canvasShot=async()=>{const clip=await evaluate(`(()=>{const r=document.querySelector('.battle-catalog-stage').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1};})()`);return (await send('Page.captureScreenshot',{format:'png',clip})).data;};
  await click('.gallery-toolbar [data-view=catalog]');await ready();
  assert.deepEqual(await selected(),['rifle','','','cover-kit']);
  assert.equal(await evaluate(`document.querySelectorAll('.battle-practice-loadout select,.battle-practice-assign').length`),0);
  assert.equal(await evaluate(`document.querySelectorAll('.battle-catalog-detail button').length`),0);
  await choose('bat');assert.deepEqual(await selected(),['rifle','','','cover-kit']);
  await slot(0);assert.deepEqual(await selected(),['','','','cover-kit']);
  await slot(0);assert.deepEqual(await selected(),['','','','cover-kit']);
  assert.match(await evaluate(`document.querySelector('.battle-catalog-slot-status').textContent`),/총/);
  await slot(2);await slot(2);assert.deepEqual(await selected(),['','','','cover-kit']);
  await slot(3);assert.deepEqual(await selected(),['','','','cover-kit']);
  await evaluate(`{const e=document.querySelector('[name=practiceMap]');e.value='aurora';e.dispatchEvent(new Event('change',{bubbles:true}));}`);
  await button('이 무기로 연습하기');assert.match(await evaluate(`document.querySelector('#last-action').textContent`),/연습 시작.*null,null,null.*aurora/);
  checked('slots clear before assigning, enforce roles, keep barrier fixed and allow all-empty practice with the selected map');
  await choose('flamethrower');await slot(1);await choose('bat');await slot(2);await choose('rifle');await slot(0);await ready();
  await until(()=>evaluate(`[...document.querySelectorAll('.battle-practice-slot img')].every(e=>e.complete&&e.naturalWidth>0)`),'slot thumbnails');
  const rect=await evaluate(`(()=>{const r=document.querySelector('.battle-catalog-stage canvas').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  const beforeDrag=await canvasShot();
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...rect});
  await send('Input.dispatchMouseEvent',{type:'mousePressed',...rect,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:rect.x+80,y:rect.y+30,button:'left',buttons:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:rect.x+80,y:rect.y+30,button:'left',clickCount:1});
  const afterDrag=await canvasShot();assert.notEqual(afterDrag,beforeDrag);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  assert.notEqual(await canvasShot(),afterDrag);
  checked('dragging and keyboard arrows visibly rotate the 3D model without extra controls');
  await evaluate(`window.catalogPad={connected:true,axes:[0,0,0,0],buttons:Array.from({length:16},()=>({pressed:false}))};Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[window.catalogPad]});window.dispatchEvent(new Event('gamepadconnected'));`);
  await delay(100);const beforeStick=await canvasShot();
  await evaluate(`window.catalogPad.axes[2]=.8`);await delay(220);await evaluate(`window.catalogPad.axes[2]=0`);
  assert.notEqual(await canvasShot(),beforeStick);
  await evaluate(`document.querySelector('[data-practice-slot="0"]').focus();window.catalogPad.buttons[0].pressed=true`);
  await until(()=>evaluate(`document.querySelector('[data-practice-slot="0"]').dataset.empty==='true'`),'gamepad confirm clears slot');
  await evaluate(`window.catalogPad.buttons[0].pressed=false`);await delay(100);
  await evaluate(`window.catalogPad.buttons[0].pressed=true`);await until(()=>evaluate(`document.querySelector('[data-practice-slot="0"]').dataset.weapon==='rifle'`),'gamepad confirm equips slot');
  await evaluate(`window.catalogPad.buttons[0].pressed=false;document.querySelector('[name=practiceMap]').focus();window.catalogPad.axes[0]=1`);
  await until(()=>evaluate(`document.querySelector('[name=practiceMap]').value==='classic'`),'gamepad map selection');
  await evaluate(`window.catalogPad.axes[0]=0`);await delay(100);
  await evaluate(`document.querySelector('[data-practice-slot="0"]').focus();window.catalogPad.buttons[13].pressed=true`);
  await until(()=>evaluate(`document.activeElement.dataset.practiceSlot==='1'`),'gamepad focus navigation');
  await evaluate(`window.catalogPad.buttons[13].pressed=false;window.catalogPad.connected=false`);
  checked('virtual gamepad rotates, moves focus, clears/equips slots and changes the map');
  await choose('bow');await choose('rifle');await ready();
  assert.match(await evaluate(`document.querySelector('.battle-catalog-detail h3').textContent`),/라이플/);
  for(const [width,height] of [[1600,1100],[1280,720],[390,844]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    const samples=[];
    for(const view of ['entry','practice','catalog','history']){
      await click(`.gallery-toolbar [data-view=${view}]`);
      const sample=await evaluate(`(()=>{const root=document.querySelector('#miniOverlay>section'),origin=root.getBoundingClientRect(),box=e=>{const r=e.getBoundingClientRect();return [r.x-origin.x,r.y-origin.y,r.width,r.height];};return {frame:box(root),title:box(root.querySelector('h2')).slice(0,2),nav:box(root.querySelector('nav[aria-label="게임 화면"]')),overflow:root.scrollWidth-root.clientWidth};})()`);
      samples.push(sample);assert.ok(sample.overflow<=1,JSON.stringify({width,sample}));
      if(view==='catalog'){
        await ready();
        const layout=await evaluate(`(()=>{const b=s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};};return {list:b('.battle-catalog-list'),detail:b('.battle-catalog-detail'),stage:b('.battle-catalog-stage'),footer:b('.battle-catalog-footer'),slots:b('.battle-practice-loadout'),launch:b('.battle-catalog-launch'),columns:getComputedStyle(document.querySelector('.battle-practice-loadout')).gridTemplateColumns.split(' ').length};})()`);
        assert.ok(layout.footer.y>=layout.detail.bottom-1);assert.ok(layout.footer.y>=layout.list.bottom-1);
        assert.ok(layout.footer.y>=layout.stage.bottom-1);
        if(width>800){assert.ok(layout.launch.x>=layout.slots.right);assert.equal(layout.columns,4);}else{assert.equal(layout.columns,2);assert.ok(layout.launch.y>=layout.slots.bottom);}
        await screenshot('catalog-'+width);
        if(width<=800){await evaluate(`document.querySelector('.battle-catalog-launch').scrollIntoView({block:'end'})`);await screenshot('catalog-'+width+'-footer');}
      }
    }
    for(const sample of samples.slice(1))for(const k of ['frame','title','nav'])assert.ok(sample[k].every((v,i)=>Math.abs(v-samples[0][k][i])<2),width+' '+k);
    checked(width+'x'+height+' keeps shared frame and puts equipment/start below both panels without horizontal overflow');
  }
  await click('.gallery-toolbar [data-view=catalog]');await ready();
  await evaluate(`document.documentElement.style.fontSize='200%'`);
  assert.ok(await evaluate(`document.querySelector('.battle-weapon-catalog').scrollWidth-document.querySelector('.battle-weapon-catalog').clientWidth<=1`));
  await screenshot('catalog-390-text-200-before-click');
  await click('.battle-catalog-launch button');assert.match(await evaluate(`document.querySelector('#last-action').textContent`),/연습 시작/);
  await screenshot('catalog-390-text-200');await evaluate(`document.documentElement.style.fontSize=''`);
  checked('200% text keeps the practice action reachable');
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
  let held=[],failLoads=false;
  const intercept=event=>{const message=JSON.parse(event.data);if(message.method!=='Fetch.requestPaused')return;const requestId=message.params.requestId;if(failLoads)send('Fetch.failRequest',{requestId,errorReason:'Failed'}).catch(e=>errors.push(e.message));else held.push(requestId);};
  socket.addEventListener('message',intercept);
  await send('Fetch.enable',{patterns:[{urlPattern:'*.glb*'}]});
  await choose('bow');await until(()=>held.length,'held model request');
  await choose('rifle');await until(()=>held.length>=2,'new model request');
  await send('Fetch.continueRequest',{requestId:held.pop()});await ready();
  const latestModel=await canvasShot();
  await send('Fetch.continueRequest',{requestId:held.pop()});await delay(300);
  assert.equal(await canvasShot(),latestModel);
  assert.match(await evaluate(`document.querySelector('.battle-catalog-detail h3').textContent`),/라이플/);
  assert.equal(await evaluate(`document.querySelector('.battle-catalog-status').hidden`),true);
  checked('a late model request cannot replace the latest weapon selection');
  failLoads=true;await choose('bow');
  await until(()=>evaluate(`document.querySelector('.battle-catalog-status').textContent.includes('불러오지 못')`),'model failure state');
  await button('이 무기로 연습하기');assert.match(await evaluate(`document.querySelector('#last-action').textContent`),/연습 시작/);
  await screenshot('catalog-model-failure');checked('failed 3D loading leaves slots and practice usable');
  await send('Fetch.disable');socket.removeEventListener('message',intercept);
  await click('.gallery-toolbar [data-view=entry]');
  await send('Page.navigate',{url:(process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5199')+'/battle-play.html'});
  await until(()=>evaluate(`!!document.querySelector('.battle-multiplayer-entry')&&!document.querySelector('.battle-entry-loading')`),'actual guest lobby');
  assert.equal(await evaluate(`document.querySelector('.battle-launcher')`),null);
  assert.equal(await evaluate(`document.querySelector('#miniOverlay').getBoundingClientRect().top`),0);
  await button('무기');await ready();await choose('flamethrower');await slot(1);await choose('bat');await slot(2);await choose('rifle');await ready();
  await until(()=>evaluate(`[...document.querySelectorAll('.battle-practice-slot img')].every(e=>e.complete&&e.naturalWidth>0)`),'actual loadout thumbnails');
  await screenshot('actual-desktop');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
  assert.ok(await evaluate(`document.querySelector('.battle-weapon-catalog').scrollWidth-document.querySelector('.battle-weapon-catalog').clientWidth<=1`));
  await evaluate(`document.querySelector('.battle-catalog-launch').scrollIntoView({block:'end'})`);await screenshot('actual-mobile-footer');
  checked('actual guest game shows the configured loadout and practice action on desktop and mobile');
  assert.deepEqual(errors,[]);
}finally{
  await writeFile(`${out}/checks.json`,JSON.stringify({checks,errors},null,2));
  if(socket?.readyState===WebSocket.OPEN){await Promise.race([send('Browser.close',{},true).catch(()=>{}),delay(3000)]);socket.close();}
  chrome.kill();
}
