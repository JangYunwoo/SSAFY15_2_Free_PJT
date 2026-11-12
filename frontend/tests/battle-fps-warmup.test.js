import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Mesh,BoxGeometry,MeshBasicMaterial,Scene,Texture} from 'three';
import {FpsPresentation,compileUnits} from '../src/game/fps/presentation.js';

for(const failure of [false,true])test(`GPU warmup includes hidden weapon variants and restores empty hands on ${failure?'failure':'success'}`,async t=>{
  const rig=new Group();rig.visible=false;
  for(let i=0;i<3;i++){const model=new Group(),mesh=new Mesh(new BoxGeometry(),new MeshBasicMaterial());t.after(()=>{mesh.geometry.dispose();mesh.material.dispose();});model.visible=i===0;model.add(mesh);rig.add(model);}
  const head=new Group();head.visible=false;let renders=0;const compiledUnits=[];
  const scene=new Scene(),weaponScene=new Scene(),weaponCamera=new Group();
  const ground=new Mesh(new BoxGeometry(),new MeshBasicMaterial({map:Object.assign(new Texture(),{image:{width:1,height:1}})}));scene.add(ground);
  weaponScene.add(weaponCamera);weaponCamera.add(rig);
  const gl={SYNC_GPU_COMMANDS_COMPLETE:1,ALREADY_SIGNALED:2,CONDITION_SATISFIED:3,fenceSync:()=>({}),flush(){},clientWaitSync:()=>2,deleteSync(){}};
  const uploaded=[];
  const renderer={async compileAsync(unit,camera,target){compiledUnits.push([unit,target]);assert.equal(rig.visible,true);assert.ok(rig.children.every(c=>c.visible));assert.equal(head.visible,true);if(failure)throw Error('GPU lost');},initTexture(texture){uploaded.push(texture);},render(){renders++;},clearDepth(){},getContext:()=>gl};
  const view={renderer,rig,localAvatar:{joints:{head}},scene,camera:{},weaponScene,weaponCamera:{}};
  Object.setPrototypeOf(view,FpsPresentation.prototype);
  const run=view.prepare();
  if(failure)await assert.rejects(run,/GPU lost/);else {
    await run;assert.deepEqual(compiledUnits,[[ground,scene],[weaponCamera,weaponScene]]);assert.equal(renders,2);assert.deepEqual(uploaded,[ground.material.map]);
    // Players joining later: the second warmup compiles only what is new.
    const avatar=new Mesh(new BoxGeometry(),new MeshBasicMaterial());scene.add(avatar);compiledUnits.length=0;
    await view.prepare();assert.deepEqual(compiledUnits,[[avatar,scene]]);assert.equal(uploaded.length,1);
  }
  assert.equal(rig.visible,false);assert.deepEqual(rig.children.map(c=>c.visible),[true,false,false]);assert.equal(head.visible,false);assert.ok(rig.children.every(c=>c.children[0].frustumCulled));
});

test('compile units split large groups but keep small subtrees whole',()=>{
  const big=new Group(),small=new Group();
  for(let i=0;i<5;i++){const part=new Group();for(let j=0;j<3;j++)part.add(new Mesh());big.add(part);}
  small.add(new Mesh(),new Mesh());
  const root=new Scene();root.add(big,small);
  const units=compileUnits(root,4);
  assert.deepEqual(units,[...big.children,small]);
});
