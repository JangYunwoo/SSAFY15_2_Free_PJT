import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Merger } from '../src/game/city.js';
import { b63Building, mokdongApts } from '../src/game/landmarkDetails.js';
import { WORLD_CURVE } from '../src/game/toon.js';

function build(builder,indexed){
  const M=new Merger({indexed}),labels=[];
  const oldDocument=globalThis.document;
  const ctx=new Proxy({measureText:t=>({width:String(t).length*24})},{get:(o,k)=>o[k]??(()=>{})});
  globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>ctx})};
  try { builder({M,add:m=>labels.push(m)});return {geometry:M.geometry(),labels}; }
  finally {if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;}
}
function validate(g,budget){
  const p=g.attributes.position,n=g.attributes.normal,c=g.attributes.color,l=g.attributes.lit;
  assert((g.index?.count??p.count)/3<=budget,'approved triangle budget');
  assert(l&&Array.from(l.array).some(x=>x>0),'night windows survive merge');
  assert(new Set(Array.from(c.array)).size>8,'facade colors survive merge');
  for(let i=0;i<p.count;i++){
    assert(Number.isFinite(p.getX(i)+p.getY(i)+p.getZ(i)));
    assert(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<1e-4,'unit normals');
  }
  g.computeBoundingBox();assert(g.boundingBox.min.y>=-.01,'no submerged facade');
}
for(const indexed of [false,true]){
  test(`63 Building wall never hides its windows under world curvature, indexed=${indexed}`,()=>{
    const {geometry:source}=build(b63Building,indexed);
    for(const [x,z] of [[0,25],[25,0]]){
      const camera=new THREE.PerspectiveCamera(45,1,.1,200);
      camera.position.set(x,22,z);camera.lookAt(0,0,0);camera.updateMatrixWorld();
      const g=source.index?source.toNonIndexed():source.clone(),p=g.attributes.position,lit=g.attributes.lit;
      const v=new THREE.Vector3();
      for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).applyMatrix4(camera.matrixWorldInverse);v.y-=v.z*v.z*WORLD_CURVE;p.setXYZ(i,v.x,v.y,v.z);}
      g.computeBoundingSphere();const mesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial());mesh.updateMatrixWorld();
      const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),normal=new THREE.Vector3(),center=new THREE.Vector3(),ray=new THREE.Raycaster();
      let windows=0;
      for(let i=0;i<p.count;i+=3){
        if(!lit.getX(i))continue;
        a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);center.copy(a).add(b).add(c).divideScalar(3);
        normal.crossVectors(b.clone().sub(a),c.clone().sub(a));if(normal.dot(center)>=0)continue;
        ray.set(new THREE.Vector3(),center.clone().normalize());const hit=ray.intersectObject(mesh)[0];
        assert(hit&&lit.getX(hit.face.a)>0,`window at ${x},${z} must not be hidden by the wall`);windows++;
      }
      assert(windows>300);g.dispose();mesh.material.dispose();
    }
    source.dispose();
  });
  test(`63 Building narrows upward with intact night windows, indexed=${indexed}`,()=>{
    const {geometry:g,labels}=build(b63Building,indexed);validate(g,4500);assert.equal(labels.length,0);
    const p=g.attributes.position;
    const width=(lo,hi)=>{let max=0;for(let i=0;i<p.count;i++)if(p.getY(i)>lo&&p.getY(i)<hi)max=Math.max(max,Math.abs(p.getX(i)));return max*2;};
    const lower=width(1,2),middle=width(7,8),upper=width(14,15);
    assert(lower>middle&&middle>upper);assert(upper/lower<.8);assert(g.boundingBox.max.y<16.5);
    assert.equal(Boolean(g.index),indexed);g.dispose();
  });
  test(`Mokdong keeps three readable number plates within geometry budget, indexed=${indexed}`,()=>{
    const {geometry:g,labels}=build(mokdongApts,indexed);validate(g,11400);assert.equal(labels.length,3);
    assert(g.boundingBox.min.x>=-3&&g.boundingBox.max.x<=3);
    assert(g.boundingBox.min.z>=-2&&g.boundingBox.max.z<=2);
    assert(g.boundingBox.max.y<7);
    for(const label of labels){assert.equal(label.material.map.image.width,512);assert.equal(label.material.map.image.height,288);label.geometry.dispose();label.material.map.dispose();label.material.dispose();}
    assert.equal(Boolean(g.index),indexed);g.dispose();
  });
}
test('tower appends without overwriting preceding scene geometry or its night state',()=>{
  const M=new Merger({indexed:true});M.glow(1,1,1,'#c49446',30,2,30);
  const count=M.n,prefix=M.P.slice(0,count*3),colors=M.C.slice(0,count*3),lit=M.L.slice(0,count);
  b63Building({M});assert.deepEqual(M.P.slice(0,count*3),prefix);assert.deepEqual(M.C.slice(0,count*3),colors);assert.deepEqual(M.L.slice(0,count),lit);
  const g=M.geometry();assert(Math.max(...g.index.array)<g.attributes.position.count);g.dispose();
});
