import RULES from '../../../../shared/battle-player-rules.json' with {type:'json'};
import {battleHeight} from './battleTerrain.js';
import {battlePositionBlocked,obstaclesAlong,clipPlanes} from './battleObstacles.js';
import {battleFootprint} from './battleHitboxes.js';
export {RULES as PLAYER_RULES};
export const battleBodyHeight=p=>p?.prone?RULES.proneHeight:p?.crouched?RULES.crouchHeight:RULES.standingHeight;
export const battleEyeHeight=p=>p?.prone?RULES.proneEye:p?.crouched?RULES.crouchEye:RULES.standingEye;
export const battleSprinting=(p,input)=>!!input.sprint&&!p.prone&&!p.crouched&&!input.aim&&!input.fire&&!p.reloadMs&&!p.healMs&&!p.vault&&input.z<-.1;
export const battleMoveSpeed=(p,input)=>p.prone?RULES.proneSpeed:p.crouched?RULES.crouchSpeed:battleSprinting(p,input)?RULES.sprintSpeed:RULES.walkSpeed;
const polygonOverlap=(polygon,c)=>{
 const planes=c.footprintPlanes||[[1,0,c.x+c.width/2],[-1,0,-c.x+c.width/2],[0,1,c.z+c.depth/2],[0,-1,-c.z+c.depth/2]];
 for(const [nx,nz,d]of planes){if(!polygon.length)return false;const next=[];let prev=polygon.at(-1),pd=nx*prev[0]+nz*prev[1]-d;
  for(const point of polygon){const distance=nx*point[0]+nz*point[1]-d;if((distance<=0)!=(pd<=0)){const t=pd/(pd-distance);next.push([prev[0]+(point[0]-prev[0])*t,prev[1]+(point[1]-prev[1])*t]);}if(distance<=0)next.push(point);prev=point;pd=distance;}polygon=next;
 }return !!polygon.length;
};
/** Includes the whole yaw-oriented prone silhouette when entering, crawling or turning. */
export function battlePostureBlocked(p){
 if(!p.prone)return Math.abs(p.x)>109.5||Math.abs(p.z)>109.5||battlePositionBlocked(p.x,p.z,.4,battleBodyHeight(p),p.lift||0);
 const polygon=battleFootprint(p);if(polygon.some(([x,z])=>Math.abs(x)>109.5||Math.abs(z)>109.5))return true;
 const min={x:Math.min(...polygon.map(p=>p[0])),z:Math.min(...polygon.map(p=>p[1]))},max={x:Math.max(...polygon.map(p=>p[0])),z:Math.max(...polygon.map(p=>p[1]))},floor=battleHeight(p.x,p.z)+(p.lift||0);
 for(const c of obstaclesAlong(min,max)){const y=c.baseY??battleHeight(c.x,c.z);if(y<floor+RULES.proneHeight&&y+c.height>floor+.05&&polygonOverlap(polygon,c))return true;}return false;
}
export function resolveBattlePosture(position,input){
 const out={...position},yaw=Number.isFinite(input.yaw)?input.yaw:out.yaw||0;
 if(out.vault)return {...out,yaw};
 if(input.prone){if(!battlePostureBlocked({...out,yaw,prone:true,crouched:false}))Object.assign(out,{yaw,prone:true,crouched:false});else if(!out.prone)out.yaw=yaw;return out;}
 if(!battlePostureBlocked({...out,yaw,prone:false,crouched:!!input.crouch}))Object.assign(out,{yaw,prone:false,crouched:!!input.crouch});
 else if(!battlePostureBlocked({...out,yaw,prone:false,crouched:true}))Object.assign(out,{yaw,prone:false,crouched:true});
 else if(!out.prone||!battlePostureBlocked({...out,yaw,prone:true}))out.yaw=yaw;
 return out;
}
const horizontal=t=>Math.max(0,Math.min(1,(t-.22)/.56));
const lift=t=>{const v=Math.max(0,Math.min(1,t/.22,(1-t)/.22));return v*v*(3-2*v);};
const walkHit=(a,b,c)=>{const planes=c.footprintPlanes?.map(([x,z,d])=>[x,0,z,d])||[[1,0,0,c.x+c.width/2],[-1,0,0,-c.x+c.width/2],[0,0,1,c.z+c.depth/2],[0,0,-1,-c.z+c.depth/2]];return clipPlanes({...a,y:0},{...b,y:0},planes,.4);};
const contains=(c,x,z,padding)=>Math.abs(x-c.x)<=c.width/2+padding&&Math.abs(z-c.z)<=c.depth/2+padding&&(!c.footprintPlanes||c.footprintPlanes.every(([nx,nz,d])=>nx*x+nz*z<=d+padding));
export function battleVaultPlan(p){
 if(p.prone)return null;
 const dx=Math.sin(p.yaw),dz=-Math.cos(p.yaw),end={x:p.x+dx*RULES.vault.maxDistance,z:p.z+dz*RULES.vault.maxDistance},floor=battleHeight(p.x,p.z);
 let first,near=Infinity;
 for(const c of obstaclesAlong(p,end)){const y=c.baseY??battleHeight(c.x,c.z);if(y>=floor+RULES.standingHeight||y+c.height<=floor+.05)continue;const t=walkHit(p,end,c);if(t<near){near=t;first=c;}}
 if(!first||near*RULES.vault.maxDistance>RULES.vault.reach)return null;
 const top=(first.baseY??battleHeight(first.x,first.z))+first.height-floor;if(top<.25||top>RULES.vault.maxHeight)return null;
 for(let d=near*RULES.vault.maxDistance+.1;d<=RULES.vault.maxDistance;d+=.05){const tx=p.x+dx*d,tz=p.z+dz*d;
  if(Math.abs(tx)>109.5||Math.abs(tz)>109.5||battlePositionBlocked(tx,tz)||contains(first,tx,tz,.48))continue;
  if(Math.abs(battleHeight(tx,tz)-floor)>.65)return null;
  const v={x:p.x,z:p.z,tx,tz,rise:top+.15,elapsed:0};
  for(let i=0;i<=40;i++){const t=i/40,h=horizontal(t);if(battlePositionBlocked(v.x+(v.tx-v.x)*h,v.z+(v.tz-v.z)*h,.4,RULES.standingHeight,lift(t)*v.rise))return null;}return v;
 }return null;
}
export function moveBattleMotion(position,input,dt=.05){
 const out=resolveBattlePosture(position,input),delta=Math.min(.05,Math.max(0,dt));
 if(out.vault){const v={...out.vault,elapsed:out.vault.elapsed+delta},t=Math.min(1,v.elapsed/RULES.vault.duration),h=horizontal(t);return {...out,x:v.x+(v.tx-v.x)*h,z:v.z+(v.tz-v.z)*h,lift:lift(t)*v.rise,vault:t>=1?null:v};}
 const {x=0,z=0}=input,yaw=out.yaw||0,len=Math.max(1,Math.hypot(x,z)),step=battleMoveSpeed(out,input)*delta;
 const nx=out.x+(x*Math.cos(yaw)-z*Math.sin(yaw))/len*step,nz=out.z+(x*Math.sin(yaw)+z*Math.cos(yaw))/len*step;
 if(!battlePostureBlocked({...out,x:nx}))out.x=nx;
 if(!battlePostureBlocked({...out,z:nz}))out.z=nz;
 return {...out,lift:0,sprinting:battleSprinting(out,input)};
}
