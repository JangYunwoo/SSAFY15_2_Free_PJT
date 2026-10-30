import {finishRoofAssembly} from './helpers/constructionRoof.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createCrane,CRANE_PIVOT} from '../src/game/constructionCrane.js';
import {labFacadeDeckInside} from '../src/game/constructionGlassSite.js';
import { createLab, labStage, labCapacity, labInteract, labDrop, labStep, labHook, labPad, labTarget, labWaypoint, labGroundHeight, labFoundationInside, labWorkProgress, LAB_STAGES, LAB_SUPPLIES } from '../src/game/constructionLabRules.js';

const finishDrop = s => { for (let i=0;i<16;i++) labStep(s,.05); };
function deliver(s) {
  while(s.stock<labStage(s).cost) {
    Object.assign(s.player,LAB_SUPPLIES.find(p=>p.kind===labStage(s).material));
    while(s.carry.length<labCapacity(s)) assert.equal(labInteract(s),true);
    Object.assign(s.player,labPad(s));assert.equal(labInteract(s),true);
  }
}
function aligned(s,dx=0) {const p=labTarget(s);s.crane??=createCrane(labPad(s));const x=p.x+dx-CRANE_PIVOT.x,z=p.z-CRANE_PIVOT.z;Object.assign(s.crane,{angle:Math.atan2(z,x),radius:Math.hypot(x,z),height:p.y+.5,turn:0,travel:0,hoist:0,swayX:0,swayZ:0,swayVX:0,swayVZ:0});}

