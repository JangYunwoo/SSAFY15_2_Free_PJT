import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {craneCameraPose} from '../src/game/constructionCraneCamera.js';
import {createCrane,cranePose} from '../src/game/constructionCrane.js';
import {createLab,labTarget,labPad,LAB_STAGES} from '../src/game/constructionLabRules.js';

test('탑승 카메라는 붐 뒤에 끼지 않고 모든 공정의 하중·착지면을 화면 안에 담는다',()=>{
  for(const stage of [1,3])for(let built=0;built<LAB_STAGES[stage].jobs;built++)for(const aspect of [.45,1,2]){
    const s={...createLab(),stage,built},goal=labTarget(s),c=createCrane(labPad(s));
    for(const height of [1.1,6.1]){
      c.height=height;const p=cranePose(c),pose=craneCameraPose(p,goal,c.angle,aspect);
      assert.ok(pose.position.y>7.5);const camera=new THREE.PerspectiveCamera(pose.fov,aspect,.1,100);camera.position.copy(pose.position);camera.lookAt(pose.focus);camera.updateMatrixWorld();
      for(const point of [new THREE.Vector3(p.x,p.height,p.z),new THREE.Vector3(goal.x,goal.y,goal.z)]){
        const projected=point.project(camera);assert.ok(Math.abs(projected.x)<.95);assert.ok(Math.abs(projected.y)<.95);assert.ok(projected.z<1&&projected.z>-1);
      }
      const ray=new THREE.Ray(pose.position.clone(),pose.focus.clone().sub(pose.position).normalize());
      const mast=new THREE.Box3(new THREE.Vector3(3.65,0,.65),new THREE.Vector3(4.35,7,1.35));
      assert.equal(ray.intersectBox(mast,new THREE.Vector3()),null);
      const boom=new THREE.Mesh(new THREE.BoxGeometry(12,.35,.4),new THREE.MeshBasicMaterial());boom.position.set(4+Math.cos(c.angle)*6,7,1+Math.sin(c.angle)*6);boom.rotation.y=-c.angle;boom.updateMatrixWorld();
      for(const endpoint of [new THREE.Vector3(p.x,p.height,p.z),new THREE.Vector3(goal.x,goal.y,goal.z)]){
        const direction=endpoint.clone().sub(pose.position),distance=direction.length();
        const sight=new THREE.Raycaster(pose.position,direction.normalize(),.1,distance-.1);assert.equal(sight.intersectObject(boom).length,0);
      }
      boom.geometry.dispose();boom.material.dispose();
    }
  }
});
