import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve('../docs/evidence/battle-demo/menu-s1-settings-s3');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1280,height:720}});
const report={passed:false,kind:'local WebGL fixture; native modal, real settings persistence and keyboard; no backend writes or physical gamepad',checks:[],sizes:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
const base=process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5204';
const dialog=page.locator('.battle-settings-s3');
async function enter(){
  await page.goto(base+'/tests/fixtures/battle-royale.html');await page.waitForFunction(()=>window.fixtureReady,null,{timeout:90000});
  await page.addStyleTag({url:'/fonts/game-fonts.css'});await page.addStyleTag({content:'.fixture-nav{display:none!important}'});await page.evaluate(()=>document.fonts.ready);
  await page.evaluate(()=>battleFixture.select('combat'));await page.keyboard.press('Escape');
}
const open=()=>page.getByRole('button',{name:'조작 · 감도 설정',exact:true}).click();
const setRange=async(name,value)=>{await dialog.getByRole('slider',{name,exact:true}).evaluate((el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));},value);};
const categories=['화면·HUD','조작·감도','편의·접근성','키 설정'];
try{
  await enter();const menu=page.locator('.battle-menu-s1');
  check('live match menu warns that play continues',/경기는 계속.*피해/s.test(await menu.locator('.battle-menu-notice').innerText()));
  check('continue receives initial focus',await page.getByRole('button',{name:'계속하기',exact:true}).evaluate(el=>el===document.activeElement));
  await page.keyboard.press('ArrowDown');check('menu arrow focuses settings',await page.getByRole('button',{name:'조작 · 감도 설정',exact:true}).evaluate(el=>el===document.activeElement));
  await page.keyboard.press('End');await page.keyboard.press('Tab');check('menu traps forward Tab',await page.getByRole('button',{name:'계속하기',exact:true}).evaluate(el=>el===document.activeElement));
  await open();check('all four categories and one detail panel',await dialog.getByRole('tab').count()===4&&await dialog.getByRole('tabpanel').count()===1);
  check('default A-3 remains selected',await dialog.getByRole('radio',{name:'A-3 탐색 우선형',exact:true}).isChecked());
  await dialog.getByRole('radio',{name:'A-1 기본 분산형',exact:true}).check();
  check('HUD changes immediately',await page.locator('.battle-hud').getAttribute('data-hud-layout')==='spread');
  await dialog.getByRole('tab',{name:'화면·HUD',exact:true}).focus();await page.keyboard.press('ArrowDown');
  check('sidebar keyboard selects controls and focuses tab',await dialog.getByRole('tab',{name:'조작·감도',exact:true}).evaluate(el=>el===document.activeElement&&el.getAttribute('aria-selected')==='true'));
  await setRange('마우스 감도','.823');check('precise sensitivity is retained',await page.evaluate(()=>battleFixture.game.controls.sensitivity===.823));
  await dialog.getByRole('combobox',{name:'감도 기준',exact:true}).selectOption('cm360');
  check('physical mode replaces relative sensitivity',await dialog.getByRole('spinbutton',{name:'한 바퀴 회전 거리 · cm',exact:true}).isVisible()&&await dialog.getByRole('slider',{name:'마우스 감도',exact:true}).count()===0);
  await dialog.getByRole('spinbutton',{name:'한 바퀴 회전 거리 · cm',exact:true}).fill('52');
  await dialog.getByRole('tab',{name:'편의·접근성',exact:true}).click();
  await setRange('피격 시 화면 흔들림','0');await dialog.getByRole('checkbox',{name:'방향 소리 자막',exact:true}).check();
  check('range-only ammo preference stays absent in network match',await dialog.locator('.battle-training-settings').count()===0);
  await dialog.getByRole('tab',{name:'키 설정',exact:true}).click();
  await dialog.getByRole('combobox',{name:'앞으로 키',exact:true}).selectOption('KeyI');await dialog.getByRole('combobox',{name:'줍기 키',exact:true}).selectOption('KeyI');
  check('duplicate binding is rejected with explanation',await dialog.getByRole('combobox',{name:'줍기 키',exact:true}).inputValue()==='KeyE'&&/사용/.test(await dialog.locator('.battle-settings-message').innerText()));
  for(let i=0;i<32;i++){await page.keyboard.press('Tab');assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)));}
  check('settings traps keyboard focus over every visible control',true);
  check('all categories save to existing profile',await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('seoul-island-battle-controls-v1'));return s.hudLayout==='spread'&&s.sensitivity===.823&&s.sensitivityMode==='cm360'&&s.targetCm360===52&&s.cameraShake===0&&s.audioCaptions&&s.bindings.forward==='KeyI';}));
  await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});check('Escape closes only settings',await menu.isVisible());
  check('focus returns to menu settings button',await page.getByRole('button',{name:'조작 · 감도 설정',exact:true}).evaluate(el=>el===document.activeElement));
  await page.evaluate(()=>{const g=battleFixture.game;g.connection='offline';g.connectionLostAt=Date.now();g.paintConnection();});
  await open();await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  check('connection recovery controls do not break focus return',await page.getByRole('button',{name:'조작 · 감도 설정',exact:true}).evaluate(el=>el===document.activeElement));
  await enter();await open();check('saved HUD survives reload',await dialog.getByRole('radio',{name:'A-1 기본 분산형',exact:true}).isChecked());
  for(const viewport of [{width:1920,height:1080},{width:1280,height:720},{width:844,height:390},{width:390,height:844},{width:320,height:640}]){
    await page.setViewportSize(viewport);
    for(const scale of [1,2]){
      await dialog.evaluate((el,scale)=>el.style.setProperty('--battle-menu-scale',scale),scale);
      for(const category of categories){
        await dialog.getByRole('tab',{name:category,exact:true}).click();
        const metrics=await dialog.evaluate(el=>{
          const r=el.getBoundingClientRect(),body=el.querySelector('.battle-settings-fields'),done=el.querySelector('.battle-primary').getBoundingClientRect();
          return {inside:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,noOverflow:el.scrollWidth<=el.clientWidth+1&&body.scrollWidth<=body.clientWidth+1,detailHeight:body.clientHeight,footerVisible:done.top>=r.top&&done.bottom<=r.bottom+1,font:getComputedStyle(el).fontFamily,targets:[...el.querySelectorAll('button')].filter(x=>x.getClientRects().length).every(x=>x.getBoundingClientRect().height>=44)};
        });
        report.sizes.push({viewport,scale,category,...metrics});
        check(`${viewport.width} ${scale} ${category} fits with accessible footer`,metrics.inside&&metrics.noOverflow&&metrics.footerVisible&&metrics.detailHeight>=64&&metrics.targets&&metrics.font.includes('Jua'));
      }
      await dialog.getByRole('tab',{name:'화면·HUD',exact:true}).click();
      if(scale===1&&[1280,390].includes(viewport.width))await page.screenshot({path:resolve(output,'settings-'+viewport.width+'.png')});
      await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
      await menu.evaluate((el,scale)=>el.style.setProperty('--battle-menu-scale',scale),scale);
      check(`menu ${viewport.width} ${scale} fits`,await menu.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&el.scrollWidth<=el.clientWidth+1;}));
      await menu.getByRole('button').last().scrollIntoViewIfNeeded();
      check(`menu ${viewport.width} ${scale} last action reachable`,await menu.getByRole('button').last().evaluate(el=>{const r=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();return r.top>=p.top&&r.bottom<=p.bottom+1;}));
      check(`menu ${viewport.width} ${scale} HUD cannot cover actions`,await menu.getByRole('button').last().evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===el||el.contains(hit);}));
      if(scale===1&&[1280,390].includes(viewport.width)){await menu.evaluate(el=>el.scrollTop=0);await page.screenshot({path:resolve(output,'menu-'+viewport.width+'.png')});}
      await open();
    }
  }
  await page.setViewportSize({width:1280,height:720});await dialog.evaluate(el=>el.style.setProperty('--battle-menu-scale',1));
  await dialog.getByRole('tab',{name:'키 설정',exact:true}).click();await dialog.getByRole('button',{name:'조작·화면 기본값',exact:true}).click();
  check('reset preserves category',await dialog.getByRole('tab',{name:'키 설정',exact:true}).getAttribute('aria-selected')==='true');
  check('reset restores keys and A-3 profile',await page.evaluate(()=>battleFixture.game.controls.hudLayout==='explore'&&battleFixture.game.controls.bindings.forward==='KeyW'));
  await dialog.getByRole('tab',{name:'조작·감도',exact:true}).click();
  await page.evaluate(()=>{battleFixture.originalPersist=battleFixture.game.persistControls;battleFixture.game.persistControls=()=>false;});
  await setRange('마우스 감도','.9');check('storage denial reports session-only application',/이번 세션.*저장.*사용할 수 없/s.test(await dialog.locator('.battle-settings-message').innerText()));
  await page.evaluate(()=>battleFixture.game.persistControls=battleFixture.originalPersist);
  await dialog.getByRole('button',{name:'완료 · 돌아가기',exact:true}).click();await page.getByRole('button',{name:'계속하기',exact:true}).click();
  check('continue dismisses menu and resumes input ownership',await menu.count()===0&&await page.evaluate(()=>!battleFixture.game.localMenu));
  // Ordinary range exposes its existing local preference through the convenience section.
  await page.evaluate(()=>battleFixture.game.startTraining('rifle'));await page.evaluate(()=>battleFixture.game.pauseFirstPerson());await open();
  await dialog.getByRole('tab',{name:'편의·접근성',exact:true}).click();await dialog.getByRole('checkbox',{name:'무한 예비 탄약',exact:true}).check();
  check('range-only ammo setting still applies and explains reload',await page.evaluate(()=>battleFixture.game.training.infiniteAmmo)&&/장전/.test(await dialog.locator('.battle-training-setting-help').innerText()));
  check('no uncaught browser errors',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack||error);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,sizes:report.sizes.length,failure:report.failure}));}
