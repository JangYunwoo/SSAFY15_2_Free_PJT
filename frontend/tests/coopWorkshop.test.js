import test from 'node:test';
import assert from 'node:assert/strict';
import {roomPoint,serverPoint,workshopActions,workshopTarget,workshopWaypoint,workshopStep} from '../src/game/coopWorkshopRules.js';
import { holdMoved, acceptSession } from '../src/game/coopRules.js';
import { panelView } from '../src/game/coopRules.js';
import { buildWorkshopScenery } from '../src/game/coopWorkshopScenery.js';

const session=()=>({status:'PLAYING',siteX:76,siteZ:94,workshopScale:4,carryMax:3,costPerAssembly:2,
  players:[{playerId:'a',left:'NONE',online:true,carry:2}],
  slots:[{slot:0,task:3,x:74,z:96.25,stock:0,required:2,by:null},{slot:1,task:0,x:79.6,z:91.7,stock:2,required:2,by:'b'}],
  materials:[{id:1,x:72.4,z:96.4}]});

test('다음 목표는 조립 가능한 곳, 운반할 곳, 자재 순서로 정하고 종료하면 숨긴다',()=>{
  const s=session();assert.equal(workshopTarget(s,'a',{x:0,z:11}).kind,'coopDeliver');
  s.players[0].carry=0;assert.equal(workshopTarget(s,'a',{x:0,z:11}).kind,'coopPick');
  s.slots[0].stock=2;assert.equal(workshopTarget(s,'a',{x:0,z:11}).kind,'coopAssemble');
  s.slots[0].by='a';assert.equal(workshopTarget(s,'a',{x:0,z:11}),null);
  s.status='FINISHED';assert.equal(workshopTarget(s,'a',{x:0,z:11}),null);
});

test('화살표는 건물 반대편 목표로 갈 때 모서리를 돌아 안내한다',()=>{
  const start={x:0,z:12},target={x:0,z:-13};
  const next=workshopWaypoint(start,target);
  assert.ok(Math.abs(next.x)>12.6);assert.ok(next.z>6.2);
  assert.deepEqual(workshopWaypoint({x:-17,z:12},{x:-17,z:-12}),{x:-17,z:-12});
});

test('콤보 표시는 서버 시각을 보정하고 만료되거나 게임이 끝나면 숨긴다',()=>{
  const s={...session(),combo:3,comboExpiresAt:30000};
  assert.equal(panelView(s,'a',1000,28000).combo,3);
  assert.equal(panelView(s,'a',1000,29000).combo,0);
  s.status='FINISHED';assert.equal(panelView(s,'a',0,20000).combo,0);
});

test('작업장 배경은 병합한 고정 메시로 그린다',()=>{
  const root=buildWorkshopScenery();let meshes=0;root.traverse(o=>{if(o.isMesh)meshes++;});
  assert.ok(meshes<25,`배경 그리기 ${meshes}회`);
  root.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
});
test('작업장 왕복 좌표 변환은 섬의 입구 좌표를 바꾸지 않는다',()=>{
  const s=session(),point={x:72.4,z:96.4},local=roomPoint(s,point);
  assert.deepEqual(serverPoint(s,local),point);assert.ok(Math.abs(local.x+14.4)<1e-6);
  assert.equal(s.siteX,76);assert.equal(s.siteZ,94);
});
test('자재는 필요한 작업 지점으로 직접 운반하고 준비된 지점에서만 조립한다',()=>{
  const s=session();let a=workshopActions(s,'a');
  assert.equal(a.find(p=>p.slot===0).kind,'coopDeliver');assert.equal(a.find(p=>p.slot===0).task,3);
  assert.ok(!a.some(p=>p.slot===1),'다른 사람이 조립 중인 곳은 선택하지 않는다');
  s.slots[0].stock=2;s.players[0].carry=0;
  a=workshopActions(s,'a');assert.equal(a.find(p=>p.slot===0).kind,'coopAssemble');
  s.players[0].online=false;assert.deepEqual(workshopActions(s,'a'),[]);
  s.players[0].online=true;s.status='FINISHED';assert.deepEqual(workshopActions(s,'a'),[]);
});
test('건물 안으로 이동할 수 없고 측면 통로와 외곽 이동은 가능하다',()=>{
  assert.deepEqual(workshopStep({x:0,z:7},0,-.5),{x:0,z:7});
  const side=workshopStep({x:-14.4,z:7},0,-.5);assert.equal(side.z,6.5);
  assert.equal(workshopStep({x:19,z:17},1,1).x,19);
  assert.equal(workshopStep({x:19,z:17},1,1).z,17);
});
test('모든 작업 위치와 자재 위치까지 건물 바깥 통로로 걸어갈 수 있다',()=>{
  const targets=[[-8,9],[-14.4,4.8],[-14.4,-2.4],[-14.4,-9.2],[8,9],[14.4,4.8],[14.4,-2.4],[14.4,-9.2],[-14.4,-9.6],[14.4,9.6]];
  const queue=[[0,12]],seen=new Set(['0,12']);
  for(let i=0;i<queue.length;i++)for(const [dx,dz]of[[.5,0],[-.5,0],[0,.5],[0,-.5]]){
    const [x,z]=queue[i],p=workshopStep({x,z},dx,dz),key=`${p.x},${p.z}`;
    if(!seen.has(key)){seen.add(key);queue.push([p.x,p.z]);}
  }
  for(const [tx,tz]of targets)assert.ok(queue.some(([x,z])=>Math.hypot(x-tx,z-tz)<.6),`작업 위치 ${tx},${tz}에 도달`);
});
test('작업장 홀드를 섬 입구 좌표와 비교해 취소하지 않고 닫은 결과 창을 다시 열지 않는다',()=>{
  assert.equal(holdMoved({x:-8,z:9},{x:76,z:97},true),false);
  assert.equal(holdMoved({x:-8,z:9},{x:-8,z:10}),true);
  assert.equal(acceptSession({sessionId:'closed',serverNow:100},null,'closed'),false);
  assert.equal(acceptSession({sessionId:'new',serverNow:100},null,'closed'),true);
  assert.equal(acceptSession({sessionId:'new',serverNow:90},{sessionId:'new',serverNow:100},'closed'),false);
});
