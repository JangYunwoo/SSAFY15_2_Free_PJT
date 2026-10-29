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
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5204')+'/tests/fixtures/battle-multiplayer-ui.html');
  await page.waitForFunction(()=>window.fixtureReady);await page.evaluate(()=>document.fonts.ready);
  await page.evaluate(()=>multiplayerUI.entry({canResume:false,rooms:[{id:'one',name:'친구와 한 판',count:4,capacity:8,lobbyMode:'custom'},{id:'two',name:'가볍게 한 판',count:3,capacity:8,lobbyMode:'queue'}]}));
  check('M-1 mascot image loads',await page.locator('.battle-multi-mascot').evaluate(img=>img.complete&&img.naturalWidth>0));
  check('first screen offers tutorial, aim test, and bot practice',await page.getByRole('navigation',{name:'연습과 도움말'}).getByRole('button').count()===3);
  for(const [name,event] of [['총 제작','back'],['연습','training'],['기록','history'],['설정','settings'],['동글스울로','exit']]){
    await page.getByRole('navigation',{name:'배틀로얄 화면 이동'}).getByRole('button',{name,exact:true}).click();
    check(name+' invokes existing action once',await page.evaluate(event=>multiplayerUI.events.filter(e=>e[0]===event).length===1,event));
  }
  for(const screen of ['entry','lobby']){
    if(screen==='lobby')await page.evaluate(()=>{const names=['나 서울이','지우','하민','서연'];multiplayerUI.room.roomName='친구와 한 판';multiplayerUI.room.players.forEach((p,i)=>{p.name=names[i];p.ready=true;p.look={type:i===2?'cat':'human',hair:['#7c4c2a','#33302f','#a97748','#593f36'][i],hairStyle:i===3?'bob':'short',fur:'#e7c797'};});multiplayerUI.lobby();});
    for(const [width,height] of [[1920,1080],[1280,720],[640,480],[375,812],[320,640]])for(const scale of [1,2]){
      await page.setViewportSize({width,height});await page.evaluate(scale=>{multiplayerUI.view.root.style.setProperty('--battle-multi-scale',scale);multiplayerUI.view.root.scrollTop=0;},scale);
      const size=await sample();report.sizes.push({screen,width,height,scale,...size});
      check(`${screen} ${width} ${scale} inside screen`,size.root.x>=0&&size.root.y>=0&&size.root.right<=width+1&&size.root.bottom<=height+1&&size.overflow<=1);
      check(`${screen} ${width} ${scale} Seoul palette/type`,size.font.includes('Jua')&&size.primary.includes('255, 215, 128'));
      if(size.content){check(`${screen} ${width} ${scale} roster remains scrollable`,size.content.height>=50&&size.content.overflow<=1);check(`${screen} ${width} ${scale} footer stays visible`,size.footer.y>=size.root.y&&size.footer.bottom<=size.root.bottom+1);}
      if(scale===1&&[1280,375].includes(width))await page.screenshot({path:resolve(output,`${screen}-${width}.png`)});
    }
  }
  await page.setViewportSize({width:1280,height:720});await page.evaluate(()=>multiplayerUI.view.root.style.setProperty('--battle-multi-scale',1));
  check('four joined residents have real portrait canvases',await page.locator('canvas.battle-multi-avatar').count()===4);
  check('unused capacity does not create placeholder rows',await page.locator('.battle-multi-roster>li').count()===4);
  await page.evaluate(()=>{const r=multiplayerUI.room;for(let i=4;i<8;i++)r.players.push({id:'extra'+i,name:'친구 '+i,connected:true,ready:true});multiplayerUI.update();});
  check('full room has eight compact portraits',await page.locator('canvas.battle-multi-avatar').count()===8);
  check('full desktop room fits without roster scrolling',(await sample()).content.verticalOverflow<=1);
  await page.evaluate(()=>{multiplayerUI.room.players.length=4;multiplayerUI.update();});
  check('departures remove participant rows immediately',await page.locator('.battle-multi-roster>li').count()===4);
  await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.copiedCode=value;}}});});
  await page.getByRole('button',{name:'코드 복사',exact:true}).click();check('copy passes the current invite code',await page.evaluate(()=>window.copiedCode==='ABC234'));
  await page.getByRole('button',{name:'경기 시작',exact:true}).click();check('host start is sent once',await page.evaluate(()=>multiplayerUI.events.filter(e=>e[0]==='start').length===1));
  await page.evaluate(()=>{multiplayerUI.room.host='b';multiplayerUI.room.players[0].ready=false;multiplayerUI.update();});
  check('non-host cannot see start action',await page.getByRole('button',{name:'경기 시작',exact:true}).count()===0);
  check('non-host ready is the primary action',await page.getByRole('button',{name:'준비 완료',exact:true}).evaluate(el=>el.classList.contains('is-primary')));
  check('no browser exceptions',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack||error);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,sizes:report.sizes.length,failure:report.failure,output}));}
