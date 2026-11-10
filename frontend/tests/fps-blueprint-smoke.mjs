import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'file:///C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs';
import {WEAPONS,WEAPON_IDS} from '../src/game/fps/weapons.js';
const base=process.env.FPS_BLUEPRINT_URL||'http://127.0.0.1:5279',output=resolve(process.env.FPS_BLUEPRINT_OUTPUT||'../docs/evidence/fps-blueprint-20261104/native');
await mkdir(output,{recursive:true});
const report={passed:false,method:'Independent Chrome processes, native UI/keyboard/pointer-lock and mouse buttons. Trusted host mousemove isolated; aim uses explicit relative mouse events. Only read-only app snapshots, no gameplay or clock injection.',checks:[],errors:[],assets:[],weapons:[]},browsers=[],pages=[];
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);console.log('PASS',name);};
const wait=(page,predicate,arg,timeout=30000)=>page.waitForFunction(predicate,arg,{timeout,polling:20});
const actor=page=>page.evaluate(()=>{const app=window.fpsOnline||window.fpsPrototype,state=app.snapshot();return window.fpsOnline?state.players.find(player=>player.id===app.playerId).actor:state;});
async function open(entry){
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--no-proxy-server']});browsers.push(browser);
 const page=await browser.newPage({viewport:{width:1280,height:720}});pages.push(page);
 await page.addInitScript(()=>addEventListener('mousemove',event=>{if(event.isTrusted)event.stopImmediatePropagation();},true));
 page.on('pageerror',error=>report.errors.push(error.message));page.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});
 page.on('response',response=>{if(response.url().includes('-design-v1.glb'))report.assets.push({entry,url:response.url(),status:response.status()});if(response.status()>=400)report.errors.push(`HTTP ${response.status()} ${response.url()}`);});
 await page.goto(`${base}/${entry}.html`,{waitUntil:'domcontentloaded',timeout:60000});await wait(page,()=>!!(window.fpsOnline||window.fpsPrototype),null,90000);return page;
}
async function ready(page,id){await wait(page,id=>{const app=window.fpsOnline||window.fpsPrototype,state=app.snapshot(),own=window.fpsOnline?state.players.find(player=>player.id===app.playerId)?.actor:state;return app.locked&&own?.rifle.weaponId===id&&own.rifle.phase==='ready'&&app.weapon().weaponId===id;},id);}
async function select(page,id,online){await page.bringToFront();if(await page.evaluate(()=>(window.fpsOnline||window.fpsPrototype).mode==='playing'))await page.keyboard.press('Escape');await wait(page,()=>(window.fpsOnline||window.fpsPrototype).mode==='pause');await page.locator(`[data-weapon-choice="${id}"]`).click();await page.getByRole('button',{name:online?'계속 대전하기':'계속 연습하기',exact:true}).click();await ready(page,id);}
async function exercise(page,id,area,observer){
 await select(page,id,area==='online');
 const rule=WEAPONS[id],before=await actor(page);
 await page.evaluate(()=>{const app=window.fpsOnline||window.fpsPrototype,view=app.view(),delta=Math.atan2(Math.sin(.45-view.yaw),Math.cos(.45-view.yaw));document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,movementX:-delta/.002,movementY:view.pitch/.002}));});
 await page.mouse.down({button:'right'});
 if(rule.aimMode!=='none')await wait(page,()=>(window.fpsOnline||window.fpsPrototype).weapon().ads>.99);
 const aimBefore=await page.evaluate(()=>(window.fpsOnline||window.fpsPrototype).view().yaw);
 await page.evaluate(()=>document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,movementX:8,movementY:0})));
 await wait(page,({aimBefore,gain})=>{const yaw=(window.fpsOnline||window.fpsPrototype).view().yaw;return Math.abs(Math.atan2(Math.sin(yaw-aimBefore),Math.cos(yaw-aimBefore))+8*gain)<.0001;},{aimBefore,gain:rule.aimSensitivity});
 check(`${area} ${id} original aim sensitivity`,true);
 await page.screenshot({path:resolve(output,`${area}-${id}-aim.png`)});
 await page.evaluate(()=>document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,movementX:-8,movementY:0})));await page.mouse.up({button:'right'});
 const shots=(await actor(page)).stats.shots;
 await page.mouse.down();await page.waitForTimeout(id==='bow'?250:180);
 const held=await page.evaluate(()=>(window.fpsOnline||window.fpsPrototype).weapon());
 await page.mouse.up();
 await wait(page,shots=>{const app=window.fpsOnline||window.fpsPrototype,state=app.snapshot(),own=window.fpsOnline?state.players.find(player=>player.id===app.playerId).actor:state;return own.stats.shots>shots;},shots,10000);
 await ready(page,id);const fired=await actor(page);
 check(`${area} ${id} native attack`,fired.stats.shots>shots);
 if(rule.magazineSize!==null){check(`${area} ${id} resource consumed`,fired.rifle.magazine<before.rifle.magazine);await page.keyboard.press('KeyR');await wait(page,()=>{const app=window.fpsOnline||window.fpsPrototype,state=app.snapshot(),own=window.fpsOnline?state.players.find(player=>player.id===app.playerId).actor:state;return own.rifle.phase==='reloading';});await page.waitForTimeout(300);await page.screenshot({path:resolve(output,`${area}-${id}-reload.png`)});await ready(page,id);check(`${area} ${id} existing reload`,(await actor(page)).rifle.magazine===before.rifle.magazine);}
 else check(`${area} ${id} resource-free rules`,fired.rifle.magazine===null&&fired.rifle.reserve===null);
 if(observer){const peer=await page.evaluate(()=>fpsOnline.playerId);await wait(observer,({peer,id})=>fpsOnline.weapon().remote.some(model=>model.id===peer&&model.weaponId===id),{peer,id});check(`observer ${id} world model`,true);}
 report.weapons.push({area,id,before:before.rifle,after:fired.rifle,heldView:held});
}
async function leave(page){await page.bringToFront();if(await page.evaluate(()=>fpsOnline.mode==='playing'))await page.keyboard.press('Escape');const button=page.getByRole('button',{name:'방 나가기',exact:true});await button.waitFor({state:'visible'});await button.click();await wait(page,()=>fpsOnline.mode==='lobby');}
try{
 const practice=await open('fps-prototype');check('31 menu choices',await practice.locator('[data-weapon-choice]').count()===31);await practice.getByRole('button',{name:'사격장 들어가기',exact:true}).click();await wait(practice,()=>fpsPrototype.locked);
 for(const id of WEAPON_IDS)await exercise(practice,id,'offline');await browsers[0].close();
 const a=await open('fps-online'),b=await open('fps-online');await a.locator('[name=name]').fill('설계도 A');await a.getByRole('button',{name:'방 만들기',exact:true}).click();await wait(a,()=>fpsOnline.mode==='waiting');const code=await a.evaluate(()=>fpsOnline.snapshot().roomCode);await b.locator('[name=name]').fill('설계도 B');await b.locator('[name=code]').fill(code);await b.getByRole('button',{name:'참가하기',exact:true}).click();
 for(const page of [a,b]){await wait(page,()=>fpsOnline.mode==='ready');await page.bringToFront();await page.getByRole('button',{name:'대전 들어가기',exact:true}).click();await wait(page,()=>fpsOnline.locked);}
 await b.keyboard.press('Escape');await wait(b,()=>fpsOnline.mode==='pause');
 for(const id of WEAPON_IDS)await exercise(a,id,'online',b);
 await leave(a);await leave(b);check('both leave without authentication errors',true);
 check('all 31 new assets loaded per entry',new Set(report.assets.filter(asset=>asset.entry==='fps-prototype').map(asset=>asset.url)).size===31&&new Set(report.assets.filter(asset=>asset.entry==='fps-online').map(asset=>asset.url)).size===31);
 check('no browser or HTTP errors',report.errors.length===0);report.passed=true;
}catch(error){report.failure=error.stack;process.exitCode=1;for(const [index,page] of pages.entries())if(!page.isClosed())await page.screenshot({path:resolve(output,`failure-${index}.png`)}).catch(()=>{});}
finally{await writeFile(resolve(output,'native-report.json'),JSON.stringify(report,null,2));for(const browser of browsers)await browser.close().catch(()=>{});console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,weapons:report.weapons.length,errors:report.errors,failure:report.failure}));}
