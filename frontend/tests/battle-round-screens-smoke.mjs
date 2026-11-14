import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve('../docs/evidence/battle-demo/result-r3-history-r1');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1280,height:720}});
const report={passed:false,kind:'local WebGL fixture with server-shaped snapshots/history; actual canvas, keyboard, training and menu callbacks; no backend writes',checks:[],sizes:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
const result=page.locator('.battle-result-r3'),history=page.locator('.battle-history-r1');
async function showResult(options={}){
  await page.evaluate(async options=>{
    const g=battleFixture.game;g.training=null;g.resultPanel?.remove();g.resultPanel=null;g.resultKey=null;g.firstPerson=false;
    const r=battleFixture.frame(options.ongoing?'playing':'finished'),me=r.players[0];me.alive=!!options.winner;me.hp=options.winner?100:0;me.placement=options.winner?1:3;me.kills=2;me.damage=180;me.survived=162;
    if(options.winner)for(const p of r.players.slice(1))p.alive=!!options.tie;
    r.elapsed=230;r.practice=!!options.practice;r.resultSaved=options.saved!==false;r.lobbyMode=options.custom?'custom':'quick';
    if(!options.noTelemetry)r.telemetry={at:162,cause:'combat',firstWeaponAt:12.4,firstCombatAt:28.6,shotsFired:24,shotsHit:10,combatDamageTaken:100,zoneDamageTaken:0,drySeconds:0,loadout:options.empty?[]:[{category:'rifle'},{category:'pistol'}],categories:[{category:'rifle',shots:20,damage:150,kills:2}]};
    if(options.noTelemetry)delete me.survived;
    r.recap={at:162,cause:'combat',entries:[{at:160,cause:'combat',weapon:'rifle',distance:12,damage:15},{at:162,cause:'combat',weapon:'shotgun',distance:3,damage:30}]};
    g.receiveBattle(r);window.roundRoom=r;
  },options);await result.waitFor();
}
async function showHistory(rows){
  await page.evaluate(async rows=>{const g=battleFixture.game;await g.openWorkshop();g.client.history=async()=>({items:rows});g.client.list=async()=>[];await g.showHistory();},rows);await history.waitFor();
}
const records=[{placement:3,kills:2,damage:180,survived:162},{placement:1,kills:3,damage:260,survived:248},{placement:6,kills:0,damage:35,survived:75}];
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5204')+'/tests/fixtures/battle-royale.html');await page.waitForFunction(()=>window.fixtureReady,null,{timeout:90000});
  await page.addStyleTag({url:'/fonts/game-fonts.css'});await page.addStyleTag({content:'.fixture-nav{display:none!important}'});await page.evaluate(()=>document.fonts.ready);
  const original=await page.evaluate(()=>JSON.stringify(battleFixture.storage));
  for(const viewport of [{width:1280,height:720},{width:390,height:844}]){
    await page.setViewportSize(viewport);await page.evaluate(()=>battleFixture.game.openMultiplayer());
    await page.locator('.battle-multiplayer-entry').waitFor();
    const layout=()=>page.locator('#miniOverlay>section').evaluate(root=>{
      const rect=element=>{const r=element.getBoundingClientRect();return [r.x,r.y,r.width];};
      const content=root.querySelector('.battle-multi-entry-content,.battle-workbench-content,.battle-round-content,.battle-editor-body');
      return [...rect(root),...rect(root.querySelector('h2')).slice(0,2),...rect(root.querySelector('nav[aria-label="게임 화면"]')),...rect(content),content.offsetWidth-content.clientWidth];
    });
    const entryLayout=await layout();
    const entryWidth=await page.locator('.battle-multiplayer-entry').evaluate(el=>el.getBoundingClientRect().width);
    await showHistory([]);
    const historyLayout=await layout();
    check(`history shares frame, title, sidebar, content and scrollbar spacing at ${viewport.width}`,entryLayout.every((value,index)=>Math.abs(value-historyLayout[index])<=1));
    const historyWidth=await history.evaluate(el=>el.getBoundingClientRect().width);
    check(`history matches entry width at ${viewport.width}`,Math.abs(historyWidth-entryWidth)<=1);
  }
  await page.setViewportSize({width:1280,height:720});
  await showResult({saved:false});
  check('result status honestly starts pending',/저장 중/.test(await result.locator('[data-result-state]').innerText()));
  check('result uses the current round survival time, not spectator elapsed time',(await result.locator('.battle-round-stats').innerText()).includes('2:42'));
  check('rifle preview exactly matches the player snapshot pixels',await result.getByRole('img',{name:'이번 판 라이플 그림',exact:true}).evaluate(canvas=>JSON.stringify([...canvas.getContext('2d').getImageData(0,0,64,40).data])===JSON.stringify(battleFixture.game.me.art.rifle.art.pixels)));
  check('two round guns are selectable',await result.getByRole('tab').count()===2);
  await result.getByRole('tab',{name:'1. 라이플',exact:true}).press('ArrowRight');
  check('keyboard switches displayed gun',await result.getByRole('tab',{name:'2. 권총',exact:true}).getAttribute('aria-selected')==='true'&&await result.getByRole('img',{name:'이번 판 권총 그림',exact:true}).count()===1);
  await result.getByText('이번 판 플레이 지표',{exact:true}).click();
  check('optional telemetry retains per-category details without upgrade copy',/발사 20.*피해 150.*처치 2/s.test(await result.locator('details').last().innerText())&&!/강화|위력 \d|안정 \d/.test(await result.innerText()));
  await result.getByRole('button',{name:'바로 다음 판',exact:true}).focus();
  await page.evaluate(()=>{window.savedRoundPanel=battleFixture.game.resultPanel;roundRoom.resultSaved=true;for(let i=0;i<20;i++)battleFixture.game.receiveBattle(roundRoom);});
  await page.waitForFunction(()=>document.querySelector('[data-result-state]').textContent==='경기 기록 저장 완료');
  check('save confirmation does not recreate result or steal focus',await page.evaluate(()=>battleFixture.game.resultPanel===savedRoundPanel&&document.activeElement.textContent==='바로 다음 판'));
  check('save confirmation updates its visual state',await result.locator('[data-result-state]').getAttribute('data-result-status')==='saved');
  check('completed match never offers spectating',await result.getByRole('button',{name:'관전 계속',exact:true}).count()===0);
  for(let i=0;i<30;i++){await page.keyboard.press('Tab');assert.ok(await result.evaluate(el=>el.contains(document.activeElement)));}
  check('result traps keyboard focus over buttons, tabs and disclosures',true);
  for(const screen of ['result','history']){
    if(screen==='result')await showResult();else await showHistory(Array.from({length:20},(_,i)=>records[i%3]));
    const panel=screen==='result'?result:history;
    for(const viewport of [{width:1920,height:1080},{width:1280,height:720},{width:844,height:390},{width:390,height:844},{width:320,height:640}]){
      await page.setViewportSize(viewport);
      for(const scale of [1,2]){
        await panel.evaluate((el,scale)=>el.style.setProperty('--battle-round-scale',scale),scale);
        const metrics=await panel.evaluate(el=>{const r=el.getBoundingClientRect(),body=el.querySelector('.battle-round-content'),footer=el.querySelector('footer').getBoundingClientRect();return {inside:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,noOverflow:el.scrollWidth<=el.clientWidth+1&&body.scrollWidth<=body.clientWidth+1,detailHeight:body.clientHeight,footerVisible:footer.top>=r.top&&footer.bottom<=r.bottom+1,font:getComputedStyle(el).fontFamily,targets:[...el.querySelectorAll('button')].filter(x=>x.getClientRects().length).every(x=>x.getBoundingClientRect().height>=44)};});
        report.sizes.push({screen,viewport,scale,...metrics});check(`${screen} ${viewport.width} ${scale} fits and keeps actions accessible`,metrics.inside&&metrics.noOverflow&&metrics.footerVisible&&metrics.detailHeight>=64&&metrics.targets&&metrics.font.includes('Jua'));
        await panel.locator('footer button').last().scrollIntoViewIfNeeded();
        check(`${screen} ${viewport.width} ${scale} HUD cannot cover footer`,await panel.locator('footer button').last().evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===el||el.contains(hit);}));
        if(scale===1&&[1280,390].includes(viewport.width)){await panel.locator('.battle-round-content').evaluate(el=>el.scrollTop=0);await page.screenshot({path:resolve(output,screen+'-'+viewport.width+'.png')});}
      }
    }
    if(screen==='history'){
      check('history renders all twenty server rows without interactive fake detail arrows',await history.getByRole('listitem').count()===20&&await history.getByRole('listitem').locator('button,a').count()===0);
      for(const value of await history.getByRole('listitem').last().locator('dd').all()){await value.scrollIntoViewIfNeeded();assert.ok(await value.evaluate(el=>{const r=el.getBoundingClientRect(),body=el.closest('.battle-round-content').getBoundingClientRect();return r.top>=body.top&&r.bottom<=body.bottom+1;}));}check('every value of last history row stays reachable',true);
      check('server history contains no invented art or local telemetry',await history.locator('canvas').count()===0&&!(await history.innerText()).includes('첫 총'));
    }
  }
  await page.setViewportSize({width:1280,height:720});
  await history.getByRole('button',{name:'대전으로',exact:true}).click();await page.locator('.battle-multiplayer-entry').waitFor();check('history returns to actual M-1 main screen',true);
  await showHistory([]);check('empty history explains confirmed records',/아직 확정된 경기 기록/.test(await history.innerText()));await page.screenshot({path:resolve(output,'history-empty.png')});
  await page.evaluate(async()=>{const g=battleFixture.game;let attempts=0;g.client.history=async()=>{if(++attempts===1)throw new Error('연결을 확인한 뒤 다시 시도해 주세요.');return {items:[{placement:2,kills:1,damage:90,survived:101}]};};await g.showHistory();});
  check('history error remains visible with retry',await history.getByRole('alert').isVisible());await history.getByRole('button',{name:'기록 다시 불러오기',exact:true}).click();await history.getByRole('listitem').waitFor();check('history retry replaces error with server data',!(await history.getByRole('alert').count())&&/2위/.test(await history.innerText()));
  await page.evaluate(()=>{const g=battleFixture.game;window.historyResolvers=[];g.client.history=()=>new Promise(resolve=>historyResolvers.push(resolve));window.oldHistory=g.showHistory();window.newHistory=g.showHistory();});
  check('pending history exposes loading status',await history.locator('[aria-busy=true]').count()===1);
  await page.evaluate(async()=>{historyResolvers[1]({items:[{placement:1,kills:3,damage:260,survived:248}]});await newHistory;historyResolvers[0]({items:[{placement:8,kills:0,damage:0,survived:8}]});await oldHistory;});
  check('out-of-order history cannot overwrite the latest request',await history.getByRole('listitem').count()===1&&/1위/.test(await history.innerText())&&!(await history.innerText()).includes('8위'));
  await page.evaluate(()=>{const g=battleFixture.game;g.client.history=()=>new Promise(resolve=>window.lateHistoryResolve=resolve);window.lateHistory=g.showHistory();});
  await history.getByRole('button',{name:'연습 선택으로',exact:true}).click();
  await page.evaluate(async()=>{lateHistoryResolve({items:[]});await lateHistory;});check('late history cannot reopen after leaving',await page.locator('.battle-workbench').isVisible()&&await history.count()===0);
  await showResult({ongoing:true});check('eliminated player can spectate an ongoing match',await result.getByRole('button',{name:'관전 계속',exact:true}).isVisible());
  await result.getByRole('button',{name:'관전 계속',exact:true}).click();await page.evaluate(()=>battleFixture.game.receiveBattle(roundRoom));check('spectating does not reopen result on repeated state',await result.count()===0&&await page.evaluate(()=>!battleFixture.game.localMenu));
  await page.keyboard.press('Escape');await result.waitFor();check('Esc brings result back from spectating',true);
  await showResult({winner:true});check('sole survivor is shown as final winner',/최후 생존/.test(await result.innerText()));
  await showResult({winner:true,tie:true});check('time-limit survivors retain tied-first status',/공동 1위/.test(await result.innerText()));
  await showResult({practice:true});check('bot practice explicitly excludes ranked record and rewards',/친구와 연습 종료.*기록과 보상에 반영하지/s.test(await result.innerText()));
  await page.evaluate(()=>battleFixture.game.tutorialProgress.save('skip'));await result.getByRole('button',{name:'친구들과 다시 한 판',exact:true}).click();await page.waitForFunction(()=>battleFixture.game.snapshot?.phase==='countdown'&&battleFixture.game.snapshot.practice);check('bot replay launches the existing empty-hand match',await page.evaluate(()=>!battleFixture.game.me.weapon));
  await showResult({custom:true});check('custom match retains lobby-based next-round action',await result.getByRole('button',{name:'멀티플레이에서 다음 판',exact:true}).isVisible());
  await showResult({noTelemetry:true});check('missing telemetry has no invented picture, category action or survival time',await result.locator('canvas').count()===0&&await result.getByRole('button',{name:'이 총 사격 연습',exact:true}).count()===0&&(await result.locator('.battle-round-stats').innerText()).includes('—'));
  await page.screenshot({path:resolve(output,'result-no-art.png')});
  await showResult();await result.getByRole('tab',{name:'2. 권총',exact:true}).click();await result.getByRole('button',{name:'이 총 사격 연습',exact:true}).click();check('selected gun opens its real shooting range',await page.evaluate(()=>!!battleFixture.game.training&&battleFixture.game.me.weapon.category==='pistol'));
  await showResult();check('result has no artwork editing action',await result.getByRole('button',{name:/그림 수정|작업실/}).count()===0);
  check('result and history browsing never modify saved artwork',await page.evaluate(()=>JSON.stringify(battleFixture.storage))===original);
  check('no uncaught browser errors',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack||error);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,sizes:report.sizes.length,failure:report.failure}));}
