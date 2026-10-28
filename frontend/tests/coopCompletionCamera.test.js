import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { completionCamera } from '../src/game/coopCompletionCamera.js';

test('완공 감상은 6초 안에 한 바퀴 돌고 마지막 정면을 유지한다',()=>{
  const first=completionCamera(.55,1.77,.3),half=completionCamera(3.1,1.77,.3),last=completionCamera(5.65,1.77,.3);
  assert.equal(first.phase,0);assert.ok(Math.abs(half.phase-.5)<1e-6);assert.equal(last.phase,1);
  assert.ok(Math.abs(first.x+half.x)<1e-6);assert.ok(Math.abs(first.x-last.x)<1e-6);
  assert.deepEqual(completionCamera(20,1.77,.3),last);
  assert.deepEqual(completionCamera(-1,1.77,.3),first);
});

test('가로·세로 화면 모두 회전 중 건물 전체를 화면 안에 담는다',()=>{
  for(const aspect of [.5,1,16/9])for(let time=.55;time<=5.65;time+=.3){
    const pose=completionCamera(time,aspect),camera=new THREE.PerspectiveCamera(47,aspect,.1,160);
    camera.position.set(pose.x,pose.y,pose.z);camera.lookAt(pose.target.x,pose.target.y,pose.target.z);camera.updateMatrixWorld(true);
    for(const x of [-12.6,12.6])for(const z of [-10.6,6.2])for(const y of [0,10.8]){
      const ndc=new THREE.Vector3(x,y,z).project(camera);
      assert.ok(Math.abs(ndc.x)<1&&Math.abs(ndc.y)<1&&ndc.z<1,`화면 ${aspect}, 시각 ${time}: ${ndc.toArray()}`);
    }
  }
});
