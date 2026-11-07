import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'file:///C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs');
const output=path.resolve(process.env.FPS_MELEE_OUTPUT||'../docs/evidence/fps-melee-20261103/after');
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:900,height:650},deviceScaleFactor:1});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const captures=[];
for(const weapon of ['whip','bat'])for(const clip of (process.env.FPS_MELEE_BASELINE?['Attack']:['Equip','Attack'])){
 await page.goto(`http://127.0.0.1:5279/tests/fixtures/fps-melee-motion.html?weapon=${weapon}&clip=${clip}`,{waitUntil:'domcontentloaded',timeout:60000});
 await page.waitForSelector('body[data-ready="true"]');
 const contact=weapon==='whip'?.11/.55:.17/.8;
 const times=clip==='Attack'?[0,.1,contact,.4,.7,1]:[0,.2,.4,.6,.8,1];
 for(let i=0;i<times.length;i++){
  await page.locator('#time').evaluate((slider,value)=>{slider.value=value;slider.dispatchEvent(new Event('input'));},times[i]);
  const name=`${weapon}-${clip.toLowerCase()}-${i}.png`;await page.screenshot({path:path.join(output,name)});captures.push({weapon,clip,progress:times[i],name});
 }
 await page.locator('#play').click();await page.waitForTimeout(1200);await page.locator('#play').click();
}
await browser.close();await writeFile(path.join(output,'capture.json'),JSON.stringify({errors,captures},null,2));
if(errors.length)throw new Error(errors.join('\n'));console.log(JSON.stringify({output,captures:captures.length,errors}));
