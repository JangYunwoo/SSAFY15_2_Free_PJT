import rules from '../../../../shared/battle-rules.json' with {type:'json'};
import terrain from '../../../../shared/battle-terrain.json' with {type:'json'};
import { battleHeightAt } from '../minigames/battleTerrain.js';

const map=rules.map, half=map.size/2, height=(x,z)=>battleHeightAt(terrain,x,z);
let mesh;
function groundMesh(){
  if(mesh)return mesh;
  const n=terrain.grid, vertices=new Float32Array(n*n*3), indices=new Uint32Array((n-1)**2*6);
  for(let z=0,k=0;z<n;z++)for(let x=0;x<n;x++){
    const i=z*n+x;
    vertices[3*i]=terrain.origin_xz[0]+x*terrain.step_m;
    vertices[3*i+1]=terrain.heights[i];
    vertices[3*i+2]=terrain.origin_xz[1]+z*terrain.step_m;
    if(x<n-1&&z<n-1){indices.set([i,i+n,i+n+1,i,i+n+1,i+1],k);k+=6;}
  }
  return mesh={vertices,indices};
}

// The original server describes roofs and rocks by enclosing planes. Keep their slopes and door openings.
function hullPoints(planes){
  const points=[];
  for(let i=0;i<planes.length;i++)for(let j=0;j<i;j++)for(let k=0;k<j;k++){
    const [a,b,c,d]=planes[i], [e,f,g,h]=planes[j], [l,m,n,o]=planes[k];
    const det=a*(f*n-g*m)+b*(g*l-e*n)+c*(e*m-f*l);
    if(Math.abs(det)<1e-7)continue;
    const x=(d*(f*n-g*m)+h*(m*c-n*b)+o*(b*g-c*f))/det;
    const y=(d*(g*l-e*n)+h*(n*a-l*c)+o*(c*e-a*g))/det;
    const z=(d*(e*m-f*l)+h*(l*b-m*a)+o*(a*f-b*e))/det;
    if(planes.every(([u,v,w,t])=>u*x+v*y+w*z<=t+1e-4))points.push(x,y,z);
  }
  return new Float32Array(points);
}
const solids=[{id:'yard-ground',kind:'ground',x:0,y:0,z:0,width:map.size,depth:map.size,height:0,get geometry(){return groundMesh();}},
  ...[...map.covers,...map.blockers].map(c=>{
    let points;
    return {...c,kind:c.kind||'cover',y:(c.baseY??height(c.x,c.z))+c.height/2,destructible:false,
      ...(c.planes?{hullPoints:()=>points??=hullPoints(c.planes)}:{})};
  }),
  ...[-half,half].flatMap(p=>[['x',p,0,1,map.size],['z',0,p,map.size,1]].map(([axis,x,z,width,depth])=>({
    id:'yard-edge-'+axis+p,kind:'wall',x,y:4,z,width,height:8,depth,boundary:true
  })))];
const spawns=Array.from({length:8},(_,i)=>{
  const angle=i*Math.PI/4;
  const x=i%4===2?0:map.spawnRadius*Math.cos(angle),z=i%4===0?0:map.spawnRadius*Math.sin(angle);
  return {x,y:height(x,z),z,yaw:Math.atan2(x,z)};
});
const spawn=spawns[0];
export const YARD_ARENA={id:'classic',theme:'yard',label:'동글스울 옛 경기장',size:map.size,
  bounds:{minX:-half,maxX:half,minZ:-half,maxZ:half},spawn,spawns,duelSpawns:[spawn,spawns[4]],solids,
  targets:[[68,0],[61,-4],[52,4]].map(([x,z],i)=>({id:'yard-target-'+i,x,y:height(x,z)+.9,z,width:.9,height:1.8,depth:.7,maxHp:100,label:'연습 허수아비'}))};
