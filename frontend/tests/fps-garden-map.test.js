import test from 'node:test';
import assert from 'node:assert/strict';
import { GARDEN_ARENA, GARDEN_SMALL_ARENA } from '../src/game/fps/garden-map.js';
import { getFpsMap, mapChoices } from '../src/game/fps/maps.js';
import { createFpsWorld } from '../src/game/fps/core.js';
import { createFpsDuel } from '../src/game/fps/duel.js';
import { FpsDuelClient } from '../src/game/fps/duel-client.js';
import { destructionLayout, DESTRUCTION_RULES } from '../src/game/fps/destruction.js';
import { solidSurfaceHeight } from '../src/game/fps/solid-surface.js';

async function worldFor(t, arena=GARDEN_ARENA) {
  const world=await createFpsWorld({...arena,targets:[]});
  t.after(()=>world.dispose()); world.addPlayer('a'); return world;
}
const step=(world,count,input={})=>{for(let i=0;i<count;i++)world.step({a:input});return world.player('a').player;};

test('the original alley and both garden operating bounds have explicit valid map identities',()=>{
  assert.equal(getFpsMap().size,40); assert.equal(getFpsMap('garden'),GARDEN_ARENA);
  assert.equal(getFpsMap('garden-small'),GARDEN_SMALL_ARENA);
  for(const invalid of ['__proto__','constructor','missing',null])assert.equal(getFpsMap(invalid),null);
  assert.match(mapChoices('garden'),/value="garden" selected/);
  assert.equal(GARDEN_ARENA.size,311); assert.equal(GARDEN_ARENA.spawns.length,8);
  assert.deepEqual(GARDEN_ARENA.zones.map(zone=>zone.id),['A','B','C','D','E']);
  assert.equal(new Set(GARDEN_ARENA.solids.map(solid=>solid.id)).size,GARDEN_ARENA.solids.length);
  assert.deepEqual(GARDEN_ARENA.solids.filter(destructionLayout).map(solid=>solid.id),['garden-east-panel-1','garden-east-panel-2']);
  assert.ok(GARDEN_SMALL_ARENA.solids.filter(solid=>solid.id.startsWith('garden-small-edge')).every(solid=>solid.boundary && solid.kind==='hedge'));
});

test('all eight spawns land safely and each has at least two independent walking exits',async t=>{
  const world=await worldFor(t);
  for(const spawn of GARDEN_ARENA.spawns){
    world.resetPlayer('a',spawn); const landed=step(world,60);
    assert.ok(Math.abs(landed.y)<.07,`${spawn.id} must land at ground level, got ${landed.y}`);
    let exits=0;
    for(const [moveX,moveZ] of [[1,0],[-1,0],[0,1],[0,-1]]){
      world.resetPlayer('a',spawn); const after=step(world,192,{moveX,moveZ,yaw:0});
      if(Math.hypot(after.x-spawn.x,after.z-spawn.z)>6)exits++;
    }
    assert.ok(exits>=2,`${spawn.id} has ${exits} exits`);
  }
});

test('both northern hills can be climbed to the 3m and 5m plateaus without jumping',async t=>{
  const world=await worldFor(t);
  for(const hill of GARDEN_ARENA.scenery.hills){
    world.resetPlayer('a',{x:hill.x,y:0,z:hill.z+hill.radius+2,yaw:0});
    const player=step(world,Math.ceil((hill.radius+2)/5*120),{moveZ:1,yaw:0});
    assert.ok(Math.abs(player.x-hill.x)<.2); assert.ok(Math.abs(player.z-hill.z)<2,`${hill.id} stopped at ${player.z}`);
    assert.ok(Math.abs(player.y-hill.height)<.12,`${hill.id} height ${player.y}`);
    assert.ok(Math.abs(solidSurfaceHeight(hill,hill.x+hill.radius,hill.z))<1e-8);
    assert.equal(solidSurfaceHeight(hill,hill.x+hill.radius,hill.z+hill.radius),null);
  }
});

test('all three ramp bridges cross the canal without a jump or falling into the water',async t=>{
  const world=await worldFor(t);
  for(const bridge of GARDEN_ARENA.scenery.bridges){
    world.resetPlayer('a',{x:bridge.x,y:0,z:71,yaw:Math.PI});
    for(let i=0;i<624;i++){
      const player=step(world,1,{moveZ:1,yaw:Math.PI});
      assert.ok(player.y>-.1,`${bridge.id} fell at z=${player.z},y=${player.y}`);
    }
    assert.ok(world.player('a').player.z>96);
  }
});

test('small mode stops movement at its visible boundary while full mode can cross that location',async t=>{
  for(const arena of [GARDEN_ARENA,GARDEN_SMALL_ARENA]){
    const world=await worldFor(t,arena); world.resetPlayer('a',{x:0,y:0,z:63,yaw:Math.PI});
    const player=step(world,360,{moveZ:1,yaw:Math.PI});
    assert.ok(arena.id==='garden-small'?player.z<72:player.z>76,`${arena.id} z=${player.z}`);
  }
});

