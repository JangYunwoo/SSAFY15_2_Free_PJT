import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'file:///C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs';
const base=process.env.FPS_BLUEPRINT_URL||'http://127.0.0.1:5282',out=resolve(process.env.FPS_BLUEPRINT_OUTPUT||'../docs/evidence/fps-blueprint-20261104/live-flow');
await mkdir(out,{recursive:true});
const report={passed:false,checks:[],errors:[],assets:[],rooms:[],method:'Two independent Chrome processes using only production DOM, native buttons/keyboard and pointer lock. No development hooks, gameplay state injection or restored credentials.'},browsers=[];
const check=(name,ok)=>{assert.ok(ok,name);report.checks.push(name);console.log('PASS',name);};
const screen=(page,value)=>page.waitForFunction(value=>document.querySelector('#fps-ui')?.dataset.screen===value,value,{timeout:30000});
async function open(name){
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--no-proxy-server']});browsers.push(browser);
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 page.on('pageerror',error=>report.errors.push(error.message));page.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});
 page.on('response',response=>{if(response.url().includes('-design-v1.glb'))report.assets.push({name,url:response.url(),status:response.status()});if(response.status()>=400)report.errors.push(`HTTP ${response.status()} ${response.url()}`);});
 await page.goto(base+'/fps-online.html',{waitUntil:'domcontentloaded'});await page.locator('[data-action=create]:not(:disabled)').waitFor({timeout:90000});
 check(`${name} production has no debug hooks`,await page.evaluate(()=>!window.fpsOnline&&!window.fpsPrototype));await page.locator('[name=name]').fill(name);return page;
}
async function leave(page){await page.bringToFront();if(await page.locator('#fps-ui').getAttribute('data-screen')==='playing')await page.keyboard.press('Escape');const button=page.getByRole('button',{name:'방 나가기',exact:true});await button.waitFor();await button.click();await screen(page,'lobby');}
try{
 const a=await open('설계도 배포 A'),b=await open('설계도 배포 B');
 for(let round=0;round<2;round++){
  await a.bringToFront();await a.getByRole('button',{name:'방 만들기',exact:true}).click();await screen(a,'waiting');const code=(await a.locator('[data-room-code]').textContent()).trim();report.rooms.push(code);
  await b.bringToFront();await b.locator('[name=code]').fill(code);await b.getByRole('button',{name:'참가하기',exact:true}).click();await screen(a,'ready');await screen(b,'ready');check(`round ${round+1} joins both browsers`,true);
  for(const page of [a,b]){await page.bringToFront();await page.getByRole('button',{name:'대전 들어가기',exact:true}).click();await page.waitForFunction(()=>!!document.pointerLockElement);await screen(page,'playing');}
  await b.screenshot({path:resolve(out,`round-${round+1}.png`)});await leave(a);await leave(b);check(`round ${round+1} both leave to lobby`,true);
 }
 for(const name of ['설계도 배포 A','설계도 배포 B'])check(`${name} loads all31 final assets`,new Set(report.assets.filter(asset=>asset.name===name&&asset.status===200).map(asset=>asset.url)).size===31);
 check('no HTTP401 or browser errors',report.errors.length===0);report.passed=true;
}catch(error){report.failure=error.stack;process.exitCode=1;}
finally{await writeFile(resolve(out,'live-flow-report.json'),JSON.stringify(report,null,2));for(const browser of browsers)await browser.close().catch(()=>{});console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,errors:report.errors,failure:report.failure}));}
