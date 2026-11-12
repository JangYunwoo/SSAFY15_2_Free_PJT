import { SurvivalClient, survivalSocketUrl } from './survivalClient.js';
import { call } from '../../api/v1.js';

function unpackPixelRuns(value,counts){
  if(!counts.includes(value?.pixelCount)||typeof value.runs64!=='string'||value.runs64.length>value.pixelCount*8)return null;
  try{
    const bytes=Uint8Array.from(atob(value.runs64),c=>c.charCodeAt(0));
    if(bytes.length%6)return null;
    const result=new Array(value.pixelCount*4);let offset=0;
    for(let i=0;i<bytes.length;i+=6){
      const count=bytes[i]*256+bytes[i+1];
      if(!count||offset+count*4>result.length)return null;
      for(let n=0;n<count;n++)for(let channel=0;channel<4;channel++)result[offset++]=bytes[i+2+channel];
    }
    return offset===result.length?result:null;
  }catch{return null;}
}
export function unpackBattleArt(value) {
  if (!value?.pixels64) return value;
  let pixels;try{pixels=Array.from(atob(value.pixels64),(c)=>c.charCodeAt(0));}catch{return null;}
  if (pixels.length !== 64 * 40 * 4) return null;
  const encoded=value.scope,reticle=unpackPixelRuns(encoded?.reticle,[64*40,192*120]);
  const scope=reticle?{enabled:encoded.enabled===true,integrated:encoded.integrated===true,anchor:encoded.anchor,pixels:reticle}:{enabled:false,integrated:true,pixels:new Array(64*40*4).fill(0)};
  if(encoded?.body){const body=unpackPixelRuns(encoded.body,[64*40]);if(body)scope.bodyPixels=body;}
  return {pixels,grip:value.grip,muzzle:value.muzzle,scope};
}
/** 로비 소켓 상태 수신 기한: 보통 5초, 경기 준비(로딩 · 카운트다운) 중에는 20초 — 맵 · 아바타를 읽느라 화면이 멈춰도 소켓을 끊지 않는다 */
export const BATTLE_STATE_TIMEOUT_MS = 5000, BATTLE_LOADING_STATE_TIMEOUT_MS = 20000;
export function battleStateTimeout(room) { return ['loading', 'countdown'].includes(room?.phase) ? BATTLE_LOADING_STATE_TIMEOUT_MS : BATTLE_STATE_TIMEOUT_MS; }
export class BattleClient extends SurvivalClient {
  constructor(options = {}) {
    const request = options.request || call;
    super({ ...options, request: (method, path, ...args) => request(method, path.replace(/^\/survival(?=\/)/, '/survival/battle'), ...args),
      url: options.url || ((id) => survivalSocketUrl(id).replace('/ws/survival/', '/ws/battle/')), stateTimeoutMs: BATTLE_STATE_TIMEOUT_MS });
    this.inputSequence = 0;
    this.shotInputSequences = false;
  }
  stateTimeoutFor(room) { return battleStateTimeout(room); }
  accept(message) {
    if (message.t === 'welcome') this.shotInputSequences = message.shotInputSequences === true;
    const players = message.room.players.map((p) => p.art ? { ...p, art: Object.fromEntries(Object.entries(p.art).map(([key, entry]) => [key, { ...entry, art: unpackBattleArt(entry.art) }])) } : p);
    const me = players.find((p) => p.id === message.room.you);
    this.inputSequence = Math.max(this.inputSequence, (me?.ack ?? -1) + 1);
    super.accept({ ...message, room: { ...message.room, players, resultSaved: message.resultSaved ?? message.room.resultSaved } });
    if(message.chatMessages)this.onMessage?.({t:'chat-history',messages:message.chatMessages});
  }
  input(input) { const seq = this.inputSequence++; this.send({ t: 'input', ...input, seq }); return seq; }
  action(kind, target = -1, extra = {}) { this.send({ t: 'action', kind, target, ...extra }); }
  artworks() { return this.request('GET', '/survival/artworks'); }
  history() { return this.request('GET', '/survival/history'); }
  practice(payload) { return this.enter('/survival/practice', payload); }
  createRoom({name,visibility='public',gameMode='solo',look,combatEngine,mapId}={}) { return this.enter('/survival/rooms',{mode:'create',name,visibility,gameMode,look,...(combatEngine==='fps'?{combatEngine,mapId}:{})}); }
  joinRoom(id,{look}={}) { return this.enter(`/survival/rooms/${encodeURIComponent(id)}/join`,{look}); }
  joinCode(code,{look}={}) { return this.enter('/survival/join',{code:String(code||'').normalize('NFKC').trim().toUpperCase(),look}); }
  setReady(ready) { this.send({t:'ready',ready:!!ready}); }
  setTeam(team) { this.send({t:'team',team:Number(team)}); }
  setAiFill(count) { this.send({t:'aiFill',count:Number(count)}); }
  chat(text) { const value=Array.from(String(text||'').trim()).slice(0,80).join('');if(value)this.send({t:'chat',text:value}); }
  startRound() { this.send({t:'start'}); }
}
