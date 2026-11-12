import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createFpsBattle } from '../src/game/fps/battle-match.js';
import { getFpsMap } from '../src/game/fps/maps.js';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const token = () => randomBytes(32).toString('base64url');
const roomCode = id => id.replaceAll('-','').toUpperCase();
const equal = (value, expected) => {
  const a=Buffer.from(value || ''), b=Buffer.from(expected);
  return a.length===b.length && timingSafeEqual(a,b);
};
export function json(res,status,body) {
  res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
  res.end(JSON.stringify(body));
}
export async function readBody(req) {
  const chunks=[]; let size=0;
  for await(const chunk of req) {
    size+=chunk.length;
    if(size>32768)throw Object.assign(new Error('Body too large'),{status:413});
    chunks.push(chunk);
  }
  const value=JSON.parse(Buffer.concat(chunks).toString() || '{}');
  if(!value || typeof value!=='object' || Array.isArray(value))throw Error('Invalid body');
  return value;
}

function validBattle(body) {
  const {roster,zones,gameMode,mapId}=body;
  return (body.loadingId===undefined||uuid.test(body.loadingId)) && ['garden','aurora','classic'].includes(mapId) && ['solo','team'].includes(gameMode) &&
    Array.isArray(roster) && roster.length>=2 && roster.length<=8 && roster.every(p=>p && uuid.test(p.id) &&
      typeof p.name==='string' && p.name.length>0 && p.name.length<=128 && typeof p.bot==='boolean' &&
      (gameMode==='team'?[1,2]:[0]).includes(p.team)) && new Set(roster.map(p=>p.id)).size===roster.length &&
    (gameMode==='solo'||new Set(roster.map(p=>p.team)).size===2) && roster.some(p=>!p.bot) &&
    Array.isArray(zones) && zones.length>0 && zones.length<=32 && zones.every(z=>['start','end','from','to','damage'].every(k=>Number.isFinite(z[k])) && z.end>z.start && z.from>0 && z.to>=0 && z.damage>=0);
}

export async function startBattleBridge({rooms,remove,maxRooms,internalHost,internalPort,bridgeSecret}) {
  const pending=new Map();
  if (!['localhost','127.0.0.1','::1'].includes(internalHost) && !bridgeSecret) throw Error('FPS_BRIDGE_SECRET is required for a network-accessible bridge');
  const internal=http.createServer(async(req,res)=>{
    if(req.headers.origin || req.headers['sec-fetch-mode'] || (bridgeSecret && !equal(req.headers.authorization,`Bearer ${bridgeSecret}`)))return json(res,403,{error:'Forbidden'});
    const match=req.url.match(/^\/rooms\/([0-9a-f-]+)(?:\/(ticket|status|release))?$/i);
    if(!match || !uuid.test(match[1]) || req.method!=='POST')return json(res,404,{error:'Not found'});
    const [,id,operation]=match, code=roomCode(id), key=req.headers['x-fps-room-key'];
    if(!uuid.test(key || ''))return json(res,403,{error:'Missing room credential'});
    try {
      const body=await readBody(req);
      let room=rooms.get(code);
      if(operation==='release'&&!room&&pending.has(code))room=await pending.get(code);
      if(!operation && !room) {
        if(!validBattle(body)){console.warn(`[fps] provision rejected: room=${id} reason=invalid-roster`);return json(res,400,{error:'Invalid battle roster or rules'});}
        if(!pending.has(code)) {
          if(rooms.size+pending.size>=maxRooms){console.warn(`[fps] provision rejected: room=${id} reason=room-limit rooms=${rooms.size} pending=${pending.size}`);return json(res,503,{error:'Room limit reached'});}
          const started=Date.now();
          const preparing=createFpsBattle({...body,code,arena:getFpsMap(body.mapId)}).then(duel=>{
            const took=Date.now()-started;if(took>=3000)console.warn(`[fps] slow provision: room=${id} map=${body.mapId} ms=${took}`);
            const value={code,duel,key,players:new Map(),tickets:new Map(),battle:true,active:Date.now(),contact:Date.now(),roster:body.roster};
            rooms.set(code,value);
            return value;
          }).finally(()=>pending.delete(code));
          pending.set(code,preparing);
        }
        room=await pending.get(code);
      }
      if(!room?.battle || !equal(key,room.key))return json(res,404,{error:'Battle not found'});
      room.contact=Date.now();
      if(!operation)return json(res,200,{ok:true});
      if(operation==='release'){remove(room);return json(res,200,{ok:true});}
      if(operation==='status') {
        if(!Array.isArray(body.left) || !body.left.every(id=>room.roster.some(p=>p.id===id)))return json(res,400,{error:'Invalid roster'});
        if(body.left.length)room.duel.leaveMany(body.left);
        const report=room.duel.report();
        if(report.phase==='cancelled'&&!room.cancelLogged){room.cancelLogged=true;console.warn(`[fps] loading cancelled: room=${id} loaded=${report.loadedCount} left=${body.left.length}`);}
        return json(res,200,report);
      }
      const seat=room.roster.find(p=>p.id===body.playerId&&!p.bot);
      if(!seat || room.duel.report().players.find(p=>p.id===seat.id)?.left){console.warn(`[fps] ticket refused: room=${id} reason=not-admitted`);return json(res,403,{error:'Not admitted'});}
      const ticket=token();
      room.tickets.set(seat.id,{ticket,expires:Date.now()+30_000});
      return json(res,200,{ticket});
    } catch(error) {console.warn(`[fps] bridge request failed: room=${id} op=${operation||'provision'} error=${error?.message||error}`);return json(res,error.status || 400,{error:'Battle request rejected'});}
  });
  if(internalPort!=null) await new Promise((resolve,reject)=>{internal.once('error',reject);internal.listen(internalPort,internalHost,resolve);});
  return { address:internal.address(), close:async()=>{
    if(internal.listening)await new Promise(resolve=>internal.close(resolve));
  }, exchange(body,res){
    const refuse=(status,error)=>{console.warn(`[fps] session exchange failed: room=${uuid.test(body.roomId||'')?body.roomId:'invalid'} reason=${error}`);return json(res,status,{error});};
    if(!uuid.test(body.roomId || '') || typeof body.ticket!=='string')return refuse(403,'Invalid ticket');
    const room=rooms.get(roomCode(body.roomId));
    if(!room?.battle)return refuse(404,'Battle not found');
    const entry=[...room.tickets.entries()].find(([,v])=>v.expires>Date.now()&&equal(body.ticket,v.ticket));
    if(!entry)return refuse(403,'Invalid or expired ticket');
    const [id]=entry;room.tickets.delete(id);
    if(room.duel.report().players.find(p=>p.id===id)?.left)return refuse(403,'Seat left');
    const previous=room.players.get(id);
    const player={token:token(),stream:null};
    room.players.set(id,player);
    if(previous){const stream=previous.stream;previous.stream=null;stream?.end();room.duel.setConnected(id,false);}
    return json(res,200,{roomCode:room.code,playerId:id,resumeToken:player.token,snapshot:room.duel.snapshot(id)});
  }};
}
