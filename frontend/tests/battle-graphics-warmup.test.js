import test from 'node:test';
import assert from 'node:assert/strict';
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
