import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve('.runtime/ec2-battle/world-render-fix');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1280,height:720}}),report={passed:false,errors:[],views:[]};
page.on('pageerror',error=>report.errors.push(error.message));
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5221')+'/tests/fixtures/battle-rifle.html?manual=1');
  await page.waitForFunction(()=>window.fixtureReady,null,{timeout:90000});await page.evaluate(()=>rifleFixture.game.viewmodel.ready);
  for(const category of ['rifle','pistol','shotgun'])for(const scoped of [false,true]){
    const result=await page.evaluate(async({category,scoped})=>{
      const {renderMinigameScene}=await import('/src/game/minigameRendering.js'),f=rifleFixture,g=f.game,r=f.renderer;
      f.start(false,category);g.controls.weaponSway=0;g.setScoped(scoped);for(let i=0;i<30;i++)g.pose(.016,0,false);f.pause();
      const gl=r.getContext(),width=gl.drawingBufferWidth,height=gl.drawingBufferHeight,a=new Uint8Array(width*height*4),b=new Uint8Array(a.length);
      g.weapon.mesh.visible=true;renderMinigameScene(r,g);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,a);
      g.weapon.mesh.visible=false;renderMinigameScene(r,g);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,b);
      let weaponPixels=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>30)weaponPixels++;
      g.weapon.mesh.visible=true;renderMinigameScene(r,g);return {category,scoped,weaponPixels};
    },{category,scoped});
    report.views.push(result);await page.screenshot({path:resolve(output,category+(scoped?'-ads':'-first')+'.png')});
    assert.ok(result.weaponPixels>150,`${category} ${scoped?'ADS':'first-person'} must draw actual gun pixels through the island render entry: ${result.weaponPixels}`);
  }
  report.quality=await page.evaluate(async()=>{
    const {renderMinigameScene}=await import('/src/game/minigameRendering.js'),{game:g,renderer:r}=rifleFixture;
    g.qualityApplied=null;g.controls.graphics='low';r.setPixelRatio(1.5);r.shadowMap.enabled=true;renderMinigameScene(r,g);
    return {ratio:r.getPixelRatio(),shadows:r.shadowMap.enabled,quality:g.qualityApplied};
  });
  assert.ok(report.quality.ratio<=.75);assert.equal(report.quality.shadows,false);assert.equal(report.quality.quality,'low');
  report.fallback=await page.evaluate(async()=>{
    const {renderMinigameScene}=await import('/src/game/minigameRendering.js'),scene={},camera={};let calls=0;
    renderMinigameScene({render(s,c){if(s===scene&&c===camera)calls++;}},{scene,camera});return calls;
  });assert.equal(report.fallback,1);assert.deepEqual(report.errors,[]);report.passed=true;console.log(JSON.stringify(report));
}catch(error){report.failure=error.message;process.exitCode=1;console.error(error.message);}
finally{await writeFile(resolve(output,'browser-report.json'),JSON.stringify(report,null,2));await browser.close();}
