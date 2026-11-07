import test from 'node:test';
import assert from 'node:assert/strict';
import { startFpsServer } from '../server/fps-server.mjs';
import { FpsDuelClient } from '../src/game/fps/duel-client.js';

for (const cachedMapId of [undefined, 'alley', 'unknown']) {
  test(`resume rebuilds the server garden when cached map is ${cachedMapId}`, async t => {
    const service = await startFpsServer();
    const host = new FpsDuelClient({ baseUrl: service.url });
    const maps = [];
    const resumed = new FpsDuelClient({ baseUrl: service.url, onMap: map => maps.push(map.id) });
    t.after(async () => { host.close(); resumed.close(); await service.close(); });
    await host.create('host', 'garden');
    const session = { ...host.session, mapId: cachedMapId };
    host.close();
    await resumed.resume(session);
    assert.deepEqual(maps, ['garden']);
    assert.equal(resumed.session.mapId, 'garden');
    assert.equal(resumed.snapshot().mapId, 'garden');
    for (let tick = 0; tick < 120; tick++) resumed.world.step({}, { weapons: false });
    assert.ok(resumed.localActor().player.y > -.1, 'the remote garden spawn has a collision floor');
  });
}

test('resume requires current credentials and ignores cached identity and snapshot', async t => {
  const service = await startFpsServer();
  const client = new FpsDuelClient({ baseUrl: service.url });
  t.after(async () => { client.close(); await service.close(); });
  await client.create('host', 'garden-small');
  const session = { ...client.session };
  client.close();
  await assert.rejects(client.resume({ ...session, resumeToken: 'invalid' }), /401/);
  assert.equal(client.world, null);
  assert.equal(client.session, null);
  await client.resume({ ...session, playerId: 'stale', snapshot: { mapId: 'alley', players: [] } });
  assert.equal(client.session.playerId, session.playerId);
  assert.equal(client.session.mapId, 'garden-small');
});

test('a late resume response cannot reopen a closed client', async () => {
  const client = new FpsDuelClient();
  let release;
  client.request = () => new Promise(resolve => { release = resolve; });
  const resuming = client.resume({ roomCode: 'ABC123', playerId: 'player', resumeToken: 'token' });
  client.close();
  release({ roomCode: 'ABC123', playerId: 'player', resumeToken: 'token', snapshot: { mapId: 'garden', players: [] } });
  await resuming;
  assert.equal(client.session, null);
  assert.equal(client.world, null);
});

test('an old map preparation failure cannot close a newer session', async () => {
  let rejectOld, entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const client = new FpsDuelClient({ onMap(map, current) {
    if (map.id === 'garden') {
      entered(current);
      return new Promise((resolve, reject) => { rejectOld = reject; });
    }
  } });
  client.connect = () => {};
  const oldStart = client.start({ roomCode: 'ABC123', playerId: 'old', resumeToken: 'old', mapId: 'garden' });
  const wasCurrent = await ready;
  assert.equal(wasCurrent(), true);
  await client.start({ roomCode: 'DEF456', playerId: 'new', resumeToken: 'new', mapId: 'alley' });
  assert.equal(wasCurrent(), false);
  rejectOld(new Error('old presentation failed'));
  await assert.rejects(oldStart, /old presentation failed/);
  assert.equal(client.session.roomCode, 'DEF456');
  assert.ok(client.localActor());
  client.close();
});
