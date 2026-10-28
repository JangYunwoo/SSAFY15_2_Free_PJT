import test from 'node:test';
import assert from 'node:assert/strict';
import {NX,NZ} from '../src/game/mapConst.js';
import {surfaceNear} from '../src/game/railPlan.js';
import {labelRegions,DIRS} from '../src/game/gridSearch.js';
import {planHash} from '../src/game/transportPlan.js';

const seeds=[0,NX-1,(NZ-1)*NX,NX*NZ-1,7*NX+11,7*NX+15,12*NX+11];
const source=new Set(seeds);
function reference(radius){
 const out=new Uint8Array(NX*NZ),r=Math.min(Math.floor(radius),Math.max(NX,NZ)-1);
 for(const k of seeds){const x=k%NX,z=Math.floor(k/NX);
  for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
   const xx=x+dx,zz=z+dz;if(xx>=0&&xx<NX&&zz>=0&&zz<NZ)out[zz*NX+xx]=1;
  }
 }
 return out;
}
test('rail proximity matches Chebyshev dilation at corners, separated seeds and fractional radii',()=>{
 for(const radius of [0,1,2,3,2.9])assert.deepEqual(surfaceNear({},radius,k=>source.has(k)),reference(radius),'radius '+radius);
});
test('rail proximity evaluates each tile predicate once, independent of the dilation radius',()=>{
 for(const radius of [0,2,3]){
  let calls=0;const actual=surfaceNear({},radius,k=>{calls++;return source.has(k);});
  assert.equal(calls,NX*NZ,'each tile must be classified once');assert.deepEqual(actual,reference(radius));
 }
});
test('empty and fully occupied surfaces do not introduce gaps at map boundaries',()=>{
 assert.ok(surfaceNear({},3,()=>false).every(v=>v===0));
 assert.ok(surfaceNear({},3,()=>true).every(v=>v===1));
});
test('diagonal-only islands remain separate without repeated diagonal classification',()=>{
 let calls=0;
 const regions=labelRegions(k=>{calls++;return(k%NX+Math.floor(k/NX))%2===0;});
 assert.equal(regions.size.length,NX*NZ/2);assert.ok(regions.size.every(size=>size===1));
 assert.ok(calls<=3*NX*NZ,'component classification must not recheck redundant diagonal links');
});
test('a valid diagonal with both side tiles open belongs to the same cardinal component',()=>{
 const cells=new Set([10*NX+10,10*NX+11,11*NX+10,11*NX+11,20*NX+20]);
 const regions=labelRegions(k=>cells.has(k));
 assert.deepEqual(regions.size,[4,1]);
 for(const k of cells)assert.equal(regions.label[k],k===20*NX+20?1:0);
});
test('row flood fill preserves the original corner-safe component labels and sizes on irregular masks',()=>{
 const mask=new Uint8Array(NX*NZ);let random=2026;
 for(let z=0;z<24;z++)for(let x=0;x<32;x++){random=(Math.imul(random,1664525)+1013904223)>>>0;mask[z*NX+x]=random%4!==0?1:0;}
 const expected=new Int32Array(NX*NZ).fill(-1),sizes=[];
 for(let s=0;s<mask.length;s++){
  if(!mask[s]||expected[s]>=0)continue;const id=sizes.length,queue=[s];expected[s]=id;
  for(let h=0;h<queue.length;h++){
   const k=queue[h],x=k%NX,z=Math.floor(k/NX);
   for(const[dx,dz]of DIRS){const xx=x+dx,zz=z+dz;if(xx<0||zz<0||xx>=NX||zz>=NZ)continue;const j=zz*NX+xx;
    if(expected[j]>=0||!mask[j]||dx&&dz&&(!mask[z*NX+xx]||!mask[zz*NX+x]))continue;expected[j]=id;queue.push(j);
   }
  }
  sizes.push(queue.length);
 }
 const actual=labelRegions(k=>mask[k]);assert.deepEqual(actual.label,expected);assert.deepEqual(actual.size,sizes);
});
test('byte-mask hash optimization preserves all four FNV bytes and supports non-byte callers',()=>{
 const reference=plan=>{let h=0x811c9dc5;const eat=v=>{for(let shift=0;shift<32;shift+=8)h=Math.imul(h^((v>>>shift)&255),0x01000193);};
  for(const values of [plan.railTiles,plan.railReserve,plan.roadClass])for(const v of values)eat(v);
  for(const c of plan.railCrossings){eat(c.tile);eat(c.railSample);}for(const s of plan.railSamples)eat(Math.round(s.h*1000));return(h>>>0).toString(16).padStart(8,'0');};
 for(const masks of [Uint8Array.from([0,1,2,127,255]),Int32Array.from([-1,256,65535,0x7fffffff])]){
  const plan={railTiles:Int32Array.from([-1,0,123456]),railReserve:masks,roadClass:masks,railCrossings:[{tile:178415,railSample:5000}],railSamples:[{h:1.4},{h:-.006}]};
  assert.equal(planHash(plan),reference(plan));
 }
});
