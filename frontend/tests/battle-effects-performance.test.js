import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {ReviewEffects} from '../src/review/effects.js';

function effects(){const texture=new THREE.Texture(),definitions={spark:{texture,columns:2,rows:2,frames:4,durationMs:20},bullet_streak:{texture}};return new ReviewEffects(new THREE.Scene(),definitions);}

test('battle sprite effects reuse cloned textures, materials, and meshes',()=>{
 const fx=effects(),camera=new THREE.PerspectiveCamera();
 const first=fx.spawn('spark',new THREE.Vector3(),{duration:10}),mesh=first.mesh,material=first.material,texture=first.texture;
 fx.update(first.start+11,camera);assert.equal(fx.active.length,0);assert.equal(fx.effectPoolSize,1);
 const second=fx.spawn('spark',new THREE.Vector3(1,2,3),{duration:10});
 assert.equal(second,first);assert.equal(second.mesh,mesh);assert.equal(second.material,material);assert.equal(second.texture,texture);assert.equal(fx.effectPoolSize,0);
 fx.cancel();fx.dispose();assert.equal(fx.scene.children.length,0);
});

test('battle tracers reuse meshes and keep one shared material',()=>{
 const fx=effects(),camera=new THREE.PerspectiveCamera();camera.position.set(0,2,3);
 fx.tracer(new THREE.Vector3(),new THREE.Vector3(1,0,0),{speed:10,maxDistance:1});const mesh=fx.tracers[0].mesh,material=mesh.material,start=fx.tracers[0].start;
 fx.update(start+101,camera);assert.equal(fx.tracers.length,0);assert.equal(fx.tracerPool.length,1);
 fx.tracer(new THREE.Vector3(),new THREE.Vector3(0,0,1));assert.equal(fx.tracers[0].mesh,mesh);assert.equal(fx.tracers[0].mesh.material,material);assert.equal(fx.tracerPool.length,0);
 fx.dispose();assert.equal(fx.scene.children.length,0);
});

test('low battle quality bounds sprite and tracer work without disabling feedback',()=>{
 const fx=effects(),position=new THREE.Vector3(),direction=new THREE.Vector3(1,0,0);fx.setBudget(.5);
 for(let i=0;i<20;i++)fx.spawn('spark',position,{duration:1000});assert.equal(fx.active.length,8);
 for(let i=0;i<40;i++)fx.tracer(position,direction);assert.equal(fx.tracers.length,32);fx.dispose();
});
