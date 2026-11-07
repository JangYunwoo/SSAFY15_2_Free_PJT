import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.PLAYWRIGHT_MODULE || 'C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs';
const { chromium } = await import(isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
const base = process.env.FPS_PREVIEW_URL || 'http://127.0.0.1:5279';
const root = resolve(import.meta.dirname, '../../docs/evidence/fps-laser10-20261103');
const ids = ['rifle','smg','pistol','sniper','shotgun','whip','bat','flamethrower','carbine','ak_rifle','bullpup','dmr','lmg','micro_smg','pdw','heavy_pistol','revolver','auto_shotgun','laser_pistol','laser_smg','laser_carbine','laser_rifle','laser_marksman','laser_sniper','laser_scattergun','laser_lmg','laser_lance','laser_repeater'];
const added = ids.slice(18), browsers = [], pages = [];
const report = { passed:false, method:'Independent Chrome processes, UI and keyboard input, isolated relative mouse events; read-only DEV hooks. No game state or clock injection. Hardware gamepad and audio are untested.', checks:[], errors:[], samples:{} };
for (const area of ['game','online']) await mkdir(resolve(root,area), {recursive:true});
const check = (name, value) => { assert.ok(value,name); report.checks.push(name); console.log('PASS',name); };
const wait = (p, fn, arg, timeout=30000) => p.waitForFunction(fn,arg,{timeout,polling:15});
const actor = p => p.evaluate(() => { const a=window.fpsOnline||window.fpsPrototype, s=a.snapshot(); return window.fpsOnline ? s.players.find(x=>x.id===a.playerId).actor : s; });
async function open(entry, area) {
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-proxy-server']}); browsers.push(browser);
 const context=await browser.newContext({viewport:{width:1280,height:720}});
 await context.addInitScript(()=>addEventListener('mousemove',e=>{if(e.isTrusted)e.stopImmediatePropagation();},true));
 const p=await context.newPage(); pages.push({p,area});
 p.on('pageerror',e=>report.errors.push(e.message)); p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
 await p.goto(`${base}/${entry}.html`,{waitUntil:'domcontentloaded',timeout:60000}); await wait(p,()=>!!(window.fpsOnline||window.fpsPrototype),null,60000); return p;
}
async function mouse(p,button,down) { await p.evaluate(({button,down})=>(down?document.querySelector('canvas'):window).dispatchEvent(new MouseEvent(down?'mousedown':'mouseup',{button,buttons:down?(button===2?2:1):0,bubbles:true})),{button,down}); }
async function look(p) { const v=await p.evaluate(()=>(window.fpsOnline||window.fpsPrototype).view()); const d=Math.atan2(Math.sin(.45-v.yaw),Math.cos(.45-v.yaw)); await p.evaluate(dx=>document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,movementX:dx,movementY:0})), -d/.002); }
async function ready(p,id) { await wait(p,id=>{const app=window.fpsOnline||window.fpsPrototype,s=app.snapshot(),a=window.fpsOnline?s.players.find(x=>x.id===app.playerId)?.actor:s;return a?.rifle.weaponId===id&&a.rifle.phase==='ready'&&app.weapon().weaponId===id;},id); }
async function menu(p,id,online=false) { await p.keyboard.press('Escape'); await wait(p,()=> (window.fpsOnline||window.fpsPrototype).mode==='pause'); await p.locator(`[data-weapon-choice="${id}"]`).click(); await p.getByRole('button',{name:online?'계속 대전하기':'계속 연습하기',exact:true}).click(); await ready(p,id); }
async function record(p,ms=700) { await p.evaluate(ms=>{window.__laserRows=[];const start=performance.now();function frame(t){const w=(window.fpsOnline||window.fpsPrototype).weapon(),s=w.shots||{};window.__laserRows.push({beams:(s.beams||[]).map(x=>structuredClone(x)),energyImpacts:(s.energyImpacts||[]).map(x=>structuredClone(x)),tracers:(s.tracers||[]).map(x=>structuredClone(x)),casings:(s.casings||[]).map(x=>structuredClone(x)),smoke:(s.smoke||[]).map(x=>structuredClone(x)),remote:(w.remote||[]).map(x=>({id:x.id,weaponId:x.weaponId}))});if(t-start<ms)requestAnimationFrame(frame);}requestAnimationFrame(frame);},ms); }
async function shotAndReload(p,id,area,observer) {
 await look(p); await p.waitForTimeout(120); const before=(await actor(p)).rifle;
 await record(p); if(observer) await record(observer); await mouse(p,0,true); await p.waitForTimeout(40); await mouse(p,0,false);
 await wait(p,n=>{const a=window.fpsOnline||window.fpsPrototype,s=a.snapshot(),x=window.fpsOnline?s.players.find(q=>q.id===a.playerId).actor:s;return x.rifle.magazine<n;},before.magazine);
 await p.waitForTimeout(720); const after=(await actor(p)).rifle, rows=await p.evaluate(()=>window.__laserRows);
 check(`${area} ${id} shot consumes ammunition`,after.magazine===before.magazine-1);
 const localRows=rows.filter(r=>r.beams.some(x=>x.weaponId===id));
 check(`${area} ${id} beam path record`,localRows.length>0);
 const first=localRows[0].beams.filter(x=>x.weaponId===id);
 check(`${area} ${id} first frame full path`,first.every(x=>Number.isFinite(x.length)&&Math.abs(x.headDistance-x.length)<1e-4&&Math.abs(x.tailDistance)<1e-4));
 check(`${area} ${id} no ballistic residue`,rows.every(r=>r.tracers.length===0&&r.casings.length===0&&r.smoke.length===0));
 if(id==='laser_scattergun') check(`${area} scattergun eight beams`,first.length===8);
 if(observer) { const remoteRows=await observer.evaluate(()=>window.__laserRows); report.samples[`observer-${id}`]=remoteRows; check(`unlocked observer sees ${id} beam`,remoteRows.some(r=>r.beams.some(x=>x.weaponId===id&&x.source==='remote'))); }
 report.samples[`${area}-${id}`]={before:{magazine:before.magazine,reserve:before.reserve},after:{magazine:after.magazine,reserve:after.reserve},rows};
 check(`${area} ${id} selected uses energy-cell wording`, !((await p.locator('.fps-hud').innerText()).includes('탄창'))); await p.screenshot({path:resolve(root,area,`${id}-hip.png`)});
 await mouse(p,2,true); await wait(p,()=> (window.fpsOnline||window.fpsPrototype).weapon().ads>.95); await p.screenshot({path:resolve(root,area,`${id}-ads.png`)}); await mouse(p,2,false);
 await p.keyboard.press('KeyR'); await wait(p,()=>{const a=window.fpsOnline||window.fpsPrototype,s=a.snapshot(),x=window.fpsOnline?s.players.find(q=>q.id===a.playerId).actor:s;return x.rifle.phase==='reloading'&&x.rifle.reloadProgress>.3;});
 check(`${area} ${id} reload uses energy-cell wording`, !((await p.locator('.fps-hud').innerText()).includes('탄창'))); await p.screenshot({path:resolve(root,area,`${id}-reload.png`)}); await ready(p,id); const end=(await actor(p)).rifle;
 check(`${area} ${id} reload conserves ammunition`,end.magazine===before.magazine&&end.reserve===before.reserve-1);
 if(observer) { const peer=await p.evaluate(()=>fpsOnline.playerId); await wait(observer,({peer,id})=>fpsOnline.weapon().remote.some(x=>x.id===peer&&x.weaponId===id),{peer,id}); check(`observer renders ${id}`,true); }
}
try {
 const p=await open('fps-prototype','game');
 check('menu contains exactly 28 distinct weapons',JSON.stringify(await p.locator('[data-weapon-choice]').evaluateAll(ns=>ns.map(n=>n.dataset.weaponChoice).sort()))===JSON.stringify([...ids].sort()));
 await p.getByRole('button',{name:'사격장 들어가기',exact:true}).click(); await wait(p,()=>fpsPrototype.locked);
 for(let i=0;i<10;i++){await p.keyboard.press(`Digit${(i+1)%10}`);await ready(p,ids[i]);check(`direct key ${i+1} selects ${ids[i]}`,true);}
 await p.keyboard.press('KeyE'); await ready(p,'bullpup'); await p.keyboard.press('KeyQ'); await ready(p,'ak_rifle'); check('Q and E cycle',true);
 await menu(p,'laser_repeater'); await p.keyboard.press('KeyE'); await ready(p,'rifle'); check('E wraps',true); await p.keyboard.press('KeyQ'); await ready(p,'laser_repeater'); check('Q wraps',true);
 await p.evaluate(()=>window.dispatchEvent(new WheelEvent('wheel',{deltaY:0,bubbles:true}))); await p.waitForTimeout(600); check('zero wheel ignored',(await actor(p)).rifle.weaponId==='laser_repeater');
 await p.mouse.wheel(0,120); await ready(p,'rifle'); check('positive wheel cycles forward',true);
 await p.mouse.wheel(0,-120); await ready(p,'laser_repeater'); check('negative wheel cycles backward',true);
 for(const id of added){await menu(p,id);await shotAndReload(p,id,'game');}
 for(const [width,height] of [[1280,720],[2560,1080],[390,844],[844,390],[768,1024]]){
  await p.setViewportSize({width,height}); await menu(p,'laser_scattergun'); const fit=await p.locator('.fps-hud').evaluate(root=>{const nodes=[...root.querySelectorAll('.fps-score,.fps-weapon-slots,.fps-weapon')], rects=nodes.map(n=>n.getBoundingClientRect()); return nodes.length===3&&rects.every(r=>r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight)&&rects.every((a,i)=>rects.slice(i+1).every(b=>a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top))&&document.documentElement.scrollWidth<=innerWidth;}); check(`HUD fits ${width}x${height}`,fit); await p.screenshot({path:resolve(root,'game',`hud-${width}x${height}.png`)});
  await p.keyboard.press('Escape'); await wait(p,()=>fpsPrototype.mode==='pause'); const pausedId=(await actor(p)).rifle.weaponId; await p.locator('.fps-screen').evaluate(n=>n.dispatchEvent(new WheelEvent('wheel',{deltaY:100,bubbles:true}))); await p.waitForTimeout(200); check(`menu wheel ignored ${width}x${height}`,(await actor(p)).rifle.weaponId===pausedId); const cards=p.locator('[data-weapon-choice]'); check(`44px menu targets ${width}x${height}`,await cards.evaluateAll(ns=>ns.every(n=>n.getBoundingClientRect().height>=44))); await cards.first().focus(); await p.keyboard.press('Tab'); check(`Tab focuses next weapon ${width}x${height}`,await p.evaluate(()=>document.activeElement?.matches('[data-weapon-choice]'))); await cards.last().scrollIntoViewIfNeeded(); check(`last weapon scrolls into view ${width}x${height}`,await cards.last().isVisible()); await p.screenshot({path:resolve(root,'game',`menu-${width}x${height}.png`)}); await p.getByRole('button',{name:'계속 연습하기',exact:true}).click(); await ready(p,'laser_scattergun');
 }
 await browsers[0].close();
 const a=await open('fps-online','online'),b=await open('fps-online','online'); await a.locator('[name=name]').fill('검증 A'); await a.getByRole('button',{name:'방 만들기',exact:true}).click(); await wait(a,()=>fpsOnline.mode==='waiting'); await b.locator('[name=name]').fill('검증 B'); await b.locator('[name=code]').fill((await a.evaluate(()=>fpsOnline.snapshot())).roomCode); await b.getByRole('button',{name:'참가하기',exact:true}).click();
 for(const q of [a,b]){await wait(q,()=>fpsOnline.mode==='ready');await q.bringToFront();await q.getByRole('button',{name:'대전 들어가기',exact:true}).click();await wait(q,()=>fpsOnline.locked&&fpsOnline.mode==='playing');} await a.bringToFront(); if(!await a.evaluate(()=>fpsOnline.locked)){await a.getByRole('button',{name:'계속 대전하기',exact:true}).click();}
 await a.keyboard.press('Escape'); await wait(a,()=>fpsOnline.mode==='pause'); check('online menu contains exactly 28 distinct weapons',JSON.stringify(await a.locator('[data-weapon-choice]').evaluateAll(ns=>ns.map(n=>n.dataset.weaponChoice).sort()))===JSON.stringify([...ids].sort())); await a.getByRole('button',{name:'계속 대전하기',exact:true}).click(); await ready(a,'rifle'); await b.keyboard.press('Escape'); await wait(b,()=>!fpsOnline.locked&&fpsOnline.mode==='pause'); await a.bringToFront(); check('observer is unlocked',!await b.evaluate(()=>fpsOnline.locked));
 for(const id of added){await menu(a,id,true);await shotAndReload(a,id,'online',b);}
 check('no browser errors',report.errors.length===0); report.passed=true;
} catch(e) { report.failure=e.stack; process.exitCode=1; for(const [i,{p,area}] of pages.entries()) if(!p.isClosed())await p.screenshot({path:resolve(root,area,`failure-${Date.now()}-${i}.png`)}).catch(()=>{}); }
finally {const output=JSON.stringify(report,null,2); await writeFile(resolve(root,'laser10-check.json'),output); await writeFile(resolve(root,`laser10-check-${Date.now()}.json`),output);for(const b of browsers)await b.close().catch(()=>{});console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,errors:report.errors,failure:report.failure}));}

