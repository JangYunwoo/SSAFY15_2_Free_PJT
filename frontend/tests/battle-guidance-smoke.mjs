import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve('../docs/evidence/battle-demo/upgrade-u2-intro-u2-training-u1');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1280,height:720}}),report={passed:false,kind:'local WebGL fixtures; real native dialog/keyboard/Pointer Lock, tutorial actions; synthetic upgrade checkpoint and server frames for layout, no backend writes',checks:[],samples:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));const base=process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5204';
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
const sizes=[{width:1920,height:1080},{width:1280,height:720},{width:844,height:390},{width:390,height:844},{width:320,height:640}];
const settle=()=>page.waitForTimeout(100);
const fonts=async()=>{await page.addStyleTag({url:'/fonts/game-fonts.css'});await page.addStyleTag({content:'.fixture-nav{display:none!important}'});await page.evaluate(()=>document.fonts.ready);};
async function geometry(selector){return page.locator(selector).evaluate(el=>{
 const rect=x=>{const r=x.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height};},overlap=(a,b)=>Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>1&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>1,r=rect(el),overlaps=[];
 for(const x of document.querySelectorAll('.battle-top,.battle-health,.battle-loadout,.battle-tools,.battle-minimap,.battle-zone-label,.battle-connection,.battle-compass,.battle-pickup,.battle-first-guide,.battle-controls-hint,.survival-crosshair,.battle-tutorial-card')){if(x===el||!x.getClientRects().length||getComputedStyle(x).visibility==='hidden')continue;if(overlap(r,rect(x)))overlaps.push(x.className);}
 return {inside:r.x>=0&&r.y>=0&&r.x+r.w<=innerWidth+1&&r.y+r.h<=innerHeight+1,overlaps,noOverflow:el.scrollWidth<=el.clientWidth+1,height:r.h,font:getComputedStyle(el).fontFamily,flow:el.dataset.guidanceFlow};
});}
try{
 await page.goto(base+'/tests/fixtures/battle-tutorial.html?manual=1');await page.waitForFunction(()=>window.fixtureReady,null,{timeout:90000});await fonts();
 const original=await page.evaluate(()=>JSON.stringify(tutorialAudit.bank));
 await page.getByRole('button',{name:'처음이라면 · 튜토리얼',exact:true}).click();const intro=page.locator('.battle-intro-u2');
 check('U-2 entry has four learning rows and the existing actions',await intro.locator('li').count()===4&&await intro.getByRole('button').count()===3);
 check('entry starts on primary action',await intro.getByRole('button',{name:'튜토리얼 시작',exact:true}).evaluate(el=>el===document.activeElement));
 await page.keyboard.press('ArrowDown');check('arrow key moves to aim test',/감도 찾기/.test(await page.evaluate(()=>document.activeElement.textContent)));
 for(const size of sizes){await page.setViewportSize(size);for(const scale of [1,2]){
  await intro.evaluate((el,scale)=>el.style.setProperty('--battle-guidance-scale',scale),scale);
  const metrics=await intro.evaluate(el=>{const r=el.getBoundingClientRect(),body=el.querySelector('.battle-intro-content');return {inside:r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,noOverflow:el.scrollWidth<=el.clientWidth+1&&body.scrollWidth<=body.clientWidth+1,bodyHeight:body.clientHeight};});
  check(`intro ${size.width} ${scale} fits with readable body`,metrics.inside&&metrics.noOverflow&&metrics.bodyHeight>=64);
  for(const button of await intro.getByRole('button').all()){await button.scrollIntoViewIfNeeded();assert.ok(await button.evaluate(el=>{const r=el.getBoundingClientRect(),d=el.closest('dialog').getBoundingClientRect();return r.height>=44&&r.top>=d.top&&r.bottom<=d.bottom+1;}));}
  if(scale===1&&[1280,390].includes(size.width)){await intro.locator('.battle-intro-content').evaluate(el=>el.scrollTop=0);await page.screenshot({path:resolve(output,'intro-'+size.width+'.png')});}
 }}
 await page.setViewportSize({width:1280,height:720});await intro.evaluate(el=>el.style.setProperty('--battle-guidance-scale',1));
 for(let i=0;i<15;i++){await page.keyboard.press('Tab');assert.ok(await intro.evaluate(el=>el.contains(document.activeElement)));}check('entry retains Tab focus',true);
 await page.keyboard.press('Escape');await intro.waitFor({state:'detached'});check('cancel returns to practice without completing tutorial',await page.locator('.battle-workbench[data-workshop-tab=practice]').isVisible()&&await page.evaluate(()=>tutorialAudit.game.tutorialProgress.status==='new'));
 await page.getByRole('button',{name:'처음이라면 · 튜토리얼',exact:true}).click();await page.getByRole('button',{name:'튜토리얼 시작',exact:true}).click();
 await page.waitForFunction(()=>document.pointerLockElement?.id==='view');check('tutorial start keeps real pointer capture',true);
 await page.evaluate(()=>tutorialAudit.step(1));await page.mouse.move(900,360);await page.waitForTimeout(90);await page.evaluate(()=>tutorialAudit.step(3));
 await page.waitForFunction(()=>tutorialAudit.game.training.step.id==='move');
 check('U-1 card shows actual ten-step progress',await page.locator('.battle-training-u1 .battle-tutorial-track>span').count()===10&&await page.locator('.battle-training-u1 [role=progressbar]').getAttribute('aria-valuenow')==='1');
 await page.evaluate(async()=>{const g=tutorialAudit.game;const {rebindBattleAction}=await import('/src/game/minigames/battleControls.js');rebindBattleAction(g.controls,'forward','KeyI');g.persistControls();});
 check('movement hint uses the remapped key',/\[I\]/.test(await page.locator('.battle-training-u1').innerText()));
 await page.evaluate(()=>tutorialAudit.game.releaseLook());await settle();
 // Geometry checkpoints render the unlocked game HUD, rather than testing through the pause scrim.
 await page.evaluate(()=>{const g=tutorialAudit.game;g.menuPanel?.remove();g.menuPanel=null;g.localMenu=false;g.hudPaintAt=0;g.paintHud();});
 for(const layout of ['spread','combat','explore']){await page.evaluate(layout=>{tutorialAudit.game.controls.hudLayout=layout;tutorialAudit.game.persistControls();},layout);for(const size of sizes){await page.setViewportSize(size);for(const scale of [1,2]){
  await page.locator('.battle-training-u1').evaluate((el,scale)=>el.style.setProperty('--battle-guidance-scale',scale),scale);await settle();const metrics=await geometry('.battle-training-u1');report.samples.push({kind:'training',layout,size,scale,...metrics});
  check(`training ${layout} ${size.width} ${scale} avoids HUD and aim`,metrics.inside&&metrics.noOverflow&&metrics.overlaps.length===0&&metrics.font.includes('Jua'));
  if(layout==='explore'&&scale===1&&[1280,390].includes(size.width))await page.screenshot({path:resolve(output,'training-'+size.width+'.png')});
 }}}
 await page.setViewportSize({width:1280,height:720});
 // Set a deterministic authored tutorial checkpoint, then use real upgrade actions and inputs.
 report.checkpoint=await page.evaluate(()=>{const g=tutorialAudit.game,t=g.training,p=t.room.players[0];g.controls.hudLayout='explore';g.persistControls();t.index=8;p.x=0;p.z=96;t.action('pickup',101);t.enterStep();t.notify();g.receiveBattle(t.room);g.openUpgrade();g.hudPaintAt=0;g.paintHud();return {gun:p.weapon?.category,choices:p.choices,menu:g.localMenu};});
 check('upgrade checkpoint has a held gun and three real local choices',report.checkpoint.gun==='rifle'&&report.checkpoint.choices.length===3&&!report.checkpoint.menu);
 await page.locator('.battle-upgrade-u2').waitFor();check('tutorial upgrade has no deadline or automatic selection',/시간 제한 없음/.test(await page.locator('.battle-upgrade-u2').innerText())&&!/초 후.*자동/s.test(await page.locator('.battle-upgrade-u2').innerText()));
 for(const layout of ['spread','combat','explore']){await page.evaluate(layout=>{tutorialAudit.game.controls.hudLayout=layout;tutorialAudit.game.persistControls();},layout);for(const size of sizes){await page.setViewportSize(size);for(const scale of [1,2]){
  await page.locator('.battle-upgrade-u2').evaluate((el,scale)=>el.style.setProperty('--battle-guidance-scale',scale),scale);await page.locator('.battle-training-u1').evaluate((el,scale)=>el.style.setProperty('--battle-guidance-scale',scale),scale);await settle();
  const metrics=await geometry('.battle-upgrade-u2');report.samples.push({kind:'combined',layout,size,scale,...metrics});check(`upgrade and guide ${layout} ${size.width} ${scale} avoid HUD and aim`,metrics.inside&&metrics.noOverflow&&metrics.overlaps.length===0&&metrics.height>=64);
  for(const button of await page.locator('.battle-upgrade-u2 button').all()){await button.scrollIntoViewIfNeeded();assert.ok(await button.evaluate(el=>el.getBoundingClientRect().height>=44));}
  if(layout==='explore'&&scale===1&&[1280,390].includes(size.width))await page.screenshot({path:resolve(output,'upgrade-training-'+size.width+'.png')});
 }}}
 await page.setViewportSize({width:1280,height:720});await page.evaluate(()=>{const g=tutorialAudit.game;for(let i=0;i<240;i++)g.training.tick(.05,{x:0,z:0,yaw:0,pitch:0,fire:false});g.receiveBattle(g.training.room);});
 check('waiting never advances tutorial upgrade',await page.evaluate(()=>tutorialAudit.game.training.step.id==='upgrade'&&tutorialAudit.game.me.choices.length===3));
 await page.locator('.battle-upgrade-u2 .battle-upgrade-fold').click();check('fold preserves the current tutorial token',await page.evaluate(()=>!tutorialAudit.game.upgradePanel&&tutorialAudit.game.me.choices.length===3));
 await page.evaluate(()=>{tutorialAudit.game.closedUpgrade=null;tutorialAudit.game.showUpgrade();});await page.locator('.battle-upgrade-u2').waitFor();
 await page.locator('.battle-upgrade-u2').getByRole('button',{name:/\[2\] 장전/}).click();await page.evaluate(()=>{const g=tutorialAudit.game;g.training.observe({interactive:true,yaw:g.yaw,pitch:g.pitch});g.receiveBattle(g.training.room);});check('explicit choice applies and advances training',await page.evaluate(()=>tutorialAudit.game.training.step.id==='zone'&&tutorialAudit.game.me.weapon.mods.reload===1));
 check('tutorial never writes match endpoints or stored artwork',await page.evaluate(()=>tutorialAudit.calls.practice===0&&tutorialAudit.calls.create===0&&JSON.stringify(tutorialAudit.bank))===original);
 await page.evaluate(()=>tutorialAudit.game.openWorkshop({tab:'practice'}));check('leaving removes guide and layout observer',await page.locator('.battle-training-u1,.battle-guidance-safe').count()===0&&await page.evaluate(()=>tutorialAudit.game.guidanceLayout===null));
 // A normal server-shaped upgrade frame keeps the server countdown and token protocol.
 await page.goto(base+'/tests/fixtures/battle-royale.html');await page.waitForFunction(()=>window.fixtureReady,null,{timeout:90000});await fonts();await page.evaluate(()=>battleFixture.select('upgrade'));
 await settle();const tray=page.locator('.battle-upgrade-u2');check('wide default uses U-2 horizontal choices',await tray.getAttribute('data-guidance-flow')==='row');
 await tray.getByRole('button',{name:/\[2\] 장전/}).focus();await page.evaluate(()=>{window.stableTray=battleFixture.game.upgradePanel;battleFixture.game.me.upgradeMs=3500;battleFixture.game.hudPaintAt=0;battleFixture.game.paintHud();});
 check('server deadline updates without replacing focused choices',/3.5초 후 첫 항목 자동 적용/.test(await tray.innerText())&&await page.evaluate(()=>battleFixture.game.upgradePanel===stableTray&&document.activeElement.getAttribute('aria-label')?.includes('[2]')));
 await tray.getByRole('button',{name:/\[2\] 장전/}).click();check('choice sends the original upgrade token once',await page.evaluate(()=>battleFixture.sent.filter(x=>Array.isArray(x)&&x[0]==='upgrade').length===1&&battleFixture.sent.find(x=>Array.isArray(x)&&x[0]==='upgrade')[2].token==='offered'));
 check('no uncaught browser errors',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack||error);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,samples:report.samples.length,failure:report.failure}));}
