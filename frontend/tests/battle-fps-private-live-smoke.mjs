const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
const base=process.env.BATTLE_LIVE_URL,createAccounts=process.env.BATTLE_CREATE_QA_ACCOUNTS==='1',credentialFile=process.env.BATTLE_QA_CREDENTIAL_FILE;
if(!base?.startsWith('https://'))throw Error('BATTLE_LIVE_URL must be HTTPS');
if(createAccounts && (!['https://161.33.196.255','https://161.33.196.255/'].includes(base)||!credentialFile))throw Error('QA signup requires the exact Oracle develop origin and a persistent BATTLE_QA_CREDENTIAL_FILE');
let credentials;
if(createAccounts){
 if(existsSync(credentialFile))credentials=JSON.parse(readFileSync(credentialFile,'utf8'));
 else {
  credentials=[1,2].map(i=>({loginId:'btqa'+randomUUID().replaceAll('-','').slice(0,12),password:randomUUID(),nickname:'BA'+randomUUID().replaceAll('-','').slice(0,5)}));
  writeFileSync(credentialFile,JSON.stringify(credentials),{flag:'wx',mode:0o600});
 }
}else credentials=[1,2].map(i=>({loginId:process.env['BATTLE_QA_LOGIN_'+i],password:process.env['BATTLE_QA_PASSWORD_'+i]}));
if(!Array.isArray(credentials)||credentials.length!==2||credentials.some(c=>!c.loginId||!c.password)||credentials[0].loginId===credentials[1].loginId)throw Error('Two distinct isolated QA credentials are required');const output=process.env.BATTLE_EVIDENCE_DIR||'.runtime/battle-live-smoke';mkdirSync(output,{recursive:true});
const browsers=[],contexts=[],pages=[],errors=[],admission=[false,false];let roomId;
const result={privateRoom:true,createdAccounts:0,authenticated:false,twoReady:false,fpsAdmission:false,initialEquipment:false,cleanup:[]};
try{
 for(let i=0;i<2;i++){
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-proxy-server','--disable-renderer-backgrounding']});browsers.push(browser);
  const context=await browser.newContext({viewport:{width:1000,height:700}});contexts.push(context);
  let login=await context.request.post(base+'/api/v1/auth/login',{data:{loginId:credentials[i].loginId,password:credentials[i].password}});
  if(createAccounts&&login.status()===401){
   const signup=await context.request.post(base+'/api/v1/auth/signup',{data:credentials[i]});
   assert.ok(signup.ok(),'Isolated QA account signup failed HTTP '+signup.status());result.createdAccounts++;
   login=await context.request.post(base+'/api/v1/auth/login',{data:{loginId:credentials[i].loginId,password:credentials[i].password}});
  }
  assert.ok(login.ok(),'QA login '+i+' HTTP '+login.status());  const current=await context.request.get(base+'/api/v1/survival/battle/me');assert.equal(current.status(),204,'QA account must have no active room');
  const page=await context.newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.message));
  page.on('response',async r=>{if(r.request().method()==='POST'&&r.url().includes('/survival/battle/rooms')&&!r.url().includes('/fps-session')&&r.ok()){const b=await r.json().catch(()=>null);if(b?.id)roomId=b.id}if(r.request().method()==='POST'&&r.url().includes('/fps-session')&&r.ok())admission[i]=true});
  await page.goto(base+'/battle-play.html',{waitUntil:'domcontentloaded',timeout:120000});await page.locator('[data-request=open-browser]').waitFor({timeout:150000});await page.locator('.battle-entry-loading[open]').waitFor({state:'hidden',timeout:150000});
 }
 result.authenticated=true;
 const [a,b]=pages;
 await a.getByRole('button',{name:'방 만들기',exact:true}).click();const create=a.getByRole('dialog');await create.locator('[name=roomName]').fill('QA '+Date.now().toString(36));await create.locator('[name=mapId]').selectOption('garden');await create.getByLabel('초대 코드로만 참가').check();await create.getByRole('button',{name:'방 만들기',exact:true}).click();await a.locator('[data-screen^=lobby]').waitFor({timeout:45000});
 const code=await a.locator('.battle-multi-code input').inputValue();assert.match(code,/^[A-Z2-9]{6}$/);
 await b.getByRole('button',{name:'매칭 찾기',exact:true}).click();await b.getByRole('button',{name:'초대 코드로 참가',exact:true}).click();const join=b.getByRole('dialog').last();await join.getByLabel('초대 코드').fill(code);await join.getByRole('button',{name:'참가',exact:true}).click();await b.locator('[data-screen^=lobby]').waitFor({timeout:45000});
 for(const p of pages)await p.waitForFunction(()=>document.querySelectorAll('.battle-multi-roster li[data-self]').length===2,null,{timeout:45000});
 for(const p of pages)await p.getByRole('button',{name:'준비 완료',exact:true}).click();await a.waitForFunction(()=>!document.querySelector('[data-request=start]')?.disabled,null,{timeout:45000});result.twoReady=true;
 await a.locator('[data-request=start]').click();
 for(const p of pages){const f=p.frameLocator('iframe.battle-fps-frame');await f.locator('[data-action=enter]:visible').waitFor({timeout:120000});}
 assert.deepEqual(admission,[true,true]);result.fpsAdmission=true;
 for(const p of pages){const f=p.frameLocator('iframe.battle-fps-frame');await f.locator('[data-action=enter]').click();await f.locator('.fps-kit-hint:visible').waitFor();await f.locator('.fps-battle-selected').getByText('베리어 5').waitFor();assert.equal(await f.locator('.fps-battle-slot[aria-label*="빈 슬롯"]').count(),3);}
 result.initialEquipment=true;assert.deepEqual(errors,[]);await a.screenshot({path:output+'/private-match.png'});console.log('PASS isolated private room, 2 authenticated players, ready, FPS admission, 5 selected barrier kits and 3 empty gun slots');
}finally{
 for(const c of contexts){try{if(!roomId){result.cleanup.push('room ID unavailable');continue}const csrf=await c.request.get(base+'/api/v1/auth/csrf');const t=await csrf.json();const leave=await c.request.post(base+'/api/v1/survival/battle/rooms/'+encodeURIComponent(roomId)+'/leave',{data:{},headers:{[t.headerName]:t.token}});result.cleanup.push(leave.ok()?'left':'HTTP '+leave.status());}catch{result.cleanup.push('failed')}}
 await Promise.all(browsers.map(b=>b.close()));writeFileSync(output+'/summary.json',JSON.stringify(result,null,2));console.log('Room cleanup:',result.cleanup.join(', '));if(roomId&&result.cleanup.some(v=>v!=='left'))process.exitCode=1;
}




