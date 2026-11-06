import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'file:///C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs');
const root=resolve(process.env.FPS_SHOT_OUTPUT||'../docs/evidence/fps-shot-20261103/assets');
await mkdir(root,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--no-proxy-server']});
const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[],captures=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
async function sample(id,target,time,aim=false){
 await page.selectOption('#weapon',id);await page.selectOption('#target',target);await page.locator('#aim').setChecked(aim);
 const state=await page.evaluate(t=>shotFixture.sample(t),time);
 const name=`${id}-${target}-${aim?'ads':'hip'}-${Math.round(time*1000)}.png`;
 await page.screenshot({path:resolve(root,name)});
 captures.push({id,target,time,aim,name,state});
 return state;
}
try{
 await page.goto((process.env.FPS_PREVIEW_URL||'http://127.0.0.1:5279')+'/tests/fixtures/fps-shot-effects.html',{waitUntil:'domcontentloaded',timeout:60000});
 await page.waitForSelector('body[data-ready="true"]',{timeout:60000});
 for(const id of ['rifle','smg','pistol','sniper','shotgun'])for(const t of [.015,.045,.09,.22])await sample(id,'wall',t);
 await sample('rifle','wall',.025,true);
 await sample('rifle','target',.045,true);
 await sample('shotgun','target',.045);
 await sample('rifle','near',.025);
 await sample('rifle','miss',.045);
 await sample('sniper','wall',.025,true);
 assert.equal(errors.length,0,errors.join('\n'));
 assert.ok(captures.every(x=>x.state.shots),'new shot effects exposed in the rendered presentation');
 await writeFile(resolve(root,'captures.json'),JSON.stringify({method:'Controlled real core events and presentation, deterministic effect ages. Separate actual-input proof is recorded by fps-shot-smoke.mjs.',captures,errors},null,2));
 console.log(JSON.stringify({captures:captures.length,errors}));
}finally{await browser.close();}
