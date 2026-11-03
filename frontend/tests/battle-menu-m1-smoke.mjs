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
  await page.evaluate(()=>multiplayerUI.entry({canResume:false,rooms:[{id:'one',name:'친구와 한 판',count:4,capacity:8,lobbyMode:'custom'},{id:'two',name:'가볍게 한 판',count:3,capacity:8,lobbyMode:'queue'}]}));
  check('original whole-card quick match contains the loaded mascot',await page.locator('button[data-request=quick] .battle-multi-mascot').evaluate(img=>img.complete&&img.naturalWidth>0));
  check('quick match card has no nested controls',await page.locator('button[data-request=quick] button').count()===0);
  check('quick match gets initial focus',await page.locator('[data-request=quick]').evaluate(node=>document.activeElement===node));
  check('pregame aim mode defaults to click toggle',await page.getByRole('radio',{name:/한 번 클릭/}).isChecked());
  await page.getByRole('radio',{name:/누르는 동안/}).check();
  check('pregame aim mode changes before matchmaking',await page.evaluate(()=>multiplayerUI.events.some(e=>e[0]==='aimMode'&&e[1]==='hold')));
  check('quick card copy has readable brown text',await page.locator('.battle-multi-quick-copy strong').evaluate(node=>getComputedStyle(node).color==='rgb(93, 61, 28)'));
  await page.locator('[data-request=quick]').hover();
  check('hover preserves readable brown quick card copy',await page.locator('.battle-multi-quick-copy strong').evaluate(node=>getComputedStyle(node).color==='rgb(93, 61, 28)'));
  await page.mouse.move(0,0);
  await page.evaluate(()=>{multiplayerUI.view.callbacks.onTutorial=()=>multiplayerUI.events.push(['tutorial']);multiplayerUI.view.callbacks.onAimCoach=()=>multiplayerUI.events.push(['aim-coach']);multiplayerUI.view.mount('refresh','refresh');multiplayerUI.entry();});
  for(const key of ['tutorial','aim-coach']){await page.locator(`[data-request="${key}"]`).click();check(key+' entry invokes current callback',await page.evaluate(key=>multiplayerUI.events.filter(e=>e[0]===key).length===1,key));}
  for(const [name,event,scope] of [['총 제작','back','게임 화면'],['연습','training','게임 화면'],['경기 기록','history','게임 화면'],['설정','settings','게임 설정과 나가기'],['동글서울으로','exit','게임 설정과 나가기']]){
    await page.getByRole('navigation',{name:scope,exact:true}).getByRole('button',{name,exact:true}).click();
    check(name+' invokes existing action once',await page.evaluate(event=>multiplayerUI.events.filter(e=>e[0]===event).length===1,event));
  }
  await page.evaluate(()=>{window.originalEntry=multiplayerUI.view.root;window.originalQuick=originalEntry.querySelector('[data-request=quick]');window.originalError=multiplayerUI.view.errorNode;window.originalResume=multiplayerUI.view.resumeButton;window.beforePlayEvents=multiplayerUI.events.length;});
  await page.getByRole('button',{name:'플레이',exact:true}).click();
  check('current Play is idempotent and uses navigation semantics',await page.evaluate(()=>originalEntry===multiplayerUI.view.root&&originalQuick===multiplayerUI.view.root.querySelector('[data-request=quick]')&&beforePlayEvents===multiplayerUI.events.length&&document.activeElement.getAttribute('aria-current')==='page'&&!originalEntry.querySelector('[role=tab],[role=tabpanel]')));
  await page.getByRole('button',{name:'연습에서 기본 조작 보기',exact:true}).click();
  check('footer opens existing training',await page.evaluate(()=>multiplayerUI.events.filter(e=>e[0]==='training').length===2));
  await page.evaluate(()=>{const join=multiplayerUI.view.roomRows.get('one').join;join.focus();window.savedJoin=join;multiplayerUI.entry({rooms:[{id:'one',name:'새 이름',count:5,capacity:8},{id:'full',name:'정원인 방',count:8,capacity:8},{id:'private',name:'비공개',count:1,visibility:'private'}]});});
  check('room updates retain the surviving focused action',await page.evaluate(()=>document.activeElement===savedJoin&&multiplayerUI.view.roomRows.get('one').join===savedJoin&&savedJoin.getAttribute('aria-label')==='새 이름 참가'));
  check('private rooms are excluded and full rooms cannot join',await page.getByRole('button',{name:'비공개 참가',exact:true}).count()===0&&await page.getByRole('button',{name:'정원인 방 참가',exact:true}).isDisabled());
  await page.evaluate(()=>multiplayerUI.entry({rooms:[{id:'one',name:'새 이름',count:8,capacity:8},{id:'full',name:'정원인 방',count:8,capacity:8}]}));
  check('focused room becoming full recovers to refresh',await page.locator('[data-request=refresh]').evaluate(node=>node===document.activeElement));
  await page.evaluate(()=>{multiplayerUI.entry({rooms:[{id:'one',name:'새 이름',count:5,capacity:8},{id:'full',name:'정원인 방',count:8,capacity:8}]});multiplayerUI.view.roomRows.get('one').join.focus();});
  await page.evaluate(()=>multiplayerUI.entry({rooms:[{id:'full',name:'정원인 방',count:8,capacity:8}]}));
  check('removed focused room recovers focus to refresh',await page.locator('[data-request=refresh]').evaluate(node=>node===document.activeElement));
  await page.evaluate(()=>multiplayerUI.entry({rooms:[],loading:true,error:'연결 오류',resumeRoom:{phase:'finished'}}));
  check('loading, error and result resume stay available',await page.getByText('대기실을 확인하고 있어요.',{exact:true}).isVisible()&&await page.getByRole('alert').getByText('연결 오류',{exact:true}).isVisible()&&await page.getByRole('button',{name:'지난 경기 결과 보기',exact:true}).isVisible());
  await page.evaluate(()=>multiplayerUI.entry({rooms:[],canResume:false}));
  check('empty room list offers a useful next step',await page.getByText('아직 열린 방이 없어요. 빠른 매칭을 시작하거나 첫 방을 만들어 보세요.',{exact:true}).isVisible());
  check('entry error and resume nodes survive refreshes',await page.evaluate(()=>originalError===multiplayerUI.view.errorNode&&originalResume===multiplayerUI.view.resumeButton&&multiplayerUI.view.errorNode.hidden&&multiplayerUI.view.resumeButton.hidden));
  for(const [key,event]of [['quick','quick'],['refresh','refresh'],['join-one','joinRoom'],['resume','resume'],['practice','practice']]){
    await page.evaluate(()=>{multiplayerUI.entry();multiplayerUI.events.length=0;window.failRequest='';window.holdRequest=false;});
    await page.locator(`[data-request="${key}"]`).click();
    check(event+' succeeds once',await page.evaluate(event=>multiplayerUI.events.filter(e=>e[0]===event).length===1,event));
    await page.evaluate(event=>{window.failRequest=event;},event);await page.locator(`[data-request="${key}"]`).click();
    check(event+' rejection reports error and releases busy',await page.getByRole('alert').getByText(event+' 요청 실패',{exact:true}).isVisible()&&await page.locator(`[data-request="${key}"]`).isEnabled());
    await page.evaluate(()=>{window.failRequest='';window.holdRequest=true;multiplayerUI.events.length=0;});await page.locator(`[data-request="${key}"]`).click();
    check(event+' pending excludes duplicate requests',await page.evaluate(()=>{const root=multiplayerUI.view.root;root.querySelector('[data-request=quick]').click();return root.getAttribute('aria-busy')==='true'&&[...root.querySelectorAll('[data-request]')].every(node=>node.disabled)&&multiplayerUI.events.length===1;}));
    await page.evaluate(()=>{window.holdRequest=false;multiplayerUI.release();});await page.waitForFunction(()=>multiplayerUI.view.root.getAttribute('aria-busy')==='false');
  }
  await page.evaluate(()=>multiplayerUI.entry({busy:true}));
  check('external busy excludes requests',await page.locator('[data-request=quick]').isDisabled()&&await page.locator('[data-request=open-create]').isDisabled());
  await page.evaluate(()=>multiplayerUI.entry({busy:false}));
  for(const kind of ['create','join']){
    const opener=page.locator(`[data-request=open-${kind}]`);await opener.click();const dialog=page.getByRole('dialog');
    check(kind+' uses a native modal',await dialog.evaluate(node=>node.tagName==='DIALOG'&&node.open&&node.matches(':modal')));
    const input=dialog.locator('input:not([type=checkbox])');await input.fill(kind==='create'?'':'BAD');await dialog.locator(`[data-request=${kind==='create'?'create':'join-code'}]`).click();
    check(kind+' validates input without closing',await dialog.isVisible()&&(await dialog.getByRole('alert').innerText()).length>0);
    await input.fill(kind==='create'?'친구의 방':'abc-234');
    await page.evaluate(()=>multiplayerUI.entry());
    check(kind+' room refresh preserves modal input focus and value',await input.evaluate(node=>node===document.activeElement&&node.value.length>0));
    await page.evaluate(kind=>{window.failRequest=kind==='create'?'create':'joinCode';},kind);await dialog.locator(`[data-request=${kind==='create'?'create':'join-code'}]`).click();
    check(kind+' rejection retains input and dialog',await dialog.isVisible()&&await input.inputValue()===(kind==='create'?'친구의 방':'ABC234'));
    await page.evaluate(()=>{window.failRequest='';window.holdRequest=true;});await dialog.locator(`[data-request=${kind==='create'?'create':'join-code'}]`).click();await page.keyboard.press('Escape');
    check(kind+' pending modal cannot be dismissed',await dialog.isVisible()&&await input.isDisabled());
    await page.evaluate(()=>{window.holdRequest=false;multiplayerUI.release();});await dialog.waitFor({state:'detached'});
    check(kind+' success restores opener focus',await opener.evaluate(node=>node===document.activeElement));
    await opener.click();await page.keyboard.press('Escape');check(kind+' cancellation restores opener focus',await opener.evaluate(node=>node===document.activeElement));
  }
  check('create and code join deliver normalized payloads',await page.evaluate(()=>multiplayerUI.events.some(e=>e[0]==='create'&&e[1].name==='친구의 방'&&e[1].visibility==='public')&&multiplayerUI.events.some(e=>e[0]==='joinCode'&&e[1]==='ABC234')));
  await page.locator('[data-request=open-create]').click();await page.getByRole('dialog').getByRole('checkbox',{name:'초대 코드로만 참가'}).check();await page.getByRole('dialog').locator('[data-request=create]').click();await page.getByRole('dialog').waitFor({state:'detached'});
  check('private create request preserves privacy choice',await page.evaluate(()=>multiplayerUI.events.some(e=>e[0]==='create'&&e[1].visibility==='private')));
  await page.evaluate(()=>{multiplayerUI.view.root.querySelector('[aria-current]').focus();});await page.keyboard.press('ArrowRight');
  check('arrow navigation reaches next destination',await page.getByRole('button',{name:'총 제작',exact:true}).evaluate(node=>node===document.activeElement));
  await page.keyboard.press('Shift+Tab');check('reverse Tab reaches current Play',await page.getByRole('button',{name:'플레이',exact:true}).evaluate(node=>node===document.activeElement));
  await page.keyboard.press('Escape');check('entry Escape invokes existing callback',await page.evaluate(()=>multiplayerUI.events.some(e=>e[0]==='entryEscape')));
  await page.evaluate(()=>{window.pad={buttons:Array.from({length:16},()=>({pressed:false})),axes:[0,0]};Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad]});multiplayerUI.view.root.querySelector('[aria-current]').focus();multiplayerUI.view.watchGamepad();pad.buttons[15].pressed=true;});
  await page.waitForFunction(()=>document.activeElement.textContent==='총 제작');await page.evaluate(()=>{pad.buttons[15].pressed=false;window.backEvents=multiplayerUI.events.filter(e=>e[0]==='back').length;pad.buttons[0].pressed=true;});
  await page.waitForFunction(()=>multiplayerUI.events.filter(e=>e[0]==='back').length>backEvents);check('gamepad navigates and activates existing destination',true);
  await page.evaluate(()=>{pad.buttons[0].pressed=false;});await page.locator('[data-request=open-join]').click();
  await page.evaluate(()=>{pad.buttons[1].pressed=true;});await page.getByRole('dialog').waitFor({state:'detached'});check('gamepad back closes top dialog',true);
  await page.evaluate(()=>{pad.buttons[1].pressed=false;Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]});multiplayerUI.entry({canResume:false,rooms:[{id:'one',name:'친구와 한 판',count:4,capacity:8,lobbyMode:'custom'},{id:'two',name:'가볍게 한 판',count:3,capacity:8,lobbyMode:'queue'}]});});
  for(const screen of ['entry','lobby']){
    if(screen==='lobby')await page.evaluate(()=>{const names=['나 서울이','지우','하민','서연'];multiplayerUI.room.roomName='친구와 한 판';multiplayerUI.room.players.forEach((p,i)=>{p.name=names[i];p.ready=true;p.look={type:i===2?'cat':'human',hair:['#7c4c2a','#33302f','#a97748','#593f36'][i],hairStyle:i===3?'bob':'short',fur:'#e7c797'};});multiplayerUI.lobby();});
    for(const [width,height] of [[1920,1080],[1280,720],[640,480],[375,812],[320,640]])for(const scale of [1,2]){
      await page.setViewportSize({width,height});await page.evaluate(scale=>{multiplayerUI.view.root.style.setProperty('--battle-multi-scale',scale);multiplayerUI.view.root.scrollTop=0;},scale);
      const size=await sample();report.sizes.push({screen,width,height,scale,...size});
      check(`${screen} ${width} ${scale} inside screen`,size.root.x>=0&&size.root.y>=0&&size.root.right<=width+1&&size.root.bottom<=height+1&&size.overflow<=1);
      check(`${screen} ${width} ${scale} centered in island overlay`,Math.abs(size.root.x+size.root.width/2-width/2)<=1&&Math.abs(size.root.y+size.root.height/2-height/2)<=1);
      check(`${screen} ${width} ${scale} Seoul palette/type`,size.font.includes('Jua')&&size.primary.includes('255, 215, 128'));
      if(screen==='entry'){
        const reachable=await page.evaluate(()=>{const root=multiplayerUI.view.root,targets=[root.querySelector('.battle-multi-header button'),root.querySelector('[aria-current]'),root.querySelector('[data-request=quick]'),root.querySelector('[data-request=open-create]'),root.querySelector('footer button')];return targets.every(node=>{node.focus();const r=root.getBoundingClientRect(),b=node.getBoundingClientRect();return b.top>=r.top-1&&b.bottom<=r.bottom+1&&b.left>=r.left-1&&b.right<=r.right+1;});});
        check(`${screen} ${width} ${scale} focus scrolls every region into view`,reachable);await page.evaluate(()=>{multiplayerUI.view.root.scrollTop=0;});
      }
      if(size.content){check(`${screen} ${width} ${scale} roster remains scrollable`,size.content.height>=50&&size.content.overflow<=1);check(`${screen} ${width} ${scale} footer stays visible`,size.footer.y>=size.root.y&&size.footer.bottom<=size.root.bottom+1);}
      if(scale===1&&[1280,375].includes(width))await page.screenshot({path:resolve(output,`${screen}-${width}.png`)});
    }
  }
  await page.evaluate(()=>multiplayerUI.entry({canResume:true,error:'연결이 끊어졌어요. 다시 시도해 주세요.',rooms:Array.from({length:18},(_,i)=>({id:'many'+i,name:'아주 긴 이름도 대기실 안에서 끝까지 읽을 수 있어요 '.repeat(3),count:2,capacity:8}))}));
  await page.setViewportSize({width:640,height:360});
  check('many long room names remain within a short viewport',await page.locator('.battle-multiplayer-entry').evaluate(root=>root.scrollWidth<=root.clientWidth+1&&root.scrollHeight>root.clientHeight));
  await page.locator('[data-request=open-join]').focus();check('invite below many rooms remains reachable by focus',await page.locator('[data-request=open-join]').evaluate(node=>{const b=node.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight;}));
  await page.evaluate(()=>multiplayerUI.lobby());
  check('lobby keeps the selected aim mode visible',await page.getByRole('radio',{name:/누르는 동안/}).isChecked());
  await page.setViewportSize({width:1280,height:720});await page.evaluate(()=>multiplayerUI.view.root.style.setProperty('--battle-multi-scale',1));
  check('four joined residents have real portrait canvases',await page.locator('canvas.battle-multi-avatar').count()===4);
  check('resident face updates reuse its canvas and preserve other faces',await page.evaluate(()=>{const rows=[...multiplayerUI.view.playerRows.values()],canvases=rows.map(row=>row.avatar),before=canvases.map(canvas=>canvas.toDataURL());multiplayerUI.room.players[0].look={...multiplayerUI.room.players[0].look,hair:'#2467c4',hairStyle:'long'};multiplayerUI.update();return rows.every((row,i)=>row.avatar===canvases[i])&&canvases[0].toDataURL()!==before[0]&&canvases.slice(1).every((canvas,i)=>canvas.toDataURL()===before[i+1]);}));
  check('four empty places are individually visible',await page.locator('.battle-multi-open-slot:visible').count()===4);
  await page.evaluate(()=>{const r=multiplayerUI.room;for(let i=4;i<8;i++)r.players.push({id:'extra'+i,name:'친구 '+i,connected:true,ready:true});multiplayerUI.update();});
  check('full room has eight compact portraits',await page.locator('canvas.battle-multi-avatar').count()===8);
  check('full desktop room fits without roster scrolling',(await sample()).content.verticalOverflow<=1);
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
