const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
import {preview} from 'vite';
import {startFpsServer} from '../server/fps-server.mjs';
import {getFpsMap} from '../src/game/fps/maps.js';
import {battleHeightAt} from '../src/game/minigames/battleTerrain.js';
import terrain from '../../shared/battle-terrain.json' with {type:'json'};
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import http from 'node:http';
import assert from 'node:assert/strict';

const out=process.env.BATTLE_EVIDENCE_DIR||'../docs/evidence/battle-loop-20261107';
mkdirSync(out,{recursive:true});
const mode=process.argv[2]||'combat',auto=process.argv.includes('auto'),mapId=process.env.BATTLE_MAP||'classic',port=Number(process.env.BATTLE_PORT||25958);
const id=randomUUID(),secret=randomUUID(),key=randomUUID(),ids=[randomUUID(),randomUUID()],base='http://127.0.0.1:'+port;
const position=mode==='zone'?[{x:0,z:0,yaw:0},{x:80,z:0,yaw:Math.PI/2}]:mapId==='classic'?[{x:80,z:0,yaw:Math.PI/2},{x:73,z:0,yaw:-Math.PI/2}]:[{x:-80,z:-80,yaw:-Math.PI/2},{x:-73,z:-80,yaw:Math.PI/2}];
const map=getFpsMap(mapId);
map.spawns=position.map(p=>({...p,y:mapId==='classic'?battleHeightAt(terrain,p.x,p.z):0}));
const worker=await startFpsServer({internalPort:0,bridgeSecret:secret,allowedOrigins:[base]});
const site=await preview({configFile:false,build:{outDir:process.env.BATTLE_PREVIEW_DIR||'dist'},preview:{host:'127.0.0.1',port,strictPort:true,proxy:{'/fps-api':worker.url.replace('/fps-api','')}}});
const internal='http://127.0.0.1:'+worker.internalAddress.port+'/rooms/'+id;
function post(url,data,headers={}){return new Promise((resolve,reject)=>{const req=http.request(url,{method:'POST',headers:{'Content-Type':'application/json',...headers}},res=>{let s='';res.on('data',d=>s+=d);res.on('end',()=>res.statusCode===200?resolve(JSON.parse(s)):reject(Error('HTTP '+res.statusCode+' '+s)))});req.on('error',reject);req.end(JSON.stringify(data))})}
const bridge=(path,data)=>post(internal+path,data,{'X-Fps-Room-Key':key,Authorization:'Bearer '+secret});
const browsers=[],pages=[],sessions=[],headings=[],errors=[];
const api=(i,path,data={})=>post(worker.url+'/rooms/'+sessions[i].roomCode+'/'+path,data,{Authorization:'Bearer '+sessions[i].resumeToken});
const state=async i=>(await api(i,'resume')).snapshot;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const firstPlayer=(s,i)=>s.players.find(p=>p.id===ids[i]);
try{
 const zones=mode==='zone'?[{start:0,end:25,from:100,to:100,damage:0},{start:25,end:35,from:100,to:35,damage:25},{start:35,end:90,from:35,to:10,damage:25}]:[{start:0,end:300,from:300,to:300,damage:0}];
 const original=Math.random;try{Math.random=()=>mode==='zone'?.5:.7;await bridge('',{mapId,gameMode:'solo',roster:ids.map((id,i)=>({id,name:'QA'+i,bot:false,team:0})),zones})}finally{Math.random=original}
 for(let i=0;i<2;i++){
  const {ticket}=await bridge('/ticket',{playerId:ids[i]});
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-proxy-server','--disable-renderer-backgrounding']});browsers.push(browser);
  const p=await browser.newPage({viewport:{width:1000,height:700}});pages.push(p);
  await p.addInitScript(()=>localStorage.setItem('seoul-island-battle-controls-v1',JSON.stringify({sensitivity:1,ads:.55,invertY:false,aimMode:'hold'})));
  await p.route('**/auth/csrf',r=>r.fulfill({json:{token:'fixture',headerName:'X-CSRF'}}));
  await p.route('**/fps-session',r=>r.fulfill({json:{roomId:id,ticket}}));
  p.on('response',async r=>{if(r.url().endsWith('/battle/session')&&r.ok())sessions[i]=await r.json()});
  p.on('request',r=>{if(r.url().endsWith('/inputs'))headings[i]=r.postDataJSON().frames.at(-1)});
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base+'/fps-online.html?battle='+id+'&map='+mapId+'&aim=hold',{waitUntil:'domcontentloaded'});
 }
 for(const p of [pages[1],pages[0]]){await p.locator('[data-action=enter]:visible').click({timeout:90000});await p.waitForFunction(()=>document.querySelector('#fps-ui').dataset.screen==='playing')}
 let snapshots=await Promise.all([state(0),state(1)]);
 for(let i=0;i<2;i++){
  const own=firstPlayer(snapshots[i],i);
  assert.deepEqual(own.weaponIds,[]);assert.equal(own.wallKits,5);assert.equal(own.actor.stats.shots,0);
  assert.equal(await pages[i].locator('[data-weapon-name]').textContent(),'빈손');
  assert.equal(await pages[i].locator('.fps-battle-slot-count').textContent(),'5');
 }
 await pages[0].screenshot({path:out+'/'+mapId+'-'+mode+'-empty-start.png'});
 const shooter=pages[0],target=pages[1];
 if(!auto){await shooter.mouse.down();await wait(300);await shooter.mouse.up();await wait(400);}
 snapshots=await Promise.all([state(0),state(1)]);
 assert.equal(firstPlayer(snapshots[0],0).actor.stats.shots,0);assert.equal(firstPlayer(snapshots[1],1).hp,100);
 if(!auto)await shooter.keyboard.press('Digit4');
 await shooter.locator('.fps-kit-hint:visible').waitFor();
 await shooter.waitForFunction(()=>document.querySelector('.fps-battle-selected').textContent.includes('베리어 5'));
 if(auto){
 for(const p of pages)await p.waitForFunction(()=>document.querySelector('.fps-battle-selected').textContent.includes('베리어 5'));
 if(mode==='combat'){await shooter.evaluate(()=>window.dispatchEvent(new MouseEvent('mousemove',{movementX:-683,movementY:400})));await wait(300);
 await shooter.mouse.down();await shooter.mouse.up();
 await shooter.waitForFunction(()=>document.querySelector('.fps-battle-slot-count').textContent==='4');
 for(let attempt=0;attempt<30;attempt++){snapshots=await Promise.all([state(0),state(1)]);if(snapshots.every(s=>s.walls.length===1))break;await wait(100)}
 assert.equal(snapshots[0].walls.length,1);assert.deepEqual(snapshots[0].walls,snapshots[1].walls);
 console.log('PASS both start with barrier equipped; left click builds a wall and both receive it');} else console.log('PASS both start with barrier equipped');
}else console.log('PASS both clients start with no guns and 5 barrier kits, empty-handed shot has no effect, barrier can be equipped');
 if(mode==='combat'){
  for(let i=0;i<4;i++){await shooter.keyboard.press('KeyF');await wait(250);if((await state(0)).players.find(p=>p.id===ids[0]).weaponIds.includes('rifle'))break}
  let s=await state(0);if(!firstPlayer(s,0).weaponIds.includes('rifle'))console.log('PICKUP_DEBUG',JSON.stringify({pose:firstPlayer(s,0).actor.player,loot:s.loot.filter(x=>Math.hypot(x.x-firstPlayer(s,0).actor.player.x,x.z-firstPlayer(s,0).actor.player.z)<4),walls:s.walls,prompt:await shooter.locator('.fps-battle-pickup').textContent()}));assert.ok(firstPlayer(s,0).weaponIds.includes('rifle'),'rifle must be picked up from nearby ground');
  if(!auto)await shooter.keyboard.press('Digit1');await shooter.waitForFunction(()=>document.querySelector('.fps-battle-selected').textContent.includes('라이플'));await shooter.waitForFunction(()=>document.querySelector('[data-weapon-name]').textContent.includes('라이플'));
  await wait(1100);s=await state(0);
  const a=firstPlayer(s,0).actor.player,b=firstPlayer(s,1).actor.player,dx=b.x-a.x,dz=b.z-a.z;
  const yaw=Math.atan2(-dx,-dz),pitch=Math.atan2(b.y-a.y-.52,Math.hypot(dx,dz)),last=headings[0],gain=.0023;
  await shooter.evaluate(([x,y])=>window.dispatchEvent(new MouseEvent('mousemove',{movementX:x,movementY:y})),[Math.round((last.yaw-yaw)/gain),Math.round((last.pitch-pitch)/gain)]);
  await wait(150);await shooter.mouse.down();await wait(2800);await shooter.mouse.up();
  for(const p of [shooter,target])await p.waitForFunction(()=>document.querySelector('#fps-ui').dataset.screen==='result',null,{timeout:20000});
  snapshots=await Promise.all([state(0),state(1)]);
  assert.ok(firstPlayer(snapshots[0],0).actor.stats.shots>0);
  assert.deepEqual(snapshots.map(s=>[s.winnerId,firstPlayer(s,1).hp]),[[ids[0],0],[ids[0],0]]);
  await shooter.screenshot({path:out+'/'+mapId+'-combat-winner.png'});await target.screenshot({path:out+'/'+mapId+'-combat-loser.png'});
  console.log('PASS picked up rifle, fired and eliminated opponent; both clients agree on winner and 0 HP');
 }else{
  const begin=snapshots[0].zone.radius;
  await wait(28000);
  snapshots=await Promise.all([state(0),state(1)]);
  let current=snapshots[0].zone.radius;
  assert.ok(current<begin,'safe zone must shrink');
  assert.ok(Math.abs(current-snapshots[1].zone.radius)<.5,'both see same zone radius');
  for(let i=0;i<35&&snapshots[0].phase!=='finished';i++){await wait(1000);snapshots=await Promise.all([state(0),state(1)]);}
  assert.ok(firstPlayer(snapshots[0],1).hp<100,'outside player takes damage');
  assert.equal(firstPlayer(snapshots[0],0).hp,100,'inside player takes no damage');
  assert.deepEqual(snapshots.map(s=>[s.winnerId,firstPlayer(s,1).hp]),[[ids[0],0],[ids[0],0]]);
  for(const p of [shooter,target])await p.waitForFunction(()=>document.querySelector('#fps-ui').dataset.screen==='result',null,{timeout:20000});
  await shooter.screenshot({path:out+'/'+mapId+'-zone-winner.png'});await target.screenshot({path:out+'/'+mapId+'-zone-loser.png'});
  console.log('PASS zone shrinks',begin,'to',current,'outside player dies, inside player survives, both clients agree on winner');
 }
 assert.deepEqual(errors,[]);
 const result={mode,mapId,positions:position,zones,checks:'pass',initial:auto?'no gun, five barrier kits, automatically equipped':'no gun, five barrier kits',synthetic:'room roster, credentials, positions and safe-zone timings',errors};
 writeFileSync(out+'/'+mapId+'-'+mode+'.json',JSON.stringify(result,null,2));
}finally{await Promise.all(browsers.map(b=>b.close()));await site.close();await worker.close()}
