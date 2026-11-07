import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve('../docs/evidence/battle-demo/menu-m1');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
const page=await browser.newPage({viewport:{width:1280,height:720}});
const report={passed:false,kind:'native browser UI with local room fixtures; callbacks and clipboard are recorded locally, no real matchmaking or clipboard write',checks:[],sizes:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
const sample=()=>page.evaluate(()=>{
  const root=multiplayerUI.view.root,box=node=>{const b=node.getBoundingClientRect();return {x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width,height:b.height};};
  return {root:box(root),overflow:root.scrollWidth-root.clientWidth,content:root.querySelector('.battle-multi-content')?{...box(root.querySelector('.battle-multi-content')),overflow:root.querySelector('.battle-multi-content').scrollWidth-root.querySelector('.battle-multi-content').clientWidth,verticalOverflow:root.querySelector('.battle-multi-content').scrollHeight-root.querySelector('.battle-multi-content').clientHeight}:null,footer:root.querySelector('footer')?box(root.querySelector('footer')):null,font:getComputedStyle(root).fontFamily,primary:getComputedStyle(root.querySelector('.is-primary')).backgroundImage};
});
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5242')+'/tests/fixtures/battle-multiplayer-ui.html');
  await page.waitForFunction(()=>window.fixtureReady);await page.evaluate(()=>document.fonts.ready);
  await page.evaluate(()=>multiplayerUI.entry({canResume:false}));
  check('matching card keeps the loaded mascot',await page.locator('[data-request=open-browser] .battle-multi-mascot').evaluate(img=>img.complete&&img.naturalWidth>0));
  check('removed entry controls stay absent',await page.locator('.battle-multi-entry-aim,.battle-multi-play-loop,.battle-entry-secondary,.battle-multi-entry-footer').count()===0);
  await page.locator('[data-request=open-browser]').click();await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');
  check('closing room selection restores matching focus',await page.locator('[data-request=open-browser]').evaluate(e=>e===document.activeElement));
  for(const [name,event,scope] of [['무기','catalog','게임 화면'],['연습','training','게임 화면'],['경기 기록','history','게임 화면'],['설정','settings','게임 설정과 나가기'],['동글스울으로','exit','게임 설정과 나가기']]){
    await page.getByRole('navigation',{name:scope,exact:true}).getByRole('button',{name,exact:true}).click();
    check(name+' invokes existing action once',await page.evaluate(event=>multiplayerUI.events.filter(e=>e[0]===event).length===1,event));
  }
  await page.locator('[data-request=open-create]').click();const create=page.getByRole('dialog'),name=create.locator('[name=roomName]');await name.fill('');await create.locator('[data-request=create]').click();
  check('create validates room name',await create.isVisible()&&(await create.getByRole('alert').innerText()).length>0);
  await name.fill('친구의 방');await create.locator('[data-request=create]').click();await create.waitFor({state:'detached'});
  check('create keeps the public room payload',await page.evaluate(()=>multiplayerUI.events.some(e=>e[0]==='create'&&e[1].name==='친구의 방'&&e[1].visibility==='public')));
  await page.getByRole('button',{name:'플레이',exact:true}).focus();await page.keyboard.press('ArrowRight');check('arrow navigation reaches weapons',await page.getByRole('button',{name:'무기',exact:true}).evaluate(e=>e===document.activeElement));
  for(const [width,height] of [[1920,1080],[1280,720],[390,844]]){
    await page.setViewportSize({width,height});const size=await sample();report.sizes.push({screen:'entry',width,height,...size});check('entry fits '+width,size.root.x>=0&&size.root.right<=width+1&&size.overflow<=1);
  }
  await page.evaluate(()=>{multiplayerUI.room.players.forEach((p,i)=>{p.name=['나 서울이','지우','하민','서연'][i];p.ready=true;p.look={type:'human',hair:'#7c4c2a'};});});
  await page.evaluate(()=>multiplayerUI.lobby());
  await page.getByRole('radio',{name:/누르는 동안/}).check();check('lobby keeps aim settings accessible',await page.getByRole('radio',{name:/누르는 동안/}).isChecked());
  await page.setViewportSize({width:1280,height:720});await page.evaluate(()=>multiplayerUI.view.root.style.setProperty('--battle-multi-scale',1));
  check('four joined residents have real portrait canvases',await page.locator('canvas.battle-multi-avatar').count()===4);
  check('resident face updates reuse its canvas and preserve other faces',await page.evaluate(()=>{const rows=[...multiplayerUI.view.playerRows.values()],canvases=rows.map(row=>row.avatar),before=canvases.map(canvas=>canvas.toDataURL());multiplayerUI.room.players[0].look={...multiplayerUI.room.players[0].look,hair:'#2467c4',hairStyle:'long'};multiplayerUI.update();return rows.every((row,i)=>row.avatar===canvases[i])&&canvases[0].toDataURL()!==before[0]&&canvases.slice(1).every((canvas,i)=>canvas.toDataURL()===before[i+1]);}));
  check('four empty places are individually visible',await page.locator('.battle-multi-open-slot:visible').count()===4);
  await page.evaluate(()=>{const r=multiplayerUI.room;for(let i=4;i<8;i++)r.players.push({id:'extra'+i,name:'친구 '+i,connected:true,ready:true});multiplayerUI.update();});
  check('full room has eight compact portraits',await page.locator('canvas.battle-multi-avatar').count()===8);
  await page.locator('canvas.battle-multi-avatar').last().scrollIntoViewIfNeeded();check('full roster remains within its scrollable column',(await sample()).content.overflow<=1);
  await page.evaluate(()=>{multiplayerUI.room.players.length=4;multiplayerUI.update();});
  check('departures remove participant rows immediately',await page.locator('canvas.battle-multi-avatar').count()===4&&await page.locator('.battle-multi-open-slot:visible').count()===4);
  await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.copiedCode=value;}}});});
  await page.getByRole('button',{name:'코드 복사',exact:true}).click();check('copy passes the current invite code',await page.evaluate(()=>window.copiedCode==='ABC234'));
  await page.getByRole('button',{name:'경기 시작',exact:true}).click();check('host start is sent once',await page.evaluate(()=>multiplayerUI.events.filter(e=>e[0]==='start').length===1));
  await page.evaluate(()=>{multiplayerUI.room.host='b';multiplayerUI.room.players[0].ready=false;multiplayerUI.update();});
  check('non-host cannot see start action',await page.getByRole('button',{name:'경기 시작',exact:true}).count()===0);
  check('non-host ready is the primary action',await page.getByRole('button',{name:'준비 완료',exact:true}).evaluate(el=>el.classList.contains('is-primary')));
  check('no browser exceptions',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack||error);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,sizes:report.sizes.length,failure:report.failure,output}));}
