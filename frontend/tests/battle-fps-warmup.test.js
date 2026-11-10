import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Mesh,BoxGeometry,MeshBasicMaterial} from 'three';
import {FpsPresentation} from '../src/game/fps/presentation.js';

for(const failure of [false,true])test(`GPU warmup includes hidden weapon variants and restores empty hands on ${failure?'failure':'success'}`,async t=>{
  const rig=new Group();rig.visible=false;
  for(let i=0;i<3;i++){const model=new Group(),mesh=new Mesh(new BoxGeometry(),new MeshBasicMaterial());t.after(()=>{mesh.geometry.dispose();mesh.material.dispose();});model.visible=i===0;model.add(mesh);rig.add(model);}
  const head=new Group();head.visible=false;let compiled=0,renders=0;
  const gl={SYNC_GPU_COMMANDS_COMPLETE:1,ALREADY_SIGNALED:2,CONDITION_SATISFIED:3,fenceSync:()=>({}),flush(){},clientWaitSync:()=>2,deleteSync(){}};
  const renderer={async compileAsync(){compiled++;assert.equal(rig.visible,true);assert.ok(rig.children.every(c=>c.visible));assert.equal(head.visible,true);if(failure)throw Error('GPU lost');},render(){renders++;},clearDepth(){},getContext:()=>gl};
  const view={renderer,rig,localAvatar:{joints:{head}},scene:{},camera:{},weaponScene:{},weaponCamera:{}};
  const run=FpsPresentation.prototype.prepare.call(view);
  if(failure)await assert.rejects(run,/GPU lost/);else {await run;assert.equal(compiled,2);assert.equal(renders,2);}
  assert.equal(rig.visible,false);assert.deepEqual(rig.children.map(c=>c.visible),[true,false,false]);assert.equal(head.visible,false);assert.ok(rig.children.every(c=>c.children[0].frustumCulled));
});
