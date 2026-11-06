import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {WEAPON_IDS} from '../src/game/fps/weapons.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'file:///C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs');
const output=resolve('../docs/evidence/fps-switch-20261103/video');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:960,height:650}});
 await page.goto('http://127.0.0.1:5279/tests/fixtures/fps-weapon-switch.html',{waitUntil:'domcontentloaded'});await page.waitForSelector('body[data-ready="true"]');
 for(let index=0;index<WEAPON_IDS.length;index++){
  await page.locator('#from').selectOption(WEAPON_IDS[index]);await page.locator('#to').selectOption(WEAPON_IDS[(index+1)%WEAPON_IDS.length]);
  for(let n=0;n<12;n++){
   await page.locator('#time').evaluate((node,value)=>{node.value=value;node.dispatchEvent(new Event('input'));},n/12);
   await page.screenshot({path:resolve(output,`${String(index*12+n).padStart(3,'0')}.png`)});
  }
 }
}finally{await browser.close();}
console.log('96 asset preview frames at 24 fps');