test('채집은 거리·용량·종류를 확인하고 현재 공정의 자재만 납품한다',()=>{
  const s=createLab();assert.equal(labInteract(s),false);
  Object.assign(s.player,LAB_SUPPLIES[0]);assert.equal(labInteract(s),true);
  Object.assign(s.player,LAB_SUPPLIES[1]);assert.equal(labInteract(s),false);
  Object.assign(s.player,LAB_SUPPLIES[0]);assert.equal(labInteract(s),true);assert.equal(labInteract(s),false);
  Object.assign(s.player,labPad(s));assert.equal(labInteract(s),true);assert.equal(s.stock,2);
  s.stock=0;
  s.carry=['glass'];assert.equal(labInteract(s),false);assert.equal(s.stock,0);assert.deepEqual(s.carry,[]);
});
test('크레인은 탑승·재고를 확인하고 중복 설치와 미스 때 자재 손실을 막는다',()=>{
  const s=createLab();s.stage=1;assert.equal(labDrop(s),false);s.operating=true;assert.equal(labDrop(s),false);
  s.stock=2;assert.equal(labDrop(s),true);assert.equal(s.stock,0);assert.equal(labDrop(s),false);aligned(s,2);assert.equal(labDrop(s),true);
  finishDrop(s);assert.equal(s.stock,2);assert.equal(s.misses,1);assert.equal(s.total,0);
  assert.equal(labDrop(s),true);aligned(s);assert.equal(labDrop(s),true);finishDrop(s);assert.equal(s.total,1);assert.equal(s.perfect,1);assert.equal(s.score,50);
  s.stock=2;s.operating=true;labDrop(s);aligned(s,-.5);assert.equal(labDrop(s),true);finishDrop(s);assert.equal(s.good,1);assert.equal(s.combo,0);assert.equal(s.score,75);
});
test('설비 선택 없이 네 공정을 연속 완공하고 최종 상태를 유지한다',()=>{
  const s=createLab();
  for(let i=0;i<10;i++){
    deliver(s);if(!s.operating){Object.assign(s.player,labPad(s));assert.equal(labInteract(s),true);}
    finishRoofAssembly(s);
    if(labStage(s).method==='tamp')for(let t=0;t<30;t++)labStep(s,.05,{work:true});
    else if(labStage(s).method==='bolt'){
      let ticks=0;while(s.manual&&ticks++<1000){labStep(s,.05);if(s.manual&&labWorkProgress(s)>s.manual.zone.start+.005&&labWorkProgress(s)<s.manual.zone.end-.005)labDrop(s);}
      assert.ok(ticks<1000);
    }else{aligned(s);assert.equal(labDrop(s),true);finishDrop(s);}
  }
  assert.equal(s.done,true);assert.equal(s.stage,3);assert.equal(s.total,10);assert.equal(s.perfect,10);assert.equal(s.good,3);
  assert.equal(labDrop(s),false);assert.equal(labInteract(s),false);const end=structuredClone(s);labStep(s,100);assert.deepEqual(s,end);
});
test('운반 용량과 채집량은 공정 전환에도 일정하고 설비 상태가 생기지 않는다',()=>{
  const s=createLab();assert.equal(labCapacity(s),2);assert.equal('upgrades' in s,false);assert.equal('choosing' in s,false);
  Object.assign(s.player,LAB_SUPPLIES[0]);labInteract(s);assert.equal(s.carry.length,1);
  labInteract(s);assert.equal(s.carry.length,2);assert.equal(labInteract(s),false);
  s.player={...labPad(s)};labInteract(s);labInteract(s);for(let i=0;i<30;i++)labStep(s,.05,{work:true});
  s.player={...labPad(s)};s.stock=2;labInteract(s);for(let i=0;i<30;i++)labStep(s,.05,{work:true});
  s.player={...labPad(s)};s.stock=2;labInteract(s);for(let i=0;i<30;i++)labStep(s,.05,{work:true});
  assert.equal(s.stage,1);assert.equal(labCapacity(s),2);assert.equal('choosing' in s,false);
  const elapsed=s.elapsed;labStep(s,.05);assert.ok(s.elapsed>elapsed);
});
test('2인 운반과 크레인은 동시에 조작할 수 있고 벽·대각선·정지 상태를 지킨다',()=>{
  const s=createLab(true);s.stage=1;s.operating=true;s.crane=createCrane(labPad(s));const x=s.player.x,h=s.crane.angle;
  labStep(s,.05,{walkX:1,hookX:-1});assert.ok(s.player.x>x);assert.ok(s.crane.angle<h);
  s.player={x:-5.01,z:0};labStep(s,.05,{walkX:1});assert.ok(s.player.x>-5.01);assert.equal(s.player.z,0);
  s.player={x:-4,z:-2.8125};labStep(s,.05,{walkX:1});assert.equal(s.player.x,-4);
  s.player={x:0,z:.79};labStep(s,.05,{walkZ:-1});assert.equal(s.player.z,.79);
  const a=createLab(),b=createLab();labStep(a,.05,{walkX:1});labStep(b,.05,{walkX:1,walkZ:1});
  assert.ok(Math.abs(Math.hypot(a.player.x,a.player.z-8)-Math.hypot(b.player.x,b.player.z-8))<1e-9);
  const saved=structuredClone(s);labStep(s,NaN);assert.deepEqual(s,saved);
});

