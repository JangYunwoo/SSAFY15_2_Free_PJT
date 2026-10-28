import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve('../docs/evidence/battle-demo/hud-layout-a');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1280,height:720}});
const report={passed:false,kind:'local WebGL fixture and native settings dialog; no backend writes',checks:[],layouts:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
const url=(process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5203')+'/tests/fixtures/battle-royale.html';
async function enter(){
  await page.goto(url);await page.waitForFunction(()=>window.fixtureReady,null,{timeout:90000});
  await page.addStyleTag({url:'/fonts/game-fonts.css'});await page.addStyleTag({content:'.fixture-nav{display:none!important}'});
  await page.evaluate(async()=>{await document.fonts.load('18px Jua');await document.fonts.load('16px "Gowun Dodum"');await battleFixture.select('combat');});
  await page.waitForSelector('.battle-hud');
}
async function settings(){
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'조작 · 감도 설정',exact:true}).click();
  return page.locator('dialog.battle-settings');
}
async function rects(){return page.evaluate(()=>{
  const root=document.querySelector('.battle-hud'),box=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
  const names=['battle-top','battle-minimap','battle-zone-label','battle-compass','battle-health','battle-loadout','battle-tools','battle-connection'];
  return {viewport:[innerWidth,innerHeight],layout:root.dataset.hudLayout,rects:Object.fromEntries(names.map(name=>[name,box(root.querySelector('.'+name))])),font:getComputedStyle(root).fontFamily,healthColor:getComputedStyle(root.querySelector('.battle-health')).backgroundColor};
});}
function overlaps(a,b){return Math.min(a.right,b.right)-Math.max(a.x,b.x)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>2;}
try{
  await enter();
  check('fresh profile defaults to A-3',await page.locator('.battle-hud').getAttribute('data-hud-layout')==='explore');
  let dialog=await settings();
  check('all three descriptive native radio options are available',await dialog.getByRole('radio').count()===3);
  check('selected layout receives initial keyboard focus',await dialog.getByRole('radio',{name:'A-3 탐색 우선형',exact:true}).evaluate(el=>el===document.activeElement));
  await dialog.getByRole('radio',{name:'A-1 기본 분산형',exact:true}).check();
  check('selection applies behind modal immediately',await page.locator('.battle-hud').getAttribute('data-hud-layout')==='spread');
  await dialog.getByRole('radio',{name:'A-1 기본 분산형',exact:true}).press('ArrowRight');
  check('arrow key selects A-2',await dialog.getByRole('radio',{name:'A-2 전투 집중형',exact:true}).isChecked());
  check('arrow key applies A-2 immediately',await page.locator('.battle-hud').getAttribute('data-hud-layout')==='combat');
  for(let i=0;i<35;i++){await page.keyboard.press('Tab');check('modal keeps keyboard focus '+i,await dialog.evaluate(el=>el.contains(document.activeElement)));}
  await page.setViewportSize({width:390,height:844});await dialog.locator('.battle-layout-settings').scrollIntoViewIfNeeded();
  await page.screenshot({path:resolve(output,'settings-390.png')});
  check('settings has no horizontal overflow at 390px',await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.setViewportSize({width:1280,height:720});await dialog.locator('.battle-layout-settings').scrollIntoViewIfNeeded();
  await page.screenshot({path:resolve(output,'settings-1280.png')});
  for(const [id,name] of [['spread','A-1 기본 분산형'],['combat','A-2 전투 집중형'],['explore','A-3 탐색 우선형']]){
    await dialog.getByRole('radio',{name,exact:true}).check();
    check(name+' saved to existing profile',await page.evaluate(id=>JSON.parse(localStorage.getItem('seoul-island-battle-controls-v1')).hudLayout===id,id));
    await enter();
    check(name+' survives page reload and HUD recreation',await page.locator('.battle-hud').getAttribute('data-hud-layout')===id);
    // Hide optional first-match coaching for the layout matrix, then check it separately below.
    await page.evaluate(()=>{battleFixture.game.onboarding.setEnabled(false);battleFixture.game.hudPaintAt=0;battleFixture.game.paintHud();});
    for(const viewport of [{width:1920,height:1080},{width:1280,height:720},{width:1024,height:768},{width:844,height:390},{width:390,height:844},{width:320,height:640},{width:2560,height:1080}]){
      await page.setViewportSize(viewport);await page.waitForTimeout(80);
      const sample=await rects();report.layouts.push(sample);
      for(const [name,r] of Object.entries(sample.rects))check(`${id} ${viewport.width}x${viewport.height} ${name} inside viewport`,r.x>=-1&&r.y>=-1&&r.right<=viewport.width+1&&r.bottom<=viewport.height+1);
      const entries=Object.entries(sample.rects);
      for(let a=0;a<entries.length;a++)for(let b=a+1;b<entries.length;b++)check(`${id} ${viewport.width} ${entries[a][0]} separate from ${entries[b][0]}`,!overlaps(entries[a][1],entries[b][1]));
      check(`${id} ${viewport.width} Seoul Island font and cream panel`,sample.font.includes('Jua')&&sample.healthColor==='rgb(255, 250, 234)');
      if([1920,390].includes(viewport.width))await page.screenshot({path:resolve(output,`${id}-${viewport.width}.png`)});
    }
    await page.setViewportSize({width:1280,height:720});dialog=await settings();
  }
  await dialog.getByRole('radio',{name:'A-1 기본 분산형',exact:true}).check();
  await dialog.getByRole('button',{name:'조작·화면 기본값',exact:true}).click();
  dialog=page.locator('dialog.battle-settings');
  check('reset applies and selects A-3',await dialog.getByRole('radio',{name:'A-3 탐색 우선형',exact:true}).isChecked()&&await page.locator('.battle-hud').getAttribute('data-hud-layout')==='explore');
  await dialog.evaluate(el=>{el.scrollTop=0;});await page.screenshot({path:resolve(output,'settings-default-1280.png')});
  await dialog.getByRole('button',{name:'완료 · 돌아가기',exact:true}).click();
  await page.getByRole('button',{name:'계속하기',exact:true}).click();
  await page.evaluate(()=>{const g=battleFixture.game;g.me.hp=20;g.me.reloadMs=1000;g.hudPaintAt=0;g.paintHud();});
  check('low-health warning preserves number and redundant state',await page.locator('.battle-health').evaluate(el=>el.classList.contains('is-low')&&el.textContent.includes('20 / 100')));
  check('reload progress remains visible in weapon region',await page.locator('.battle-action-state').innerText().then(text=>text.includes('장전 중')));
  await page.screenshot({path:resolve(output,'explore-low-health-reload.png')});
  await page.evaluate(()=>battleFixture.game.toggleBattleHelp());
  check('help stays available after layout changes',await page.locator('.battle-controls-hint').isVisible());
  await page.evaluate(()=>battleFixture.game.toggleBattleHelp());
  await page.keyboard.press('m');
  check('map still expands in the chosen layout',await page.locator('.battle-hud').evaluate(el=>el.classList.contains('battle-map-large')&&el.dataset.hudLayout==='explore'&&el.querySelector('.battle-minimap').getBoundingClientRect().width>300));
  await page.keyboard.press('m');
  check('no uncaught browser errors',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack||error);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,samples:report.layouts.length,output,failure:report.failure}));}
