import test from 'node:test';
import assert from 'node:assert/strict';
import { createFpsSimulation, FIXED_DT } from '../src/game/fps/core.js';
import { FpsPresentation } from '../src/game/fps/presentation.js';

test('battle practice starts with five walls and enforces cooldown only after a successful placement', async t => {
  const arena={spawn:{x:0,y:0,z:0,yaw:0},solids:[{id:'floor',kind:'ground',x:0,y:-.5,z:0,width:100,height:1,depth:100,destructible:false}],targets:[]};
  const sim=await createFpsSimulation(arena,{battlePractice:true});t.after(()=>sim.dispose());
  const pitch=-Math.atan(1.62/4), frame={yaw:0,pitch:0};
  assert.equal(sim.snapshot().wallKits,5);
  assert.equal(sim.snapshot().wallCooldown,0);
  assert.equal(sim.placeWall(0,.2),false);
  assert.equal(sim.snapshot().wallKits,5);
  assert.ok(sim.previewWall(0,pitch));
  assert.equal(sim.placeWall(0,pitch),true);
  assert.equal(sim.snapshot().wallKits,4);
  assert.equal(sim.snapshot().wallCooldown,5);
  assert.equal(sim.placeWall(Math.PI/2,pitch),false);
  for(let i=0;i<Math.round(5/FIXED_DT)-1;i++)sim.step(frame);
  assert.equal(sim.placeWall(Math.PI/2,pitch),false);
  sim.step(frame);
  assert.equal(sim.snapshot().wallCooldown,0);
  assert.equal(sim.placeWall(Math.PI/2,pitch),true);
  assert.equal(sim.snapshot().wallKits,3);
  assert.equal(sim.snapshot().walls.length,2);
  for(const yaw of [Math.PI,-Math.PI/2,.7]){
    for(let i=0;i<Math.round(5/FIXED_DT);i++)sim.step(frame);
    assert.equal(sim.placeWall(yaw,pitch),true);
  }
  assert.equal(sim.snapshot().wallKits,0);
  for(let i=0;i<Math.round(5/FIXED_DT);i++)sim.step(frame);
  assert.equal(sim.placeWall(-.7,pitch),false);
  assert.equal(sim.snapshot().walls.length,5);
  sim.reset();
  assert.equal(sim.snapshot().wallKits,5);
  assert.equal(sim.snapshot().wallCooldown,0);
  assert.deepEqual(sim.snapshot().walls,[]);
  assert.ok(sim.previewWall(0,pitch));
  assert.equal(sim.placeWall(0,pitch),true);
  assert.equal(sim.snapshot().wallKits,4);
});

test('standalone FPS practice does not grant battle cover', async t => {
  const sim=await createFpsSimulation();t.after(()=>sim.dispose());
  assert.equal(sim.placeWall(0,-.4),false);
  assert.equal(sim.previewWall(0,-.4),null);
  assert.equal(sim.snapshot().wallKits,undefined);
});

test('removing practice walls releases their render resources without touching the map', () => {
  const disposed=[];
  const mesh=name=>({removeFromParent(){disposed.push(name+' removed');},geometry:{dispose(){disposed.push(name+' geometry');}},material:{dispose(){disposed.push(name+' material');}}});
  const original=mesh('wall'),replacement=mesh('replacement');
  const state={models:new Map([['practice-wall-1',{originals:[original],replacements:[replacement],interior:{dispose(){disposed.push('interior');}}}],['map-wall',{}]]),state:{solids:new Map([['practice-wall-1',{}],['map-wall',{}]])}};
  const view={destruction:state,placedWallIds:new Set(['practice-wall-1'])};
  FpsPresentation.prototype.removeBattleWalls.call(view,[{id:'practice-wall-1'}]);
  FpsPresentation.prototype.removeBattleWalls.call(view,[{id:'practice-wall-1'}]);
  assert.deepEqual(disposed,['replacement removed','replacement geometry','wall removed','wall geometry','wall material','interior']);
  assert.equal(state.models.has('map-wall'),true);
  assert.equal(state.state.solids.has('practice-wall-1'),false);
  assert.equal(view.placedWallIds.size,0);
});
