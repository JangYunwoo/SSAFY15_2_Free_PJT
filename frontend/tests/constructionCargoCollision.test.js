import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {cargoSupport,constrainCraneCargo,labCargoSize,LAB_BUILDING_HULL as H} from '../src/game/constructionCargoCollision.js';
import {createCrane,cranePose,CRANE_PIVOT} from '../src/game/constructionCrane.js';
import {createLab,labTarget,labStep,labDrop,LAB_STAGES} from '../src/game/constructionLabRules.js';
import {buildLabLoad} from '../src/game/constructionLabVisuals.js';

function poseAt(x,z,height){const c=createCrane({x,z});c.angle=Math.atan2(z-CRANE_PIVOT.z,x-CRANE_PIVOT.x);c.radius=Math.hypot(x-CRANE_PIVOT.x,z-CRANE_PIVOT.z);c.height=height;c.loaded=true;return c;}
const site={stage:1,built:0,target:labTarget({stage:1,built:0})};
const wallSite={...site,stage:2};

test('자재 중심이 바깥이어도 모서리가 외벽에 닿으면 막고 외부 통로는 허용한다',()=>{
  assert.equal(cargoSupport({x:3.9,z:H.z},wallSite).kind,'wall');
  assert.equal(cargoSupport({x:5,z:H.z},wallSite).kind,'ground');
  assert.equal(cargoSupport({x:4.6,z:H.z},wallSite).kind,'ground');
  assert.equal(cargoSupport({x:4.6,z:H.z},{...wallSite,stage:3}).kind,'wall');
});

test('목표 밖의 외벽으로 낮은 자재가 진입하면 첫 접촉 위치에서 수평 이동을 멈춘다',()=>{
  const old=poseAt(4.8,H.z,1.6),c=poseAt(1.5,H.z,1.6);
  Object.assign(c,{turn:1,travel:1,swayVX:1,swayVZ:1});const contact=constrainCraneCargo(c,old,wallSite);
  assert.equal(contact.horizontal,true);assert.equal(contact.kind,'wall');assert.ok(cranePose(c).x>3);
  assert.ok(c.height+1e-6>=cargoSupport(cranePose(c),wallSite).height);
  assert.equal(c.turn,0);assert.equal(c.travel,0);assert.equal(c.swayVX,0);assert.equal(c.swayVZ,0);
});

test('외벽보다 높이 올리면 진입할 수 있고 내부에서 시공대까지 내려 정상 설치한다',()=>{
  const height=H.wallTop+.25+.1,old=poseAt(4.8,H.z,height),c=poseAt(site.target.x,site.target.z,height);
  assert.equal(constrainCraneCargo(c,old,site).horizontal,false);
  const s=createLab();s.stage=1;s.operating=true;s.crane=c;
  for(let i=0;i<120;i++)labStep(s,.05,{hoist:-1});
  assert.equal(s.crane.height,site.target.y+.25);assert.equal(labDrop(s),true);
  for(let i=0;i<16;i++)labStep(s,.05);assert.equal(s.total,1);
});

test('외벽 위에서 내려도 자재 바닥이 벽을 통과하지 않는다',()=>{
  const old=poseAt(3.5,H.z,4),c={...old,height:.5,hoist:-1};
  const result=constrainCraneCargo(c,old,wallSite);
  assert.equal(result.vertical,true);assert.equal(c.height,H.wallTop+.25);assert.equal(c.hoist,0);
});

test('관성에 따른 흔들림과 큰 이동 간격에도 외벽을 건너뛰지 않는다',()=>{
  const old=poseAt(4.8,H.z,1.6),c={...old,swayX:-1.2,swayVX:-2};
  assert.equal(constrainCraneCargo(c,old,wallSite).horizontal,true);
  assert.ok(c.height+1e-6>=cargoSupport(cranePose(c),wallSite).height);
  const far=poseAt(-5,H.z,1.6);assert.equal(constrainCraneCargo(far,old,wallSite).horizontal,true);
  assert.ok(cranePose(far).x>3);
});

test('모든 철골과 지붕 착지점은 자재 크기까지 고려해 설치 가능하고 벽 안에서 분리할 수 없다',()=>{
  for(const stage of [1,3])for(let built=0;built<LAB_STAGES[stage].jobs;built++){
    const target=labTarget({stage,built}),support=cargoSupport(target,{stage,built,target});
    assert.ok(support.height<=target.y+.25+1e-7,JSON.stringify({stage,built,support}));
  }
  const s=createLab();s.stage=1;s.built=1;s.operating=true;s.crane=poseAt(2.79*1.25,H.z,2.7);
  assert.equal(labDrop(s),false);assert.equal(s.drop,null);assert.equal(s.crane.loaded,true);
});

test('충돌 크기는 실제 표시되는 철골과 지붕의 전체 치수를 포함한다',()=>{
  for(const stage of [1,3]){
    const model=buildLabLoad(stage===3),size=labCargoSize(stage);model.scale.set(size.scaleX,1,size.scaleZ);
    const bounds=new THREE.Box3().setFromObject(model);
    assert.ok(Math.max(Math.abs(bounds.min.x),Math.abs(bounds.max.x))<=size.x+1e-7);
    assert.ok(Math.max(Math.abs(bounds.min.y),Math.abs(bounds.max.y))<=size.y+1e-7);
    assert.ok(Math.max(Math.abs(bounds.min.z),Math.abs(bounds.max.z))<=size.z+1e-7);
    model.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
  }
});
