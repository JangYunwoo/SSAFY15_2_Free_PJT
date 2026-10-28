import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

// Run from frontend. Uses real Three/WebGL/assets; the room is a local fixture.
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve(process.env.BATTLE_FRAME_OUTPUT||'.runtime/battle-frame-preparation');
await mkdir(output,{recursive:true});
let html=await readFile('tests/fixtures/battle-royale.html','utf8');
if(!html.includes('import {BATTLE_RULES}'))html=html.replace("import * as THREE from 'three';","import * as THREE from 'three';import {BATTLE_RULES} from '/src/game/minigames/battleModel.js';");
html=html.replace("ctx:{save:{look:npcLook({})}}","ctx:{renderer,save:{look:npcLook({})}}");
html=html.replace('let storage={pistol:{revision:1,art},rifle:{revision:1,art}};','let storage={};');
html=html.replace('renderer.render(game.scene,game.camera);','game.renderScene(renderer);');
html=html.replace('window.fixtureReady=true;','window.fixtureReady=true;window.renderer=renderer;');
if(!html.includes('ruleVersion:'))html=html.replace("return{id:'fixture',","return{ruleVersion:BATTLE_RULES.version,mapVersion:BATTLE_RULES.map.terrain.version,id:'fixture',");
const server=await createServer({root:process.cwd(),cacheDir:resolve('.runtime/frame-smoke-vite-cache'),server:{host:'127.0.0.1',port:0},plugins:[{
  name:'battle-frame-fixture',configureServer(vite){vite.middlewares.use('/frame-preparation.html',async(req,res,next)=>{
    try{res.setHeader('Content-Type','text/html');res.end(await vite.transformIndexHtml('/frame-preparation.html',html));}catch(error){next(error);}
  });}
}]});
await server.listen();
let browser;const report={passed:false,errors:[],trials:[]};
try{
  browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
  for(let trial=0;trial<3;trial++){
    const page=await browser.newPage({viewport:{width:1280,height:720}});
    page.on('pageerror',error=>report.errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0]+'frame-preparation.html');
    await page.waitForFunction(()=>window.fixtureReady,null,{timeout:120000});
    const result=await page.evaluate(async()=>{
      const {game:g,select,frame}=window.battleFixture,r=window.renderer;
      await select('empty');if(g.state!=='play')throw Error('Room fixture rejected: '+g.error);
      g.cameraMode='first';g.pose(.016,0,false);
      const frames=n=>new Promise(done=>{let i=0;function next(){if(++i>=n)done();else requestAnimationFrame(next);}requestAnimationFrame(next);});
      await frames(60);
      const initialGeometries=r.info.memory.geometries;
      const gl=r.getContext(),original=gl.getProgramInfoLog,nativeRender=g.renderScene.bind(g),samples=[];let lazyQueries=0;
      gl.getProgramInfoLog=function(...args){lazyQueries++;return original.apply(this,args);};
      g.renderScene=function(renderer){const start=performance.now();nativeRender(renderer);samples.push(performance.now()-start);};
      const room=frame();room.players[0].weapon={id:'first-rifle',category:'rifle',magazine:24,mods:{}};
      room.players[0].guns=[room.players[0].weapon,null];room.players[0].ammo.rifle=72;
      g.receiveBattle(room);await frames(30);const first=samples.splice(0);
      const gunQueries=lazyQueries,gunGeometries=r.info.memory.geometries;
      const position=g.camera.position.clone().add(g.camera.getWorldDirection(g.camera.position.clone()).multiplyScalar(2));
      g.presentation.fx.spawn('muzzle_flash',position,{duration:1000});await frames(30);
      const firstEffectQueries=lazyQueries-gunQueries,effectGeometries=r.info.memory.geometries-gunGeometries;
      gl.getProgramInfoLog=original;await frames(180);samples.splice(0);await frames(600);const steady=samples.splice(0);g.renderScene=nativeRender;
      return{state:g.state,firstPerson:g.firstPerson,gunVisible:g.viewmodel.visible,lazyQueries:gunQueries,firstEffectQueries,effectGeometries,newGeometries:gunGeometries-initialGeometries,first,steady,warmup:g.presentation.graphicsWarmup,shaderErrors:r.debug.checkShaderErrors,glError:gl.getError(),quality:g.qualityApplied,calls:r.info.render.calls,triangles:r.info.render.triangles};
    });
    report.trials.push(result);
    assert.equal(result.state,'play');assert.equal(result.firstPerson,true);assert.equal(result.gunVisible,true);
    assert.equal(result.lazyQueries,0,'First gun use must not run deferred blocking shader diagnostics');
    assert.equal(result.warmup.gpuPrepared,true,'Readiness must include completion of an actual GPU draw');
    assert.equal(result.newGeometries,0,'Arms and sights must be uploaded before first gun pickup');
    assert.equal(result.firstEffectQueries,0,'First combat effect must not trigger deferred shader reflection');
    assert.equal(result.effectGeometries,0,'First muzzle flash must use an uploaded plane buffer');
    assert.equal(result.shaderErrors,true,'Shader diagnostics must remain enabled');
    assert.equal(result.glError,0,'GPU preparation must leave a valid WebGL state');
    await page.screenshot({path:resolve(output,`first-person-${trial}.png`)});await page.close();
  }
  assert.deepEqual(report.errors,[]);report.passed=true;
  console.log(JSON.stringify({passed:true,trials:report.trials.map(t=>({firstMaxMs:Math.max(...t.first),steadyMeanMs:t.steady.reduce((a,b)=>a+b,0)/t.steady.length,lazyQueries:t.lazyQueries,quality:t.quality}))}));
}catch(error){report.failure=error.message;process.exitCode=1;console.error(error);}
finally{await browser?.close();await server.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2)+'\n');}
