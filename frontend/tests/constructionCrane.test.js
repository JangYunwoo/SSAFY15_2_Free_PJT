import {finishRoofAssembly} from './helpers/constructionRoof.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createCrane,stepCrane,cranePose} from '../src/game/constructionCrane.js';
import {createLab,labPad,labTarget,labDrop,labStep,labInteract,LAB_STAGES} from '../src/game/constructionLabRules.js';
const run=(c,seconds,input={},stable=false,h=1/60)=>{for(let i=0;i<Math.round(seconds/h);i++)stepCrane(c,h,input,stable);};

test('붐·트롤리·와이어를 따로 조작하며 놓은 직후 관성이 남고 정지한다',()=>{
  const c=createCrane({x:-5.7,z:1.8}),before={...c};run(c,1,{turn:1});assert.ok(c.angle>before.angle);assert.equal(c.radius,before.radius);
  const d=createCrane({x:0,z:4});run(d,1,{travel:1,hoist:1});assert.ok(d.radius>createCrane({x:0,z:4}).radius);assert.ok(d.height>1.1);
  const angle=c.angle;run(c,.1);assert.ok(c.angle>angle);assert.ok(c.turn>0);run(c,5);assert.ok(Math.abs(c.turn)<.001);
});
test('하중은 가속 시 흔들리고 안정 장치는 흔들림을 줄인다',()=>{
  const a=createCrane({x:-5.7,z:1.8}),b=structuredClone(a);run(a,1,{turn:1});run(b,1,{turn:1},true);
  assert.ok(cranePose(a).sway>.05);assert.ok(cranePose(b).sway<cranePose(a).sway);run(a,10);assert.ok(cranePose(a).sway<.02);
});
test('작동 한계와 프레임 변화에도 위치·높이가 유효하다',()=>{
  const a=createCrane({x:0,z:4}),b=structuredClone(a);run(a,2,{turn:1,travel:1,hoist:1},false,1/30);run(b,2,{turn:1,travel:1,hoist:1},false,1/120);
  assert.ok(Math.abs(cranePose(a).x-cranePose(b).x)<.02);run(a,30,{travel:1,hoist:1});assert.equal(a.radius,12);assert.equal(a.height,6.1);
  run(a,30,{travel:-1,hoist:-1});assert.equal(a.radius,1.2);assert.equal(a.height,.4);
  const before=structuredClone(a);stepCrane(a,NaN);assert.deepEqual(a,before);
});
test('높거나 움직이는 하중은 분리하지 못하고 연결 자재를 중복 차감하지 않는다',()=>{
  const s=createLab();s.stage=1;s.operating=true;s.stock=2;assert.equal(labDrop(s),true);assert.equal(s.stock,0);
  assert.equal(labDrop(s),false);assert.equal(s.stock,0);s.crane.height=labTarget(s).y+.5;s.crane.turn=1;assert.equal(labDrop(s),false);
  s.crane.turn=0;s.crane.swayVX=0;assert.equal(labDrop(s),true);assert.equal(labDrop(s),false);
  for(let i=0;i<16;i++)labStep(s,.05);assert.equal(s.misses,1);assert.equal(s.stock,2);assert.equal(s.total,0);
});
test('납품은 지상에서 하고 건물 위 높이에 맞춰야 철골·지붕을 설치할 수 있다',()=>{
  for(const stage of [1,3])for(let job=0;job<LAB_STAGES[stage].jobs;job++){
    const s=createLab();s.stage=stage;s.built=job;s.operating=true;s.stock=LAB_STAGES[stage].cost;finishRoofAssembly(s);if(stage!==3)labDrop(s);
    const goal=labTarget(s),pad=labPad(s);assert.notDeepEqual({x:goal.x,z:goal.z},pad);
    assert.ok((goal.x/3.75)**2+((goal.z+2.8)/2.3)**2<1);assert.ok(goal.y>1);
    const dx=goal.x-4,dz=goal.z-1;Object.assign(s.crane,{angle:Math.atan2(dz,dx),radius:Math.hypot(dx,dz),height:.5});
    assert.equal(labDrop(s),false);assert.equal(s.total,0);s.crane.height=goal.y+1;assert.equal(labDrop(s),false);
    s.crane.height=goal.y+.5;assert.equal(labDrop(s),true);assert.equal(s.drop.landingY,goal.y+.25);
    for(let i=0;i<16;i++)labStep(s,.05);assert.equal(s.total,1);
  }
});
test('연결한 부품은 하차·재탑승 뒤에도 유지되고 추가 납품으로 복제되지 않는다',()=>{
  const s=createLab();s.stage=1;s.stock=2;s.player={...labPad(s)};assert.equal(labInteract(s),true);assert.equal(s.crane.loaded,true);assert.equal(s.stock,0);
  assert.equal(labInteract(s),true);assert.equal(s.operating,false);s.carry=['steel','steel'];assert.equal(labInteract(s),true);
  assert.equal(s.operating,true);assert.equal(s.stock,0);assert.equal(s.carry.length,2);assert.equal(s.crane.loaded,true);
});
test('착지 지점에서 와이어를 내려도 부품은 건물 착지면을 뚫지 않는다',()=>{
  const s=createLab();s.stage=3;s.operating=true;s.stock=3;finishRoofAssembly(s);const target=labTarget(s),dx=target.x-4,dz=target.z-1;
  Object.assign(s.crane,{angle:Math.atan2(dz,dx),radius:Math.hypot(dx,dz),height:target.y+.3});
  for(let i=0;i<90;i++)labStep(s,.05,{hoist:-1});assert.equal(s.crane.height,target.y+.25);assert.equal(labDrop(s),true);
});
