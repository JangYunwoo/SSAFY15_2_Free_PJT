import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {defaultLook} from '../src/game/character.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve(process.env.WORLD_BATTLE_OUTPUT||'../docs/evidence/battle-demo/world-entry');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1280,height:800}});
await page.emulateMedia({reducedMotion:'reduce'});
const report={passed:false,previewUrl:process.env.WORLD_PREVIEW_URL||'http://127.0.0.1:5204/',kind:'actual root App and engine, not battle-only fixture; all API/WebSocket traffic intercepted with a test account; no backend writes',checks:[],api:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));await page.routeWebSocket('**/*',()=>{});
await page.addInitScript(()=>localStorage.setItem('seoul-island:hud-scale','1.5'));
const look=defaultLook();
await page.route('**/api/v1/**',async route=>{
 const request=route.request(),path=new URL(request.url()).pathname.slice('/api/v1'.length);report.api.push([request.method(),path]);let body={items:[]};
 if(path==='/me')body={player:{id:'00000000-0000-4000-8000-000000000001',nickname:'진입 확인',coinBalance:0}};
 else if(path==='/me/profile')body={look,best:{},dex:{},house:[],settings:{'tutorial.step':0},position:{x:0,z:0,ry:0}};
 else if(path==='/me/customization')body={configured:true,revision:1,look,coins:0,inventory:{},house:[]};
 else if(path==='/survival/battle/me')body=null;
 else if(path==='/survival/battle/artworks')body={items:{}};
 else if(path==='/auth/csrf')body={headerName:'X-CSRF-TOKEN',token:'local-ui-test'};
 await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
});
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
try{
 await page.goto(process.env.WORLD_PREVIEW_URL||'http://127.0.0.1:5204/');
 await page.getByRole('button',{name:/이어하기/}).waitFor({timeout:120000});await page.getByRole('button',{name:/이어하기/}).click();
 const launch=page.getByRole('button',{name:'그림 총 배틀로얄 대전 · 총 제작 · 연습',exact:true});await launch.waitFor({timeout:30000});
 check('battle entry is available without opening island menu',await launch.isVisible()&&!await page.locator('.hud-menu').evaluate(el=>el.open));
 check('walkthrough begins compact',!await page.locator('.world-walkthrough').evaluate(el=>el.open));
 for(const size of [{width:1280,height:800},{width:555,height:975},{width:390,height:844}]){
  await page.setViewportSize(size);await page.waitForTimeout(150);
  check(`battle launch fits and receives pointer at ${size.width}`,await launch.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight&&(hit===el||el.contains(hit));}));
  check(`entry and walkthrough avoid map and quests at ${size.width}`,await page.evaluate(()=>{const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;const launch=document.querySelector('.hud-battle-launch').getBoundingClientRect(),guide=document.querySelector('.tutorial-card').getBoundingClientRect();return [...document.querySelectorAll('.hud-map-column .mapWrap,.quest-tracker')].every(el=>{const r=el.getBoundingClientRect();return !overlap(launch,r)&&!overlap(guide,r);});}));
  const before=await page.locator('.world-walkthrough').evaluate(el=>el.getBoundingClientRect().top);
  await page.locator('.hud-menu>summary').click();
  check(`opening menu does not push guide at ${size.width}`,Math.abs(await page.locator('.world-walkthrough').evaluate(el=>el.getBoundingClientRect().top)-before)<1);
  check(`island menu is bounded and scrollable at ${size.width}`,await page.locator('.hud-menu-items').evaluate(el=>{const r=el.getBoundingClientRect();return r.right<=innerWidth+1&&r.bottom<=innerHeight&&el.scrollWidth<=el.clientWidth+1;}));
  await page.locator('.hud-menu>summary').press('Escape');check(`Escape closes island menu at ${size.width}`,!await page.locator('.hud-menu').evaluate(el=>el.open));
  await page.screenshot({path:resolve(output,'world-'+size.width+'.png')});
 }
 await page.setViewportSize({width:1280,height:800});await launch.click();
 await page.locator('.battle-multiplayer-entry').waitFor({timeout:90000});
 await page.waitForFunction(()=>{const button=document.querySelector('[data-request=quick]');return button&&!button.disabled;},{},{timeout:30000});
 check('actual island engine opens approved M-1 battle main',await page.getByRole('button',{name:/빠른 매칭/}).isVisible());
 check('island controls and walkthrough are hidden inside battle',!await page.locator('#hud').isVisible());
 await page.screenshot({path:resolve(output,'entered-m1.png')});
 await page.getByRole('button',{name:'연습',exact:true}).click();await page.locator('.battle-workbench[data-workshop-tab=practice]').waitFor();
 await page.getByRole('button',{name:'처음이라면 · 튜토리얼',exact:true}).click();await page.locator('.battle-intro-u2').waitFor();
 check('world entry reaches the approved tutorial entry',true);await page.screenshot({path:resolve(output,'entered-tutorial.png')});
 // A fixture rendered this extra pass itself and missed the real engine omission.
 // Observe execution in the root App, without reaching into or modifying game state.
 const cdp=await page.context().newCDPSession(page);await cdp.send('Profiler.enable');await cdp.send('Profiler.startPreciseCoverage',{callCount:true,detailed:true});
 await page.getByRole('button',{name:'튜토리얼 시작',exact:true}).click();await page.waitForFunction(()=>!!document.pointerLockElement);await page.waitForTimeout(1000);
 const coverage=await cdp.send('Profiler.takePreciseCoverage');await cdp.send('Profiler.stopPreciseCoverage');
 check('actual island engine executes battle scene and first-person rendering pass',coverage.result.some(script=>script.functions.some(fn=>fn.functionName==='renderScene'&&fn.ranges[0].count>0)));
 await page.screenshot({path:resolve(output,'entered-training-rendered.png')});await cdp.detach();
 check('no uncaught browser errors',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack||error);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,errors:report.errors,failure:report.failure}));}