test('작업 구역은 매 설치마다 이동하고 이전 위치에서는 납품이나 직접 작업을 할 수 없다',()=>{
  const s=createLab();const first=labPad(s);deliver(s);labInteract(s);for(let i=0;i<30;i++)labStep(s,.05,{work:true});
  assert.notDeepEqual(labPad(s),first);s.player={...first};s.carry=['concrete'];assert.equal(labInteract(s),false);assert.equal(s.stock,0);
  for(let i=0;i<LAB_STAGES.length;i++)for(const [x,z]of LAB_STAGES[i].points)assert.ok((i===0?labFoundationInside({x,z}):i===2?labFacadeDeckInside({x,z}):Math.abs(x)>=5||z>=3)&&x>=-9&&x<=9&&z>=-6&&z<=9);
});
test('기초는 경사로로 올라 기초판에서 작업하며 완료 후에도 밖으로 내려올 수 있다',()=>{
  const s=createLab();s.player={x:0,z:3.1};
  for(let i=0;i<26;i++)labStep(s,.05,{walkZ:-1});assert.equal(labGroundHeight(s),.35);assert.equal(s.onFoundation,true);
  for(let i=0;i<8;i++)labStep(s,.05,{walkX:-1});s.stock=2;assert.equal(labInteract(s),true);
  for(let i=0;i<30;i++)labStep(s,.05,{work:true});assert.equal(s.built,1);
  for(let i=0;i<16;i++)labStep(s,.05,{walkX:1});s.stock=2;assert.equal(labInteract(s),true);
  for(let i=0;i<30;i++)labStep(s,.05,{work:true});
  s.player={...labPad(s)};s.stock=2;labInteract(s);for(let i=0;i<30;i++)labStep(s,.05,{work:true});assert.equal(s.stage,1);assert.equal(s.onFoundation,true);
  s.player={x:0,z:-2};
  for(let i=0;i<6;i++)labStep(s,.05,{walkX:-1});
  for(let i=0;i<26;i++)labStep(s,.05,{walkZ:1});assert.ok(s.player.z>=3);assert.equal(s.onFoundation,false);assert.equal(labGroundHeight(s),0);
  s.player={x:0,z:3.01};labStep(s,.05,{walkZ:-1});assert.ok(s.player.z<3.01);
  s.player={x:0,z:.79};labStep(s,.05,{walkZ:-1});assert.equal(s.player.z,.79);
});
test('기초판 진입과 이탈 화살표는 실제로 통과할 수 있는 경사로를 안내한다',()=>{
  const s=createLab();s.player={x:-7,z:4};const goal=labPad(s);
  for(let i=0;i<600&&Math.hypot(s.player.x-goal.x,s.player.z-goal.z)>.2;i++){
    const p=labWaypoint(s.player,goal,true),dx=p.x-s.player.x,dz=p.z-s.player.z;
    const k=Math.max(.01,Math.hypot(dx,dz));labStep(s,.025,{walkX:dx/k,walkZ:dz/k});
  }
  assert.ok(Math.hypot(s.player.x-goal.x,s.player.z-goal.z)<.2);assert.equal(labGroundHeight(s),.35);
  const ramp={...createLab(),player:{x:0,z:1.5}};assert.ok(labGroundHeight(ramp)>0&&labGroundHeight(ramp)<.35);
});
test('직접 작업은 유지 입력이 필요하고 구역을 벗어나면 자재를 한 번만 반환한다',()=>{
  const s=createLab();deliver(s);labInteract(s);assert.equal(labDrop(s),false);
  labStep(s,.05);assert.equal(s.manual.progress,0);labStep(s,.05,{work:true});assert.ok(s.manual.progress>0);
  s.player={x:0,z:8};labStep(s,.05);assert.equal(s.manual,null);assert.equal(s.stock,2);labStep(s,.05);assert.equal(s.stock,2);
});
test('유리 볼트의 중복 입력은 추가 판정이나 파손 없이 거절한다',()=>{
  const s=createLab();s.stage=2;deliver(s);labInteract(s,()=>.5);
  assert.equal(labDrop(s,()=>.5),true);assert.equal(labDrop(s),false);assert.equal(s.manual.bolts,1);assert.equal(s.brokenGlass,0);
});
test('빈 공간은 곧바로 안내하고 건물을 가로지르는 목표만 우회한다',()=>{
  assert.notDeepEqual(labWaypoint({x:-7,z:-4},{x:5.7,z:-2.5}),{x:5.7,z:-2.5});
  assert.deepEqual(labWaypoint({x:5.6,z:3.4},{x:5.7,z:-2.5}),{x:5.7,z:-2.5});
  assert.deepEqual(labWaypoint({x:-7,z:-4},{x:-3,z:4.3}),{x:-3,z:4.3});
});
