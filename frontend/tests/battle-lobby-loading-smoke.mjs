import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import http from 'node:http';
import {startFpsServer} from '../server/fps-server.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const port=Number(process.env.BATTLE_LOADING_TEST_PORT||5192),base=`http://127.0.0.1:${port}`;
const worker=await startFpsServer({internalPort:0,bridgeSecret:'',allowedOrigins:[base]}),workerPort=worker.address.port;
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{windowsHide:true,stdio:'ignore',env:{...process.env,FPS_PORT:String(workerPort)}});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--no-proxy-server','--use-angle=d3d11']});
const errors=[],report={kind:'real DOM/3D assets and two browsers against the real FPS worker; Java ticket endpoint stubbed',checks:[],timings:{}};
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);console.log(name);};
const post=(url,data,headers={})=>new Promise((resolve,reject)=>{const request=http.request(url,{method:'POST',headers:{'Content-Type':'application/json',...headers}},response=>{let body='';response.on('data',chunk=>body+=chunk);response.on('end',()=>{try{assert.equal(response.statusCode,200,body);resolve(JSON.parse(body));}catch(error){reject(error);}});});request.on('error',reject);request.end(JSON.stringify(data));});
let release,heartbeat,diagnostics;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
 await mkdir('.audit/lobby-loading',{recursive:true});
 const page=await browser.newPage({viewport:{width:1280,height:720}});page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/tests/fixtures/battle-multiplayer-ui.html',{waitUntil:'domcontentloaded',timeout:150000});await page.waitForFunction(()=>window.fixtureReady,{},{timeout:150000});
 await page.evaluate(()=>{window.originalEntry=multiplayerUI.view.root;multiplayerUI.room.players[0].look={type:'human',hair:'#7c4c2a',hat:'none'};multiplayerUI.lobby();});
 check('lobby is a popup above the same main menu',await page.locator('.battle-lobby-dialog[open]').isVisible()&&await page.evaluate(()=>originalEntry.isConnected&&originalEntry.inert));
 check('pre-match aim picker is removed',await page.locator('.battle-multiplayer-lobby .battle-multi-aim-mode').count()===0);
 await page.waitForFunction(()=>{const row=multiplayerUI.view.playerRows.get('a');return row.avatar.getContext('2d').getImageData(0,0,128,128).data.some(v=>v);});
 await page.evaluate(()=>multiplayerUI.view.renderChat(Array.from({length:20},(_,at)=>({id:'a',name:'친구',text:'함께 준비해요!',at}))));
 for(const [width,height]of [[1920,1080],[1280,720],[390,844]]){
  await page.setViewportSize({width,height});
  const boxes=await page.evaluate(()=>{const box=node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};};return {lobby:box(document.querySelector('.battle-lobby-dialog')),chat:box(document.querySelector('.battle-floating-chat'))};});
  check(`${width}x${height} chat fits below lobby`,boxes.chat.x>=0&&boxes.chat.right<=width+1&&boxes.chat.bottom<=height+1&&boxes.chat.y>=boxes.lobby.bottom-1);
  if(width>760)check(`${width}x${height} lobby is vertically centered`,Math.abs((boxes.lobby.y+boxes.lobby.bottom)/2-height/2)<2);
  await page.screenshot({path:`.audit/lobby-loading/lobby-${width}.png`});
 }
 await page.evaluate(()=>multiplayerUI.view.renderChat([{id:'a',name:'나',text:'준비됐어요!',at:1}]));
 check('lobby uses the world chat styles for its input, send button and own bubble',await page.evaluate(()=>{const view=multiplayerUI.view,reference=document.createElement('section');reference.id='chatBox';reference.className='open';reference.innerHTML='<ul class="chat-log"><li class="mine"><span class="chat-say"><b>나</b>준비됐어요!</span></li></ul><form class="chat-input pill"><input><button class="chat-send-btn">보내기</button></form>';document.body.append(reference);const equal=(actual,expected)=>['backgroundColor','borderRadius','fontSize','boxShadow'].every(key=>getComputedStyle(actual)[key]===getComputedStyle(expected)[key]);const result=equal(view.chatForm,reference.querySelector('form'))&&equal(view.chatSend,reference.querySelector('button'))&&equal(view.chatLog.firstElementChild,reference.querySelector('li'));reference.remove();return result;}));
 await page.getByLabel('대기실 메시지').focus();await page.keyboard.press('Escape');check('escape folds room chat without leaving the lobby',await page.locator('.battle-floating-chat .chat-bar').isVisible()&&await page.locator('.battle-lobby-dialog[open]').isVisible());await page.getByRole('button',{name:'💬 채팅 Enter'}).click();check('folded room chat reopens and preserves its history',await page.getByLabel('대기실 메시지').evaluate(node=>node===document.activeElement)&&await page.locator('.battle-multi-chat-message').textContent()==='나준비됐어요!');
 check('IME confirmation does not fold chat or move focus',await page.evaluate(()=>{const view=multiplayerUI.view;view.chatInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,bubbles:true}));return view.chatRegion.classList.contains('open')&&document.activeElement===view.chatInput;}));
 await page.getByLabel('대기실 메시지').fill('함께 준비해요');await page.getByRole('button',{name:'보내기',exact:true}).click();check('floating chat uses existing room callback',await page.evaluate(()=>multiplayerUI.events.some(e=>e[0]==='chat'&&e[1]==='함께 준비해요')));
 await page.evaluate(async()=>{const {BattleRoyaleGame}=await import('/src/game/minigames/battleRoyale.js');const game={state:'lobby',busy:false,ctx:{},client:{leave:async()=>{}},sendStop(){},openMultiplayer(){multiplayerUI.entry();},openMain(){throw Error('대기실 퇴장 중 메인을 재생성했어요');}};multiplayerUI.view.callbacks.onLeave=()=>BattleRoyaleGame.prototype.leaveMultiplayer.call(game);});
 await page.getByRole('button',{name:'방 목록으로',exact:true}).click();await page.getByRole('dialog',{name:'대기실에서 나갈까요?'}).getByRole('button',{name:'방에서 나가기',exact:true}).click();await page.getByRole('dialog',{name:'매칭 찾기'}).waitFor();
 check('leaving returns to room browser over original entry',await page.evaluate(()=>multiplayerUI.view.root===originalEntry&&!originalEntry.inert));await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'방 만들기',exact:true}).click();check('team copy updated',await page.locator('option[value=team]').textContent()==='팀전·협동해서 전투');await page.keyboard.press('Escape');
 check('lazy menu can start FPS practice without legacy arena assets and keeps its companion',await page.evaluate(async()=>{const {BattleRoyaleGame}=await import('/src/game/minigames/battleRoyale.js');const payloads=[],noop=()=>{},game={menuReady:true,presentation:{ready:false,enableSound(){throw Error('legacy sound loaded');}},ctx:{save:{look:{type:'human'}}},companion:{name:'보리'},epoch:0,viewRig:{},clearTutorial:noop,closeMultiplayerView:noop,releaseLook:noop,clearBattleMeshes:noop,resetBattleChat:noop,paintLobby:noop,makeClient:()=>({mine:async()=>null,practice:async payload=>payloads.push(payload)})};await BattleRoyaleGame.prototype.enterQueue.call(game,true);return payloads.length===1&&payloads[0].companion==='보리'&&payloads[0].mapId==='garden';}));
 check('practice stays unavailable until either menu or legacy assets are ready',await page.evaluate(async()=>{const {BattleRoyaleGame}=await import('/src/game/minigames/battleRoyale.js');await BattleRoyaleGame.prototype.enterQueue.call({menuReady:false,presentation:{ready:false},clearTutorial(){throw Error('entered before ready');}},true);return true;}));
 const requests=[];await page.route('**/api/v1/**',route=>route.fulfill({json:new URL(route.request().url()).pathname.endsWith('/me')?{player:{look:{type:'human'}}}:{items:[]}}));page.on('request',request=>requests.push(request.url()));
 await page.goto(base+'/battle-play.html?ux-audit=1');await page.locator('[data-request=open-browser]').waitFor({timeout:150000});await page.locator('.battle-entry-loading[open]').waitFor({state:'hidden',timeout:150000});
 report.timings.mainMs=await page.evaluate(()=>performance.now());check('main no longer waits for legacy arena downloads',!requests.some(url=>/arena_heightfield|poses_armed|animation_manifest/.test(url)));
 await page.close();
 const roomId=randomUUID(),loadingId=randomUUID(),ids=[randomUUID(),randomUUID()],headers={'X-Fps-Room-Key':randomUUID()};
 const internal=`http://127.0.0.1:${worker.internalAddress.port}/rooms/${roomId}`;
 const zones=JSON.parse(await readFile('../shared/battle-rules.json','utf8')).zone;
 await post(internal,{mapId:'garden',gameMode:'solo',loadingId,roster:ids.map((id,i)=>({id,name:'loader'+i,team:0,bot:false})),zones},headers);
 heartbeat=setInterval(()=>void post(internal+'/status',{left:[]},headers).catch(()=>{}),1000);
 const pages=[];let held=false;
 const slowContext=await browser.newContext(),fastContext=await browser.newContext();
 for(const [i,context]of [fastContext,slowContext].entries()){
  const p=await context.newPage();pages.push(p);p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/api/v1/auth/csrf',route=>route.fulfill({json:{headerName:'X-CSRF-TOKEN',token:'local-test'}}));
  await p.route('**/api/v1/survival/battle/rooms/*/fps-session',async route=>route.fulfill({json:{roomId,...await post(internal+'/ticket',{playerId:ids[i]},headers)}}));
  if(i===1)await p.route('**/fps-assets/dongle-rifle-design-v1.glb',async route=>{held=true;await new Promise(resolve=>{release=resolve;});await route.continue();});
  await p.goto(base+`/fps-online.html?battle=${roomId}&map=garden&loadingId=${loadingId}`,{waitUntil:'domcontentloaded'});
 }
 const [fast,slow]=pages;
 diagnostics=setInterval(()=>{for(const [i,p]of pages.entries())void p.evaluate(()=>({phase:window.fpsOnline?.snapshot()?.phase,status:document.querySelector('.battle-entry-loading-status')?.textContent,loaded:window.fpsOnline?.snapshot()?.loadedCount})).then(state=>console.log('peer',i,JSON.stringify(state))).catch(()=>{});},10000);
 await fast.waitForFunction(()=>{if(document.querySelector('.battle-entry-loading-title')?.textContent==='경기장에 들어가지 못했어요')throw Error(document.querySelector('.battle-entry-loading-status').textContent);return window.fpsOnline?.snapshot()?.loadedCount===1;},{},{timeout:180000});
 const waiting=await post(internal+'/status',{left:[]},headers);check('one prepared renderer cannot start the match',held&&waiting.phase==='loading'&&waiting.elapsed===0);
 check('both clients retain loading cover',await fast.locator('.battle-entry-loading[open]').isVisible()&&await slow.locator('.battle-entry-loading[open]').isVisible());
 await fast.screenshot({path:'.audit/lobby-loading/waiting.png'});release();release=null;
 for(const p of pages){await p.waitForFunction(()=>window.fpsOnline?.snapshot()?.phase==='playing',{},{timeout:180000});await p.locator('.battle-entry-loading[open]').waitFor({state:'hidden'});}
 check('both renderers share one countdown and start',true);report.timings.fpsMs=await Promise.all(pages.map(p=>p.evaluate(()=>performance.getEntriesByName('fps-map-loading').map(e=>e.duration))));
 await fast.screenshot({path:'.audit/lobby-loading/ready.png'});
 check('no browser exceptions',errors.length===0);report.passed=true;
}catch(error){report.failure=error.stack;report.errors=errors;for(const [i,p]of browser.contexts().flatMap(context=>context.pages()).entries())await p.screenshot({path:`.audit/lobby-loading/failure-${i}.png`}).catch(()=>{});throw error;}
finally{clearInterval(diagnostics);clearInterval(heartbeat);release?.();await writeFile('.audit/lobby-loading/report.json',JSON.stringify(report,null,2));await browser.close();vite.kill();await worker.close();console.log(JSON.stringify(report));}
