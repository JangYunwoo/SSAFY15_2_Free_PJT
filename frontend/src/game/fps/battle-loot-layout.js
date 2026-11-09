import {BATTLE_WEAPON_IDS} from './weapons.js';

const graphs=new WeakMap();
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function battleLootGraph(arena,world){
  if(graphs.has(arena))return graphs.get(arena);
  const b=arena.bounds,step=1,nodes=[],grid=new Map();
  const width=Math.floor((b.maxX-b.minX-2)/step),depth=Math.floor((b.maxZ-b.minZ-2)/step);
  for(let z=0;z<=depth;z++)for(let x=0;x<=width;x++){
    const point=world.lootPosition(b.minX+1+x*step,b.minZ+1+z*step);if(!point)continue;
    if(arena.scenery?.water?.some(w=>Math.abs(point.x-w.x)<w.width/2+.5&&Math.abs(point.z-w.z)<w.depth/2+.5&&point.y<=w.y+.15))continue;
    const node={...point,index:nodes.length,edges:[],cell:Math.min(2,Math.floor((point.x-b.minX)/(b.maxX-b.minX)*3))+3*Math.min(2,Math.floor((point.z-b.minZ)/(b.maxZ-b.minZ)*3))};
    for(const key of [`${x-1},${z}`,`${x},${z-1}`]){const other=grid.get(key);if(other&&world.lootWalkable(node,other)){node.edges.push(other.index);other.edges.push(node.index);}}
    grid.set(`${x},${z}`,node);nodes.push(node);
  }
  const starts=arena.spawns.map(spawn=>{
    const ground=world.lootGround(spawn.x,spawn.z);if(!ground)return null;
    return nodes.filter(n=>distance(n,ground)<=3&&world.lootWalkable(ground,n)).sort((a,b)=>distance(a,ground)-distance(b,ground))[0];
  });
  const routes=starts.map((start,i)=>{
    const distances=new Map();if(!start)return distances;
    const queue=[start.index];distances.set(start.index,distance(start,arena.spawns[i]));
    for(let head=0;head<queue.length;head++){
      const node=nodes[queue[head]];
      for(const next of node.edges){const d=distances.get(node.index)+distance(node,nodes[next]);if(d<=12&&(!distances.has(next)||d<distances.get(next))){distances.set(next,d);queue.push(next);}}
    }
    return distances;
  });
  const reached=new Set(),queue=starts.filter(Boolean).map(n=>n.index);
  for(let head=0;head<queue.length;head++){const id=queue[head];if(reached.has(id))continue;reached.add(id);queue.push(...nodes[id].edges.filter(n=>!reached.has(n)));}
  const graph={nodes:nodes.filter(n=>reached.has(n.index)),routes};graphs.set(arena,graph);return graph;
}

export function createBattleLootLayout(arena,world,spawns,random){
  const graph=battleLootGraph(arena,world);
  for(let attempt=0;attempt<3;attempt++){
    const loot=[];let weapon=0;
    const add=(type,candidates,weaponId)=>{
      const start=Math.min(candidates.length-1,Math.floor(random()*candidates.length));
      for(let i=0;i<candidates.length;i++){
        const n=candidates[(start+i)%candidates.length];if(!loot.every(p=>distance(n,p)>=2))continue;
        loot.push({type,x:n.x,y:n.y,z:n.z,...(weaponId?{weaponId}:{}),cell:n.cell});return true;
      }
      return false;
    };
    let valid=true;
    for(let i=0;i<spawns.length;i++){
      const route=graph.routes[arena.spawns.indexOf(spawns[i])],near=graph.nodes.filter(n=>route?.has(n.index));
      const available=near.filter(n=>loot.every(p=>distance(n,p)>=2));
      const pairs=available.filter(n=>available.some(other=>distance(n,other)>=2));
      if(!add('gun',pairs,['rifle','smg','shotgun','pistol'][i%4])||!add('heal',near)){valid=false;break;}
    }
    if(!valid)continue;
    for(let cell=0;cell<9;cell++){
      const candidates=graph.nodes.filter(n=>n.cell===cell);if(!candidates.length)continue;
      for(const [type,min] of [['gun',2],['heal',1]])while(loot.filter(p=>p.cell===cell&&p.type===type).length<min){
        if(!add(type,candidates,type==='gun'?BATTLE_WEAPON_IDS[weapon++%BATTLE_WEAPON_IDS.length]:undefined)){valid=false;break;}
      }
    }
    if(!valid)continue;
    // Retain the full arsenal and baseline supply count after meeting regional guarantees.
    for(const id of BATTLE_WEAPON_IDS)if(!loot.some(p=>p.weaponId===id)&&!add('gun',graph.nodes,id))valid=false;
    while(valid&&loot.filter(p=>p.type==='heal').length<spawns.length+8)valid=add('heal',graph.nodes);
    for(let i=0;valid&&i<16;i++)valid=add('ammo',graph.nodes);
    if(valid)return loot.map(({cell,...p})=>p);
  }
  throw Error('보급품을 배치하지 못했어요. 다시 시작해 주세요.');
}
