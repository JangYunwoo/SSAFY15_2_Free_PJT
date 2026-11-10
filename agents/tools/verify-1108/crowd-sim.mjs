import { WalkGrid, Wanderer } from '../../walk.mjs';
import { fileURLToPath } from 'node:url';
const grid = WalkGrid.load(fileURLToPath(new URL('../../data/walkgrid.json', import.meta.url)));
function seeded(seed){let h=seed>>>0||1;return()=>{h^=h<<13;h>>>=0;h^=h>>>17;h^=h<<5;h>>>=0;return h/4294967296;};}
const N = +process.argv[2] || 14, seedBase = +process.argv[3] || 1;
let trips=0, gave=0, arrived=0, stuckMarks=0; const times=[];
for (let run=0; run<5; run++) {
  const rng = seeded(seedBase*100+run);
  const ws = [];
  for (let k=0;k<N;k++){ const w=new Wanderer(grid,{nickname:'s'+k,talk:50,spot:{x:-1,z:-20}},{rng:seeded(seedBase*1000+run*50+k)}); const c=grid.nearest(-1+(rng()-0.5)*2,-20+(rng()-0.5)*2); w.x=c.x; w.z=c.z; w.autopilot=false; w.rest=Infinity; w.card_name="s"+k; ws.push(w);}
  for (const w of ws) w.bodies = () => ws.filter(o=>o!==w).map(o=>({x:o.x,z:o.z,name:o.card_name,agent:true}));
  const goals = grid.spots;
  const state = ws.map(()=>null);
  for (let t=0;t<600;t+=0.1){
    ws.forEach((w,k)=>{
      if (!state[k]) { const g=goals[Math.floor(rng()*goals.length)]; if (w.walkTo(g,{why:'g'+t.toFixed(1)})) { state[k]={why:w.destination,start:t,marked:false}; trips++; } }
      w.step(0.1);
      const s=state[k]; if(!s) return;
      if (w.stuck && !s.marked){ s.marked=true; stuckMarks++; }
      if (w.arrived===s.why){ arrived++; times.push(t-s.start); state[k]=null; }
      else if (!w.path){ gave++; state[k]=null; }
    });
  }
}
times.sort((a,b)=>a-b);
console.log(JSON.stringify({N,trips,arrived,gave,giveRate:(gave/(arrived+gave)).toFixed(3),stuckMarks,p50:times[Math.floor(times.length*.5)]?.toFixed(1),p95:times[Math.floor(times.length*.95)]?.toFixed(1)}));
