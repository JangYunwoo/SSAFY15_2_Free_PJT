// Isolated protocol experiment: automated authenticated human + three full resident runners.
// This is not the browser/continuous-demo success claim.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { islandSocketConfig } from '../../../../agents/core/ws-deflate.mjs';
import { StairsInput } from '../../../../agents/core/stairs-layout.mjs';
const base='http://127.0.0.1:18145',dir=pathToFileURL(resolve(process.env.STAIRS_QA_DIR || '.runtime/stairs-qa') + '/');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const deadline=Date.now()+180000;
while(!existsSync(new URL('ready.json',dir))){if(Date.now()>deadline)throw Error('fixture readiness deadline');await delay(1000);}
const ids=JSON.parse(readFileSync(new URL('ready.json',dir))).ids;
const login=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({loginId:'stairsfixture0',password:process.env.AGENT_PASSWORD})});
if(!login.ok)throw Error('login '+login.status);
const cookie=login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
async function api(method,path,body){const r=await fetch(base+'/api/v1'+path,{method,headers:{Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const value=r.status===204?null:await r.json();if(!r.ok)throw Error(`${method} ${path}: ${r.status} ${JSON.stringify(value)}`);return value;}
const sockets=[],settings=islandSocketConfig();
function open(path,onMessage){const ws=new WebSocket(base.replace(/^http/,'ws')+path,settings.init(cookie));sockets.push(ws);ws.onmessage=e=>{if(typeof e.data==='string')try{onMessage(JSON.parse(e.data));}catch(err){console.error(err.message);}};return ws;}
let island;
try{
  island=open('/ws/island',()=>{});await new Promise((resolve,reject)=>{island.onopen=resolve;island.onerror=reject;});
  island.send(JSON.stringify({t:'hello',v:2,stateMs:200,name:'계단검증0',x:-32.5,z:69.5}));
  await delay(500);
  const room=await api('POST','/stairs/rooms',{name:'실제 AI 3명 격리 검증',size:2});
  island.send(JSON.stringify({t:'move',x:-32.5,z:69.5,pl:'mini:stairsrelay'}));
  let snapshot,wireError;const input=new StairsInput();
  const game=open(`/ws/stairs/${room.id}`,m=>{if(m.room)snapshot=m.room;if(m.t==='denied')wireError=m.message;});
  await new Promise((resolve,reject)=>{game.onopen=resolve;game.onerror=reject;});
  const readyUntil=Date.now()+120000;
  while(true){const eligible=(await api('GET',`/stairs/rooms/${room.id}/agents`)).items;if(ids.slice(1).every(id=>eligible.some(a=>a.playerId===id)))break;if(Date.now()>readyUntil)throw Error('three real executors not eligible before deadline');await delay(500);}
  const invited=await api('POST',`/stairs/rooms/${room.id}/agents`,{requestId:crypto.randomUUID(),agents:ids.slice(1)});
  writeFileSync(new URL('invitation.json',dir),JSON.stringify({at:new Date().toISOString(),ids,room:invited},null,2));
  const until=Date.now()+300000;let started=false;
  while(Date.now()<until){
    if(wireError)throw Error(wireError);
    if(snapshot?.phase==='waiting' && snapshot.cohort?.ready && !started){game.send(JSON.stringify({t:'start'}));started=true;}
    if(snapshot?.phase==='finished')break;
    if(game.readyState!==1)throw Error('human socket disconnected');
    const message=input.observe(snapshot);if(message)game.send(JSON.stringify(message));
    await delay(50);
  }
  if(snapshot?.phase!=='finished')throw Error('game deadline');
  writeFileSync(new URL('finished.json',dir),JSON.stringify({at:new Date().toISOString(),ids,room:snapshot},null,2));
  for(const id of ids.slice(1)){const row=snapshot.results.find(p=>p.player===id);if(!row?.agent || row.bot || row.acceptedSteps<=0)throw Error('missing actual AI input proof '+id);}
  await api('POST',`/stairs/rooms/${room.id}/leave`,{});
  island.send(JSON.stringify({t:'move',x:-32.5,z:69.5,pl:'world'}));
  console.log(JSON.stringify({roomId:room.id,phase:snapshot.phase,participants:snapshot.results.map(p=>({id:p.player,agent:p.agent,bot:p.bot,acceptedSteps:p.acceptedSteps,coins:p.coins})),race:snapshot.race}));
}finally{for(const s of sockets)s.close();}
