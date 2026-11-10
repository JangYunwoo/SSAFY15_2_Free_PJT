import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'file:///C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs';
import {WEAPON_IDS,WEAPONS} from '../src/game/fps/weapons.js';
const ids=process.env.FPS_BLUEPRINT_IDS?.split(',')||WEAPON_IDS;
const base=process.env.FPS_BLUEPRINT_URL||'http://127.0.0.1:5279';
const output=resolve(process.env.FPS_BLUEPRINT_OUTPUT||'../docs/evidence/fps-blueprint-20261104/gallery');
await mkdir(output,{recursive:true});
const report={passed:false,ids,errors:[],assets:[],samples:[]};
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--no-proxy-server']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 page.on('pageerror',error=>report.errors.push(error.message));
 page.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});
 page.on('response',response=>{if(response.url().includes('-design-v1.glb'))report.assets.push({url:response.url(),status:response.status()});if(response.status()>=400)report.errors.push(`HTTP ${response.status()} ${response.url()}`);});
 await page.goto(base+'/tests/fixtures/fps-blueprint-gallery.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.body.dataset.ready==='true',null,{timeout:60000});
 for(const id of ids){
  const action=id==='bow'?'draw':['whip','bat'].includes(id)?'attack':['ricochet_disc','lob_bomb'].includes(id)?'throw':'reload';
  for(const [camera,pose,time] of [['profile','ready',0],['first','ready',0],['first','aim',0],['profile',action,.5]]){
   const sample=await page.evaluate(options=>blueprintGallery.sample(options),{id,camera,pose,time});
   assert.equal(sample.id,id);assert.equal(sample.pose,pose);
   if(pose==='aim'){const aiming=WEAPONS[id].aimMode!=='none';assert.equal(sample.view.ads,aiming?1:0);if(aiming)assert.ok(sample.view.sights.every(point=>Math.abs(point[0])<1e-6&&Math.abs(point[1])<1e-6));}
   await page.screenshot({path:resolve(output,`${id}-${camera}-${pose}.png`)});
   report.samples.push(sample);
  }
  console.log('CAPTURED',id);
 }
 assert.deepEqual(report.errors,[]);assert.ok(report.assets.every(asset=>asset.status===200));
 report.passed=true;
}catch(error){report.failure=error.stack;process.exitCode=1;}
finally{await writeFile(resolve(output,'gallery-report.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,ids:ids.length,errors:report.errors,failure:report.failure}));}
