import {createServer} from 'vite';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {startFpsServer} from '../server/fps-server.mjs';
import {createFpsWorld} from '../src/game/fps/core.js';
import {getFpsMap} from '../src/game/fps/maps.js';
import {BATTLE_WEAPON_IDS} from '../src/game/fps/weapons.js';
let api,web,auth,keepAlive;
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
// @covers frontend/src/fps-online.js
// @covers frontend/src/game/fps/battle-match.js
// @covers frontend/src/game/fps/battle-pickup-prompt.js

const out=resolve('../tmp/battle-treasure-live-browser');
await mkdir(out,{recursive:true});
const port=9354;
const chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
  '--headless=new',`--remote-debugging-port=${port}`,`--user-data-dir=${out}/profile`,
  '--no-first-run','--no-default-browser-check','--no-proxy-server','--disable-background-networking',
  '--disable-component-update','--disable-sync','--enable-unsafe-swiftshader',
  '--disable-renderer-backgrounding','--disable-background-timer-throttling',
  '--window-size=1280,900','about:blank',
],{stdio:['ignore','ignore','pipe'],windowsHide:true});
let launchError;chrome.on('error',error=>{launchError=error;});
chrome.stderr.on('data',data=>{if(!String(data).includes('DevTools listening'))return;console.log(String(data).trim());});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(read,label,timeout=150000){const started=Date.now();while(Date.now()-started<timeout){if(launchError)throw launchError;const value=await read();if(value)return value;await delay(100);}throw Error(`Timed out: ${label}`);}
let socket,session,id=0;
const pending=new Map(),errors=[],checks=[];
function send(method,params={},browser=false){return new Promise((resolve,reject)=>{const request=++id;const timer=setTimeout(()=>{pending.delete(request);reject(Error(`CDP timeout: ${method}`));},30000);pending.set(request,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});socket.send(JSON.stringify({id:request,method,params,...(!browser&&session?{sessionId:session}:{})}));});}
async function evaluate(expression){const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text+': '+(result.exceptionDetails.exception?.description||''));return result.result.value;}
async function click(selector){const rect=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing '+${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...rect,button:'left',clickCount:1});}
async function button(text){const selector=await evaluate(`(()=>{const e=[...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(text)}&&!e.closest('[hidden]'));if(!e)throw Error('Missing button '+${JSON.stringify(text)});e.dataset.smokeTarget='yes';return '[data-smoke-target=yes]';})()`);await click(selector);await evaluate(`document.querySelector('[data-smoke-target=yes]')?.removeAttribute('data-smoke-target')`);}
async function key(code,down=true){await send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',code,key:code.startsWith('Digit')?code.slice(-1):code==='Escape'?'Escape':code.slice(-1).toLowerCase(),windowsVirtualKeyCode:code==='Escape'?27:code.startsWith('Digit')?48+Number(code.slice(-1)):code.charCodeAt(code.length-1)});}
async function tap(code){await key(code);await key(code,false);}
async function shot(){for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:400,y:300,button:'left',clickCount:1});}
async function screenshot(name){const result=await send('Page.captureScreenshot',{format:'png'});await writeFile(`${out}/${name}.png`,Buffer.from(result.data,'base64'));}
function checked(name){checks.push(name);console.log(`PASS ${name}`);}
try{
  const version=await until(async()=>{try{return await(await fetch(`http://127.0.0.1:${port}/json/version`)).json();}catch{return false;}},'browser launch',20000);
  socket=new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  console.log('Connected to local Chrome');
  socket.addEventListener('close',()=>{for(const waiting of pending.values())waiting.reject(Error('Chrome connection closed'));pending.clear();});
  socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id){const waiting=pending.get(message.id);pending.delete(message.id);if(message.error)waiting?.reject(Error(JSON.stringify(message.error)));else waiting?.resolve(message.result);}else if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text);});
  const target=await send('Target.createTarget',{url:'about:blank'},true);
  session=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},true)).sessionId;
  await send('Target.activateTarget',{targetId:target.targetId},true);
  console.log('Attached test page');
  await send('Page.enable');await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:800,height:600,deviceScaleFactor:1,mobile:false});
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  const webPort=5202,roomId=randomUUID(),roomKey=randomUUID(),playerId=randomUUID(),map=getFpsMap('garden');
  api=await startFpsServer({port:0,internalPort:0,allowedOrigins:[`http://127.0.0.1:${webPort}`]});
  const internal=`http://127.0.0.1:${api.internalAddress.port}/rooms/${roomId}`;
  async function bridge(suffix,body){return new Promise((resolve,reject)=>{const request=http.request(internal+suffix,{method:'POST',headers:{'Content-Type':'application/json','x-fps-room-key':roomKey}},res=>{let text='';res.on('data',chunk=>text+=chunk);res.on('end',()=>{if(res.statusCode!==200)return reject(Error('Internal fixture status '+res.statusCode));resolve(JSON.parse(text));});});request.on('error',reject);request.end(JSON.stringify(body));});}
  // Controlled nearby drops isolate pickup/input integration from navigation and map generation.
  const originalBounds=map.bounds,originalSpawns=map.spawns,originalRandom=Math.random;
  const rules=JSON.parse(readFileSync('../shared/battle-rules.json')).zone;
  const query=await createFpsWorld({...map,targets:[]});query.addPlayer('query',map.spawns[0]);
  const far=query.lootGround(0,0);assert.ok(far);query.dispose();
  let draw=0;const circleDraws=rules.length*2,weaponDraws=BATTLE_WEAPON_IDS.length*2;
  map.bounds=undefined;map.spawns=[{...map.spawns[0],yaw:0},map.spawns[2],map.spawns[4],map.spawns[6]];
  Math.random=()=>{const index=draw++;if(index<circleDraws)return .5;const n=index-circleDraws;if(n<weaponDraws)return n%2===0?(-108/120+1)/2:(-95/120+1)/2;return n%2===0?(far.x/110+1)/2:(far.z/110+1)/2;};
  try{await bridge('',{mapId:'garden',gameMode:'solo',difficulty:'easy',zones:rules,roster:[{id:playerId,name:'UI 검증',team:0,bot:false},...Array.from({length:3},(_,i)=>({id:randomUUID(),name:'검증 봇 '+i,team:0,bot:true}))]});}
  finally{map.bounds=originalBounds;map.spawns=originalSpawns;Math.random=originalRandom;}
  keepAlive=setInterval(()=>bridge('/status',{left:[]}).catch(()=>{}),15000);
  auth=http.createServer(async(req,res)=>{try{res.setHeader('Content-Type','application/json');if(req.url==='/api/v1/auth/csrf')return res.end(JSON.stringify({headerName:'X-CSRF-TOKEN',token:'fixture-only'}));if(req.url?.endsWith('/fps-session')){const ticket=await bridge('/ticket',{playerId});return res.end(JSON.stringify({roomId,...ticket}));}res.statusCode=404;res.end('{}');}catch{res.statusCode=403;res.end(JSON.stringify({message:'Test seat unavailable'}));}});
  await new Promise(resolve=>auth.listen(0,'127.0.0.1',resolve));
  web=await createServer({cacheDir:'node_modules/.vite-treasure-qa',server:{host:'127.0.0.1',port:webPort,strictPort:true,proxy:{'/fps-api':{target:`http://127.0.0.1:${api.address.port}`},'/api':{target:`http://127.0.0.1:${auth.address().port}`}}},logLevel:'error'});await web.listen();
  console.log('Controlled pickup fixture servers ready');
  await send('Page.navigate',{url:`http://127.0.0.1:${webPort}/fps-online.html?battle=${roomId}&map=garden`});
  await until(()=>evaluate(`window.fpsOnline?.mode==='ready'`),'live battle prepared');
  console.log('Live battle prepared');
  await button('경기 들어가기');await until(()=>evaluate(`window.fpsOnline?.mode==='playing'&&window.fpsOnline.locked`),'live battle pointer lock');
  await evaluate(`window.pickupKeyEvents=[];window.addEventListener('keydown',e=>{if(e.code==='KeyF')window.pickupKeyEvents.push({code:e.code,repeat:e.repeat});})`);
  const ownExpr=`window.fpsOnline.snapshot().players.find(p=>p.id===window.fpsOnline.playerId)`;
  let offer;
  for(let attempt=0;attempt<6&&!offer;attempt++){
    const state=await evaluate(`({own:${ownExpr},loot:window.fpsOnline.snapshot().loot})`);
    console.log('Pickup attempt',attempt,JSON.stringify({weapons:state.own.weaponIds,heals:state.own.heals,position:state.own.actor.player,closest:state.loot.slice().sort((a,b)=>Math.hypot(a.x-state.own.actor.player.x,a.z-state.own.actor.player.z)-Math.hypot(b.x-state.own.actor.player.x,b.z-state.own.actor.player.z)).slice(0,2)}));
    for(const item of state.loot)assert.ok(!Object.hasOwn(item,'weaponId'));
    await tap('KeyF');
    try{await until(()=>evaluate(`!!${ownExpr}.pickupOffer||JSON.stringify(${ownExpr}.weaponIds)!==${JSON.stringify(JSON.stringify(state.own.weaponIds))}||${ownExpr}.heals!==${state.own.heals}`),'pickup or offer',15000);}catch(error){console.log('Pickup diagnostic',JSON.stringify(await evaluate(`({keys:window.pickupKeyEvents,network:window.fpsOnline.network(),mode:window.fpsOnline.mode,locked:window.fpsOnline.locked,own:${ownExpr},message:document.querySelector('.fps-message')?.textContent})`)));throw error;}
    offer=await evaluate(ownExpr+'.pickupOffer');
    if(!offer)await until(()=>evaluate(`${ownExpr}.actor.rifle.phase==='ready'&&(!${ownExpr}.weaponIds.length||!${ownExpr}.kitHeld)`),'weapon equip settles');
  }
  assert.ok(offer,'occupied weapon slot offers a swap');
  const prior=await evaluate(ownExpr+'.weaponIds'),shots=await evaluate(ownExpr+'.actor.stats.shots'),lootBefore=await evaluate('window.fpsOnline.snapshot().loot.map(l=>l.id)');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.fps-battle-pickup-confirm')).backgroundColor`),'rgba(0, 0, 0, 0)');
  // Full-map WebGL readback times out under software rendering; isolated UI captures live in battle-treasure-browser.mjs.
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:450,button:'right',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:450,button:'right',clickCount:1});
  await until(()=>evaluate(`!${ownExpr}.pickupOffer`),'right click cancels');
  assert.deepEqual(await evaluate(ownExpr+'.weaponIds'),prior);assert.deepEqual(await evaluate('window.fpsOnline.snapshot().loot.map(l=>l.id)'),lootBefore);
  await tap('KeyF');await until(()=>evaluate(`!!${ownExpr}.pickupOffer`),'offer reopens');
  await evaluate(`document.querySelector('.fps-battle-pickup-confirm button:last-child').focus()`);
  for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until(()=>evaluate(`!${ownExpr}.pickupOffer`),'focused cancel accepts Enter');
  assert.deepEqual(await evaluate(ownExpr+'.weaponIds'),prior);
  await evaluate(`document.querySelector('#fps-canvas').focus()`);
  await tap('KeyF');await until(()=>evaluate(`!!${ownExpr}.pickupOffer`),'offer reopens after keyboard cancel');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:450,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:450,button:'left',clickCount:1});
  await until(()=>evaluate(`!${ownExpr}.pickupOffer`),'left click resolves');
  await until(async()=>{const ids=await evaluate('window.fpsOnline.snapshot().loot.map(l=>l.id)');return lootBefore.some(id=>!ids.includes(id));},'confirmed chest removed');
  assert.notDeepEqual(await evaluate(ownExpr+'.weaponIds'),prior);
  assert.equal(await evaluate(ownExpr+'.actor.stats.shots'),shots);
  assert.equal(await evaluate(`document.querySelector('.fps-battle-pickup-confirm').hidden`),true);
  checked('controlled HTTP/SSE battle hides chest identities; empty pickup, occupied swap, right cancel and left confirm do not leak attacks');
  assert.deepEqual(errors,[]);
}finally{
  await writeFile(`${out}/checks.json`,JSON.stringify({checks,errors},null,2));
  if(socket?.readyState===WebSocket.OPEN){await Promise.race([send('Browser.close',{},true).catch(()=>{}),delay(3000)]);socket.close();}
  chrome.kill();clearInterval(keepAlive);await api?.close();await web?.close();if(auth){auth.closeAllConnections();await new Promise(resolve=>auth.close(resolve));}
}
