import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildLabHeldMaterial,buildLabSupply,buildLabWorker} from '../src/game/constructionLabVisuals.js';
import {labBuildingBlocked,labBuildingWaypoint} from '../src/game/constructionLabWalk.js';
import {createLab,labStep} from '../src/game/constructionLabRules.js';

test('손에 든 자재는 적재대보다 작은 단품이며 팔레트나 유리 거치대를 포함하지 않는다',()=>{
  for(const kind of ['concrete','steel','glass']){
    const held=buildLabHeldMaterial(kind),supply=buildLabSupply(kind),bounds=new THREE.Box3().setFromObject(held),rack=new THREE.Box3().setFromObject(supply);
    const size=bounds.getSize(new THREE.Vector3());assert.ok(size.x<1&&size.y<.6&&size.z<.5);
    assert.ok(size.x<rack.max.x-rack.min.x);assert.ok(size.y<rack.max.y-rack.min.y);
    assert.ok(bounds.min.y>-.3&&bounds.max.y<.3);
  }
  assert.throws(()=>buildLabHeldMaterial('unknown'));
});

test('운반 중에는 팔을 앞으로 들고 내려놓으면 원래 자세로 돌아온다',()=>{
  const worker=buildLabWorker('#ce8957');worker.userData.animate(.2,false,false,true);
  assert.ok(worker.children.filter(o=>o.rotation.x<-.8).length>=2);
  worker.userData.animate(.2,false,false,false);for(const child of worker.children)assert.equal(child.rotation.x,0);
});

test('옛 사각형 안의 빈 앞마당·옆면·모서리는 통과하고 실제 외벽과 입구만 막는다',()=>{
  for(const [x,z] of [[0,2],[4.4,-2.8],[-4.4,-2.8],[3.5,0],[-3.5,0],[3,-5]])assert.equal(labBuildingBlocked(x,z),false,`${x},${z}`);
  for(const [x,z] of [[0,-2.8],[3.6,-2.8],[-3.6,-2.8],[0,0]])assert.equal(labBuildingBlocked(x,z),true,`${x},${z}`);
  const s=createLab();s.stage=1;s.player={x:0,z:2};labStep(s,.05,{walkZ:-1});assert.ok(s.player.z<2);
});

test('곡선 외벽을 따라 양쪽 적치장과 작업 구역 사이를 실제로 걸어서 우회한다',()=>{
  for(const [start,goal] of [[{x:-7,z:-4},{x:5.7,z:-2.5}],[{x:-7,z:0},{x:5.7,z:1.8}],[{x:4.4,z:-4},{x:-4.4,z:-4}],[{x:0,z:2},{x:0,z:-6}]]){
    const s=createLab();s.stage=1;s.player={...start};let ticks=0;
    while(Math.hypot(s.player.x-goal.x,s.player.z-goal.z)>.14&&ticks++<1500){const next=labBuildingWaypoint(s.player,goal),dx=next.x-s.player.x,dz=next.z-s.player.z,len=Math.hypot(dx,dz);labStep(s,.05,{walkX:dx/Math.max(1,len),walkZ:dz/Math.max(1,len)});assert.equal(labBuildingBlocked(s.player.x,s.player.z),false);}
    assert.ok(ticks<1500,JSON.stringify({start,goal,position:s.player}));
  }
});
