import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5174',out='.audit/room-browser';
await mkdir(out,{recursive:true});
const launch=()=>chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-proxy-server','--disable-renderer-backgrounding']});
const browser=await launch(),errors=[],peers=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base+'/tests/fixtures/battle-multiplayer-ui.html');await page.waitForFunction(()=>window.fixtureReady);
 await page.getByRole('button',{name:'매칭 찾기',exact:true}).click();const dialog=page.getByRole('dialog'),rows=dialog.locator('[data-room-row]'),join=dialog.getByRole('button',{name:'방 참가',exact:true});
 await dialog.getByRole('button',{name:'초대 코드로 참가',exact:true}).click();await page.getByLabel('초대 코드',{exact:true}).fill('ABC');await page.getByRole('dialog',{name:'코드로 참가',exact:true}).getByRole('button',{name:'참가',exact:true}).click();assert.match(await page.getByRole('dialog',{name:'코드로 참가',exact:true}).getByRole('alert').innerText(),/6자리/);await page.keyboard.press('Escape');
 assert.equal(await rows.count(),2);await rows.nth(1).click();assert.ok(await join.isDisabled());
 await dialog.getByLabel('빈자리만').check();assert.equal(await rows.count(),1);assert.ok(await join.isEnabled());
 await dialog.getByLabel('빈자리만').uncheck();await rows.first().focus();await page.keyboard.press('ArrowDown');assert.equal(await rows.nth(1).getAttribute('aria-selected'),'true');
 await page.evaluate(()=>multiplayerUI.view.navigate({key:'ArrowUp',target:multiplayerUI.view.roomBrowser.dialog.element,preventDefault(){}},multiplayerUI.view.roomBrowser.dialog.element));assert.equal(await rows.first().getAttribute('aria-selected'),'true');await page.keyboard.press('ArrowDown');
 await page.evaluate(()=>multiplayerUI.entry({rooms:[
  {id:'one',name:'골목 정원 팀',count:3,capacity:8,combatEngine:'fps',mapId:'garden',gameMode:'team'},
  {id:'two',name:'오로라 개인',count:4,capacity:8,combatEngine:'fps',mapId:'aurora'},
  {id:'secret',name:'비공개',visibility:'private'}]}));
 assert.equal(await rows.count(),2);assert.equal(await rows.nth(1).getAttribute('aria-selected'),'true');assert.ok(await rows.nth(1).evaluate(e=>e===document.activeElement));
 await dialog.getByLabel('맵',{exact:true}).selectOption('garden');assert.equal(await rows.count(),1);
 await dialog.getByLabel('경기 방식',{exact:true}).selectOption('solo');assert.equal(await rows.count(),0);assert.ok(await join.isDisabled());
 await dialog.getByLabel('경기 방식',{exact:true}).selectOption('team');await dialog.getByLabel('방 이름',{exact:true}).fill('없는 방');assert.equal(await rows.count(),0);
 await dialog.getByLabel('방 이름',{exact:true}).fill('골목');assert.equal(await rows.count(),1);
 await dialog.locator('canvas').waitFor();await page.waitForFunction(()=>document.querySelector('.battle-room-detail canvas')?.getAttribute('aria-label')?.includes('맵 배치'));
 await page.screenshot({path:out+'/desktop.png'});
 await rows.first().focus();await page.evaluate(()=>multiplayerUI.entry({rooms:[]}));assert.ok(await dialog.getByLabel('방 이름',{exact:true}).evaluate(e=>e===document.activeElement));assert.ok(await join.isDisabled());
 await page.evaluate(()=>multiplayerUI.entry({rooms:[],loading:true}));assert.match(await dialog.innerText(),/확인하고/);
 await page.evaluate(()=>multiplayerUI.entry({rooms:[],error:'연결 오류'}));assert.equal(await dialog.getByRole('alert').textContent(),'연결 오류');
 await dialog.getByLabel('방 이름',{exact:true}).fill('');await dialog.getByLabel('맵',{exact:true}).selectOption('');await dialog.getByLabel('경기 방식',{exact:true}).selectOption('');
 await page.evaluate(()=>{multiplayerUI.entry();window.failRequest='joinRoom';});await join.click();await dialog.getByRole('alert').getByText('joinRoom 요청 실패',{exact:true}).waitFor();assert.ok(await join.isEnabled());
 await page.evaluate(()=>{window.failRequest='';window.holdRequest=true;multiplayerUI.events.length=0;});await join.click();assert.ok(await join.isDisabled());await page.keyboard.press('Escape');assert.ok(await dialog.isVisible());assert.equal(await page.evaluate(()=>multiplayerUI.events.filter(e=>e[0]==='joinRoom').length),1);
 await page.evaluate(()=>{multiplayerUI.release();window.holdRequest=false;});await dialog.waitFor({state:'hidden'});assert.ok(await page.getByRole('button',{name:'매칭 찾기',exact:true}).evaluate(e=>e===document.activeElement));
 await page.getByRole('button',{name:'매칭 찾기',exact:true}).click();await page.setViewportSize({width:390,height:844});await page.screenshot({path:out+'/mobile.png'});assert.ok(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1));await page.keyboard.press('Escape');
 await page.evaluate(()=>multiplayerUI.lobby());await page.getByRole('button',{name:'방 목록으로',exact:true}).click();await page.getByRole('button',{name:'계속 기다리기',exact:true}).click();assert.ok(await page.locator('[data-screen^=lobby]').isVisible());
 await page.evaluate(()=>{multiplayerUI.view.callbacks.onLeave=()=>Promise.reject(new Error('퇴장 실패'));});await page.getByRole('button',{name:'방 목록으로',exact:true}).click();await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).getByRole('button',{name:'방에서 나가기',exact:true}).click();assert.match(await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).getByRole('alert').innerText(),/퇴장 실패/);await page.keyboard.press('Escape');
 await page.evaluate(()=>{multiplayerUI.view.callbacks.onLeave=()=>multiplayerUI.entry();});await page.getByRole('button',{name:'방 목록으로',exact:true}).click();await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).getByRole('button',{name:'방에서 나가기',exact:true}).click();await page.getByRole('dialog',{name:'매칭 찾기'}).waitFor();
 console.log('Room filters, preview, keyboard, stable refresh, full/removed/empty/loading/errors, retry and pending request checks passed.');
 if(process.env.ROOM_BROWSER_LIVE==='1'){
  const pages=[],roomName='방 선택 검증 '+Date.now().toString(36);
  for(let i=0;i<2;i++){
   const peer=await launch();peers.push(peer);const context=await peer.newContext({viewport:{width:1440,height:1000}}),loginId='rb'+Date.now().toString(36)+i,password=randomUUID();
   const signup=await context.request.post(base+'/api/v1/auth/signup',{data:{loginId,password,nickname:loginId.slice(-8)}});assert.ok(signup.ok(),String(signup.status()));
   const login=await context.request.post(base+'/api/v1/auth/login',{data:{loginId,password}});assert.ok(login.ok());const p=await context.newPage();p.on('pageerror',error=>errors.push(error.message));pages.push(p);
   await p.goto(base+'/battle-play.html');await p.locator('[data-request=open-browser]').waitFor({timeout:150000});await p.locator('.battle-entry-loading[open]').waitFor({state:'hidden',timeout:150000});
  }
  const [a,b]=pages;await a.getByRole('button',{name:'방 만들기',exact:true}).click();const create=a.getByRole('dialog');await create.locator('[name=roomName]').fill(roomName);await create.locator('[name=mapId]').selectOption('classic');await create.getByRole('button',{name:'방 만들기',exact:true}).click();await a.locator('[data-screen^=lobby]').waitFor({timeout:30000});
  await b.getByRole('button',{name:'매칭 찾기',exact:true}).click();const finder=b.getByRole('dialog');await finder.getByLabel('방 이름',{exact:true}).fill(roomName);await finder.getByText(roomName,{exact:true}).first().waitFor({timeout:30000});await finder.locator('[data-room-row]').first().click();assert.match(await finder.locator('.battle-room-detail').innerText(),/옛 경기장/);await finder.getByRole('button',{name:'방 참가',exact:true}).click();await b.locator('[data-screen^=lobby]').waitFor({timeout:30000});
  for(const p of pages)await p.waitForFunction(()=>document.querySelectorAll('.battle-multi-roster li[data-self]').length===2);
  for(const p of pages)await p.getByRole('button',{name:'준비 완료',exact:true}).click();await a.waitForFunction(()=>!document.querySelector('[data-request=start]').disabled);await a.screenshot({path:out+'/live-lobby.png'});
  await b.getByRole('button',{name:'방 목록으로',exact:true}).click();await b.getByRole('dialog',{name:'대기실에서 나갈까요?'}).getByRole('button',{name:'방에서 나가기',exact:true}).click();await b.getByRole('dialog',{name:'매칭 찾기'}).waitFor();
  await b.getByRole('dialog').getByLabel('방 이름',{exact:true}).fill(roomName);await b.getByRole('dialog').locator('[data-room-row]').first().waitFor({timeout:30000});await b.getByRole('dialog').getByRole('button',{name:'방 참가',exact:true}).click();await b.locator('[data-screen^=lobby]').waitFor({timeout:30000});
  console.log('Two independent browsers: public room creation, selection from room list, same team lobby, ready, leave and rejoin passed.');
 }
 assert.deepEqual(errors,[]);
}finally{await Promise.all([...peers,browser].map(b=>b.close()));}
