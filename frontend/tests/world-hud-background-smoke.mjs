import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),output=resolve(process.env.HUD_POLL_OUTPUT||resolve(root,'.runtime/hud-background'));
await mkdir(resolve(root,'.runtime'),{recursive:true});await mkdir(output,{recursive:true});
await writeFile(resolve(root,'.runtime/hud-background.html'),`<!doctype html><html><body><div id="root"></div><script type="module">
import React,{useState,useRef} from 'react';import {createRoot} from 'react-dom/client';
import WorldHud from '/src/components/WorldHud.jsx';import {ui} from '/src/game/ui.js';import '/src/styles/style.css';
ui.set({account:{id:'00000000-0000-4000-8000-000000000001',nickname:'HUD 시험'},mode:'mini'});
function Fixture(){const [visible,setVisible]=useState(false),mapRef=useRef(null);return React.createElement(React.Fragment,null,
React.createElement('button',{style:{position:'fixed',zIndex:99999,top:0,right:0},onClick:()=>{const next=!visible;ui.set({mode:next?'world':'mini'});setVisible(next);}},visible?'섬 HUD 숨기기':'섬 HUD 보이기'),
React.createElement(WorldHud,{engine:null,mapRef,visible,inside:false}));}
createRoot(document.getElementById('root')).render(React.createElement(Fixture));
</script></body></html>`);
const server=await createServer({root,cacheDir:resolve(root,'.runtime/vite-cache'),server:{host:'127.0.0.1',port:5389}});await server.listen();
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{} )});
const page=await browser.newPage({viewport:{width:1280,height:800}}),report={passed:false,kind:'actual WorldHud component, simulated optional API connection failures; no production requests',errors:[],requests:[]};
page.on('pageerror',e=>report.errors.push(e.message));
const paths=['/api/v1/me/main-story','/api/v1/me/onboarding','/api/v1/me/place-discoveries'];
await page.route('**/api/v1/**',async route=>{const path=new URL(route.request().url()).pathname;if(paths.includes(path)){report.requests.push(path);await route.abort('failed');}else await route.fulfill({status:200,contentType:'application/json',body:'{}'});});
try{
 await page.clock.install();
 await page.goto(server.resolvedUrls.local[0]+'.runtime/hud-background.html');
 await page.getByRole('button',{name:'섬 HUD 보이기',exact:true}).waitFor();await page.waitForTimeout(300);
 report.hiddenRequests=report.requests.length;
 await page.getByRole('button',{name:'섬 HUD 보이기',exact:true}).click();
 await page.waitForTimeout(400);report.firstVisibleRequests=report.requests.slice();
 await page.clock.fastForward(8100);await page.waitForTimeout(200);
 report.storyRetryCount=report.requests.filter(p=>p.endsWith('/main-story')).length;
 await page.getByRole('button',{name:'섬 HUD 숨기기',exact:true}).click();await page.waitForTimeout(100);const stopped=report.requests.length;
 await page.clock.fastForward(16000);await page.waitForTimeout(200);report.requestsAfterHide=report.requests.length-stopped;
 await page.getByRole('button',{name:'섬 HUD 보이기',exact:true}).click();await page.waitForTimeout(200);report.retriedOnReturn=report.requests.length>stopped;
 await page.screenshot({path:resolve(output,'hud.png')});
 assert.equal(report.hiddenRequests,0,'hidden island HUD must not query optional story APIs');
 for(const path of paths)assert.ok(report.firstVisibleRequests.includes(path),'visible HUD refreshes '+path);
 assert.ok(report.storyRetryCount>=2,'visible story polling retries after a transient failure');assert.equal(report.requestsAfterHide,0,'battle/minigame transition stops the island timer');assert.ok(report.retriedOnReturn,'return to island refreshes data');
 assert.deepEqual(report.errors,[],'optional connection failures must not become unhandled rejections');report.passed=true;
}catch(error){report.failure=error.message;process.exitCode=1;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));await browser.close();await server.close();}
