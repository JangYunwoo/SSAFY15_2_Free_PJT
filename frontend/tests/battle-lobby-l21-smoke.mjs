import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve('.runtime/battle-lobby-l21');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
const page=await browser.newPage({viewport:{width:1280,height:720}});
const report={passed:false,kind:'local browser fixture with real DOM, resident portraits, native dialogs and callback/clipboard stubs',checks:[],sizes:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
const update=options=>page.evaluate(options=>multiplayerUI.lobby(options),options);
const events=key=>page.evaluate(key=>l21events.filter(event=>event[0]===key),key);
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5242')+'/tests/fixtures/battle-multiplayer-ui.html');
  await page.waitForFunction(()=>window.fixtureReady);await page.evaluate(()=>document.fonts.ready);
  await page.evaluate(()=>{
    window.l21events=[];window.l21fail='';window.l21hold='';
    for(const [callback,key]of [['onReady','ready'],['onChat','chat'],['onStart','start'],['onReconnect','reconnect'],['onLeave','leave']])multiplayerUI.view.callbacks[callback]=(...args)=>{
      l21events.push([key,...args]);if(l21fail===key)throw new Error(key+' 요청 실패');
      if(l21hold===key)return new Promise((resolve,reject)=>{window.l21release=error=>error?reject(new Error(error)):resolve();});
    };
    const names=['나 서울이','지우','하민','서연'];multiplayerUI.room.roomName='친구와 가볍게 한 판';
    multiplayerUI.room.players.forEach((player,i)=>{player.name=names[i];player.ready=i<2;player.look={type:i===2?'cat':'human',hair:['#7c4c2a','#33302f','#a97748','#593f36'][i],hairStyle:i===3?'bob':'short',fur:'#e7c797'};});
    multiplayerUI.lobby();
  });
  await page.waitForFunction(()=>multiplayerUI.view.root.contains(document.activeElement));
  check('header uses the actual room name and private metadata',await page.getByRole('heading',{name:'친구와 가볍게 한 판',exact:true}).isVisible()&&await page.locator('.battle-multi-lobby-meta').innerText()==='동글스울 레인저 · 초대 전용 대기실 · 개인전 · 4~8명');
  check('header shows actual connection count',await page.locator('.battle-multi-connection-chip').innerText()==='연결됨 · 4/8명');
  check('approved invitation illustration loads',await page.locator('.battle-multi-invite-head img').evaluate(img=>img.complete&&img.naturalWidth>0&&img.getAttribute('src')==='/battle-assets/ui/ranger-invite-icon-v1.png'));
  check('lobby chat starts empty and explains its room scope',await page.locator('.battle-floating-chat .chat-history-heading').textContent().then(text=>text.includes('같은 방 친구에게만 보여요'))&&await page.locator('.chat-history-empty').isVisible());
  await page.evaluate(()=>multiplayerUI.view.renderChat([{id:'b',name:'지우',text:'같이 레드팀 할래? <b>안전</b>',at:1}]));
  check('incoming lobby chat renders as text without HTML',await page.locator('.battle-multi-chat-message').textContent()==='지우같이 레드팀 할래? <b>안전</b>'&&await page.locator('.battle-multi-chat-message .chat-say b').count()===1);
  check('new chat appends without remounting live history',await page.evaluate(()=>{const first=multiplayerUI.view.chatLog.firstElementChild;multiplayerUI.view.renderChat([{id:'b',name:'지우',text:'같이 레드팀 할래? <b>안전</b>',at:1},{id:'c',name:'서연',text:'좋아!',at:2}]);return multiplayerUI.view.chatLog.children.length===2&&multiplayerUI.view.chatLog.firstElementChild===first;}));
  check('fifty-message window drops only its oldest live row',await page.evaluate(()=>{const messages=Array.from({length:50},(_,index)=>({id:'p',name:'친구',text:`메시지 ${index}`,at:index}));multiplayerUI.view.renderChat(messages);const retained=multiplayerUI.view.chatLog.children[1];multiplayerUI.view.renderChat([...messages,{id:'p',name:'친구',text:'메시지 50',at:50}]);return multiplayerUI.view.chatLog.children.length===50&&multiplayerUI.view.chatLog.firstElementChild===retained;}));
  check('host receives usable ready focus while start is unavailable',await page.locator('[data-request=ready]').evaluate(node=>node===document.activeElement));
  await page.getByLabel('대기실 메시지').fill('출발 준비됐어!');await page.getByRole('button',{name:'보내기',exact:true}).click();
  check('chat submit sends one trimmed room message',await events('chat').then(rows=>rows.length===1&&rows[0][1]==='출발 준비됐어!')&&await page.getByLabel('대기실 메시지').inputValue()==='');
  check('desktop keeps two roster columns beside invitation',await page.evaluate(()=>{const v=multiplayerUI.view;return getComputedStyle(v.roster).gridTemplateColumns.split(' ').length===2&&v.codeRegion.getBoundingClientRect().left>v.roster.getBoundingClientRect().right;}));
  check('four residents and four separate empty slots fill eight places',await page.locator('.battle-multi-roster>li:visible').count()===8&&await page.locator('canvas.battle-multi-avatar').count()===4&&await page.locator('.battle-multi-open-slot:visible').count()===4);
  check('server wait reason sits with footer actions',await page.locator('footer .battle-multi-start-reason').innerText()==='모두 준비되면 방장이 시작을 눌러 주세요.'&&await page.locator('[data-request=start]').isDisabled());
  await page.evaluate(()=>{const v=multiplayerUI.view;window.l21root=v.root;window.l21rows=[...v.playerRows.values()];window.l21canvases=l21rows.map(row=>row.avatar);window.l21faces=l21canvases.map(canvas=>canvas.toDataURL());window.l21ready=v.readyButton;v.readyButton.focus();multiplayerUI.room.players[0].look={...multiplayerUI.room.players[0].look,hair:'#2467c4',hairStyle:'long'};multiplayerUI.update();});
  check('snapshots preserve root, focused control and every player canvas',await page.evaluate(()=>{const v=multiplayerUI.view;return v.root===l21root&&document.activeElement===l21ready&&l21rows.every((row,i)=>v.playerRows.get(multiplayerUI.room.players[i].id)===row&&row.avatar===l21canvases[i]);}));
  check('changed look redraws only that real portrait',await page.evaluate(()=>l21canvases[0].toDataURL()!==l21faces[0]&&l21canvases.slice(1).every((canvas,i)=>canvas.toDataURL()===l21faces[i+1])));
  await page.evaluate(()=>{multiplayerUI.room.players.forEach(p=>p.ready=true);multiplayerUI.room.canStart=false;multiplayerUI.room.startReason='서버가 출발을 확인하고 있어요.';multiplayerUI.update();});
  check('authoritative canStart false wins over all ready participants',await page.locator('[data-request=start]').isDisabled()&&await page.locator('footer .battle-multi-start-reason').innerText()==='서버가 출발을 확인하고 있어요.');
  await page.evaluate(()=>{multiplayerUI.room.canStart=true;delete multiplayerUI.room.startReason;multiplayerUI.update();});
  check('authoritative canStart true enables host start',await page.locator('[data-request=start]').isEnabled());
  for(const [key,payload]of [['ready',false],['start',undefined]]){
    await page.evaluate(()=>{l21events.length=0;l21fail='';l21hold='';});await page.locator(`[data-request=${key}]`).click();
    const recorded=await events(key);check(key+' sends one current action payload',recorded.length===1&&(key!=='ready'||recorded[0][1]===payload));
    await page.evaluate(key=>{l21fail=key;},key);await page.locator(`[data-request=${key}]`).click();
    check(key+' rejection reports error and unlocks action',await page.getByRole('alert').getByText(key+' 요청 실패',{exact:true}).isVisible()&&await page.locator(`[data-request=${key}]`).isEnabled());
    await page.evaluate(key=>{l21fail='';l21hold=key;l21events.length=0;},key);await page.locator(`[data-request=${key}]`).click();
    check(key+' pending blocks all request duplicates',await page.evaluate(()=>{const v=multiplayerUI.view;v.readyButton.click();v.startButton.click();return v.root.getAttribute('aria-busy')==='true'&&v.readyButton.disabled&&v.startButton.disabled&&l21events.length===1;}));
    await page.evaluate(()=>{l21hold='';l21release();});await page.waitForFunction(()=>multiplayerUI.view.root.getAttribute('aria-busy')==='false');
  }
  check('ready requests leave flags unchanged until server snapshot',await page.evaluate(()=>multiplayerUI.room.players[0].ready&&multiplayerUI.view.readyButton.getAttribute('aria-pressed')==='true'));
  await update({busy:true});check('external busy disables ready and start',await page.locator('[data-request=ready]').isDisabled()&&await page.locator('[data-request=start]').isDisabled());await update({busy:false});
  for(const visibility of ['public','private']){
    await page.evaluate(visibility=>{multiplayerUI.room.visibility=visibility;multiplayerUI.update();},visibility);
    check(visibility+' metadata follows current server snapshot',(await page.locator('.battle-multi-lobby-meta').innerText()).includes(visibility==='private'?'초대 전용':'공개'));
  }
  await page.evaluate(()=>{multiplayerUI.room.host='b';multiplayerUI.room.players[0].ready=false;multiplayerUI.update();});
  check('host handoff hides start and promotes nonhost ready',await page.locator('[data-request=start]').isHidden()&&await page.locator('[data-request=ready]').evaluate(node=>node.classList.contains('is-primary')));
  await page.locator('[data-request=ready]').click();check('nonhost ready sends true once',(await events('ready')).at(-1)[1]===true);
  await page.evaluate(()=>{multiplayerUI.room.host='a';multiplayerUI.room.canStart=false;multiplayerUI.room.players[1].connected=false;multiplayerUI.room.players[1].reconnectMs=12500;multiplayerUI.update();});
  check('disconnected participant retains remaining grace status',await page.getByText('다시 연결 중 · 13초',{exact:true}).isVisible()&&await page.locator('.battle-multi-connection-chip').innerText()==='연결됨 · 3/8명');
  await page.evaluate(()=>multiplayerUI.room.reconnectGraceSeconds=17);await update({connection:'offline'});
  check('offline keeps grace information and disables room actions',await page.locator('.battle-multi-connection').getByText('연결이 돌아오면 자동으로 복귀해요. 최대 17초 동안 자리를 보관합니다.',{exact:true}).isVisible()&&await page.locator('[data-request=reconnect]').isVisible()&&await page.locator('[data-request=ready]').isDisabled()&&await page.locator('[data-request=start]').isDisabled()&&await page.getByLabel('대기실 메시지').isDisabled()&&await page.getByRole('button',{name:'보내기',exact:true}).isDisabled());
  for(const fail of [false,true]){
    await page.evaluate(fail=>{l21fail=fail?'reconnect':'';},fail);await page.locator('[data-request=reconnect]').click();
    check('retry '+(fail?'failure reports and releases':'success uses callback once'),(await events('reconnect')).length===(fail?2:1)&&await page.locator('[data-request=reconnect]').isEnabled()&&(!fail||await page.getByRole('alert').getByText('reconnect 요청 실패',{exact:true}).isVisible()));
  }
  await page.evaluate(()=>{l21fail='';});await update({connection:'connecting'});
  check('connecting shows status without manual retry',await page.locator('.battle-multi-connection-chip').innerText()==='연결 확인 중 · 3/8명'&&await page.locator('[data-request=reconnect]').isHidden());
  await page.evaluate(()=>{multiplayerUI.room.players[1].connected=true;multiplayerUI.room.canStart=true;multiplayerUI.room.phase='countdown';multiplayerUI.update();});
  check('countdown locks ready and start despite canStart true',await page.locator('[data-request=ready]').isDisabled()&&await page.locator('[data-request=start]').isDisabled()&&await page.locator('[data-request=start]').innerText()==='경기 준비 중');
  await page.evaluate(()=>{multiplayerUI.room.phase='finished';multiplayerUI.lobby({connection:'finished'});});
  check('finished phase retains final connection and blocked actions',await page.locator('.battle-multi-connection-chip').innerText()==='경기 종료 · 4/8명'&&await page.locator('[data-request=start]').isDisabled());
  await page.evaluate(()=>{const room=multiplayerUI.room;room.phase='waiting';room.lobbyMode='queue';room.joinCode='';room.queueIn=14.1;room.players.forEach(p=>p.ready=false);delete room.canStart;multiplayerUI.update();});
  check('queue hides invitation without a server code and offers ready',await page.locator('.battle-multi-invite-card').isHidden()&&await page.locator('[data-request=ready]').isVisible());
  check('queue requires every player to ready before host start',await page.locator('.battle-multi-section-head p').innerText()==='준비 0/4명'&&await page.locator('.battle-multi-start-reason').innerText()==='모두 준비되면 방장이 시작을 눌러 주세요.'&&await page.locator('[data-request=start]').isDisabled());
  await page.evaluate(()=>{multiplayerUI.room.gameMode='team';multiplayerUI.room.players.forEach((player,i)=>{player.team=i%2?1:2;});multiplayerUI.update();});
  check('team mode separates canonical red left and blue right',await page.evaluate(()=>{const roster=multiplayerUI.view.roster,red=roster.querySelector('[data-team="2"]'),blue=roster.querySelector('[data-team="1"]'),redStyle=getComputedStyle(roster,'::before'),blueStyle=getComputedStyle(roster,'::after');return roster.dataset.mode==='team'&&red.getBoundingClientRect().left<blue.getBoundingClientRect().left&&redStyle.content.includes('레드팀')&&blueStyle.content.includes('블루팀');}));
  check('team labels and open slots keep server team ids',await page.locator('.battle-multi-roster [data-self=true] .battle-multi-role').innerText().then(t=>t.includes('레드팀'))&&await page.locator('.battle-multi-team:visible').inputValue()==='2'&&await page.locator('.battle-multi-open-slot[data-team="1"]:visible').count()===2&&await page.locator('.battle-multi-open-slot[data-team="2"]:visible').count()===2);
  check('quick-match roster fills the full lobby width and names stay on one line',await page.evaluate(()=>{const v=multiplayerUI.view,content=v.root.querySelector('.battle-multi-content').getBoundingClientRect(),roster=v.roster.getBoundingClientRect();return roster.width>=content.width*.9&&[...v.roster.querySelectorAll('li:not(.battle-multi-open-slot)')].every(li=>{const name=li.querySelector('strong'),role=li.querySelector('.battle-multi-role');return name.getBoundingClientRect().height<40&&name.title===name.textContent&&role.getClientRects().length<=1;});}));
  await page.evaluate(()=>{multiplayerUI.room.players.pop();multiplayerUI.update();});check('queue still waits for required minimum',await page.locator('.battle-multi-start-reason').innerText()==='1명이 더 모이면 시작할 수 있어요.'&&await page.locator('[data-request=start]').isDisabled());
  await page.evaluate(()=>{const room=multiplayerUI.room;room.lobbyMode='custom';room.joinCode='ZXV987';room.players.push({id:'d',name:'서연',connected:true,ready:true});room.players.forEach(p=>p.ready=true);multiplayerUI.update();Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async code=>{window.l21copied=code;}}});});
  await page.getByRole('button',{name:'코드 복사',exact:true}).click();check('copy uses current server invite code',await page.evaluate(()=>l21copied==='ZXV987'));
  await page.evaluate(async()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('denied');}}});await multiplayerUI.view.copyCode();});
  check('clipboard failure selects the actual code with useful error',await page.locator('input[aria-label="초대 코드"]').evaluate(node=>document.activeElement===node&&node.selectionStart===0&&node.selectionEnd===node.value.length)&&await page.getByRole('alert').getByText('초대 코드를 선택했어요. 복사해서 친구에게 보내 주세요.',{exact:true}).isVisible());
  for(const opener of ['.battle-multi-back','.battle-multi-lobby-actions .is-quiet']){
    await page.locator(opener).click();const dialog=page.getByRole('dialog',{name:'대기실에서 나갈까요?'});
    check(opener+' opens native leave confirmation',await dialog.evaluate(node=>node.open&&node.matches(':modal')));
    await page.evaluate(()=>multiplayerUI.update());check('snapshot leaves modal focus in modal',await dialog.evaluate(node=>node.contains(document.activeElement)));
    await page.keyboard.press('Escape');check(opener+' cancellation restores exact opener',await page.locator(opener).evaluate(node=>node===document.activeElement));
  }
  await page.locator('.battle-multi-lobby-actions .is-quiet').click();await page.evaluate(()=>{l21fail='leave';});await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).locator('[data-request=leave]').click();
  check('leave rejection keeps native confirmation and unlocks retry',await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).isVisible()&&await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).getByRole('alert').innerText()==='leave 요청 실패'&&await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).locator('[data-request=leave]').isEnabled());
  await page.evaluate(()=>{l21fail='';l21hold='leave';l21events.length=0;});await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).locator('[data-request=leave]').click();await page.keyboard.press('Escape');
  check('pending leave cannot be dismissed or submitted twice',await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).isVisible()&&await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).locator('[data-request=leave]').isDisabled()&&(await events('leave')).length===1);
  await page.evaluate(()=>{l21hold='';l21release();});await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).waitFor({state:'detached'});
  check('successful leave restores opener after busy releases',await page.locator('.battle-multi-lobby-actions .is-quiet').evaluate(node=>document.activeElement===node));
  await page.keyboard.press('Escape');check('lobby Escape selects leave without submitting',await page.locator('.battle-multi-lobby-actions .is-quiet').evaluate(node=>document.activeElement===node));
  await page.keyboard.press('ArrowRight');check('keyboard arrows reach ready action',await page.locator('[data-request=ready]').evaluate(node=>document.activeElement===node));
  await page.keyboard.press('Shift+Tab');check('reverse Tab restores leave action',await page.locator('.battle-multi-lobby-actions .is-quiet').evaluate(node=>document.activeElement===node));
  await page.evaluate(()=>{window.pad={buttons:Array.from({length:16},()=>({pressed:false})),axes:[0,0]};Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad]});multiplayerUI.view.watchGamepad();pad.buttons[15].pressed=true;});
  await page.waitForFunction(()=>document.activeElement===multiplayerUI.view.readyButton);await page.evaluate(()=>{pad.buttons[15].pressed=false;window.l21beforeReady=l21events.filter(event=>event[0]==='ready').length;pad.buttons[0].pressed=true;});
  await page.waitForFunction(()=>l21events.filter(event=>event[0]==='ready').length>l21beforeReady);check('gamepad activates current existing ready action once',(await events('ready')).length===1);
  await page.evaluate(()=>{pad.buttons[0].pressed=false;});await page.locator('.battle-multi-back').click();await page.evaluate(()=>{pad.buttons[1].pressed=true;});await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).waitFor({state:'detached'});check('gamepad back dismisses only top dialog',true);
  await page.evaluate(()=>{pad.buttons[1].pressed=false;Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]});});
  await page.evaluate(()=>{for(let i=4;i<8;i++)multiplayerUI.room.players.push({id:'extra'+i,name:'친구 '+i,connected:true,ready:true});multiplayerUI.update();});
  check('full room has eight stable real portraits and no empty places',await page.locator('canvas.battle-multi-avatar').count()===8&&await page.locator('.battle-multi-open-slot:visible').count()===0);
  await page.evaluate(()=>{multiplayerUI.room.players.length=4;multiplayerUI.room.roomName='친구와 가볍게 한 판';multiplayerUI.update();});
  check('departures restore four empty slots without replacing survivors',await page.locator('.battle-multi-open-slot:visible').count()===4&&await page.evaluate(()=>multiplayerUI.view.playerRows.get('a')===l21rows[0]));
  for(const [width,height]of [[1920,1080],[1280,720],[640,480],[375,812],[320,640],[640,360]])for(const scale of [1,2]){
    await page.setViewportSize({width,height});await page.evaluate(scale=>{const root=multiplayerUI.view.root;root.style.setProperty('--battle-multi-scale',scale);root.scrollTop=0;root.querySelector('.battle-multi-content').scrollTop=0;},scale);
    const size=await page.evaluate(()=>{const root=multiplayerUI.view.root,box=node=>{const b=node.getBoundingClientRect();return {x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width,height:b.height};};return {root:box(root),content:box(root.querySelector('.battle-multi-content')),header:box(root.querySelector('header')),footer:box(root.querySelector('footer')),overflow:root.scrollWidth-root.clientWidth,contentOverflow:root.querySelector('.battle-multi-content').scrollWidth-root.querySelector('.battle-multi-content').clientWidth,actions:[...root.querySelectorAll('.battle-multi-lobby-actions button:not([hidden])')].map(box),chat:multiplayerUI.view.chatRegion.hidden?null:box(multiplayerUI.view.chatRegion)};});
    report.sizes.push({width,height,scale,...size});
    const docked=width>=1024&&height>600&&size.chat;
    check(`${width}x${height} scale ${scale} panel fits, stays centered or beside the docked chat`,size.root.x>=0&&size.root.y>=0&&size.root.right<=width+1&&size.root.bottom<=height+1&&size.overflow<=1&&(docked?size.root.x>=size.chat.right:Math.abs(size.root.x+size.root.width/2-width/2)<=1));
    if(size.chat)check(`${width}x${height} scale ${scale} lobby chat does not cover the panel`,size.chat.x>=size.root.right||size.chat.right<=size.root.x||size.chat.y>=size.root.bottom-1);
    check(`${width}x${height} scale ${scale} header and scrollable body retain space`,size.header.height>=50&&size.content.height>=50&&size.contentOverflow<=1);
    if(scale===1&&height>600)check(`${width}x${height} scale ${scale} footer and all actions remain visible`,size.footer.y>=size.root.y&&size.footer.bottom<=size.root.bottom+1&&size.actions.every(action=>action.x>=size.root.x&&action.right<=size.root.right+1&&action.y>=size.footer.y&&action.bottom<=size.root.bottom+1));
    else for(const action of await page.locator('.battle-multi-lobby-actions button:visible').all()){await action.scrollIntoViewIfNeeded();check(`${width}x${height} scale ${scale} ${await action.textContent()} remains reachable by scrolling`,await action.evaluate(node=>{const box=node.getBoundingClientRect(),panel=node.closest('.battle-multiplayer-lobby').getBoundingClientRect();return box.left>=panel.left&&box.right<=panel.right+1&&box.top>=panel.top&&box.bottom<=panel.bottom+1;}));}
    if(scale===1&&[1280,375].includes(width))await page.screenshot({path:resolve(output,`l21-${width}.png`)});
  }
  check('no browser exceptions',report.errors.length===0);report.passed=true;
}catch(error){report.failure=String(error.stack||error);await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'checks.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,sizes:report.sizes.length,failure:report.failure,output}));}
