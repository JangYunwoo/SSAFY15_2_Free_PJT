import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Scene,Vector3,Vector4,PerspectiveCamera,Texture,PlaneGeometry,MeshBasicMaterial} from 'three';
import {prepareBattleGraphics} from '../src/game/minigames/battleGraphicsWarmup.js';

const root=materials=>({traverse:visit=>materials.forEach(material=>visit({material}))});
function setup(){
  const texture={isTexture:true},material={map:texture},scene=root([material]),world=root([material]),viewScene=root([material]);
  const game={scene,camera:{},presentation:{disposed:false},daylight:{prepare(){}},viewmodel:{ready:Promise.resolve(),scene:viewScene,camera:{}}};
  return {game,world,weapons:{rifle:root([material])},texture};
}
test('match graphics readiness waits for GPU programs and uploads shared textures once',async()=>{
  const {game,world,weapons,texture}=setup(),uploads=[],compiled=[];let release;
  const renderer={toneMapping:123,initTexture:t=>uploads.push(t),compileAsync:(...args)=>{compiled.push(args);return compiled.length===1?new Promise(resolve=>{release=resolve;}):Promise.resolve();}};
  let ready=false;const promise=prepareBattleGraphics(renderer,game,world,weapons,{yieldFrame:async()=>{}}).then(result=>{ready=true;return result;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(uploads,[texture]);assert.equal(ready,false);assert.equal(renderer.toneMapping,123);
  assert.equal(compiled.length,1,'Shared material variants must not race their GPU readiness polling');
  release();assert.equal((await promise).prepared,true);assert.equal(ready,true);
  assert.ok(compiled.some(([scene,,target])=>scene===weapons.rifle&&target===game.scene));
  assert.ok(compiled.some(([scene,,target])=>scene===weapons.rifle&&target===game.viewmodel.scene));
});
test('renderer state is restored on a shader preparation error',async()=>{
  const {game,world,weapons}=setup(),renderer={toneMapping:123,initTexture(){},compileAsync(){throw Error('GPU unavailable');}};
  await assert.rejects(prepareBattleGraphics(renderer,game,world,weapons,{yieldFrame:async()=>{}}),/GPU unavailable/);
  assert.equal(renderer.toneMapping,123);
});
test('disposed games stop texture preparation and renderer-less fixtures keep working',async()=>{
  const {game,world,weapons}=setup();game.presentation.disposed=true;let calls=0;
  const renderer={compileAsync(){calls++;},initTexture(){calls++;}};
  assert.equal((await prepareBattleGraphics(renderer,game,world,weapons)).prepared,false);assert.equal(calls,0);
  assert.equal((await prepareBattleGraphics(null,game,world,weapons)).prepared,false);
});

test('readiness includes deferred program diagnostics and reflection without disabling shader errors',async()=>{
  const {game,world,weapons}=setup(),events=[];
  const program={getUniforms(){events.push('first-use');}};
  const renderer={debug:{checkShaderErrors:true},info:{programs:[]},initTexture(){},async compileAsync(){events.push('compiled');this.info.programs=[program];}};
  const result=await prepareBattleGraphics(renderer,game,world,weapons,{yieldFrame:async()=>{}});
  assert.equal(result.prepared,true);
  assert.equal(events.at(-1),'first-use','GPU readiness alone leaves a blocking first-use query for combat');
  assert.equal(events.filter(e=>e==='first-use').length,1);
  assert.equal(renderer.debug.checkShaderErrors,true);
});

test('static scenery skips repeated transforms while actors and supply hinges still update',async()=>{
  const scene=new Scene(),world=new Group(),cover=new Group(),supply=new Group(),hinge=new Group(),actor=new Group();
  cover.position.set(3,2,4);supply.position.set(0,1,8);hinge.position.set(0,.5,0);supply.add(hinge);world.add(cover,supply);scene.add(world,actor);
  const game={scene,camera:{},presentation:{world:{supply}},daylight:{prepare(){}}};
  await prepareBattleGraphics({initTexture(){},compileAsync:async()=>{}},game,world,{}, {yieldFrame:async()=>{}});
  scene.updateMatrixWorld(true);
  let staticUpdates=0;const original=cover.updateMatrix;cover.updateMatrix=function(){staticUpdates++;return original.call(this);};
  actor.position.x=7;hinge.rotation.x=-1.45;
  scene.updateMatrixWorld();scene.updateMatrixWorld();
  assert.equal(staticUpdates,0,'Fixed scenery must not recompose its local matrix every frame');
  assert.deepEqual(cover.getWorldPosition(new Vector3()).toArray(),[3,2,4]);
  assert.equal(actor.getWorldPosition(new Vector3()).x,7);
  assert.equal(hinge.matrixAutoUpdate,true,'Supply animation must remain dynamic');
  assert.ok(Math.abs(hinge.matrix.elements[5]-Math.cos(-1.45))<1e-10);
  assert.equal(cover.matrixWorldAutoUpdate,true,'Parent transforms and explicit updates must remain supported');
});

function drawSetup(){
  const {game,world,weapons}=setup(),scene=new Scene(),camera=new PerspectiveCamera(),root=new Group(),rig=new Group();
  root.visible=false;rig.visible=false;camera.add(root,rig);scene.add(camera);Object.assign(game.viewmodel,{scene,camera,root,rig});
  const state={viewport:new Vector4(1,2,800,600),scissor:new Vector4(3,4,700,500),scissorTest:false,target:{name:'previous'},signaled:false,deleted:0,draws:0};
  const gl={SYNC_GPU_COMMANDS_COMPLETE:1,ALREADY_SIGNALED:2,CONDITION_SATISFIED:3,WAIT_FAILED:4,fenceSync(){return {};},flush(){},isContextLost:()=>false,clientWaitSync:()=>state.signaled?3:0,deleteSync(){state.deleted++;}};
  const renderer={toneMapping:123,initTexture(){},compileAsync:async()=>{},getContext:()=>gl,getViewport:v=>v.copy(state.viewport),getScissor:v=>v.copy(state.scissor),getScissorTest:()=>state.scissorTest,getRenderTarget:()=>state.target,
    setViewport(...args){state.viewport.copy(args[0]?.isVector4?args[0]:new Vector4(...args));},setScissor(...args){state.scissor.copy(args[0]?.isVector4?args[0]:new Vector4(...args));},setScissorTest:value=>state.scissorTest=value,setRenderTarget:value=>state.target=value,
    render(){state.draws++;assert.equal(root.visible,true);assert.equal(rig.visible,true);assert.deepEqual(state.viewport.toArray(),[0,0,1,1]);assert.equal(state.scissorTest,true);assert.equal(state.target,null);}};
  return{game,world,weapons:{rifle:new Group()},renderer,state};
}

test('match readiness waits for an actual first-person GPU draw while yielding instead of blocking',async()=>{
  const {game,world,weapons,renderer,state}=drawSetup();let yielded=false;
  const result=await prepareBattleGraphics(renderer,game,world,weapons,{yieldFrame:async()=>{
    if(state.draws){assert.equal(game.viewmodel.root.visible,false);assert.deepEqual(state.viewport.toArray(),[1,2,800,600]);state.signaled=true;yielded=true;}
  }});
  assert.equal(result.gpuPrepared,true);assert.equal(yielded,true);assert.equal(state.draws,1);assert.equal(state.deleted,1);
  assert.equal(game.viewmodel.camera.children.length,2);assert.equal(renderer.toneMapping,123);
});

test('a failed warm draw restores the drawing buffer, scissor, visibility and shared renderer',async()=>{
  const {game,world,weapons,renderer,state}=drawSetup();renderer.render=()=>{throw Error('draw failed');};
  const setTarget=renderer.setRenderTarget;renderer.setRenderTarget=target=>{
    if(target){assert.deepEqual(state.viewport.toArray(),[1,2,800,600]);assert.deepEqual(state.scissor.toArray(),[3,4,700,500]);}
    setTarget(target);
  };
  await assert.rejects(prepareBattleGraphics(renderer,game,world,weapons,{yieldFrame:async()=>{}}),/draw failed/);
  assert.deepEqual(state.viewport.toArray(),[1,2,800,600]);assert.deepEqual(state.scissor.toArray(),[3,4,700,500]);assert.equal(state.scissorTest,false);assert.equal(state.target.name,'previous');assert.equal(renderer.toneMapping,123);
  assert.equal(game.viewmodel.root.visible,false);assert.equal(game.viewmodel.rig.visible,false);assert.equal(game.viewmodel.camera.children.length,2);
});

test('first muzzle and tracer prepare the world fog variant, effect textures and both plane buffers',async()=>{
  const {game,world,weapons,renderer,state}=drawSetup(),map=new Texture(),flash=new Texture(),uploads=[],compiled=[],rendered=[];
  game.scene=new Scene();game.camera=new PerspectiveCamera();game.presentation.bulletMaterial=new MeshBasicMaterial({map});game.presentation.bulletGeometry=new PlaneGeometry();
  game.presentation.fx={geometry:new PlaneGeometry(),definitions:{flash:{texture:flash}}};
  renderer.initTexture=texture=>uploads.push(texture);renderer.compileAsync=async(...args)=>compiled.push(args);
  const render=renderer.render;renderer.render=(scene,camera)=>{rendered.push(scene);render(scene,camera);};
  await prepareBattleGraphics(renderer,game,world,weapons,{yieldFrame:async()=>{state.signaled=true;}});
  assert.ok(uploads.includes(flash));assert.equal(uploads.filter(t=>t===map).length,1);
  assert.ok(compiled.some(([object,,target])=>object.material===game.presentation.bulletMaterial&&target===game.scene));
  assert.deepEqual(rendered,[game.scene,game.viewmodel.scene]);assert.equal(state.deleted,1);
  assert.equal(game.scene.children.length,0,'Warmup effects must never leak into the actual match');
});
