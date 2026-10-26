import {moveBattle} from './battleModel.js';
import {battlePostureBlocked,PLAYER_RULES} from './battleLocomotion.js';

const finite=v=>typeof v==='number'&&Number.isFinite(v);
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const angle=(a,b,t)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;
const defaultBlocked=(x,z,p)=>battlePostureBlocked({...p,x,z});
const safePath=(from,to,blocked)=>{
 const steps=Math.max(1,Math.ceil(Math.hypot(to.x-from.x,to.z-from.z)/.1));
 for(let i=1;i<=steps;i++)if(blocked(from.x+(to.x-from.x)*i/steps,from.z+(to.z-from.z)*i/steps,to))return false;
 return true;
};

/** Fill only the unsent fraction of a fixed input tick. Never changes pending input or server state. */
export function battleLocalPresentation(predicted,input,subTickSeconds,interactive=true){
 if(!predicted||!interactive||!input||!(subTickSeconds>0))return predicted;
 if(!input.x&&!input.z&&!predicted.vault&&predicted.lift===0&&predicted.sprinting===false&&finite(input.yaw)&&predicted.yaw===input.yaw&&predicted.prone===!!input.prone&&predicted.crouched===(!input.prone&&!!input.crouch))return predicted;
 return moveBattle(predicted,input,Math.min(.05,subTickSeconds));
}

/** Decay authoritative correction separately, so normal intentional travel has no easing delay. */
export class BattleLocalCorrection{
 constructor({maxDistance=.75,halfLife=.045,blocked=defaultBlocked}={}){Object.assign(this,{maxDistance,halfLife,blocked});this.reset();}
 reset(){this.x=0;this.z=0;}
 reconcile(previous,next){
  if(!previous||!next||posture(previous)!==posture(next)){this.reset();return;}
  const dx=previous.x-next.x,dz=previous.z-next.z;
  if(!finite(dx)||!finite(dz)||Math.hypot(dx,dz)>this.maxDistance){this.reset();return;}
  this.x+=dx;this.z+=dz;
  const length=Math.hypot(this.x,this.z);
  if(length>this.maxDistance){this.x*=this.maxDistance/length;this.z*=this.maxDistance/length;}
 }
 sample(base,dt=0){
  if(!base)return base;
  const decay=Math.exp(-Math.LN2*Math.max(0,dt)/this.halfLife);this.x*=decay;this.z*=decay;
  if(Math.abs(this.x)+Math.abs(this.z)<.0001)this.reset();
  if(this.x===0&&this.z===0)return base;
  const result={...base,x:base.x+this.x,z:base.z+this.z};
  if(!safePath(base,result,this.blocked)){this.reset();return base;}
  return result;
 }
}

const pose=p=>({x:p.x,z:p.z,yaw:p.yaw||0,pitch:p.pitch||0,lift:p.lift||0,crouched:!!p.crouched,prone:!!p.prone,sprinting:!!p.sprinting,vault:p.vault?{...p.vault}:null});
const posture=p=>`${!!p.crouched}:${!!p.prone}:${!!p.vault}`;

/** Short presentation timeline only. No server rewind and no hidden-player transform retention. */
export class BattleRemoteTimeline{
 constructor({delayMs=40,maxExtrapolationMs=100,maxDistance=.8,teleportDistance=3,blocked=defaultBlocked}={}){
  Object.assign(this,{delayMs,maxExtrapolationMs:clamp(maxExtrapolationMs,0,100),maxDistance,teleportDistance,blocked});this.reset();
 }
 reset(){this.roomId=null;this.entries=new Map();}
 push(room,now=performance.now()){
  if(!room||!finite(now))return;
  if(this.roomId!==room.id){this.reset();this.roomId=room.id;}
  const present=new Set(),serverTime=finite(room.elapsed)?room.elapsed*1000:now;
  for(const p of room.players||[]){
   present.add(p.id);
   if(!p.visible||!p.alive||!finite(p.x)||!finite(p.z)){this.entries.delete(p.id);continue;}
   const next={at:now,serverTime,pose:pose(p)},entry=this.entries.get(p.id),latest=entry?.latest;
   if(latest&&(serverTime<latest.serverTime||now<latest.at))continue;
   if(!latest||posture(latest.pose)!==posture(next.pose)||Math.hypot(p.x-latest.pose.x,p.z-latest.pose.z)>this.teleportDistance){this.entries.set(p.id,{previous:null,latest:next});continue;}
   // Roster packets can repeat the same simulation frame: they must not erase its measured velocity.
   if(serverTime<=latest.serverTime||now<=latest.at)continue;
   this.entries.set(p.id,{previous:latest,latest:next});
  }
  for(const id of this.entries.keys())if(!present.has(id))this.entries.delete(id);
 }
 sample(id,now=performance.now()){
  const entry=this.entries.get(id);if(!entry)return null;
  const {previous,latest}=entry,p=latest.pose;
  if(!previous||!finite(now))return {...p};
  const a=previous.pose;if(a.x===p.x&&a.z===p.z&&a.yaw===p.yaw&&a.pitch===p.pitch&&a.lift===p.lift)return {...p};
  const renderTime=now-this.delayMs,span=latest.at-previous.at;
  let result={...p};
  if(renderTime<latest.at){
   const t=clamp((renderTime-previous.at)/Math.max(1,span),0,1),a=previous.pose;
   result={...p,x:a.x+(p.x-a.x)*t,z:a.z+(p.z-a.z)*t,yaw:angle(a.yaw,p.yaw,t),pitch:a.pitch+(p.pitch-a.pitch)*t,lift:a.lift+(p.lift-a.lift)*t};
  }else{
   const seconds=clamp(renderTime-latest.at,0,this.maxExtrapolationMs)/1000,dt=(latest.serverTime-previous.serverTime)/1000;
   let vx=(p.x-previous.pose.x)/Math.max(.001,dt),vz=(p.z-previous.pose.z)/Math.max(.001,dt);
   const speed=Math.hypot(vx,vz),limit=Math.max(PLAYER_RULES.sprintSpeed,PLAYER_RULES.walkSpeed);
   if(speed>limit){vx*=limit/speed;vz*=limit/speed;}
   result.x+=vx*seconds;result.z+=vz*seconds;
  }
  const dx=result.x-p.x,dz=result.z-p.z,distance=Math.hypot(dx,dz);
  if(distance>this.maxDistance){result.x=p.x+dx/distance*this.maxDistance;result.z=p.z+dz/distance*this.maxDistance;}
  // A missing next packet must not make a peer cross cover or an arena boundary.
  if(!safePath(p,result,(x,z,p)=>Math.abs(x)>109.5||Math.abs(z)>109.5||this.blocked(x,z,p)))return {...p};
  return result;
 }
}
