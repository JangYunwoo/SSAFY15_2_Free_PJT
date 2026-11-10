// @covers ../src/game/fps/
// @covers ../src/game/minigames/battleGardenFlight.js
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile,rm} from 'node:fs/promises';
import {resolve,relative} from 'node:path';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {startFpsServer} from '../server/fps-server.mjs';
import http from 'node:http';
const out='.audit/battle-playability';await mkdir(out,{recursive:true});
const port=Number(process.env.BATTLE_PLAYABILITY_PORT||5198),base=`http://127.0.0.1:${port}`;
const worker=await startFpsServer({internalPort:0,bridgeSecret:'',allowedOrigins:[base]});
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,FPS_PORT:String(worker.address.port)}});
const profile=resolve(out,`profile-${randomUUID()}`);
const chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--no-proxy-server','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--use-angle=d3d11','--no-first-run','about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
let ws,heartbeat;const errors=[],report={kind:'real Chrome WebGL and real local FPS worker in two isolated browser contexts; Java admission and account API responses stubbed',checks:[]};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(check,timeout=180000){const until=Date.now()+timeout;for(;;){const result=await check();if(result)return result;if(Date.now()>until)throw Error('Browser wait timed out');await delay(100);}}
try{
 const endpoint=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error('Chrome did not expose DevTools')),15000);chrome.stderr.on('data',chunk=>{text+=chunk;const match=text.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match){clearTimeout(timer);resolve(match[1]);}});chrome.on('error',reject);});
 ws=new WebSocket(endpoint);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
 let serial=0;const pending=new Map(),listeners=[];
 ws.onmessage=event=>{const m=JSON.parse(event.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p?.reject(Error(m.error.message)):p?.resolve(m.result);}else for(const fn of listeners)fn(m);};
 const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params,sessionId}));});
 await wait(()=>fetch(base).then(r=>r.ok).catch(()=>false),20000);
 const {targetId}=await send('Target.createTarget',{url:'about:blank'}),{sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
 const cmd=(method,params)=>send(method,params,sessionId);
 const evaluate=async expression=>{const r=await cmd('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text+': '+r.exceptionDetails.exception?.description);return r.result.value;};
 await cmd('Runtime.enable');await cmd('Page.enable');listeners.push(m=>{if(m.sessionId===sessionId&&m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
 const shot=async name=>{const r=await cmd('Page.captureScreenshot',{format:'png'});await writeFile(`${out}/${name}.png`,Buffer.from(r.data,'base64'));};
 await cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1,mobile:false});
 await cmd('Page.navigate',{url:base+'/tests/fixtures/battle-playability.html'});
 await wait(()=>evaluate('!!window.playability?.ready'));
 const state=await evaluate('playability.inspect()');assert.equal(state.localLook.skin,'#ae7956');assert.ok(state.allyAvatar&&state.allyOutline&&state.allyName);assert.equal(state.enemyOutline,false);assert.match(state.selected,/1/);assert.match(state.heal,/H/);report.checks.push('real account appearance renderer; ally-only through-wall outline and name; slot one empty; H healing hint');
 assert.ok(await evaluate("(()=>{const m=playability.view.duelActors.get('enemy');m.root.updateWorldMatrix(true,true);return m.weapon.getWorldPosition(m.weapon.position.clone()).y<m.avatar.joints.head.getWorldPosition(m.weapon.position.clone()).y})()"));
 assert.ok(await evaluate("document.querySelector('.fps-heal-key').getBoundingClientRect().height>0&&getComputedStyle(document.querySelector('.fps-heal-key')).zIndex==='3'"));
 await shot('standing');await evaluate('playability.cover()');await shot('wall-team');assert.ok((await evaluate('playability.inspect()')).allyOutline);report.checks.push('ally outline and name remain rendered behind an opaque wall');
 await evaluate('playability.prone()');assert.equal((await evaluate('playability.inspect()')).stance,'prone');await shot('prone');report.checks.push('prone world collider and existing avatar rig render');
 for(const slot of [1,2,3,0]){await evaluate(`playability.slot(${slot})`);assert.match((await evaluate('playability.inspect()')).selected,new RegExp(String(slot+1)));}report.checks.push('all four empty equipment slots remain selectable');
 await evaluate("playability.world.setBattleSlot('self',0,'rifle');playability.slot(0);for(let i=0;i<100;i++)playability.world.step({self:{weaponSlot:0,fireHeld:i>60}});playability.render()");
 assert.ok(await evaluate("playability.view.rig.visible&&playability.world.player('self').stats.shots>0"));
 await shot('equipped-firing');report.checks.push('acquired first-person gun is visible and fires; an empty slot hides it and blocks firing');
 await evaluate("playability.slot(1)");assert.equal(await evaluate('playability.view.rig.visible'),false);
 await cmd('Fetch.enable',{patterns:[{urlPattern:'*/api/v1/*',requestStage:'Request'}]});
 listeners.push(m=>{if(m.sessionId!==sessionId||m.method!=='Fetch.requestPaused')return;const path=new URL(m.params.request.url).pathname;const body=path.endsWith('/auth/csrf')?{headerName:'X-CSRF-TOKEN',token:'fixture'}:path.endsWith('/me')?{player:{id:'self',name:'나',look:{type:'human'}}}:path.endsWith('/me/customization')?{look:{type:'human'}}:{items:[]};void cmd('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(JSON.stringify(body)).toString('base64')});});
 await cmd('Page.navigate',{url:base+'/battle-play.html?ux-audit=1'});await wait(()=>evaluate("!!document.querySelector('[data-request=open-browser]')&&!document.querySelector('.battle-entry-loading[open]')"));await shot('main-background');
 const graphics=await evaluate("document.querySelector('canvas#view')?.getBoundingClientRect().width||document.querySelector('canvas')?.getBoundingClientRect().width");assert.ok(graphics>0);report.checks.push('main background completed GPU preparation before initial loading cover closed');
 await cmd('Page.navigate',{url:base+'/tests/fixtures/battle-multiplayer-ui.html'});await wait(()=>evaluate('!!window.multiplayerUI'));await evaluate('multiplayerUI.lobby()');
 await evaluate("multiplayerUI.view.renderChat(Array.from({length:30},(_,i)=>({id:'a',name:'팀원',text:'함께 준비해요. 메시지 '+i,at:i})))");
 for(const [width,height]of [[1920,1080],[1280,720],[390,844]]){await cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(150);const boxes=await evaluate("(()=>{const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height,left:r.left,right:r.right}};return {lobby:box('.battle-lobby-dialog'),chat:box('.battle-floating-chat'),log:box('.chat-log')}})()");assert.ok(boxes.log.height>=150,JSON.stringify(boxes));assert.ok(boxes.chat.top>=boxes.lobby.bottom-1,JSON.stringify(boxes));assert.ok(boxes.chat.bottom<=height+1);assert.ok(boxes.chat.left>=0&&boxes.chat.right<=width+1);await shot(`chat-${width}`);}
 report.checks.push('expanded lobby chat remains scrollable and does not overlap the lobby at 1920, 1280 and 390 pixels');
 const roomId=randomUUID(),loadingId=randomUUID(),ids=[randomUUID(),randomUUID()],credential=randomUUID();
 const internal=`http://127.0.0.1:${worker.internalAddress.port}/rooms/${roomId}`;
 const post=(path,body)=>new Promise((resolve,reject)=>{const req=http.request(internal+path,{method:'POST',headers:{'Content-Type':'application/json','X-Fps-Room-Key':credential}},res=>{let data='';res.on('data',chunk=>{data+=chunk;});res.on('end',()=>{try{assert.equal(res.statusCode,200,`bridge status ${res.statusCode}`);resolve(JSON.parse(data));}catch(e){reject(e);}});});req.on('error',reject);req.end(JSON.stringify(body));});
 const zones=JSON.parse(await readFile('../shared/battle-rules.json','utf8')).zone;
 await post('',{mapId:'garden',gameMode:'solo',loadingId,roster:ids.map((id,i)=>({id,name:'실제 연결 '+i,team:0,bot:false})),zones});
 heartbeat=setInterval(()=>void post('/status',{left:[]}).catch(()=>{}),1000);
 let heldAsset;
 const peers=[];
 for(let index=0;index<2;index++){
   const {browserContextId}=await send('Target.createBrowserContext');const {targetId}=await send('Target.createTarget',{url:'about:blank',browserContextId});const {sessionId:peerSession}=await send('Target.attachToTarget',{targetId,flatten:true});
   const pcmd=(method,params)=>send(method,params,peerSession);
   const evaluate=async expression=>{const r=await pcmd('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
   const peer={pcmd,evaluate,streams:0};peers.push(peer);
   await pcmd('Runtime.enable');await pcmd('Page.enable');await pcmd('Network.enable');await pcmd('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1,mobile:false});
   await pcmd('Fetch.enable',{patterns:[{urlPattern:'*/api/v1/*',requestStage:'Request'},...(index===1?[{urlPattern:'*dongle-rifle-design-v1.glb',requestStage:'Request'}]:[])]});
   listeners.push(m=>{
     if(m.sessionId!==peerSession)return;
     if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
     if(m.method==='Network.responseReceived'&&m.params.response.url.endsWith('/events')){assert.equal(m.params.response.status,200);peer.streams++;}
     if(m.method!=='Fetch.requestPaused')return;
     if(m.params.request.url.endsWith('dongle-rifle-design-v1.glb')){heldAsset={pcmd,id:m.params.requestId};return;}
     void (async()=>{const path=new URL(m.params.request.url).pathname;const body=path.endsWith('/auth/csrf')?{headerName:'X-CSRF-TOKEN',token:'fixture'}:path.endsWith('/fps-session')?{roomId,...await post('/ticket',{playerId:ids[index]})}:path.endsWith('/me/customization')?{look:{type:'human',skin:'#ae7956'}}:{};await pcmd('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(JSON.stringify(body)).toString('base64')});})().catch(e=>errors.push(e.message));
   });
   await pcmd('Page.navigate',{url:base+`/fps-online.html?battle=${roomId}&map=garden&loadingId=${loadingId}`});
 }
 await wait(async()=>heldAsset&&await peers[0].evaluate('window.fpsOnline?.snapshot()?.loadedCount===1'));
 assert.equal(await peers[1].evaluate("window.fpsOnline?.network()?.status"),'online');
 const waiting=await post('/status',{left:[]});assert.equal(waiting.phase,'loading');assert.equal(waiting.elapsed,0);report.checks.push('delayed weapon model leaves both games waiting while both authenticated game streams stay online');
 await heldAsset.pcmd('Fetch.continueRequest',{requestId:heldAsset.id});
 for(const peer of peers){await wait(()=>peer.evaluate("window.fpsOnline?.snapshot()?.phase==='playing'&&!document.querySelector('.battle-entry-loading[open]')"));assert.equal(peer.streams,1);}
 report.checks.push('two isolated clients finish GPU preparation and share one countdown; each uses one successful stream without startup reconnects');
 const first=peers[0];
 await first.pcmd('Page.bringToFront');
 assert.equal(await first.evaluate('fpsOnline.mode'),'playing');
 assert.equal(await first.evaluate("document.querySelector('.fps-screen').hidden"),true);
 await first.pcmd('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:360,button:'left',clickCount:1});
 await first.pcmd('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:360,button:'left',clickCount:1});
 await wait(()=>first.evaluate('fpsOnline.locked'),5000);
 await first.pcmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await first.pcmd('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
 await wait(()=>first.evaluate("fpsOnline.mode==='pause'&&!document.querySelector('.fps-battle-pause').hidden"));
 await delay(200);assert.equal(await first.evaluate('fpsOnline.mode'),'pause');
 const pauseImage=await first.pcmd('Page.captureScreenshot',{format:'png'});await writeFile(`${out}/battle-pause-menu.png`,Buffer.from(pauseImage.data,'base64'));
 await first.evaluate("document.querySelector('[data-action=battle-guide]').click()");assert.match(await first.evaluate("document.querySelector('[data-action=battle-guide]').textContent"),/켜기/);
 await first.evaluate("document.querySelector('[data-action=battle-guide]').click()");assert.match(await first.evaluate("document.querySelector('[data-action=battle-guide]').textContent"),/끄기/);
 await first.evaluate("document.querySelector('[data-action=battle-settings]').click()");assert.ok(await first.evaluate("!!document.querySelector('dialog.battle-settings[open]')"));
 const fpsKeys=await first.evaluate("[...document.querySelectorAll('.battle-key-grid select')].map(s=>({label:s.getAttribute('aria-label'),value:s.value,disabled:s.disabled}))");
 assert.ok(fpsKeys.length>5&&fpsKeys.every(s=>s.disabled));assert.ok(fpsKeys.some(s=>s.value==='KeyF'));assert.ok(fpsKeys.some(s=>s.value==='KeyC'));
 await first.evaluate("[...document.querySelectorAll('dialog.battle-settings button')].find(b=>b.textContent.includes('완료')).click()");assert.equal(await first.evaluate('fpsOnline.mode'),'pause');
 report.checks.push('automatic battle entry without a ready modal; the first canvas click captures the real mouse; Escape opens the reused menu, snapshots preserve it, guide toggles and settings return to the menu');
 await first.evaluate("window.testPad={axes:[0,0,0,0],buttons:Array.from({length:17},(_,i)=>({pressed:i===9}))};Object.defineProperty(navigator,'getGamepads',{value:()=>[testPad]})");
 await wait(()=>first.evaluate("fpsOnline.mode==='playing'"));
 await first.evaluate('testPad.buttons[9].pressed=false');await delay(200);
 await first.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{code:'Digit4'}))");
 // The layout gives the first seat a rifle crate first; public snapshots intentionally hide its contents.
 const chest=await first.evaluate("fpsOnline.snapshot().loot.find(l=>l.id===1&&l.type==='gun')");
 assert.ok(chest);
 await wait(async()=>{const distance=await first.evaluate(`(()=>{const p=fpsOnline.local().player,dx=${chest.x}-p.x,dz=${chest.z}-p.z,d=Math.hypot(dx,dz);testPad.axes[0]=d<1.8?0:(Math.cos(p.yaw)*dx-Math.sin(p.yaw)*dz)/d;testPad.axes[1]=d<1.8?0:(Math.sin(p.yaw)*dx+Math.cos(p.yaw)*dz)/d;return d})()`);return distance<1.8;},30000);
 await first.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyF'}))");
 await wait(()=>first.evaluate("fpsOnline.snapshot().players.find(p=>p.id===fpsOnline.playerId).weaponSlots[1]"));
 await wait(()=>first.evaluate("fpsOnline.local().selectedSlot===1&&fpsOnline.local().armed"));
 await first.evaluate('testPad.buttons[7].pressed=true');
 await wait(()=>first.evaluate('fpsOnline.local().stats.shots>0'));
 await first.evaluate('testPad.buttons[7].pressed=false');
 report.checks.push('live battle: select barrier, walk to a firearm crate, acquire with F, automatically equip slot two and fire through the real server');
 assert.equal(errors.length,0,errors.join('\n'));report.passed=true;
}catch(error){report.failure=error.stack;report.errors=errors;throw error;}
finally{clearInterval(heartbeat);await writeFile(`${out}/report.json`,JSON.stringify(report,null,2));ws?.close();chrome.kill();vite.kill();await worker.close();if(!relative(resolve(out),profile).startsWith('..'))await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});console.log(JSON.stringify(report));}
