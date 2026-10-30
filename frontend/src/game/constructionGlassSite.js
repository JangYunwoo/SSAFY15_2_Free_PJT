import {LAB_ROUNDNESS} from './constructionLabGeometry.js';
export const LAB_GLASS_DECK = .85;
export const LAB_GLASS_STATIONS = [-.5,0,.5].map(angle=>{
  const x=Math.sin(angle)*3.5,z=-2.8125+Math.cos(angle)*2.13*LAB_ROUNDNESS;
  const nx=Math.sin(angle)/3.5,nz=Math.cos(angle)/(2.13*LAB_ROUNDNESS),length=Math.hypot(nx,nz);
  const normal={x:nx/length,z:nz/length};
  return {target:{x,y:2,z,yaw:Math.atan2(normal.x,normal.z)},normal,pad:{x:x+normal.x*.9,z:z+normal.z*.9}};
});
export const labGlassStation = index => LAB_GLASS_STATIONS[Math.max(0,Math.min(2,index))];
export const labFacadeDeckInside = p => Math.abs(p.x)<=3 && p.z>=-.55 && p.z<=1.1;
export const labFacadeRampInside = p => Math.abs(p.x)<=1.1 && p.z>1.1 && p.z<=3.4;
export function labFacadeHeight(p){return labFacadeDeckInside(p)?LAB_GLASS_DECK:labFacadeRampInside(p)?LAB_GLASS_DECK*(3.4-p.z)/2.3:0;}
export function labFacadeWaypoint(player,goal){
  if(labFacadeDeckInside(player))return labFacadeDeckInside(goal)?goal:{x:0,z:1.3};
  if(labFacadeRampInside(player))return labFacadeDeckInside(goal)?{x:0,z:.6}:{x:0,z:3.6};
  if(labFacadeDeckInside(goal))return player.z<3?{x:(Math.sign(player.x)||1)*5.6,z:3.6}:{x:0,z:3.3};
  return null;
}
