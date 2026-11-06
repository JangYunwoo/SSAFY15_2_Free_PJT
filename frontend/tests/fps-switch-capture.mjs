import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {WEAPON_IDS} from '../src/game/fps/weapons.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'file:///C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs');
const output=resolve('../docs/evidence/fps-switch-20261103/assets');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:960,height:650}}),errors=[],captures=[];
page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:5279/tests/fixtures/fps-weapon-switch.html',{waitUntil:'domcontentloaded'});await page.waitForSelector('body[data-ready="true"]');
 for(const [index,id] of WEAPON_IDS.entries()){
  await page.locator('#from').selectOption(WEAPON_IDS[(index+WEAPON_IDS.length-1)%WEAPON_IDS.length]);await page.locator('#to').selectOption(id);
  for(const [index,progress] of [0,.2,.49,.5,.65,.85,1].entries()){
   await page.locator('#time').evaluate((n,value)=>{n.value=value;n.dispatchEvent(new Event('input'));},progress);
   const name=`${id}-${index}.png`;await page.screenshot({path:resolve(output,name)});captures.push({id,progress,name});
  }
 }
 await writeFile(resolve(output,'capture.json'),JSON.stringify({errors,captures},null,2));
 if(errors.length)throw new Error(errors.join('\n'));
}finally{await browser.close();}
console.log(JSON.stringify({captures:captures.length,errors}));
