import test from 'node:test';
import assert from 'node:assert/strict';
import {roofCraneContact} from '../src/game/constructionCraneCollision.js';
import {constrainCraneCargo} from '../src/game/constructionCargoCollision.js';
import {CRANE_PIVOT,createCrane,cranePose} from '../src/game/constructionCrane.js';
import {createLab,labStep,labTarget,labDrop,labTotalJobs} from '../src/game/constructionLabRules.js';
import {finishRoofAssembly} from './helpers/constructionRoof.js';

const pose=(x,z,height)=>({...createCrane({x,z}),angle:Math.atan2(z-CRANE_PIVOT.z,x-CRANE_PIVOT.x),radius:Math.hypot(x-CRANE_PIVOT.x,z-CRANE_PIVOT.z),height,loaded:true});
const site={stage:3,built:0,jobs:1,target:labTarget({stage:3,built:0})};

test('지붕 중앙이 멀어도 가장자리가 크레인 기둥·운전실과 닿으면 감지한다',()=>{
  assert.equal(roofCraneContact({x:4.3,z:4.3,height:1.1}),null);
  assert.equal(roofCraneContact({x:4.3,z:3.2,height:2}),'mast');
  assert.equal(roofCraneContact({x:4.3,z:4.3,height:5.7}),'cabin');
  assert.equal(roofCraneContact({x:0,z:-2.8125,height:3.2}),null);
  // 사각형 충돌이라면 막히는 지붕의 둥근 바깥 모서리는 통과한다.
  assert.equal(roofCraneContact({x:7.5,z:3.5,height:2}),null);
});

test('큰 이동과 관성 흔들림도 기둥을 건너뛰지 않고 첫 접촉에서 멈추며 후퇴는 가능하다',()=>{
  const previous=pose(4.3,4.3,3.5),next=pose(4.3,-1,3.5);
  Object.assign(next,{turn:1,travel:1,swayVX:1});
  const contact=constrainCraneCargo(next,previous,site);
  assert.equal(contact.horizontal,true);assert.equal(contact.kind,'crane');assert.equal(roofCraneContact(cranePose(next)),null);
  assert.equal(next.turn,0);assert.equal(next.travel,0);assert.equal(next.swayVX,0);assert.equal(next.height,3.5);
  const escaped={...next,radius:next.radius+1};
  assert.equal(constrainCraneCargo(escaped,next,site).horizontal,false);assert.equal(roofCraneContact(cranePose(escaped)),null);
  const swaying={...previous,swayZ:-1.2,swayVZ:-2};
  assert.equal(constrainCraneCargo(swaying,previous,site).kind,'crane');assert.equal(roofCraneContact(cranePose(swaying)),null);
});

test('운전실 아래에서 지붕을 올리면 천장에 닿기 전에 멈추고 아래로 내릴 수 있다',()=>{
  const previous=pose(4.3,4.3,1.1),next={...previous,height:6.1,hoist:1};
  const contact=constrainCraneCargo(next,previous,site);
  assert.equal(contact.vertical,true);assert.equal(contact.kind,'crane');assert.equal(next.hoist,0);
  assert.ok(next.height>5.19&&next.height<=5.200001);assert.equal(roofCraneContact(cranePose(next)),null);
  const down={...next,height:4};assert.equal(constrainCraneCargo(down,next,site).vertical,false);assert.equal(down.height,4);
});

test('트롤리를 밖으로 빼면 기둥을 우회하여 지붕을 정상적으로 한 번 설치할 수 있다',()=>{
  const s=createLab();s.stage=3;s.stock=3;s.total=labTotalJobs(s)-1;finishRoofAssembly(s);
  const step=input=>{labStep(s,.05,input);assert.equal(roofCraneContact(cranePose(s.crane)),null);};
  for(let n=0;s.crane.height<4.2&&n<160;n++)step({hoist:1});
  assert.ok(s.crane.height>=4.2);
  for(let n=0;s.crane.radius<6.2&&n<160;n++)step({hookZ:-1});
  for(let n=0;n<50;n++)step({});
  for(let n=0;s.crane.angle<3.9&&n<300;n++)step({hookX:1});
  assert.ok(s.crane.angle>=3.9);
  for(let n=0;n<50;n++)step({});
  const target=labTarget(s),x=target.x-CRANE_PIVOT.x,z=target.z-CRANE_PIVOT.z,previous={...s.crane};
  Object.assign(s.crane,{angle:Math.atan2(z,x)+Math.PI*2,radius:Math.hypot(x,z),swayX:0,swayZ:0,turn:0,travel:0,hoist:0,swayVX:0,swayVZ:0});
  assert.equal(constrainCraneCargo(s.crane,previous,site).horizontal,false);
  for(let n=0;n<130;n++)step({hoist:-1});
  assert.equal(labDrop(s),true);for(let n=0;n<16;n++)labStep(s,.05);
  assert.equal(s.done,true);assert.equal(s.built,1);
});

test('운전실 접촉은 실제 승강 입력에도 차단되고 사용자에게 우회 방법을 안내한다',()=>{
  const s=createLab();s.stage=3;s.stock=3;finishRoofAssembly(s);
  for(let i=0;i<180;i++)labStep(s,.05,{hoist:1});
  assert.equal(roofCraneContact(cranePose(s.crane)),null);assert.ok(s.crane.height<5.21);assert.match(s.message,/운전실/);
});
