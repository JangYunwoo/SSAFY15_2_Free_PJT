import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve(process.env.BATTLE_ADAPTIVE_OUTPUT||'.runtime/battle-adaptive-graphics');await mkdir(output,{recursive:true});
let html=await readFile('tests/fixtures/battle-royale.html','utf8');
if(!html.includes('import {BATTLE_RULES}'))html=html.replace("import * as THREE from 'three';","import * as THREE from 'three';import {BATTLE_RULES} from '/src/game/minigames/battleModel.js';");
html=html.replace("ctx:{save:{look:npcLook({})}}","ctx:{renderer,save:{look:npcLook({})}}").replace('let storage={pistol:{revision:1,art},rifle:{revision:1,art}};','let storage={};');
html=html.replace('renderer.render(game.scene,game.camera);','game.renderScene(renderer);').replace('window.fixtureReady=true;','window.fixtureReady=true;window.renderer=renderer;');
if(!html.includes('ruleVersion:'))html=html.replace("return{id:'fixture',","return{ruleVersion:BATTLE_RULES.version,mapVersion:BATTLE_RULES.map.terrain.version,id:'fixture',");
const server=await createServer({root:process.cwd(),cacheDir:resolve('.runtime/adaptive-graphics-vite-cache'),server:{host:'127.0.0.1',port:0},plugins:[{
 name:'adaptive-graphics-fixture',configureServer(vite){vite.middlewares.use('/adaptive-graphics.html',async(req,res,next)=>{try{res.setHeader('Content-Type','text/html');res.end(await vite.transformIndexHtml('/adaptive-graphics.html',html));}catch(error){next(error);}});}
}]});await server.listen();
let browser;const report={passed:false,errors:[],method:'Same local real renderer/assets, OBS left running. Alternating fixed high/adaptive; 6s settle then 6s sampling per phase. Passive RAF/wall timing only: no GPU query, profiler, video or screenshots during sampling.'};
try{
 browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
 const page=await browser.newPage({viewport:{width:1280,height:720}});page.on('pageerror',error=>report.errors.push(error.message));
 await page.goto(server.resolvedUrls.local[0]+'adaptive-graphics.html');await page.waitForFunction(()=>window.fixtureReady,null,{timeout:120000});
 await page.evaluate(async()=>{await window.battleFixture.select('combat');});
 await page.getByRole('button',{name:'마우스 잠금 시작',exact:true}).click();await page.waitForFunction(()=>document.pointerLockElement?.id==='view');
 await page.keyboard.press('KeyV');await page.waitForFunction(()=>battleFixture.game.cameraMode==='first'&&battleFixture.game.weapon.mesh.parent===battleFixture.game.viewRig);
 // Ground-heavy views stress terrain fill rate more than a sky-heavy horizon.
 await page.mouse.move(640,360);await page.mouse.move(640,760);
 report.render=await page.evaluate(async()=>{
  const g=window.battleFixture.game,r=window.renderer,native=g.renderScene.bind(g),phases=[];let active,previous,running=true;
  if(g.controls.adaptiveGraphics!==true)throw Error('Legacy/default controls did not enable frame priority');
  const aspect=g.camera.aspect,wait=ms=>new Promise(done=>setTimeout(done,ms));
  g.renderScene=function(renderer){const start=performance.now();native(renderer);if(active&&start>=active.sampleAt){active.cpu.push(performance.now()-start);active.ratios.push(r.getPixelRatio());active.shadows.push(g.daylight.sun.shadow.mapSize.x);active.tiers.push(g.qualityBudget?.tier??null);active.locked&&=document.pointerLockElement?.id==='view';}};
  function sample(now){if(!running)return;if(active&&now>=active.sampleAt&&previous)active.frames.push(now-previous);previous=now;requestAnimationFrame(sample);}requestAnimationFrame(sample);
  try{
   for(const adaptive of [false,true,false,true]){
    g.controls.graphics='high';g.controls.adaptiveGraphics=adaptive;
    active={adaptive,sampleAt:performance.now()+6000,frames:[],cpu:[],ratios:[],shadows:[],tiers:[],locked:true};phases.push(active);await wait(12000);
   }
  }finally{active=null;running=false;g.renderScene=native;}
  const gl=r.getContext(),pixels=new Uint8Array(r.domElement.width*r.domElement.height*4),hidden=new Uint8Array(pixels.length);
  g.weapon.mesh.visible=true;native(r);gl.readPixels(0,0,r.domElement.width,r.domElement.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
  g.weapon.mesh.visible=false;native(r);gl.readPixels(0,0,r.domElement.width,r.domElement.height,gl.RGBA,gl.UNSIGNED_BYTE,hidden);
  let weaponPixels=0;for(let i=0;i<pixels.length;i+=4)if(Math.abs(pixels[i]-hidden[i])+Math.abs(pixels[i+1]-hidden[i+1])+Math.abs(pixels[i+2]-hidden[i+2])>30)weaponPixels++;
  g.weapon.mesh.visible=true;native(r);
  const q=(a,p)=>[...a].sort((a,b)=>a-b)[Math.ceil(a.length*p)-1];
  return{gunVisible:g.viewmodel.visible,weaponPixels,cameraAspectUnchanged:g.camera.aspect===aspect,selectedQuality:g.controls.graphics,phases:phases.map(p=>({adaptive:p.adaptive,samples:p.frames.length,medianMs:q(p.frames,.5),p95Ms:q(p.frames,.95),maxMs:Math.max(...p.frames),over50:p.frames.filter(v=>v>50).length,cpuP95:q(p.cpu,.95),ratios:[...new Set(p.ratios)],shadows:[...new Set(p.shadows)],tiers:[...new Set(p.tiers)],pointerLockKept:p.locked}))};
 });
 assert.equal(report.render.gunVisible,true);assert.equal(report.render.cameraAspectUnchanged,true);assert.equal(report.render.selectedQuality,'high');
 assert.ok(report.render.weaponPixels>150,'Automatic resizing must keep the actual first-person gun visible');
 for(const phase of report.render.phases){assert.ok(phase.samples>30);assert.equal(phase.pointerLockKept,true);assert.ok(phase.ratios.every(r=>r<=1));assert.ok(phase.shadows.every(s=>s<=2048));if(!phase.adaptive)assert.deepEqual(phase.shadows,[2048]);}
 await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.pointerLockElement);
 await page.evaluate(async()=>{const {openBattleSettings}=await import('/src/game/minigames/battleSettings.js');openBattleSettings(window.battleFixture.game);});
 const checkbox=page.getByRole('checkbox',{name:'화질 자동 조절 · 프레임 우선',exact:true});assert.equal(await checkbox.isChecked(),true);
 await checkbox.uncheck();assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('seoul-island-battle-controls-v1')).adaptiveGraphics),false);
 await checkbox.check();assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('seoul-island-battle-controls-v1')).adaptiveGraphics),true);
 await page.getByRole('button',{name:'완료 · 돌아가기',exact:true}).click();await page.screenshot({path:resolve(output,'first-person.png')});
 assert.deepEqual(report.errors,[]);report.passed=true;console.log(JSON.stringify({passed:true,...report.render}));
}catch(error){report.failure=error.message;process.exitCode=1;console.error(error);}
finally{await browser?.close();await server.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2)+'\n');}
