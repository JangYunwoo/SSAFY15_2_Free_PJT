import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'file:///C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs');
const output=resolve('../docs/evidence/fps-laser10-20261103/assets');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--no-proxy-server']});
const page=await browser.newPage({viewport:{width:1000,height:650}}),errors=[],captures=[];
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
try{
 await page.goto((process.env.FPS_PREVIEW_URL||'http://127.0.0.1:5279')+'/tests/fixtures/fps-laser10-gallery.html',{waitUntil:'domcontentloaded',timeout:60000});await page.waitForSelector('body[data-ready="true"]',{timeout:60000});
 for(const id of ['laser_pistol','laser_smg','laser_carbine','laser_rifle','laser_marksman','laser_sniper','laser_scattergun','laser_lmg','laser_lance','laser_repeater']){
  for(const config of [{camera:'profile',pose:'ready',time:0},{camera:'first',pose:'ready',time:0},{camera:'first',pose:'aim',time:0},...[0,.25,.45,.65,.85,1].map(time=>({camera:'profile',pose:'reload',time})),{camera:'first',pose:'holster',time:1},{camera:'first',pose:'equip',time:0}]){
   const state=await page.evaluate(config=>arsenalGallery.sample(config),{id,...config});
   const name=`${id}-${config.camera}-${config.pose}-${Math.round(config.time*100)}.png`;await page.screenshot({path:resolve(output,name)});captures.push({id,...config,name,state});
  }
 }
 await writeFile(resolve(output,'captures.json'),JSON.stringify({method:'Controlled sampling of actual exported GLBs through shared game view factories. Actual-input game proof is separate.',captures,errors},null,2));
 assert.equal(errors.length,0,errors.join('\n'));console.log(JSON.stringify({captures:captures.length,errors}));
}finally{await browser.close();}
