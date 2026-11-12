import test from 'node:test';
import assert from 'node:assert/strict';
import { alignRequestedBridgeRoads } from '../src/game/bridgeRoadAlignment.js';
import { SeoulMap, T, LANDMARKS } from '../src/game/seoulMap.js';
import { RESIDENCES, residenceLotBounds } from '../src/data/residences.js';
import { smoothRoads } from '../src/game/roadNetwork.js';
import { isDrivableTile } from '../src/game/roadPlan.js';
import R from '../src/data/roads.json' with {type:'json'};
const bridge=(name,points)=>({name,kind:'bridge',halfWidth:1.95,points});
const road=(name,points)=>({name,kind:'local',halfWidth:.95,points});
test('Seongsu south moves the right-hand road east and keeps its two connection anchors',()=>{
  const b=bridge('성수대교',[[0,-20],[0,0]]),r=road('언주로',[[0,0],[-2,1],[-1,14],[4,24],[7,30]]),other=road('도산대로',[[0,0],[-10,15]]),saved=structuredClone(other);
  alignRequestedBridgeRoads([b,r,other]);
  assert.deepEqual(r.points[0],[0,0]);assert.deepEqual(r.points.at(-1),[7,30]);assert.deepEqual(r.points.at(-2),[4,24]);
  assert(r.points.slice(1,18).every(p=>p[0]>0),'no westward hook');
  assert.deepEqual(r.points[1],[1,0],'right road edge aligns with bridge edge');
  assert.equal(r.points[1][0]+r.halfWidth,b.halfWidth);
  assert(Math.abs(r.points[17][0]-1.2)<1e-9,'right-hand road shifted 2.2 tiles');assert.deepEqual(other,saved);
});
test('Gayang north leaves the bridge in its own direction before turning along the riverside',()=>{
  const b=bridge('가양대교',[[0,0],[0,20]]),r=road('강변북로',[[0,0],[4,2],[14,4],[24,5]]);
  alignRequestedBridgeRoads([b,r]);assert.deepEqual(r.points[0],[0,0]);assert(r.points[1][1]<0);assert.deepEqual(r.points.at(-1),[24,5]);
  const tail=r.points.slice(-2);assert.deepEqual(tail,[[14,4],[24,5]]);
});
test('absent, detached, short and degenerate bridge connections stay untouched',()=>{
  for(const roads of [[],[road('언주로',[[0,0],[1,1]])],[bridge('가양대교',[[0,0],[0,20]]),road('강변북로',[[3,3],[4,4]])],[bridge('가양대교',[[0,0],[0,20]]),road('강변북로',[[0,0],[1,1]])],[bridge('가양대교',[[0,0],[0,0]]),road('강변북로',[[0,0],[14,4]])]]){
    const before=structuredClone(roads);alignRequestedBridgeRoads(roads);assert.deepEqual(roads,before);
  }
});
test('the two real aligned roads stay drivable throughout their painted path',()=>{
  const map=new SeoulMap();
  const roads=R.roads.filter(r=>(r.name==='언주로'&&r.from==='53,66.75')||(r.name==='강변북로'&&r.to==='-84.263,-12.356'));assert.equal(roads.length,2);
  for(const r of roads)for(let i=1;i<r.points.length;i++){
    const a=r.points[i-1],b=r.points[i],n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])*4);
    for(let j=0;j<=n;j++){
      const x=a[0]+(b[0]-a[0])*j/n,z=a[1]+(b[1]-a[1])*j/n,k=map.i(...map.t(x,z));
      assert(map.roadClass[k]||map.tile[k]===T.BRIDGE);assert(isDrivableTile(map,map.transport,k),`${r.name} is blocked at ${x},${z}`);
    }
  }
});

test('Seongsu right-edge connection stays clear of building lots and has no returning hook',()=>{
  const r=R.roads.find(r=>r.name==='언주로'&&r.from==='53,66.75');
  const sites=[...LANDMARKS.map(l=>({x0:l.x-l.hw,x1:l.x+l.hw,z0:l.z-l.hd,z1:l.z+l.hd})),...RESIDENCES.map(residenceLotBounds)];
  const pts=smoothRoads([r])[0].curve.filter(p=>p[1]<=80.475);
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i];assert(b[1]>=a[1],'no reverse bend away from the bridge');
    const steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])*8);
    for(let j=0;j<=steps;j++){
      const x=a[0]+(b[0]-a[0])*j/steps,z=a[1]+(b[1]-a[1])*j/steps;
      for(const s of sites){
        const clearance=Math.hypot(Math.max(s.x0-x,0,x-s.x1),Math.max(s.z0-z,0,z-s.z1))-r.halfWidth;
        assert(clearance>2,`building lot too close to shifted road at ${x},${z}`);
      }
    }
  }
});
