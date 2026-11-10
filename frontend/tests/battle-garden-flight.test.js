import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { BattleGardenFlight, showGardenFlight } from '../src/game/minigames/battleGardenFlight.js';

test('the same garden background stays visible across the four menu tabs',()=>{
  const game={state:'multiplayer',multiplayerScreen:'entry',workshopView:'multiplayer',entryLoading:null,presentation:{ready:true}};
  assert.equal(showGardenFlight(game),true);
  for(const workshopView of ['catalog','workshop','history']){
    assert.equal(showGardenFlight({...game,multiplayerScreen:null,workshopView}),true,workshopView);
    assert.equal(showGardenFlight({...game,state:'choose',multiplayerScreen:null,workshopView}),true,workshopView);
  }
  for(const state of ['lobby','play','fps'])assert.equal(showGardenFlight({...game,state,multiplayerScreen:null,workshopView:'workshop'}),false,state);
  assert.equal(showGardenFlight({...game,entryLoading:{}}),false);
  assert.equal(showGardenFlight({...game,presentation:{ready:false}}),false);
});

test('garden flight moves by default, pauses while hidden and freezes until game motion is enabled again',t=>{
  const original = globalThis.document;
  globalThis.document = { hidden:false };
  t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document;});
  const flight = Object.assign(Object.create(BattleGardenFlight.prototype),{
    camera:new PerspectiveCamera(), target:new Vector3(), elapsed:0
  });
  let frames=0;
  const renderer={render(){frames++;}};
  flight.render(renderer,2,0);
  const opening=flight.camera.position.clone();
  for(let n=1;n<30;n++)flight.render(renderer,2,n*50);
  assert.ok(flight.camera.position.distanceTo(opening)>1);
  globalThis.document.hidden=true;
  const before=flight.elapsed;
  flight.render(renderer,2,10000);
  assert.equal(frames,30);
  globalThis.document.hidden=false;
  flight.render(renderer,2,20000);
  assert.equal(before,flight.elapsed);
  const frozen=flight.camera.position.clone();
  flight.render(renderer,1,20050,false);
  flight.render(renderer,1,20100,false);
  assert.ok(flight.camera.position.equals(frozen));
  flight.render(renderer,1,20150,true);
  assert.ok(flight.camera.position.distanceTo(frozen)>0);
  assert.equal(flight.camera.aspect,1);
});

