const PREFIX='seoul-island-battle-playlog-v1:';
const finite=(value,max=480)=>typeof value==='number'&&Number.isFinite(value)?Math.max(0,Math.min(max,value)):null;
export const battlePlayLogKey=account=>PREFIX+(account||'guest');
export function loadBattlePlayLog(storage,key){try{const rows=JSON.parse(storage.getItem(key));return Array.isArray(rows)?rows.filter(r=>r&&typeof r.id==='string'&&typeof r.ruleVersion==='string'&&['finished','eliminated','left'].includes(r.status)).slice(0,30):[];}catch{return [];}}
export function recordBattlePlay(storage,key,room,me,{left=false,performance:perf,graphics}={}){
 if(!room?.telemetry||room.id==='training'||!me||!left&&me.alive&&room.phase!=='finished')return false;
 const t=room.telemetry,rows=loadBattlePlayLog(storage,key),old=rows.find(r=>r.id===room.id),shots=finite(t.shotsFired,10000)||0;
 const row={id:room.id,ruleVersion:room.ruleVersion||'unknown',practice:room.practice===true,difficulty:room.difficulty||'normal',status:left?'left':room.phase==='finished'?'finished':'eliminated',endedAt:old?.endedAt||Date.now(),firstWeaponAt:finite(t.firstWeaponAt),firstCategory:['pistol','rifle','shotgun'].includes(t.firstCategory)?t.firstCategory:null,firstCombatAt:finite(t.firstCombatAt),cause:left?'leave':['combat','zone','survived','leave'].includes(t.cause)?t.cause:'unknown',at:finite(t.at)||0,combatDamageTaken:finite(t.combatDamageTaken,10000)||0,zoneDamageTaken:finite(t.zoneDamageTaken,10000)||0,drySeconds:finite(t.drySeconds)||0,shotsFired:shots,shotsHit:Math.min(shots,finite(t.shotsHit,10000)||0),placement:finite(me.placement,8)||0,kills:finite(me.kills,8)||0,damage:finite(me.damage,10000)||0,performance:old?.performance||(perf?{samples:finite(perf.samples,1200)||0,medianMs:finite(perf.medianMs,2000),p95Ms:finite(perf.p95Ms,2000),fps:finite(perf.fps,1000),calls:finite(perf.calls,10000),triangles:finite(perf.triangles,10000000),graphics: ['low','balanced','high'].includes(graphics)?graphics:'high'}:null),rematchedTo:old?.rematchedTo||null};
 // A late leave notification must not turn an already completed human run into an abandonment.
 if(left&&old&&old.status!=='left')return true;
 const next=[row,...rows.filter(r=>r.id!==row.id)].slice(0,30),json=JSON.stringify(next);
 try{if(storage.getItem(key)!==json)storage.setItem(key,json);return true;}catch{return false;}
}
export function linkBattleRematch(storage,key,from,room){
 const to=room?.id;if(room?.phase!=='playing'||to==='training'||!from||!to||from===to)return false;const rows=loadBattlePlayLog(storage,key),row=rows.find(r=>r.id===from&&r.status!=='left');if(!row)return false;row.rematchedTo=to;try{storage.setItem(key,JSON.stringify(rows));return true;}catch{return false;}
}
export function summarizeBattlePlays(rows,ruleVersion){
 const current=rows.filter(r=>r.ruleVersion===ruleVersion),ended=current.filter(r=>r.status!=='left'),average=key=>{const valid=ended.map(r=>r[key]).filter(v=>typeof v==='number'&&Number.isFinite(v));return valid.length?valid.reduce((a,b)=>a+b,0)/valid.length:null;};
 return {count:ended.length,left:current.length-ended.length,firstWeapon:average('firstWeaponAt'),firstCombat:average('firstCombatAt'),drySeconds:average('drySeconds'),combatDeaths:ended.filter(r=>r.cause==='combat').length,zoneDeaths:ended.filter(r=>r.cause==='zone').length,rematches:ended.filter(r=>r.rematchedTo).length};
}
export function battleMetricLines(t){const time=v=>typeof v==='number'&&Number.isFinite(v)?v.toFixed(1)+'초':'없음';return [`첫 총 ${time(t?.firstWeaponAt)} · 첫 피해 교환 ${time(t?.firstCombatAt)}`,`발사 ${t?.shotsFired||0}회 · 적중한 발사 ${t?.shotsHit||0}회 · 탄약 고갈 ${time(t?.drySeconds||0)}`,`받은 피해 · 교전 ${Math.round(t?.combatDamageTaken||0)} / 자기장 ${Math.round(t?.zoneDamageTaken||0)}`];}
