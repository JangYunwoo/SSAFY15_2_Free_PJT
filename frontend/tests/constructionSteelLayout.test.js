import test from 'node:test';
import assert from 'node:assert/strict';
import {cargoSupport,constrainCraneCargo,labSteelObstacles,LAB_STEEL_TARGETS} from '../src/game/constructionCargoCollision.js';
import {createLab,labPad,labTarget,LAB_STAGES} from '../src/game/constructionLabRules.js';
import {createCrane,CRANE_PIVOT} from '../src/game/constructionCrane.js';
const pose=(x,z,height)=>({...createCrane({x,z}),angle:Math.atan2(z-CRANE_PIVOT.z,x-CRANE_PIVOT.x),radius:Math.hypot(x-CRANE_PIVOT.x,z-CRANE_PIVOT.z),height,loaded:true});

test('세 철골 납품 구역은 건물 정면의 같은 줄에 있고 착지면까지 수평 거리가 같다',()=>{
  const distances=[];
  for(let built=0;built<3;built++){const s={stage:1,built},pad=labPad(s),target=labTarget(s);assert.equal(pad.z,4.2);assert.equal(target.z,-2.3);assert.equal(pad.x,target.x);distances.push(Math.hypot(pad.x+1.6-target.x,pad.z-target.z));}
  assert.ok(distances.every(d=>Math.abs(d-distances[0])<1e-9));
});

test('완료 횟수가 늘어도 건물의 빈 내부 전체에 높아진 바닥 판정이 생기지 않는다',()=>{
  for(const built of [0,1,2]){
    const site={stage:1,built,target:labTarget({stage:1,built})},p={x:0,z:-3.7,height:.8};
    assert.equal(cargoSupport(p,site).height,.6);
    const previous=pose(0,-4.1,.8),next=pose(0,-3.7,.8);const contact=constrainCraneCargo(next,previous,site);
    assert.equal(contact.horizontal,false);assert.equal(contact.vertical,false);
  }
});

test('완료된 철골만 개별 충돌체가 되고 아직 세워지지 않은 외곽 기둥은 막지 않는다',()=>{
  assert.equal(labSteelObstacles(0).length,0);
  const empty={x:0,z:-4.94,height:1.6};
  assert.equal(cargoSupport(empty,{stage:1,built:1,target:labTarget({stage:1,built:1})}).kind,'floor');
  const [x,z,y]=LAB_STEEL_TARGETS[0];
  assert.equal(cargoSupport({x,z,height:y},{stage:1,built:1,target:labTarget({stage:1,built:1})}).kind,'steel');
  assert.ok(labSteelObstacles(2).length>labSteelObstacles(1).length);
});

test('보이는 철골의 아래에서 올릴 때 관통하거나 위로 순간 이동하지 않는다',()=>{
  const [x,z]=LAB_STEEL_TARGETS[0],old=pose(x+1.555,z,.9),next={...old,height:1.4,hoist:1};
  const contact=constrainCraneCargo(next,old,{stage:1,built:1,target:{x:7,z:6,y:2.2}});
  assert.equal(contact.vertical,true);assert.equal(contact.kind,'steel');assert.ok(next.height<1.1);assert.equal(next.hoist,0);
});
