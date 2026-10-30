import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve('../docs/evidence/battle-demo/workbench-w2-practice-w1');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1280,height:720}});
const report={passed:false,kind:'local WebGL fixture; real editor/save callback, training, dialogs and keyboard; no backend writes',checks:[],sizes:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
const nav=name=>page.locator('.battle-workbench').getByRole('navigation').getByRole('button',{name,exact:true});
async function workshop(tab='craft'){await page.evaluate(tab=>battleFixture.game.openWorkshop({tab}),tab);await page.waitForSelector('.battle-workbench');}
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5204')+'/tests/fixtures/battle-royale.html');
  await page.waitForFunction(()=>window.fixtureReady&&!battleFixture.game.workshopLoading,null,{timeout:90000});
  await page.addStyleTag({url:'/fonts/game-fonts.css'});await page.addStyleTag({content:'.fixture-nav{display:none!important}'});await page.evaluate(()=>document.fonts.ready);
  const original=await page.evaluate(()=>JSON.stringify(battleFixture.storage));
  check('three category tabs and one visible preview',await page.getByRole('tab').count()===3&&await page.getByRole('tabpanel').count()===1);
  await page.getByRole('tab',{name:'라이플',exact:true}).click();
  check('rifle preview is the stored artwork, pixel for pixel',await page.getByRole('img',{name:'라이플 저장한 그림 미리보기'}).evaluate(canvas=>JSON.stringify([...canvas.getContext('2d').getImageData(0,0,64,40).data])===JSON.stringify(battleFixture.game.bank.rifle.art.pixels)));
  await page.getByRole('tab',{name:'라이플',exact:true}).press('ArrowRight');
  check('arrow key selects and focuses shotgun',await page.getByRole('tab',{name:'샷건',exact:true}).evaluate(el=>el.getAttribute('aria-selected')==='true'&&document.activeElement===el));
  check('missing saved art has an honest example label',await page.getByRole('tabpanel').getByText('예시 그림',{exact:true}).isVisible());
  await page.getByRole('tab',{name:'샷건',exact:true}).press('Home');check('Home returns to pistol',await page.getByRole('tab',{name:'권총',exact:true}).getAttribute('aria-selected')==='true');
  await page.getByRole('tab',{name:'권총',exact:true}).press('End');check('End selects shotgun',await page.getByRole('tab',{name:'샷건',exact:true}).getAttribute('aria-selected')==='true');
  check('browsing never changes saved art',await page.evaluate(()=>JSON.stringify(battleFixture.storage))===original);
  await page.getByRole('tab',{name:'라이플',exact:true}).click();
  await page.getByRole('button',{name:'그림 편집',exact:true}).click();
  for(const viewport of [{width:1280,height:720},{width:390,height:844}]){
    await page.setViewportSize(viewport);const editor=page.locator('.battle-art-editor');
    check('editor fits '+viewport.width,await editor.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&el.scrollWidth<=el.clientWidth+1;}));
    check('drawing tool targets remain accessible '+viewport.width,await editor.locator('button').evaluateAll(nodes=>nodes.every(el=>el.getBoundingClientRect().height>=44)));
    await page.screenshot({path:resolve(output,'editor-'+viewport.width+'.png')});
  }
  await page.setViewportSize({width:1280,height:720});
  await page.getByRole('button',{name:'계정에 그림 저장',exact:true}).click();await page.waitForSelector('.battle-workbench');
  check('save returns to the same rifle category',await page.getByRole('tab',{name:'라이플',exact:true}).getAttribute('aria-selected')==='true');
  check('existing account save updates revision once',await page.evaluate(()=>battleFixture.storage.rifle.revision===2));
  for(const tab of ['craft','practice']){
    await nav(tab==='craft'?'총 제작':'연습').click();
    for(const [width,height]of [[1920,1080],[1280,720],[844,390],[390,844],[320,640]])for(const scale of [1,2]){
      await page.setViewportSize({width,height});await page.locator('.battle-workbench').evaluate((el,scale)=>{el.style.setProperty('--battle-workbench-scale',scale);el.scrollTop=0;},scale);
      const sample=await page.locator('.battle-workbench').evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,overflow:el.scrollWidth-el.clientWidth,font:getComputedStyle(el).fontFamily,tab:el.dataset.workshopTab};});report.sizes.push({width,height,scale,...sample});
      check(`${tab} ${width} ${scale} stays inside screen`,sample.x>=0&&sample.y>=0&&sample.right<=width+1&&sample.bottom<=height+1&&sample.overflow<=1);
      check(`${tab} ${width} ${scale} keeps Seoul font`,sample.font.includes('Jua'));
      if(scale===1&&[1280,390].includes(width))await page.screenshot({path:resolve(output,`${tab}-${width}.png`)});
    }
  }
  await page.setViewportSize({width:1280,height:720});await page.locator('.battle-workbench').evaluate(el=>el.style.setProperty('--battle-workbench-scale',1));
  check('practice has four activity cards and separate aim test',await page.locator('.battle-practice-card').count()===4&&await page.getByRole('button',{name:'내 감도 찾기 · 에임 테스트',exact:true}).count()===1);
  await page.getByRole('combobox',{name:'연습할 총',exact:true}).selectOption('shotgun');await page.getByRole('combobox',{name:'연습할 총',exact:true}).focus();
  await page.evaluate(()=>{const g=battleFixture.game;g.workshopLoading=true;g.paintWorkshop();});
  check('refresh preserves practice view, category and focused control',await page.evaluate(()=>{const g=battleFixture.game;return g.workshopTab==='practice'&&g.workshopCategory==='shotgun'&&document.activeElement.dataset.workshopFocus==='shooting-category';}));
  check('loading disables training entry',await page.getByRole('button',{name:'내 그림으로 사격 연습',exact:true}).isDisabled());
  await page.evaluate(()=>{const g=battleFixture.game;g.workshopLoading=false;g.paintWorkshop();});
  await page.getByRole('button',{name:'처음이라면 · 튜토리얼',exact:true}).click();check('tutorial opens its existing native dialog',await page.getByRole('dialog').isVisible());await page.keyboard.press('Escape');
  check('tutorial cancel returns to practice choices',await page.locator('.battle-workbench').getAttribute('data-workshop-tab')==='practice');
  await page.getByRole('button',{name:'내 감도 찾기 · 에임 테스트',exact:true}).click();check('aim test keeps its existing introduction',await page.getByRole('dialog').innerText().then(text=>text.includes('감도 찾기')));await page.keyboard.press('Escape');await page.waitForSelector('.battle-workbench');
  await page.getByRole('combobox',{name:'연습할 총',exact:true}).selectOption('rifle');await page.getByRole('button',{name:'내 그림으로 사격 연습',exact:true}).click();
  check('shooting launches the selected saved rifle',await page.evaluate(()=>battleFixture.game.training&&battleFixture.game.me.weapon.category==='rifle'));
  check('training still uses the default A-3 HUD',await page.locator('.battle-hud').getAttribute('data-hud-layout')==='explore');
  await workshop('practice');await page.getByRole('button',{name:'이동·파밍 연습 시작',exact:true}).click();check('movement and loot entry launches its original mode',await page.evaluate(()=>!!battleFixture.game.training.mobility));
  await workshop('practice');await page.getByRole('combobox',{name:'봇 난이도',exact:true}).selectOption('hard');
  check('difficulty uses existing persistence key',await page.evaluate(()=>localStorage.getItem('seoul-island-battle-difficulty-v1')==='hard'));
  await page.evaluate(()=>battleFixture.game.tutorialProgress.save('skip'));await page.getByRole('button',{name:'봇 7명과 한 판 시작',exact:true}).click();
  check('bot entry retains seven bots and empty-hand start',await page.evaluate(()=>{const g=battleFixture.game;return g.snapshot.practice&&g.snapshot.players.filter(p=>p.bot).length===7&&!g.me.weapon;}));
  check('no uncaught browser errors',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack||error);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,sizes:report.sizes.length,failure:report.failure,output}));}
