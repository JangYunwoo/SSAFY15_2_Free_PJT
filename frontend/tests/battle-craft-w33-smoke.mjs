import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve('.runtime/battle-craft-w33');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1280,height:720}});
const report={passed:false,kind:'Local WebGL fixture with real editor and training; account storage stays inside the fixture',checks:[],sizes:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
const tab=name=>page.getByRole('tab',{name,exact:true});
const selected=()=>page.getByRole('tabpanel');
const reopen=async()=>{await page.evaluate(()=>battleFixture.game.openWorkshop({tab:'craft'}));await page.waitForFunction(()=>!battleFixture.game.workshopLoading);};

try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5242')+'/tests/fixtures/battle-royale.html');
  await page.waitForFunction(()=>window.fixtureReady&&!battleFixture.game.workshopLoading,null,{timeout:90000});
  await page.addStyleTag({url:'/fonts/game-fonts.css'});await page.addStyleTag({content:'.fixture-nav{display:none!important}'});await page.evaluate(()=>document.fonts.ready);
  const rules=await page.evaluate(async()=>Object.entries((await import('/src/game/minigames/battleModel.js')).BATTLE_RULES.categories));
  const original=await page.evaluate(()=>JSON.stringify(battleFixture.storage));
  check('craft uses the M2-3 main navigation',await page.getByRole('navigation',{name:'게임 화면'}).innerText().then(text=>['플레이','총 제작','연습','경기 기록'].every(label=>text.includes(label))));
  check('settings and exit are separate utilities',await page.getByRole('navigation',{name:'작업실 설정과 나가기'}).getByRole('button').count()===2);
  check('categories are a vertical tablist',await page.getByRole('tablist',{name:'총 카테고리'}).getAttribute('aria-orientation')==='vertical');
  for(const [id,c]of rules){
    const pellets=c.pellets>1?' × '+c.pellets:'',text=await tab(c.name).innerText();
    check(id+' comparison displays actual category rules',text.includes(`헤드 ${c.damage}${pellets} · 바디 ${c.damage*.5}${pellets}`)&&text.includes(c.magazine+'발')&&text.includes('장전 '+c.reload+'초'));
  }
  await page.evaluate(()=>{const g=battleFixture.game;window.w33Bank=g.bank;g.bank=Object.fromEntries(['pistol','rifle','shotgun'].map((id,index)=>{const pixels=[...g.sampleArt.pixels];for(let at=0;at<pixels.length;at+=4){pixels[at]=40+index*75;pixels[at+1]=220-index*60;pixels[at+2]=80+index*30;pixels[at+3]=255;}return[id,{revision:1,art:{...g.sampleArt,pixels}}];}));g.paintWorkshop();});
  for(const [id,c]of rules){
    await tab(c.name).click();
    check(id+' renders its own stored artwork pixels',await page.getByRole('img',{name:c.name+' 저장한 그림 미리보기',exact:true}).evaluate((canvas,id)=>JSON.stringify([...canvas.getContext('2d').getImageData(0,0,64,40).data])===JSON.stringify(battleFixture.game.bank[id].art.pixels),id));
    check(id+' marks the selected saved artwork',await selected().getByText('✓ 내 그림 저장됨',{exact:true}).isVisible());
  }
  check('browsing all categories does not write account artwork',await page.evaluate(()=>JSON.stringify(battleFixture.storage))===original);
  await tab('샷건').press('Home');check('Home selects and focuses pistol',await tab('권총').evaluate(el=>el.getAttribute('aria-selected')==='true'&&el===document.activeElement));
  await tab('권총').press('ArrowDown');check('Down selects rifle',await tab('라이플').getAttribute('aria-selected')==='true');
  await tab('라이플').press('ArrowUp');check('Up selects pistol',await tab('권총').getAttribute('aria-selected')==='true');
  await tab('권총').press('End');await tab('샷건').press('ArrowRight');check('Right remains compatible and wraps to pistol',await tab('권총').getAttribute('aria-selected')==='true');
  await tab('권총').press('ArrowLeft');check('Left wraps to shotgun',await tab('샷건').getAttribute('aria-selected')==='true');
  await page.evaluate(()=>{const g=battleFixture.game;g.bank=window.w33Bank;g.paintWorkshop();});
  check('a missing saved category uses real example artwork',await selected().getByText('예시 그림',{exact:true}).isVisible()&&await page.getByRole('img',{name:'샷건 예시 그림 미리보기',exact:true}).evaluate(async canvas=>{const {gunArtCanvas}=await import('/src/game/minigames/battleResults.js'),expected=gunArtCanvas(battleFixture.game.presentation.world.arts.shotgun,'shotgun');return JSON.stringify([...canvas.getContext('2d').getImageData(0,0,64,40).data])===JSON.stringify([...expected.getContext('2d').getImageData(0,0,64,40).data]);}));
  await page.evaluate(()=>{const g=battleFixture.game;window.w33Example=g.presentation.world.arts.shotgun;delete g.presentation.world.arts.shotgun;g.paintWorkshop();});
  check('missing example pixels use the selected category fallback',await page.getByRole('img',{name:'샷건 예시 외형',exact:true}).getAttribute('src')==='/battle-assets/ui/category_shotgun_128.png');
  await page.evaluate(()=>{const g=battleFixture.game;g.presentation.world.arts.shotgun=window.w33Example;g.paintWorkshop();});
  await tab('라이플').click();await tab('라이플').focus();
  await page.evaluate(()=>{const g=battleFixture.game;g.workshopLoading=true;g.error='테스트 중 작품 연결 지연';g.paintWorkshop();});
  check('async refresh keeps category and tab focus',await page.evaluate(()=>battleFixture.game.workshopCategory==='rifle'&&document.activeElement.dataset.workshopFocus==='category-rifle'));
  check('loading disables edit, shooting, default gun and play',await selected().locator('[data-workshop-focus^="edit-"],[data-workshop-focus^="range-"],[data-workshop-focus^="default-"]').evaluateAll(nodes=>nodes.length===3&&nodes.every(node=>node.disabled))&&await page.getByRole('navigation',{name:'게임 화면'}).getByRole('button',{name:'플레이',exact:true}).isDisabled());
  check('load errors are announced',await page.getByRole('alert').innerText()==='테스트 중 작품 연결 지연');
  await page.evaluate(()=>{const g=battleFixture.game;g.workshopLoading=false;g.error='';g.paintWorkshop();});
  await selected().getByRole('button',{name:'그림 편집',exact:true}).click();
  check('edit opens the actual selected rifle editor',await page.locator('.battle-art-editor h2').innerText()==='라이플 외형 만들기');
  await page.evaluate(()=>{const g=battleFixture.game;window.w33Save=g.client.saveArtwork;g.client.saveArtwork=async()=>{throw new Error('W3-3 저장 재시도');};});
  await page.getByRole('button',{name:'계정에 그림 저장',exact:true}).click();await page.getByText('W3-3 저장 재시도',{exact:true}).first().waitFor();
  check('failed save keeps the editor and re-enables retry',await page.locator('.battle-art-editor').count()===1&&await page.getByRole('button',{name:'계정에 그림 저장',exact:true}).isEnabled());
  check('failed save leaves stored art untouched',await page.evaluate(()=>JSON.stringify(battleFixture.storage))===original);
  await page.getByRole('button',{name:'저장하지 않고 작업실로',exact:true}).click();
  check('cancel returns to the selected rifle category',await tab('라이플').getAttribute('aria-selected')==='true');
  await page.evaluate(()=>{battleFixture.game.client.saveArtwork=window.w33Save;});
  await selected().getByRole('button',{name:'그림 편집',exact:true}).click();await page.getByRole('button',{name:'계정에 그림 저장',exact:true}).click();await page.waitForSelector('.battle-workbench');
  check('successful save returns to rifle and updates the actual fixture revision',await tab('라이플').getAttribute('aria-selected')==='true'&&await page.evaluate(()=>battleFixture.storage.rifle.revision===2));
  for(const [id,c]of rules){
    await tab(c.name).click();await selected().getByRole('button',{name:'사격 연습',exact:true}).click();
    check(id+' shooting launches the chosen category and artwork bank',await page.evaluate(id=>{const g=battleFixture.game;return g.training.category===id&&g.me.weapon.category===id&&JSON.stringify(g.me.art)===JSON.stringify(g.bank);},id));await reopen();
  }
  await tab('샷건').click();await selected().getByRole('button',{name:'기본 샷건 체험',exact:true}).click();
  check('default gun experience launches the category with no saved artwork',await page.evaluate(()=>battleFixture.game.training.category==='shotgun'&&Object.keys(battleFixture.game.me.art).length===0));await reopen();
  await tab('라이플').click();
  for(const [width,height]of [[1920,1080],[1280,720],[844,390],[390,844],[320,640]])for(const scale of [1,2]){
    await page.setViewportSize({width,height});await page.locator('.battle-workbench').evaluate((el,scale)=>{el.style.setProperty('--battle-workbench-scale',scale);el.scrollTop=0;},scale);
    const sample=await page.locator('.battle-workbench').evaluate(el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,overflow:el.scrollWidth-el.clientWidth};});report.sizes.push({width,height,scale,...sample});
    check(`${width}x${height} at ${scale*100}% stays inside viewport`,sample.x>=0&&sample.y>=0&&sample.right<=width+1&&sample.bottom<=height+1&&sample.overflow<=1);
    const shoot=selected().getByRole('button',{name:'사격 연습',exact:true});await shoot.scrollIntoViewIfNeeded();
    check(`${width}x${height} at ${scale*100}% shooting remains reachable`,await shoot.evaluate(el=>{const r=el.getBoundingClientRect(),p=el.closest('.battle-workbench').getBoundingClientRect();return r.height>=44&&r.left>=p.left&&r.right<=p.right&&r.top>=p.top&&r.bottom<=p.bottom;}));
    const controls=page.locator('.battle-workbench').getByRole('button');let reachable=true;
    for(const control of await controls.all()){await control.scrollIntoViewIfNeeded();reachable&&=await control.evaluate(el=>{const r=el.getBoundingClientRect(),p=el.closest('.battle-workbench').getBoundingClientRect();return r.height>=44&&r.left>=p.left&&r.right<=p.right&&r.top>=p.top&&r.bottom<=p.bottom;});}
    check(`${width}x${height} at ${scale*100}% all visible actions remain reachable`,reachable);
    if(scale===1&&[1280,390].includes(width)){await page.locator('.battle-workbench').evaluate(el=>el.scrollTop=0);await page.screenshot({path:resolve(output,`craft-${width}.png`)});}
  }
  check('no uncaught browser errors',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack||error);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,sizes:report.sizes.length,failure:report.failure,output}));}
