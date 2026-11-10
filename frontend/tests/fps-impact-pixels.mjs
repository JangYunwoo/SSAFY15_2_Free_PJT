import assert from 'node:assert/strict';import{mkdir,writeFile}from'node:fs/promises';import{resolve}from'node:path';
const{chromium}=await import(process.env.PLAYWRIGHT_MODULE||'file:///C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs');
const out=resolve('../docs/evidence/fps-impact-20261103/pixels');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--no-proxy-server']}),page=await browser.newPage({viewport:{width:1000,height:650}}),report={passed:false,checks:[],samples:[],errors:[]};
page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
const check=(name,ok)=>{assert.ok(ok,name);report.checks.push(name);};
async function sample(name){const data=await page.evaluate(()=>{const state=impactGallery.sample();return{pixels:impactGallery.pixels(),counts:state.continuousImpactCounts};});await page.screenshot({path:resolve(out,name+'.png')});report.samples.push({name,...data});return data;}
try{
 await page.goto((process.env.FPS_PREVIEW_URL||'http://127.0.0.1:5279')+'/tests/fixtures/fps-impact-gallery.html');await page.waitForSelector('body[data-ready="true"]');await page.locator('#axis').check();
 const native=await sample('native-wall');check('native contact draws warm pixels through camera-aligned beam',native.pixels.warm>=20);check('native wall contact draws charcoal pixels',native.pixels.dark>=10);
 await page.locator('#order').check();const legacy=await sample('legacy-sort');check('old transparent sorting reproduces lost warm contact',legacy.pixels.warm<native.pixels.warm/4);
 await page.locator('#order').uncheck();await page.locator('#victim').check();const victim=await sample('native-victim');check('victim contact has visible warm pixels',victim.pixels.warm>=5);
 await page.locator('#occluder').check();const hidden=await sample('opaque-occlusion');check('opaque world still hides the contact',hidden.pixels.warm===0);
 await page.locator('#occluder').uncheck();await sample('restored');const clear=await page.evaluate(()=>({state:impactGallery.clear(),pixels:impactGallery.pixels()}));check('clear removes all warm pixels and contact instances',clear.pixels.warm===0&&Object.values(clear.state.continuousImpactCounts).every(n=>n===0));
 check('no shader or browser errors',report.errors.length===0);report.passed=true;
}catch(e){report.failure=e.stack;process.exitCode=1;}finally{await writeFile(resolve(out,'pixel-check.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,samples:report.samples.map(s=>({name:s.name,...s.pixels})),errors:report.errors,failure:report.failure}));}