test('the two selected online spawns share the map definition and opaque cover blocks their first shot',async t=>{
  const duel=await createFpsDuel({arena:GARDEN_ARENA}); t.after(()=>duel.dispose()); duel.join('a','one'); duel.join('b','two');
  const state=duel.snapshot(); assert.equal(state.mapId,'garden');
  for(let i=0;i<2;i++)assert.equal(state.players[i].actor.player.x,GARDEN_ARENA.duelSpawns[i].x);
  duel.submitInput('a',{epoch:1,lifeId:1,seq:0,fireHeld:true,aimHeld:true,yaw:-Math.PI/2});
  const next=duel.step(); assert.equal(next.players[1].hp,100);
  const hitSolid=GARDEN_ARENA.solids.find(solid=>solid.id===next.events.find(event=>event.type==='shot').contact.solidId);
  assert.ok(hitSolid); assert.equal(hitSolid.destructible,false);
});

test('only the marked panels open bullet holes and reset restores them',async t=>{
  const world=await worldFor(t);
  for(const panel of GARDEN_ARENA.solids.filter(destructionLayout)){
    world.resetPlayer('a',{x:panel.x,y:0,z:panel.z+4,yaw:0},'laser_lmg');step(world,30);
    step(world,170,{fireHeld:true,aimHeld:true,yaw:0});
    const damage=world.snapshot().destruction.solids.find(solid=>solid.solidId===panel.id);
    assert.ok(damage?.cells.some(([,hp])=>hp>=DESTRUCTION_RULES.cellHp),`${panel.id} opens`);
  }
  world.reset(); assert.equal(world.snapshot().destruction.solids.length,0);
});

test('unbreakable thin cover blocks penetrating weapons and a round fountain has no invisible square corners',async t=>{
  const thin={id:'thin-cover',kind:'wall',destructible:false,x:0,y:1.5,z:0,width:4,height:3,depth:.5};
  const world=await worldFor(t,{...GARDEN_ARENA,solids:[GARDEN_ARENA.solids[0],thin]});
  world.resetPlayer('a',{x:0,y:0,z:4,yaw:0},'laser_lmg');
  world.addPlayer('b',{x:0,y:0,z:-4,yaw:0});step(world,30);
  const shot=world.step({a:{fireHeld:true,aimHeld:true}}).events.find(event=>event.type==='shot');
  assert.equal(shot.contact.solidId,'thin-cover');assert.equal(shot.penetrations,undefined);
  assert.equal(world.snapshot().destruction.solids.length,0);
  const fountain=GARDEN_ARENA.solids.find(solid=>solid.id==='garden-fountain');
  assert.equal(solidSurfaceHeight(fountain,fountain.x+3.6,fountain.z+3.6),null);
  assert.ok(Math.abs(solidSurfaceHeight(fountain,fountain.x,fountain.z)-.76)<1e-8);
});

test('garden wall openings replicate to both clients, persist through reconnect and reset on rematch',async t=>{
  const spawns=[{x:103,y:0,z:-5,yaw:0},{x:103,y:0,z:-15,yaw:Math.PI}];
  const arena={...GARDEN_ARENA,duelSpawns:spawns};
  const duel=await createFpsDuel({arena,winKills:1});t.after(()=>duel.dispose());
  duel.join('a','one');duel.join('b','two');
  const clients=[];
  for(const [i,id] of ['a','b'].entries()){
    const client=new FpsDuelClient();client.session={playerId:id,mapId:'garden'};
    client.world=await createFpsWorld({...GARDEN_ARENA,targets:[]});client.world.addPlayer(id,spawns[i]);clients.push(client);t.after(()=>client.close());
  }
  let seq=0,state=duel.snapshot();
  const frame=extra=>({epoch:state.epoch,lifeId:state.players[0].lifeId,seq:seq++,...extra});
  for(let i=0;i<600;i++){
    duel.submitInput('a',frame({weaponId:'laser_lmg',fireHeld:true,aimHeld:true,yaw:0}));state=duel.step();
    if(state.destruction.solids.some(solid=>solid.cells.some(([,damage])=>damage>=112)))break;
  }
  assert.equal(state.phase,'playing');assert.ok(state.destruction.solids.some(solid=>solid.cells.some(([,damage])=>damage>=112)));
  for(const client of clients){client.accept(JSON.parse(JSON.stringify(state)));assert.deepEqual(client.world.snapshot().destruction,state.destruction);}
  duel.setConnected('b',false);const retained=structuredClone(state.destruction);
  for(let i=0;i<30;i++)state=duel.step();assert.equal(state.pausedForReconnect,true);assert.deepEqual(state.destruction,retained);
  duel.setConnected('b',true);
  for(let i=0;i<240&&state.phase!=='finished';i++){duel.submitInput('a',frame({weaponId:'laser_lmg',fireHeld:true,aimHeld:true,yaw:0}));state=duel.step();}
  assert.equal(state.phase,'finished');
  duel.voteRematch('a',state.epoch);duel.voteRematch('b',state.epoch);state=duel.snapshot();
  assert.equal(state.phase,'playing');assert.equal(state.epoch,2);assert.equal(state.destruction.solids.length,0);
  for(const client of clients){client.accept(JSON.parse(JSON.stringify(state)));assert.equal(client.world.snapshot().destruction.solids.length,0);}
});
