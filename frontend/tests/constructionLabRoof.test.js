import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildLabRoof,LAB_ROOF} from '../src/game/constructionLabRoof.js';
import {buildLabArena} from '../src/game/constructionLabArena.js';
import {labCargoSize} from '../src/game/constructionCargoCollision.js';
import {labTarget,createLab} from '../src/game/constructionLabRules.js';
import {cranePose} from '../src/game/constructionCrane.js';
import {finishRoofAssembly} from './helpers/constructionRoof.js';
import {craneCameraPose} from '../src/game/constructionCraneCamera.js';

const dispose=root=>root.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
test('조립·인양 지붕의 부품·색·크기와 착지 위치가 완공 건물 지붕과 일치한다',()=>{
  const arena=buildLabArena(),roof=buildLabRoof();
  try{
    arena.update(1,[],10,true);arena.root.updateMatrixWorld(true);
    const target=labTarget({stage:3,built:0});assert.equal(target.y,LAB_ROOF.base);
    roof.position.set(target.x,target.y+LAB_ROOF.halfHeight,target.z);roof.updateMatrixWorld(true);
    const final=new THREE.Box3(),colors=new Set();let vertices=0;
    for(const p of arena.pieces.filter(p=>p.roof)){
      final.union(new THREE.Box3().setFromObject(p.object));colors.add(p.object.material.color.getHex());
      vertices+=p.object.geometry.index?.count??p.object.geometry.attributes.position.count;
    }
    const bounds=new THREE.Box3().setFromObject(roof);
    assert.ok(bounds.min.distanceTo(final.min)<1e-5);assert.ok(bounds.max.distanceTo(final.max)<1e-5);
    assert.equal(roof.children.length,6);assert.equal(roof.children.reduce((sum,m)=>sum+m.geometry.attributes.position.count,0),vertices);
    assert.deepEqual(new Set(roof.children.map(m=>m.material.color.getHex())),colors);
    assert.ok(bounds.max.x-bounds.min.x>7);assert.ok(bounds.max.z-bounds.min.z>4.7);
    assert.ok(Math.abs(bounds.min.y-target.y)<1e-5);
  }finally{arena.dispose();dispose(roof);}
});

test('전체 지붕의 테두리·설비는 인양 충돌 범위를 넘지 않는다',()=>{
  const roof=buildLabRoof(),s=labCargoSize(3),b=new THREE.Box3().setFromObject(roof);
  try{for(const axis of ['x','y','z'])assert.ok(Math.max(Math.abs(b.min[axis]),Math.abs(b.max[axis]))<=s[axis]+1e-6);}
  finally{dispose(roof);}
  const state=createLab();state.stage=3;state.stock=3;finishRoofAssembly(state);
  const pose=cranePose(state.crane);assert.ok(Math.abs(pose.x-LAB_ROOF.stagingX)<1e-7);assert.ok(Math.abs(pose.z-4.3)<1e-7);
  assert.ok(pose.x-state.player.x>LAB_ROOF.halfX);assert.equal(state.stock,0);
});

test('커진 지붕 전체가 좁은 화면에서도 크레인 시야 안에 들어온다',()=>{
  const s=labCargoSize(3),target=labTarget({stage:3,built:0});
  for(const aspect of [.45,1,2])for(const p of [{x:1.6,z:4.3,height:1.1},{x:target.x,z:target.z,height:target.y+.5}]){
    const pose=craneCameraPose({...p,radius:Math.hypot(s.x,s.z)},target,1,aspect);
    const camera=new THREE.PerspectiveCamera(pose.fov,aspect,.1,100);camera.position.copy(pose.position);camera.lookAt(pose.focus);camera.updateMatrixWorld();
    for(const x of [-s.x,s.x])for(const z of [-s.z,s.z]){
      const v=new THREE.Vector3(p.x+x,p.height,p.z+z).project(camera);assert.ok(Math.abs(v.x)<1&&Math.abs(v.y)<1);
    }
  }
});
