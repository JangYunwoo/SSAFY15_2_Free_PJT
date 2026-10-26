import RULES from '../../../../shared/battle-combat-rules.json' with {type:'json'};
import {battleHeight} from './battleTerrain.js';

export {RULES as BATTLE_COMBAT_RULES};
export const battlePosture=p=>p?.prone?'prone':p?.crouched?'crouched':'standing';
export const battleHitVolumes=p=>RULES.postures[battlePosture(p)];
export function battleFootprint(p){
 const volumes=Object.values(battleHitVolumes(p)),minX=Math.min(...volumes.map(v=>v.min[0])),maxX=Math.max(...volumes.map(v=>v.max[0])),minZ=Math.min(...volumes.map(v=>v.min[2])),maxZ=Math.max(...volumes.map(v=>v.max[2])),c=Math.cos(p.yaw||0),s=Math.sin(p.yaw||0);
 return [[minX,minZ],[maxX,minZ],[maxX,maxZ],[minX,maxZ]].map(([x,z])=>[p.x+x*c+z*s,p.z+x*s-z*c]);
}
const floor=p=>battleHeight(p.x,p.z)+(p.lift||0);
const local=(v,p,c,s,y)=>[(v.x-p.x)*c+(v.z-p.z)*s,v.y-y,(v.x-p.x)*s-(v.z-p.z)*c];
const world=(v,p,c,s,y)=>({x:p.x+v[0]*c+v[2]*s,y:y+v[1],z:p.z+v[0]*s-v[2]*c});
const sampleOffsets=volumes=>{
 const out=[],point=(region,x=.5,y=.5,z=.5)=>{const box=volumes[region];out.push(box.min.map((v,i)=>v+(box.max[i]-v)*[x,y,z][i]));};
 point('body');point('head');point('head',.5,.98);
 for(const x of [.02,.98])for(const z of [.15,.85])point('head',x,.9,z);
 point('body',.02,.9);point('body',.98,.9);point('body',.5,.15);point('head',.5,.5,.98);point('head',.5,.5,.02);
 if(volumes.shoulders)for(const x of [.02,.98])for(const z of [.2,.8])point('shoulders',x,.6,z);
 for(const region of Object.keys(volumes))for(const x of [.001,.999])for(const y of [.001,.999])for(const z of [.001,.999])point(region,x,y,z);
 return out;
};
const LOCAL_SAMPLES=Object.fromEntries(Object.entries(RULES.postures).map(([posture,volumes])=>[posture,sampleOffsets(volumes)]));
function intersect(a,b,lo,hi){
 let near=0,far=1;
 for(let i=0;i<3;i++){
  const d=b[i]-a[i];if(Math.abs(d)<1e-9){if(a[i]<lo[i]||a[i]>hi[i])return Infinity;continue;}
  const x=(lo[i]-a[i])/d,z=(hi[i]-a[i])/d;near=Math.max(near,Math.min(x,z));far=Math.min(far,Math.max(x,z));if(near>far)return Infinity;
 }
 return near;
}
/** Cosmetic-independent world segment against posture/yaw-aware authored head and body volumes. */
export function traceBattleBody(from,to,target){
 const c=Math.cos(target.yaw||0),s=Math.sin(target.yaw||0),y=floor(target),a=local(from,target,c,s,y),b=local(to,target,c,s,y),volumes=battleHitVolumes(target);
 let result=null;
 for(const name of ['head',...Object.keys(volumes).filter(name=>name!=='head')]){
  const box=volumes[name],region=box.region||name,t=intersect(a,b,box.min,box.max);
  if(Number.isFinite(t)&&(!result||t<result.t-1e-9))result={t,region,multiplier:RULES.multipliers[region]};
 }
 return result;
}
/** Bounded LOS samples, shared ordering with the server: center mass before head/corners. */
export function battleBodySamples(target){
 const c=Math.cos(target.yaw||0),s=Math.sin(target.yaw||0),y=floor(target);
 return LOCAL_SAMPLES[battlePosture(target)].map(v=>world(v,target,c,s,y));
}
export function battleCombatBounds(target){
 const v=Object.values(battleHitVolumes(target)),lo=[0,1,2].map(i=>Math.min(...v.map(box=>box.min[i]))),hi=[0,1,2].map(i=>Math.max(...v.map(box=>box.max[i])));
 const c=Math.cos(target.yaw||0),s=Math.sin(target.yaw||0),y=floor(target),corners=[];
 for(const x of [lo[0],hi[0]])for(const z of [lo[2],hi[2]])corners.push(world([x,0,z],target,c,s,y));
 return {min:{x:Math.min(...corners.map(p=>p.x)),y:y+lo[1],z:Math.min(...corners.map(p=>p.z))},max:{x:Math.max(...corners.map(p=>p.x)),y:y+hi[1],z:Math.max(...corners.map(p=>p.z))}};
}
