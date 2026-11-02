import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {defaultLook} from '../src/game/character.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.WORLD_PREVIEW_URL||'http://127.0.0.1:5241/';
const output=resolve(process.env.BATTLE_LOADING_OUTPUT||'../docs/evidence/battle-demo/entry-loading-20261028');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=d3d11']});
const report={passed:false,url:base,kind:'actual root App + actual assets/GPU; API responses controlled; delayed assets and room API, failure/retry and cancellation; no backend writes',checks:[],errors:[]};
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();
page.on('pageerror',e=>report.errors.push(e.message));await page.routeWebSocket('**/*',()=>{});
let releaseAsset,releaseRooms,holdAsset=true,holdRooms=true,failArt=false,artCalls=0;
await page.route('**/battle-assets/exports/poses_armed.json',async route=>{if(holdAsset)await new Promise(resolve=>{releaseAsset=resolve;});await route.continue();});
await page.route('**/api/v1/**',async route=>{
 const path=new URL(route.request().url()).pathname.slice('/api/v1'.length);let body={items:[]};
 if(path==='/me')body={player:{id:'00000000-0000-4000-8000-000000000001',nickname:'로딩 확인',coinBalance:0}};
 else if(path==='/me/profile')body={look:defaultLook(),best:{},dex:{},house:[],settings:{'tutorial.step':6},position:{x:0,z:0,ry:0}};
 else if(path==='/me/customization')body={configured:true,revision:1,look:defaultLook(),coins:0,inventory:{},house:[]};
 else if(path==='/survival/battle/me')body=null;
 else if(path==='/survival/battle/artworks'){artCalls++;if(failArt)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'그림을 불러오지 못했어요.'})});body={items:{}};}
 else if(path==='/survival/battle/rooms'){if(holdRooms)await new Promise(resolve=>{releaseRooms=resolve;});body={items:[]};}
 else if(path==='/auth/csrf')body={headerName:'X-CSRF-TOKEN',token:'loading-ui-test'};
 await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
});
const launch=()=>page.getByRole('button',{name:'그림 총 배틀로얄 대전 · 총 제작 · 연습',exact:true});
const loader=()=>page.locator('.battle-entry-loading');
try{
 await page.goto(base);await page.getByRole('button',{name:/이어하기/}).waitFor({timeout:120000});await page.getByRole('button',{name:/이어하기/}).click();await launch().click();await loader().waitFor();
 check('loading covers the initial disabled menu as a real modal',await loader().evaluate(el=>el.matches(':modal')&&el.contains(document.activeElement)));
 check('no invented progress percentage',await page.getByRole('progressbar',{name:'배틀로얄 준비 중'}).getAttribute('aria-valuenow')===null);
 for(const size of [{width:1440,height:900},{width:555,height:975},{width:320,height:640},{width:844,height:390}]){
  await page.setViewportSize(size);await loader().locator('img').evaluate(el=>el.decode());await page.waitForTimeout(250);await page.screenshot({path:resolve(output,'loading-'+size.width+'.png')});
  check(`opaque viewport cover and no horizontal overflow at ${size.width}×${size.height}`,await loader().evaluate(el=>{const r=el.getBoundingClientRect();return r.x===0&&r.y===0&&r.width>=innerWidth&&r.height>=innerHeight&&el.scrollWidth<=el.clientWidth&&getComputedStyle(el).backgroundColor==='rgb(255, 250, 234)';}));
  await page.getByRole('button',{name:'동글서울로 돌아가기',exact:true}).focus();await page.keyboard.press('Tab');check(`keyboard focus stays inside loading at ${size.width}`,await loader().evaluate(el=>el.contains(document.activeElement)));
 }
 await page.emulateMedia({reducedMotion:'reduce'});check('reduced motion stops progress animation',await loader().locator('.battle-entry-loading-track>span').evaluate(el=>getComputedStyle(el).animationName==='none'));await page.emulateMedia({reducedMotion:'no-preference'});
 await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(12500);check('slow entry has a useful wait/exit message',/아직 준비/.test(await loader().innerText()));
 holdAsset=false;releaseAsset();await page.waitForFunction(()=>document.querySelector('.battle-entry-loading-steps [aria-current=step]')?.textContent.includes('메인 연결'),null,{timeout:90000});
 check('cover remains while actual graphics are ready but the menu API is pending',await loader().isVisible());await page.screenshot({path:resolve(output,'menu-connecting.png')});
 holdRooms=false;releaseRooms();await loader().waitFor({state:'detached'});check('menu is usable after readiness and paint',await page.locator('[data-request=quick]').isEnabled());await page.screenshot({path:resolve(output,'ready-m1.png')});
 await page.getByRole('button',{name:'연습',exact:true}).click();await page.getByRole('button',{name:'대전으로',exact:true}).click();check('returning to an already prepared main does not flash startup loading',await loader().count()===0);
 await page.getByRole('button',{name:'동글서울로',exact:true}).click();await launch().waitFor();
 // A new page has a fresh game instance. Fail the account data after graphics load.
 failArt=true;await page.reload();await page.getByRole('button',{name:/이어하기/}).waitFor({timeout:120000});await page.getByRole('button',{name:/이어하기/}).click();await launch().click();
 await loader().getByRole('heading',{name:'경기장에 들어가지 못했어요'}).waitFor({timeout:90000});check('initial account data failure remains recoverable instead of enabling an empty menu',await loader().getByRole('button',{name:'다시 시도',exact:true}).isVisible());await page.screenshot({path:resolve(output,'error-retry.png')});
 failArt=false;await loader().getByRole('button',{name:'다시 시도',exact:true}).click();await loader().waitFor({state:'detached',timeout:30000});check('retry fetches fresh account data and reaches the menu',await page.locator('[data-request=quick]').isEnabled()&&artCalls>=3);
 // Leave during a pending initial asset request; a late completion must not reopen it.
 await page.getByRole('button',{name:'동글서울로',exact:true}).click();holdAsset=true;await page.reload();await page.getByRole('button',{name:/이어하기/}).waitFor({timeout:120000});await page.getByRole('button',{name:/이어하기/}).click();await launch().click();await loader().waitFor();await page.keyboard.press('Escape');await loader().waitFor({state:'detached'});await launch().waitFor();check('Escape cancels loading and returns to the actual island',await launch().isVisible());
 holdAsset=false;releaseAsset?.();await page.waitForTimeout(1500);check('late loading completion never pulls the player back into battle',await loader().count()===0&&await launch().isVisible());
 check('no uncaught browser errors',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{holdAsset=false;holdRooms=false;releaseAsset?.();releaseRooms?.();await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,errors:report.errors,failure:report.failure}));}
