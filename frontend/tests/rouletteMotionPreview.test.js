import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createRouletteMotionPreview, rouletteDemoAngle, ROULETTE_DEMO_MS} from '../src/design/rouletteMotionPreview.js';

test('3D preview rotates only the wheel, decelerates, stops and can restart',()=>{
  const root=new THREE.Group(), wheel=new THREE.Group(), pointer=new THREE.Group();
  wheel.name='RouletteWheel';root.add(wheel,pointer);
  const motion=createRouletteMotionPreview(root);
  assert.equal(motion.update(0),false);motion.start(100);
  assert.equal(motion.update(600),true);assert.ok(wheel.rotation.z>0);
  const first=wheel.rotation.z;motion.start(700);motion.update(1100);
  assert.equal(wheel.rotation.z,rouletteDemoAngle(1000,0));
  assert.ok(wheel.rotation.z-first<first);
  assert.equal(motion.update(100+ROULETTE_DEMO_MS),false);
  const final=wheel.rotation.z;motion.update(99999);assert.equal(wheel.rotation.z,final);
  assert.equal(pointer.rotation.z,0);assert.equal(root.rotation.z,0);
  motion.start(100000);motion.update(100500);assert.ok(wheel.rotation.z>final);
});
test('angle clamps elapsed time and missing wheel is reported',()=>{
  assert.equal(rouletteDemoAngle(-1,2),2);
  assert.equal(rouletteDemoAngle(99999,2),rouletteDemoAngle(ROULETTE_DEMO_MS,2));
  assert.throws(()=>createRouletteMotionPreview(new THREE.Group()),/RouletteWheel/);
});
