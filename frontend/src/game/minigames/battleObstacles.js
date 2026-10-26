import RULES from '../../../../shared/battle-rules.json' with {type:'json'};
import {battleHeight} from './battleTerrain.js';
export const BATTLE_OBSTACLES=[...RULES.map.covers,...(RULES.map.blockers||[])];
export function obstacleBounds(c,padding=0){const y=c.baseY??battleHeight(c.x,c.z);return [{x:c.x-c.width/2-padding,y:y-padding,z:c.z-c.depth/2-padding},{x:c.x+c.width/2+padding,y:y+c.height+padding,z:c.z+c.depth/2+padding}];}
export function clipPlanes(a,b,planes,padding=0){
 let enter=0,exit=1;
 for(const [x,y,z,d]of planes){const start=x*a.x+y*a.y+z*a.z-d-padding,delta=x*(b.x-a.x)+y*(b.y-a.y)+z*(b.z-a.z);
  if(Math.abs(delta)<1e-10){if(start>0)return Infinity;continue;}
  const t=-start/delta;if(delta<0)enter=Math.max(enter,t);else exit=Math.min(exit,t);if(enter>exit)return Infinity;
 }return enter;
}
export function obstacleHit(a,b,c,padding=0){
 const bottom=c.baseY??battleHeight(c.x,c.z);let near=0,far=1;
 for(const axis of ['x','y','z']){const lo=axis==='y'?bottom-padding:c[axis]-(axis==='x'?c.width:c.depth)/2-padding,hi=axis==='y'?bottom+c.height+padding:c[axis]+(axis==='x'?c.width:c.depth)/2+padding,delta=b[axis]-a[axis];if(Math.abs(delta)<1e-10){if(a[axis]<lo||a[axis]>hi)return Infinity;continue;}const t0=(lo-a[axis])/delta,t1=(hi-a[axis])/delta;near=Math.max(near,Math.min(t0,t1));far=Math.min(far,Math.max(t0,t1));if(near>far)return Infinity;}
 const broad=near;
 return Number.isFinite(broad)&&c.planes?clipPlanes(a,b,c.planes,padding):broad;
}
const cells=new Map(),key=(x,z)=>Math.floor((x+120)/12)+':'+Math.floor((z+120)/12);
for(const c of BATTLE_OBSTACLES){const [lo,hi]=obstacleBounds(c,.4);for(let x=Math.floor((lo.x+120)/12);x<=Math.floor((hi.x+120)/12);x++)for(let z=Math.floor((lo.z+120)/12);z<=Math.floor((hi.z+120)/12);z++){const k=x+':'+z;if(!cells.has(k))cells.set(k,[]);cells.get(k).push(c);}}
export function obstaclesAlong(a,b){const found=new Set();for(let x=Math.floor((Math.min(a.x,b.x)+120)/12);x<=Math.floor((Math.max(a.x,b.x)+120)/12);x++)for(let z=Math.floor((Math.min(a.z,b.z)+120)/12);z<=Math.floor((Math.max(a.z,b.z)+120)/12);z++)for(const c of cells.get(x+':'+z)||[])found.add(c);return found;}
export function battlePositionBlocked(x,z,padding=.4,height=1.7,lift=0){
 const y=battleHeight(x,z)+lift;
 return (cells.get(key(x,z))||[]).some(c=>{const bottom=c.baseY??battleHeight(c.x,c.z);if(bottom>=y+height||bottom+c.height<=y+.05||Math.abs(x-c.x)>c.width/2+padding||Math.abs(z-c.z)>c.depth/2+padding)return false;
  return !c.footprintPlanes||c.footprintPlanes.every(([nx,nz,d])=>nx*x+nz*z<=d+padding);
 });
}
