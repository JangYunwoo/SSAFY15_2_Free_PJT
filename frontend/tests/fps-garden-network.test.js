import test from 'node:test';
import assert from 'node:assert/strict';
import { startFpsServer } from '../server/fps-server.mjs';
import { FpsDuelClient } from '../src/game/fps/duel-client.js';
import { GARDEN_ARENA } from '../src/game/fps/garden-map.js';

// Wall-clock waits must tolerate a heavily loaded CI runner (10x+ slower than a laptop); the per-test timeout still bounds a real hang.
const until=async condition=>{const end=Date.now()+20000;while(!condition()){if(Date.now()>end)throw new Error('Garden state timed out');await new Promise(resolve=>setTimeout(resolve,20));}};

test('room map selection reaches both clients and survives reconnect and a leave',{timeout:120000},async t=>{
  const server=await startFpsServer(), maps=[];
  const first=new FpsDuelClient({baseUrl:server.url,onMap:arena=>maps.push(['first',arena.id])});
  const second=new FpsDuelClient({baseUrl:server.url,onMap:arena=>maps.push(['second',arena.id])});
  t.after(async()=>{first.close();second.close();await server.close();});
  const created=await first.create('garden host','garden'); await second.join(created.roomCode,'garden guest');
  await until(()=>first.state?.phase==='playing'&&second.state?.phase==='playing');
  assert.deepEqual(maps,[['first','garden'],['second','garden']]);
  for(const client of [first,second]){assert.equal(client.session.mapId,'garden');assert.equal(client.state.mapId,'garden');}
  const spawn=GARDEN_ARENA.duelSpawns[0];
  assert.ok(Math.abs(first.localActor().player.x-spawn.x)<.1);
  for(let tick=0;tick<24;tick++)first.advance({moveX:0,moveZ:1,yaw:0,pitch:0});
  await until(()=>first.state.players.find(player=>player.id===first.session.playerId).ack>=24);
  assert.ok(first.localActor().player.z<spawn.z-.2);
  const session={...second.session}; second.close();
  await until(()=>first.state.pausedForReconnect);
  await second.resume(session); await until(()=>first.state?.pausedForReconnect===false&&second.state?.phase==='playing');
  assert.equal(second.session.mapId,'garden'); assert.equal(second.state.mapId,'garden');
  await second.leave(); await until(()=>first.state.phase==='finished');
  assert.equal(first.state.mapId,'garden');
});

test('the server rejects unknown map IDs and accepts the physically bounded small garden',async t=>{
  const server=await startFpsServer();t.after(()=>server.close());
  for(const mapId of ['missing','__proto__',null,42]){
    const response=await fetch(`${server.url}/rooms`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'test',mapId})});
    assert.equal(response.status,400);
  }
  const response=await fetch(`${server.url}/rooms`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'test',mapId:'garden-small'})});
  assert.equal(response.status,200);assert.equal((await response.json()).snapshot.mapId,'garden-small');
});

test('failed or cancelled map preparation cannot leave a prediction world or open a stream',async()=>{
  const failing=new FpsDuelClient({onMap(){throw new Error('map unavailable');}});
  await assert.rejects(failing.start({roomCode:'ABC123',playerId:'a',resumeToken:'token',mapId:'garden'}),/map unavailable/);
  assert.equal(failing.session,null);assert.equal(failing.world,null);
  let release, entered;
  const ready=new Promise(resolve=>entered=resolve), pending=new Promise(resolve=>release=resolve);
  const cancelled=new FpsDuelClient({onMap(){entered();return pending;}});
  const start=cancelled.start({roomCode:'ABC123',playerId:'a',resumeToken:'token',mapId:'garden'});
  await ready;cancelled.close();release();await start;
  assert.equal(cancelled.session,null);assert.equal(cancelled.world,null);assert.equal(cancelled.timer,null);
  await assert.rejects(cancelled.start({mapId:'unknown'}),/Unknown FPS map/);
});
