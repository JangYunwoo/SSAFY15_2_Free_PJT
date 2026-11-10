import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'file:///C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs');
const output=resolve(process.env.FPS_MELEE_GAME_OUTPUT||'../docs/evidence/fps-melee-20261103/game');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:900}});
await context.addInitScript(()=>addEventListener('mousemove',e=>{if(e.isTrusted)e.stopImmediatePropagation();},true));
const page=await context.newPage(),report={passed:false,checks:[],errors:[],method:'Actual game UI and keyboard with synthetic mouse buttons. Read-only snapshots. No game state or clock injection.'};
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
page.on('pageerror',e=>report.errors.push(e.message));
const model=()=>page.evaluate(()=>fpsPrototype.weapon());
const wait=(fn,arg)=>page.waitForFunction(fn,arg,{polling:10});
const fire=()=>page.evaluate(()=>{document.querySelector('canvas').dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true}));window.dispatchEvent(new MouseEvent('mouseup',{button:0,bubbles:true}));});
try{
 await page.goto('http://127.0.0.1:5279/fps-prototype.html');await wait(()=>!!window.fpsPrototype?.weapon());
 await page.getByRole('button',{name:/사격장 들어가기/}).click();await wait(()=>fpsPrototype.locked);
 for(const [id,key] of [['whip',6],['bat',7]]){
  await page.keyboard.press(`Digit${key}`);await wait(id=>fpsPrototype.weapon().weaponId===id&&fpsPrototype.weapon().motionPhase==='equipping',id);
  const drawn=await model();check(`${id} begins its draw`,drawn.rifle.transition?.progress<1);
  await page.screenshot({path:resolve(output,`${id}-draw.png`)});
  await wait(()=>fpsPrototype.weapon().motionPhase==='ready');await page.screenshot({path:resolve(output,`${id}-ready.png`)});
  await fire();await wait(()=>fpsPrototype.weapon().motionPhase==='attacking');
  const attack=await model();check(`${id} uses accepted swing progress`,attack.rifle.progress>0&&attack.rifle.progress<1);
  await page.screenshot({path:resolve(output,`${id}-swing.png`)});await wait(()=>fpsPrototype.weapon().motionPhase==='ready');
  await page.keyboard.press('Digit1');await wait(()=>fpsPrototype.weapon().weaponId==='rifle'&&fpsPrototype.weapon().motionPhase==='ready');
  await page.keyboard.press(`Digit${key}`);await wait(id=>fpsPrototype.weapon().weaponId===id&&fpsPrototype.weapon().motionPhase==='equipping',id);
  const shots=await page.evaluate(()=>fpsPrototype.snapshot().stats.shots);
  await fire();await page.waitForTimeout(30);
  check(`${id} respects existing weapon-switch cooldown`,await page.evaluate(()=>fpsPrototype.snapshot().stats.shots)===shots);
  await wait(()=>fpsPrototype.weapon().motionPhase==='ready');await page.waitForTimeout(350);
  await fire();await wait(()=>fpsPrototype.weapon().motionPhase==='attacking');
  check(`${id} attacks after draw without replaying equip`,(await model()).rifle.transition===null);
  await wait(()=>fpsPrototype.weapon().motionPhase==='ready');
 }
 await page.keyboard.press('Digit1');await wait(()=>fpsPrototype.weapon().weaponId==='rifle');
 await page.evaluate(()=>document.querySelector('canvas').dispatchEvent(new MouseEvent('mousedown',{button:2,bubbles:true})));
 await wait(()=>fpsPrototype.weapon().ads===1);check('original rifle sights stay centered',(await model()).sights.every(p=>Math.abs(p[0])<1e-5&&Math.abs(p[1])<1e-5));
 check('no browser errors',report.errors.length===0);report.passed=true;
}catch(e){report.failure=e.stack;process.exitCode=1;await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});}
finally{await writeFile(resolve(output,'check.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report));}
