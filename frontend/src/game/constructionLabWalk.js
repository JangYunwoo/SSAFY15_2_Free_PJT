import {LAB_BUILDING_HULL as H} from './constructionCargoCollision.js';

export const LAB_PLAYER_RADIUS=.23;
// 보이는 타원형 건물과 전면 계단·캐노피에만 작은 캐릭터 반경을 더한다.
export function labBuildingBlocked(x,z){
  const ellipse=((x-H.x)/(H.outerX+LAB_PLAYER_RADIUS))**2+((z-H.z)/(H.outerZ+LAB_PLAYER_RADIUS))**2<1;
  const entrance=Math.abs(x)<1.82&&z>-.85&&z<.48+.3;
  return ellipse||entrance;
}
const clear=(a,b)=>{const steps=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.08));for(let i=0;i<=steps;i++){const t=i/steps;if(labBuildingBlocked(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t))return false;}return true;};
const corners=Array.from({length:16},(_,i)=>{const angle=i*Math.PI/8;return {x:Math.cos(angle)*(H.outerX+.5),z:H.z+Math.sin(angle)*(H.outerZ+.5)};}).concat([{x:-1.95,z:1.05},{x:1.95,z:1.05}]).filter(p=>!labBuildingBlocked(p.x,p.z));
const edges=corners.map((a,i)=>corners.map((b,j)=>i!==j&&clear(a,b)?Math.hypot(a.x-b.x,a.z-b.z):Infinity));

export function labBuildingWaypoint(start,target){
  if(clear(start,target))return target;
  const nodes=[start,target,...corners],dist=nodes.map(()=>Infinity),prev=nodes.map(()=>-1),visited=new Set();dist[0]=0;
  const link=(i,j)=>i>=2&&j>=2?edges[i-2][j-2]:clear(nodes[i],nodes[j])?Math.hypot(nodes[i].x-nodes[j].x,nodes[i].z-nodes[j].z):Infinity;
  for(let n=0;n<nodes.length;n++){
    let at=-1;for(let i=0;i<nodes.length;i++)if(!visited.has(i)&&(at<0||dist[i]<dist[at]))at=i;
    if(at<0||!Number.isFinite(dist[at])||at===1)break;visited.add(at);
    for(let j=1;j<nodes.length;j++){if(visited.has(j))continue;const next=dist[at]+link(at,j);if(next<dist[j]){dist[j]=next;prev[j]=at;}}
  }
  if(prev[1]<0)return target;
  let first=1;while(prev[first]>0)first=prev[first];return nodes[first];
}
