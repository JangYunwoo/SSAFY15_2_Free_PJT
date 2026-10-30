import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildLabScenery,buildLabCrane,buildLabWorker,buildLabSupply,buildLabLoad} from '../src/game/constructionLabVisuals.js';

function check(root,budget){let meshes=0;root.updateMatrixWorld(true);root.traverse(o=>{if(!o.isMesh)return;meshes++;assert.ok(o.geometry);for(const n of o.geometry.attributes.position.array)assert.ok(Number.isFinite(n));});assert.ok(meshes>0&&meshes<=budget);}
test('공사장 장식과 격자 크레인은 색별로 병합해 모델별 그리기 횟수를 제한한다',()=>{
  check(buildLabScenery(),20);const c=buildLabCrane();check(c.root,18);
  c.boom.position.set(6,7,0);c.boom.scale.x=12;c.root.updateMatrixWorld(true);const bounds=new THREE.Box3().setFromObject(c.boom);
  assert.ok(bounds.min.x>=-.1&&bounds.max.x<=12.1);assert.ok(bounds.max.x-bounds.min.x>11.9);
});
test('자재 적재대와 실제 인양 부품은 유효한 다른 입체 모델을 사용한다',()=>{
  for(const kind of ['concrete','steel','glass'])check(buildLabSupply(kind),8);
  const steel=buildLabLoad(),roof=buildLabLoad(true);check(steel,6);check(roof,6);
  assert.notEqual(steel.children[0].geometry.attributes.position.count,roof.children[0].geometry.attributes.position.count);
});
test('작업자 걷기·작업 애니메이션은 정지 상태로 돌아가며 유효한 관절 각도를 유지한다',()=>{
  const worker=buildLabWorker('#ce8957');check(worker,20);worker.userData.animate(.1,true,false);
  assert.ok(worker.children.some(o=>Math.abs(o.rotation.x)>0));worker.userData.animate(.2,false,true);
  worker.traverse(o=>assert.ok(Number.isFinite(o.rotation.x)));worker.userData.animate(.3,false,false);
  for(const child of worker.children)assert.equal(child.rotation.x,0);
});
