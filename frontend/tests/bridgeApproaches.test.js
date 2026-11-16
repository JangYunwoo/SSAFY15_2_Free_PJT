import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { bridgeConnections, bridgeTapers, roundBridgeJunctions, BRIDGE_APPROACH_EDITS } from '../src/game/bridgeApproaches.js';
import BASELINE from './fixtures/bridge-approach-baseline.json' with {type:'json'};
import { smoothRoads, trimTEnds, bakeRoads } from '../src/game/roadNetwork.js';
import { SeoulMap, LANDMARKS, NX, NZ, HX, HZ } from '../src/game/seoulMap.js';
import { groundMasks, surfacePassable, visibleTerrain } from '../src/game/terrainSurface.js';
import { roadBridges } from '../src/game/roadBridges.js';
import { footBridges } from '../src/game/footBridges.js';
import R from '../src/data/roads.json' with {type:'json'};

const road=(id,kind,points,halfWidth=.95)=>({id,kind,name:kind==='bridge'?'반포대교':'테스트 도로',points,halfWidth,lanes:kind==='bridge'?4:2,from:points[0].join(','),to:points.at(-1).join(',')});
test('forked bridge approaches taper along the forward road and retain their original anchors',()=>{
  const curves=trimTEnds(smoothRoads([road(0,'bridge',[[0,-20],[0,0]],1.95),road(1,'local',[[0,0],[3,10]]),road(2,'local',[[0,0],[-10,0]])]));
  const tapers=bridgeTapers(curves);assert.equal(tapers.length,1);const t=tapers[0];
  assert.deepEqual(t.curve[0],[0,0]);assert.equal(t.halfWidths[0],1.95);assert.equal(t.halfWidths.at(-1),.95);
  assert(Math.abs(t.curve[1][0])<.02,'first tangent follows the bridge');
  for(let i=1;i<t.curve.length;i++){assert(t.arc[i]>t.arc[i-1]);assert(t.halfWidths[i]<=t.halfWidths[i-1]);}
  assert.equal(t.kind,'connector');assert(t.taper);
});
test('lateral T junctions do not sprout a broad taper along the riverbank',()=>{
  const curves=trimTEnds(smoothRoads([road(0,'bridge',[[0,-20],[0,0]],1.95),road(1,'local',[[0,0],[-10,0]]),road(2,'local',[[0,0],[10,0]])]));
  assert.deepEqual(curves[0].curve.at(-1),[0,0],'unselected T-junction trimming retains its original behavior');
  assert.deepEqual(bridgeConnections(curves).at(-1).end,[0,0]);
  assert.equal(bridgeConnections(curves).at(-1).branches.length,2);assert.equal(bridgeTapers(curves).length,0);
});
test('equal width, tiny, disconnected and zero-length bridges do not generate invalid transitions',()=>{
  for(const roads of [[road(0,'bridge',[[0,-10],[0,0]],.95),road(1,'local',[[0,0],[0,10]])],[road(0,'bridge',[[0,-10],[0,0]],1.95),road(1,'local',[[0,0],[0,.5]])],[road(0,'bridge',[[0,-10],[0,0]],1.95)],[road(0,'bridge',[[0,0],[0,0]],1.95)]])assert.equal(bridgeTapers(smoothRoads(roads)).length,0);
});
test('variable-width surfaces actually narrow instead of rendering at their maximum width',()=>{
  const W=NX*4,H=NZ*4,P=4;
  const r={kind:'connector',taper:true,halfWidth:1.95,halfWidths:[1.95,.95],curve:[[0,0],[0,6]],arc:[0,6]};
  const b=bakeRoads([r],W,H,P),at=(x,z)=>Math.floor((z+HZ)*P)*W+Math.floor((x+HX)*P);
  assert(b.e[at(1.4,.5)]<0);assert(b.e[at(1.4,5.5)]>0);
  assert.equal(b.lane[at(0,3)],0);
});
test('junction rounding is bounded and leaves distant surfaces unchanged',()=>{
  const curves=smoothRoads([road(0,'bridge',[[0,-20],[0,0]],1.95),road(1,'local',[[0,0],[10,0]])]),W=NX*4,H=NZ*4,P=4,e=new Float32Array(W*H).fill(.6);
  roundBridgeJunctions(curves,e,W,H,P);
  assert(Math.min(...e.subarray((HZ*P)*W,(HZ*P+1)*W))>=.3749);
  assert.equal(e[0],Math.fround(.6));assert(e.some(v=>v<.599));
});
test('all real Han bridge ends are classified, including the furniture-shop fork',()=>{
  const curves=trimTEnds(smoothRoads(R.roads)),joins=bridgeConnections(curves),tapers=bridgeTapers(curves);
  assert.equal(joins.length,16);assert(joins.every(j=>j.branches.length));assert.equal(tapers.filter(t=>t.bridgeName).length,5);
  assert(tapers.some(t=>t.bridgeName==='반포대교'&&t.bridgeEnd==='south'));
  assert(tapers.filter(t=>t.bridgeName).every(t=>t.halfWidths.every(Number.isFinite)&&t.arc.every(Number.isFinite)));
  for(const j of joins)if(!j.continuation)assert(j.branches.every(b=>b.angle>70*Math.PI/180));
});
test('every stream bridge and pedestrian bridge still reaches walkable banks',()=>{
  const map=new SeoulMap(),{land,stream}=groundMasks(map),small=roadBridges(map,smoothRoads(R.roads),land,stream).bridges,foot=footBridges(map).strips;
  assert.equal(small.length,15);assert.equal(foot.length,6); // 송파 하천 보행교 추가. 아래에서 여섯 다리의 양 끝 연결을 모두 검사한다.
  for(const b of small)for(const i of b.deck){const p=b.pts[i];assert(visibleTerrain(map,land,stream,p.x,p.z)||map.roadClass[map.i(...map.t(p.x,p.z))]);}
  for(const b of foot)for(const [x,z,s]of[[b.ax,b.az,-1],[b.bx,b.bz,1]])assert([.25,.5,.75,1,1.5].some(d=>visibleTerrain(map,land,stream,x+b.ux*s*d,z+b.uz*s*d)),'footbridge bank connection');
});
test('63빌딩 앞 작은 다리의 보이는 곡선 상판은 이동 판정도 따른다',()=>{
  const map=new SeoulMap(),{land,stream}=groundMasks(map),bridges=roadBridges(map,smoothRoads(R.roads),land,stream);
  // 올림픽대로가 63빌딩 앞 지천을 넘는 구간. 기존 타일 판정만 쓰면 상판 안쪽에서도 막혔다.
  const point={x:-28.24905939156238,z:78.9956559307779};
  assert(bridges.deckAt(point.x,point.z),'test point stays on the rendered bridge deck');
  assert(!surfacePassable(map,land,stream,point.x,point.z,.3,true),'tile-only surface keeps the regression visible');
  assert(surfacePassable(map,land,stream,point.x,point.z,.3,true,[],bridges.deckAt),'rendered road bridge deck is passable');
});
test('new curved shoulders do not intrude into landmark or shop lots',()=>{
  for(const t of bridgeTapers(trimTEnds(smoothRoads(R.roads))).filter(t=>t.halfWidths))for(let i=1;i<t.curve.length;i++){
    const p=t.curve[i],q=t.curve[i-1],l=Math.hypot(p[0]-q[0],p[1]-q[1]),nx=-(p[1]-q[1])/l,nz=(p[0]-q[0])/l;
    for(const side of [-1,0,1]){
      const x=p[0]+nx*side*t.halfWidths[i],z=p[1]+nz*side*t.halfWidths[i];
      assert(!LANDMARKS.some(L=>L.zone===1&&Math.abs(x-L.x)<L.hw&&Math.abs(z-L.z)<L.hd),`${t.bridgeName} shoulder overlaps a shop`);
    }
  }
});
test('only the five approved ends receive new tapers and source points stay intact',()=>{
  const curves=trimTEnds(smoothRoads(R.roads)),snapshot=JSON.stringify(curves);
  bridgeTapers(curves);
  assert.equal(JSON.stringify(curves),snapshot);
  const tapers=bridgeTapers(curves).filter(r=>r.bridgeName);
  assert.equal(BRIDGE_APPROACH_EDITS.length,5);
  assert(!tapers.some(r=>r.bridgeName==='잠실대교'&&r.bridgeEnd==='south'));
});
test('Seongsu keeps both curved road edges without extra rounding bumps',()=>{
  const curves=trimTEnds(smoothRoads(R.roads)),P=8,W=NX*P,H=NZ*P,roads=[...curves,...bridgeTapers(curves)];
  const before=bakeRoads(roads,W,H,P),after=bakeRoads(roads,W,H,P,{roundBridgeEnds:true});
  const join=bridgeConnections(curves).find(j=>j.bridge.name==='성수대교'&&!j.first);
  for(let z=-2;z<3;z+=1/P)for(let x=-3;x<3;x+=1/P){
    const k=Math.floor((join.end[1]+z+HZ)*P)*W+Math.floor((join.end[0]+x+HX)*P);
    assert.equal(after.e[k],before.e[k],'both edges keep the existing curved road surface');
  }
});

test('the eleven unselected bridge ends retain their original baked road surface and lanes',()=>{
  const curves=trimTEnds(smoothRoads(R.roads)),P=4,W=NX*P,H=NZ*P;
  const baked=bakeRoads([...curves,...bridgeTapers(curves)],W,H,P,{roundBridgeEnds:true});
  assert.equal(BASELINE.samples.length,11);
  for(const sample of BASELINE.samples){
    const values=[];
    for(let z=-6;z<6;z+=.25)for(let x=-6;x<6;x+=.25){
      const k=Math.floor((sample.end[1]+z+HZ)*P)*W+Math.floor((sample.end[0]+x+HX)*P);
      for(const field of ['e','c','dash','lane','seam'])values.push(Math.round(baked[field][k]*1e5));
    }
    assert.equal(createHash('sha256').update(JSON.stringify(values)).digest('hex'),sample.hash,`${sample.bridge} ${sample.first?'north':'south'} restored`);
  }
});
