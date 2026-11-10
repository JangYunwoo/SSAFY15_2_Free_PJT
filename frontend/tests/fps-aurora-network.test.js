import test from 'node:test';
import assert from 'node:assert/strict';
import { startFpsServer } from '../server/fps-server.mjs';
import { FpsDuelClient } from '../src/game/fps/duel-client.js';
import { AURORA_ARENA, AURORA_SMALL_ARENA } from '../src/game/fps/aurora-map.js';

// Wall-clock waits must tolerate a heavily loaded CI runner (10x+ slower than a laptop); the per-test timeout still bounds a real hang.
async function until(condition) {
  const end = Date.now() + 20000;
  while (!condition()) {
    if (Date.now() > end) throw new Error('Aurora state timed out');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

test('Aurora room selection reaches both clients and survives reconnect and leave', { timeout: 120000 }, async t => {
  const server = await startFpsServer(), maps = [];
  const first = new FpsDuelClient({ baseUrl: server.url, onMap: arena => maps.push(['first', arena.id]) });
  const second = new FpsDuelClient({ baseUrl: server.url, onMap: arena => maps.push(['second', arena.id]) });
  t.after(async () => { first.close(); second.close(); await server.close(); });
  const created = await first.create('aurora host', 'aurora');
  await second.join(created.roomCode, 'aurora guest');
  await until(() => first.state?.phase === 'playing' && second.state?.phase === 'playing');
  assert.deepEqual(maps, [['first', 'aurora'], ['second', 'aurora']]);
  for (const client of [first, second]) {
    assert.equal(client.session.mapId, 'aurora');
    assert.equal(client.state.mapId, 'aurora');
  }
  const spawn = AURORA_ARENA.duelSpawns[0];
  assert.ok(Math.abs(first.localActor().player.x - spawn.x) < .1);
  for (let tick = 0; tick < 24; tick++) first.advance({ moveX: 0, moveZ: 1, yaw: 0, pitch: 0 });
  await until(() => first.state.players.find(player => player.id === first.session.playerId).ack >= 24);
  assert.ok(first.localActor().player.z < spawn.z - .2);
  const session = { ...second.session };
  second.close();
  await until(() => first.state.pausedForReconnect);
  await second.resume(session);
  await until(() => first.state?.pausedForReconnect === false && second.state?.phase === 'playing');
  assert.equal(second.session.mapId, 'aurora');
  assert.equal(second.state.mapId, 'aurora');
  await second.leave();
  await until(() => first.state.phase === 'finished');
  assert.equal(first.state.mapId, 'aurora');
});

test('the server creates bounded A+B rooms with their own safe duel spawns', async t => {
  const server = await startFpsServer();
  t.after(() => server.close());
  const response = await fetch(`${server.url}/rooms`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'small host', mapId: 'aurora-small' }),
  });
  assert.equal(response.status, 200);
  const created = await response.json();
  assert.equal(created.snapshot.mapId, 'aurora-small');
  assert.ok(Math.abs(created.snapshot.players[0].actor.player.x - AURORA_SMALL_ARENA.duelSpawns[0].x) < .1);
  assert.equal(created.snapshot.destruction.solids.length, 0);
});
