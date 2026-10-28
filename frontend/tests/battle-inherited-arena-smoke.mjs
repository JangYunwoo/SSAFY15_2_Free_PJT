import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5248';
const output=resolve('.runtime/battle-inherited-arena');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
const report={passed:false,checks:[],errors:[]};
try{
  // Run the actual inherited scenery both without and with the fix.
  for(const fixed of [false,true]){
    const context=await browser.newContext({viewport:{width:1280,height:720}}),page=await context.newPage();
    page.on('pageerror',error=>{report.errors.push(error.message);console.error(error.message);});
    if(!fixed)await page.route('**/src/game/minigames/battleRoyale.js',async route=>{
      const response=await route.fetch(),body=(await response.text()).replace(/if\s*\(this\.arena\)\s*this\.arena\.visible\s*=\s*false;/,'');
      await route.fulfill({response,body});
    });
    await page.goto(base+'/tests/fixtures/battle-rifle.html?manual=1');
    await page.waitForFunction(()=>window.fixtureReady,null,{timeout:90000});
    const result=await page.evaluate(async()=>{
      const {game:g}=rifleFixture;await g.assetsReady;
      if(!g.presentation.ready)throw g.assetError||Error('Battle assets did not load');
      const arena=g.arena,playground=arena.getObjectByName('hongdae-original-playground');
      let visiblePlaygrounds=0;g.scene.traverseVisible(o=>{if(o===playground)visiblePlaygrounds++;});
      const {SurvivalGame}=await import('/src/game/minigames/survival.js');
      const survival=new SurvivalGame({ctx:{},onEnd(){},onFloat(){}});
      const survivalArenaVisible=survival.arena.visible;
      survival.dispose();
      // Frame the offending scenery from the same northern view as the report.
      g.cameraMode='third';g.yaw=0;g.pitch=0;rifleFixture.pause();
      g.camera.position.set(0,3,4);g.camera.lookAt(0,2,-40);g.renderScene(rifleFixture.renderer);
      return {arenaVisible:arena.visible,playgroundExists:!!playground,visiblePlaygrounds,survivalArenaVisible,battleMapVisible:g.presentation.world.group.visible,battleMapAttached:g.presentation.world.group.parent===g.scene};
    });
    assert.equal(result.playgroundExists,true,'Exercise the actual inherited playground');
    assert.equal(result.visiblePlaygrounds,fixed?0:1,'Only the fix hides inherited playground scenery');
    assert.equal(result.arenaVisible,!fixed);
    assert.equal(result.survivalArenaVisible,true,'Standalone survival retains its playground');
    assert.equal(result.battleMapVisible,true);assert.equal(result.battleMapAttached,true);
    await page.screenshot({path:resolve(output,fixed?'after.png':'before.png')});
    report.checks.push({fixed,...result});await context.close();
  }
  assert.deepEqual(report.errors,[]);report.passed=true;
}catch(error){report.failure=error.message;process.exitCode=1;}
finally{await writeFile(resolve(output,'regression.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report));}
