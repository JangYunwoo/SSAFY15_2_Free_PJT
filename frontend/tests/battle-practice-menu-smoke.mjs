import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
// @covers frontend/src/game/minigames/battleWorkshopView.js
// @covers frontend/src/game/minigames/battleRoyale.js
// @covers frontend/src/game/minigames/battleResultView.js
// @covers frontend/src/styles/battle-round-screens.css

const out=resolve('../tmp/battle-practice-menu-20261109/browser');
await mkdir(out,{recursive:true});
const port=9363;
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
async function until(read,label,timeout=150000){const started=Date.now();while(Date.now()-started<timeout){if(launchError)throw launchError;if(errors.length)throw Error(errors.join("\n"));const value=await read();if(value)return value;await delay(100);}throw Error(`Timed out: ${label}`);}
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
  const utilities=()=>evaluate(`[...document.querySelectorAll('#miniOverlay>section>header nav[aria-label="게임 설정과 나가기"] button')].map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {text:e.textContent,width:r.width,height:r.height,font:s.font,padding:s.padding};})`);
  await evaluate('document.fonts.ready');
  for(const width of [1600,900,390]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:false});
    await click('.gallery-toolbar [data-view=entry]');const baseline=await utilities();assert.equal(baseline.length,2);
    for(const view of ['practice','catalog','history']){
      await click(`.gallery-toolbar [data-view=${view}]`);
      assert.deepEqual(await utilities(),baseline,`${view} utility buttons match Play at ${width}px`);
      if(view==='practice'){
        assert.deepEqual(await evaluate(`[...document.querySelectorAll('.battle-practice-card h3')].map(e=>e.textContent)`),['에임 테스트','BOT 연습 경기']);
        assert.equal(await evaluate(`document.querySelectorAll('.battle-workbench-more,[name=practiceWeapon]').length`),0);
        assert.equal(await evaluate(`document.querySelector('[name=practiceMap]').closest('section').querySelector('h3').textContent`),'BOT 연습 경기');
        await click('[data-workshop-focus=aim]');assert.match(await evaluate(`document.querySelector('#last-action').textContent`),/showAimCoachIntro/);
        await screenshot(`practice-${width}`);
      }
    }
  }
  checked('practice has the restored aim entry, BOT arena picker and no extra footer; all four tabs retain equal utility sizes on desktop/tablet/mobile');
  await send('Emulation.setDeviceMetricsOverride',{width:1000,height:800,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:(process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5199')+'/tests/fixtures/battle-royale.html'});
  await until(()=>evaluate('window.fixtureReady'),'real battle fixture');
  // Software WebGL can exceed the coach's 250ms stall guard; test its real update loop separately from rendering.
  await evaluate(`window.drawAim=battleFixture.game.renderScene.bind(battleFixture.game);battleFixture.game.renderScene=()=>{};window.beforeAim=JSON.stringify(battleFixture.game.controls);`);
  await click('[data-workshop-focus=aim]');assert.match(await evaluate(`document.querySelector('dialog[open]').textContent`),/표적 18개/);
  await click('dialog[open] button');
  await until(()=>evaluate(`!!window.battleFixture.game.training?.isAimCoach`),'aim training start');
  await until(()=>evaluate(`battleFixture.game.training.coach.clock>.05`),'coach clock advances');
  assert.equal(await evaluate(`battleFixture.game.training.coach.schedule.length`),18);
  await evaluate('window.drawAim(window.renderer)');
  await screenshot('aim-test');
  await evaluate('battleFixture.game.pauseFirstPerson()');
  const pausedClock=await evaluate('battleFixture.game.training.coach.clock');await delay(350);
  assert.equal(await evaluate('battleFixture.game.training.coach.clock'),pausedClock);
  await button('에임 테스트 처음부터');
  await until(()=>evaluate('battleFixture.game.lookControl.locked&&!battleFixture.game.localMenu'),'restart captures input');
  assert.equal(await evaluate('battleFixture.game.training.coach.index'),0);
  const result=await evaluate(`(()=>{
    const g=battleFixture.game,c=g.training.coach,original=performance.now.bind(performance);let now=1000;
    Object.defineProperty(performance,'now',{configurable:true,value:()=>now});c.lastNow=null;
    try{
      while(!c.complete){
        const index=c.index,target=c.target,start=c.clock;g.yaw=target.yaw;g.pitch=target.pitch;
        const latency=target.profile===1?.55:1.3;
        for(let step=0;step<160&&c.index===index;step++){
          now+=50;if(c.clock-start>=latency+.35)g.pointerDown({button:0});
          g.update(.05,now/1000);
        }
        if(c.index===index)throw Error('Target did not advance');g.pointerUp({button:0});
      }
      return {summary:c.summary(),unchanged:JSON.stringify(g.controls)===window.beforeAim};
    }finally{Object.defineProperty(performance,'now',{configurable:true,value:original});}
  })()`);
  assert.equal(result.unchanged,true);assert.equal(result.summary.changed,true);assert.equal(result.summary.recommendedId,1);
  assert.equal(await evaluate(`!!document.querySelector('dialog[open]')`),true);
  await screenshot('aim-result');await button('추천 감도 적용');
  await until(()=>evaluate(`!!document.querySelector('.battle-practice-grid')&&!battleFixture.game.workshopLoading`),'return from results');
  assert.equal(await evaluate('battleFixture.game.controls.sensitivity'),.56);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('seoul-island-battle-aim-profile-v1')).before.sensitivity`),.7);
  checked('pause freezes target timing; restart, real shot completion, explicit recommendation apply and rollback history all work');
  const maps=await evaluate(`(async()=>{
    const g=battleFixture.game,sent=[];g.makeClient=()=>({leave:async()=>{},mine:async()=>null,practice:async p=>sent.push(p),input:()=>{}});
    for(const map of ['garden','aurora','classic']){
      const picker=document.querySelector('[name=practiceMap]');picker.value=map;picker.onchange();
      await g.enterQueue(true);g.busy=false;g.paintWorkshop();
    }
    return sent.map(p=>({map:p.mapId,engine:p.combatEngine,difficulty:p.difficulty}));
  })()`);
  assert.deepEqual(maps,['garden','aurora','classic'].map(map=>({map,engine:'fps',difficulty:'normal'})));
  const resumed=await evaluate(`(async()=>{
    const g=battleFixture.game,actions=[];g.fpsMap='garden';
    for(const mapId of ['aurora','garden']){
      g.makeClient=()=>({leave:async()=>{},mine:async()=>({phase:'playing',practice:true,combatEngine:'fps',mapId}),practice:async p=>actions.push('create:'+p.mapId),connect:r=>actions.push('resume:'+r.mapId),input:()=>{}});
      await g.enterQueue(true);g.busy=false;
    }
    return actions;
  })()`);
  assert.deepEqual(resumed,['create:garden','resume:garden']);
  checked('BOT practice passes each selected arena through the real queue method');
  await evaluate(`(()=>{
    const g=battleFixture.game,request=g.requestLook;g.requestLook=()=>{};g.startAimCoach();g.requestLook=request;
    const c=g.training.coach;while(!c.complete)c.finish(true,10);g.finishAimCoach();
  })()`);
  assert.equal(await evaluate(`[...document.querySelectorAll('dialog[open] button')].some(e=>e.textContent.includes('추천 감도 적용'))`),false);
  await button('현재 감도 유지');
  await until(()=>evaluate(`!!document.querySelector('.battle-practice-grid')&&!battleFixture.game.workshopLoading`),'keep current sensitivity');
  assert.equal(await evaluate('battleFixture.game.controls.sensitivity'),.56);
  await evaluate(`(()=>{
    const g=battleFixture.game,request=g.requestLook;g.requestLook=()=>{};g.startAimCoach();g.requestLook=request;
    const c=g.training.coach;while(!c.complete){c.clock+=c.target.profile===1?.9:1.85;c.finish(false,0);}
    window.savedProfile=localStorage.getItem('seoul-island-battle-aim-profile-v1');window.restorePersist=g.persistControls;g.persistControls=()=>false;g.finishAimCoach();
  })()`);
  await button('추천 감도 적용');
  await until(()=>evaluate(`!!document.querySelector('.battle-practice-grid')&&!battleFixture.game.workshopLoading`),'storage-denied apply returns safely');
  assert.equal(await evaluate('battleFixture.game.controls.sensitivity'),.448);
  assert.equal(await evaluate(`localStorage.getItem('seoul-island-battle-aim-profile-v1')===window.savedProfile`),true);
  await evaluate('battleFixture.game.persistControls=window.restorePersist');
  checked('insufficient results preserve sensitivity and denied persistence keeps changes in-session without corrupting rollback history');
  assert.deepEqual(errors,[]);
  await writeFile(`${out}/result.json`,JSON.stringify({checks,errors},null,2));
} finally { if(socket?.readyState===WebSocket.OPEN){try{await send('Browser.close',{},true);}catch{}}socket?.close();chrome.kill(); }
