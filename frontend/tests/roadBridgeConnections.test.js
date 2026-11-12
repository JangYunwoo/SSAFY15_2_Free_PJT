import test from 'node:test';
import assert from 'node:assert/strict';
import { SeoulMap, T, NX, HX, HZ } from '../src/game/seoulMap.js';
import { smoothRoads } from '../src/game/roadNetwork.js';
import { segDist } from '../src/game/roadData.js';
import { bridgeRailRuns, roadBridges, RAIL_OUT, RAIL_JOIN_PAD } from '../src/game/roadBridges.js';
import { groundMasks } from '../src/game/terrainSurface.js';
import ROADS from '../src/data/roads.json' with {type:'json'};

test('COEX east Jamsil-ro reaches Nambusunhwan-ro without the former rail-side dead end',()=>{
  const roads=smoothRoads(ROADS.roads),j=roads.find(r=>r.name==='잠실로'),end=j.curve.at(-1),main=roads.filter(r=>r.name==='남부순환로');
  assert(main.some(r=>r.curve.some((p,i)=>i&&segDist(...end,...r.curve[i-1],...p)<.01)));
  const p=j.curve.at(-2),dx=end[0]-p[0],dz=end[1]-p[1];assert(dx<0&&dz>0,'continues southwest');
  const map=new SeoulMap();
  assert(j.keepCurve,'manual curve survives the road generator');
  assert(Math.abs(dz/dx)<.15,'approach aligns with the main road instead of forming a perpendicular stub');
  for(let i=1;i<j.curve.length;i++)for(let s=0;s<=1;s+=.1){
    const a=j.curve[i-1],b=j.curve[i],x=a[0]+(b[0]-a[0])*s,z=a[1]+(b[1]-a[1])*s;
    if(z<98.2)continue;
    const [tx,tz]=map.t(x,z),k=map.i(tx,tz);
    assert(map.roadClass[k]>0,'road drawing and movement tiles agree');assert.notEqual(map.tile[k],T.WATER);
    if(map.transport.railReserve[k])assert(map.transport.portalMask[k],'rail crossing stays open');
  }
});
test('joining Jamsil-ro changes only local road tiles and preserves rail openings and layout',()=>{
  const old=structuredClone(ROADS.roads),road=old.find(r=>r.name==='잠실로');road.points=road.points.slice(0,road.points.findIndex(p=>p[0]===93.5&&p[1]===98.2)+1);road.to=road.points.at(-1).join(',');
  const before=new SeoulMap(2026,{roads:old}),after=new SeoulMap(),changed=[];
  for(let k=0;k<before.roadClass.length;k++)if(before.roadClass[k]!==after.roadClass[k]){
    const p=[k%NX-HX,Math.floor(k/NX)-HZ];changed.push(p);assert(p[0]>=87&&p[0]<=95&&p[1]>=98&&p[1]<=103);
  }
  assert(changed.length>0);assert.deepEqual(after.transport.portalMask,before.transport.portalMask);
  assert.deepEqual(after.transport.railSamples.map(s=>[s.x,s.z]),before.transport.railSamples.map(s=>[s.x,s.z]));
});
const own={id:0,halfWidth:.95,curve:[[-6,0],[6,0]]};
function bridge(){return {roadId:0,hw:.95,pts:Array.from({length:25},(_,i)=>({x:-6+i*.5,z:0,nx:0,nz:1})),sides:[[0,24],[0,24]]};}
test('an isolated bridge keeps both continuous parapets',()=>assert.deepEqual(bridgeRailRuns(bridge(),[own]),[[[0,24]],[[0,24]]]));
test('joining roads open both parapets with enough clearance for the end posts',()=>{
  const crossing={id:1,halfWidth:.95,curve:[[0,-4],[0,4]]},b=bridge(),runs=bridgeRailRuns(b,[own,crossing]);
  for(const side of runs){assert.equal(side.length,2);assert.equal(side[0][0],0);assert.equal(side[1][1],24);
    for(const [a,z]of side)for(let i=a;i<=z;i++)assert(Math.abs(b.pts[i].x)>crossing.halfWidth+RAIL_JOIN_PAD);
  }
});
test('missing parapets and junctions covering a whole side leave no stray posts',()=>{
  const b=bridge();b.sides[0]=null;assert.deepEqual(bridgeRailRuns(b,[own]),[[],[[0,24]]]);
  assert.deepEqual(bridgeRailRuns(b,[own,{id:1,halfWidth:20,curve:[[0,-4],[0,4]]}]),[[],[]]);
});
test('actual stream bridge parapets and posts stay outside other road surfaces',()=>{
  const map=new SeoulMap(),{land,stream}=groundMasks(map),roads=smoothRoads(ROADS.roads),{bridges}=roadBridges(map,roads,land,stream);
  for(const b of bridges)for(const [n,runs]of b.railRuns.entries())for(const [a,z]of runs)for(let i=a;i<=z;i++){
    const p=b.pts[i],off=(n?1:-1)*(b.hw+RAIL_OUT),x=p.x+p.nx*off,y=p.z+p.nz*off;
    assert(!roads.some(r=>r.id!==b.roadId&&r.curve.some((q,j)=>j&&segDist(x,y,...r.curve[j-1],...q)<=r.halfWidth+RAIL_JOIN_PAD)),`${b.road} parapet obstructs a junction`);
  }
});
