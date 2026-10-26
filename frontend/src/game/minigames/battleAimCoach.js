import {BattleTraining} from './battleTraining.js';
import {battleRadiansPerCount,normalizeBattleControls} from './battleControls.js';

export const AIM_PROFILE_KEY='seoul-island-battle-aim-profile-v1';
const KEYS=['sensitivityMode','sensitivity','dpiDeclared','targetCm360','calibrationScale'];
export const aimSensitivityFields=value=>Object.fromEntries(KEYS.map(key=>[key,normalizeBattleControls(value)[key]]));
const angle=value=>Math.atan2(Math.sin(value),Math.cos(value));
const median=values=>{const a=[...values].sort((x,y)=>x-y),i=Math.floor(a.length/2);return a.length?(a.length%2?a[i]:(a[i-1]+a[i])/2):null;};
export function aimCandidates(settings){
 const original=normalizeBattleControls(settings),base=battleRadiansPerCount(original),profiles=[];
 // At a configured boundary compare the available neighbours, without duplicates.
 for(const factor of [1,.8,1.25,.64,1.5625]){
  const controls=normalizeBattleControls({...original,...(original.sensitivityMode==='cm360'?{targetCm360:original.targetCm360/factor}:{sensitivity:Math.round(original.sensitivity*factor*1000)/1000})});
  const gain=battleRadiansPerCount(controls);
  if(profiles.some(p=>Math.abs(p.gain-gain)<1e-10))continue;
  profiles.push({id:profiles.length,gain,ratio:gain/base,fields:aimSensitivityFields(controls)});
  if(profiles.length===3)break;
 }
 return profiles.map(p=>({...p,label:p.id===0?'현재 감도':p.ratio<.7?'더 느린 감도':p.ratio<1?'느린 감도':p.ratio>1.3?'더 빠른 감도':'빠른 감도'}));
}

/** A bounded, local comparison. It recommends a candidate, never edits settings. */
export class BattleAimCoach {
 constructor(settings){
  this.base=normalizeBattleControls(settings);this.profiles=aimCandidates(this.base);this.testControls=this.profiles.map(p=>Object.freeze({...this.base,...p.fields}));this.results=[];this.index=0;this.clock=0;this.lastNow=null;this.interruptions=0;
  const order=this.profiles.map(p=>p.id);this.schedule=[...order,...[...order].reverse()].flatMap((id,block)=>[0,1,2].map(i=>({profile:id,yaw:[-.22,.22,0][block%2?2-i:i],pitch:[0,.04,-.04][block%2?2-i:i]})));
  this.begin();
 }
 get complete(){return this.index>=this.schedule.length;}
 get target(){return this.schedule[this.index]||null;}
 get controls(){return this.testControls[this.target?.profile??0];}
 get ready(){return !this.complete&&this.clock-this.started>=.35;}
 begin(){this.started=this.clock;this.attempts=0;this.misses=0;this.firstError=null;this.overshoot=false;this.startAim=null;}
 observe(now,active,yaw,pitch){
  if(!active||this.complete||!Number.isFinite(now)){this.lastNow=null;return;}
  if(this.lastNow!==null){
   const dt=(now-this.lastNow)/1000;
   if(dt>.25){this.interruptions++;this.begin();} // Do not grade a rendering stall as poor aim.
   else if(dt>0)this.clock+=dt;
  }
  this.lastNow=now;
  if(!this.startAim)this.startAim={yaw,pitch};
  const wanted={x:angle(this.target.yaw-this.startAim.yaw),y:this.target.pitch-this.startAim.pitch};
  const distance=wanted.x*wanted.x+wanted.y*wanted.y;
  if(this.ready&&distance>.0001){const progress=(angle(yaw-this.startAim.yaw)*wanted.x+(pitch-this.startAim.pitch)*wanted.y)/distance;this.overshoot ||=progress>1.12;}
  if(this.clock-this.started>=6.35)this.finish(true,Math.hypot(angle(yaw-this.target.yaw),pitch-this.target.pitch)*180/Math.PI);
 }
 fire(yaw,pitch){
  if(!this.ready||!Number.isFinite(yaw)||!Number.isFinite(pitch))return false;
  const error=Math.hypot(angle(yaw-this.target.yaw)*Math.cos(this.target.pitch),pitch-this.target.pitch)*180/Math.PI;
  this.attempts++;this.firstError??=error;
  if(error<=2.5){this.finish(false,error);return true;}
  this.misses++;return false;
 }
 finish(timeout,error){
  this.results.push({profile:this.target.profile,seconds:Math.max(0,this.clock-this.started-.35),attempts:this.attempts,misses:this.misses,error,firstError:this.firstError??error,overshoot:this.overshoot,timeout});
  this.index++;this.begin();
 }
 summary(){
  const profiles=this.profiles.map(profile=>{
   const rows=this.results.filter(r=>r.profile===profile.id),timeouts=rows.filter(r=>r.timeout).length;
   const seconds=median(rows.map(r=>r.seconds)),error=median(rows.map(r=>r.firstError));
   const misses=rows.reduce((sum,r)=>sum+r.misses,0),hits=rows.length-timeouts;
   const score=rows.length?seconds+error*.12+misses/rows.length*1.5+timeouts/rows.length*6:Infinity;
   return {...profile,trials:rows.length,hits,timeouts,misses,seconds,error,overshoots:rows.filter(r=>r.overshoot).length,score};
  });
  const current=profiles[0],best=[...profiles].sort((a,b)=>a.score-b.score)[0];
  const enough=this.complete&&profiles.every(p=>p.trials>=6&&p.hits>=3);
  const changed=enough&&best.id!==0&&best.score<current.score*.9&&best.timeouts<=current.timeouts;
  return {version:1,profiles,recommendedId:changed?best.id:0,changed,enough,interruptions:this.interruptions};
 }
}

/** Actual local gun/shot path with a visible angular target; no server match or reward. */
export class BattleAimTraining extends BattleTraining {
 constructor(settings,art,look){super('pistol',art,look);this.isAimCoach=true;this.waitForRelease=false;this.coach=new BattleAimCoach(settings);this.room.players=this.room.players.slice(0,1);this.room.id='aim-training';this.room.you=this.room.observer=this.room.players[0].id;}
 tick(dt,input,random=Math.random){
  const before=this.coach.index;
  this.coach.observe(input.timeMs,input.interactive!==false,input.yaw,input.pitch);
  if(input.interactive===false){this.room.events=[];this.room.effects=[];return this.room;}
  if(this.coach.complete){this.room.events=[];this.room.effects=[];this.room.bullets=this.shots=[];return this.room;}
  if(!input.fire)this.waitForRelease=false;
  const room=super.tick(dt,{...input,x:0,z:0,sprint:false,crouch:false,aim:false,autoAmmo:false,fire:input.fire&&this.coach.ready&&!this.waitForRelease},random);
  const shot=room.effects.find(e=>e.type==='shot');
  if(shot){this.coach.fire(shot.yaw,shot.pitch);room.players[0].weapon.magazine=8;}
  if(this.coach.index!==before){this.shots=[];this.waitForRelease=true;}
  return room;
 }
}

export function loadAimProfile(storage){
 try{const p=JSON.parse(storage.getItem(AIM_PROFILE_KEY));
  if(p?.version!==1||!p.before||!p.after||!KEYS.every(k=>Object.hasOwn(p.before,k)&&Object.hasOwn(p.after,k)))return null;
  if([p.before,p.after].some(v=>JSON.stringify(aimSensitivityFields(v))!==JSON.stringify(Object.fromEntries(KEYS.map(k=>[k,v[k]])))))return null;
  return {version:1,before:aimSensitivityFields(p.before),after:aimSensitivityFields(p.after)};
 }catch{return null;}
}
export function saveAimProfile(storage,before,after){try{storage.setItem(AIM_PROFILE_KEY,JSON.stringify({version:1,before:aimSensitivityFields(before),after:aimSensitivityFields(after)}));return true;}catch{return false;}}
