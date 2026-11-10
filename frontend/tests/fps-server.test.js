import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startFpsServer } from '../server/fps-server.mjs';
import { WEAPON_IDS, WEAPON_SWITCH_SECONDS } from '../src/game/fps/weapons.js';

test('rooms enforce capacity, authorization, input validation and stream replacement', async t => {
  const service = await startFpsServer();
  t.after(() => service.close());
  const post = async (path, body, token) => fetch(`${service.url}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const first = await (await post('/rooms', { name: 'one' })).json();
  const second = await (await post(`/rooms/${first.roomCode}/join`, { name: 'two' })).json();
  assert.equal((await post(`/rooms/${first.roomCode}/join`, { name: 'three' })).status, 409);
  assert.equal((await post(`/rooms/${first.roomCode}/inputs`, { frames: [] }, 'bad')).status, 401);
  assert.equal((await post(`/rooms/${first.roomCode}/inputs`, { frames: [{}] }, first.resumeToken)).status, 400);
  assert.equal((await post(`/rooms/${first.roomCode}/inputs`, { frames: [] }, first.resumeToken)).status, 200);
  const frame = { epoch: first.snapshot.epoch, lifeId: 1, seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jumpPressed: false, crouchHeld: false, sprintHeld: false, aimHeld: false, fireHeld: false, reloadPressed: false };
  for (const fireCancelled of [0, 'true', null, {}]) {
    assert.equal((await post(`/rooms/${first.roomCode}/inputs`, { frames: [{ ...frame, fireCancelled }] }, first.resumeToken)).status, 400);
  }
  for (const fireCancelled of [true, false]) {
    assert.equal((await post(`/rooms/${first.roomCode}/inputs`, { frames: [{ ...frame, fireCancelled }] }, first.resumeToken)).status, 200);
  }
  for (const weaponId of ['bad', '__proto__', 'toString', null, 2, {}]) {
    assert.equal((await post(`/rooms/${first.roomCode}/inputs`, { frames: [{ ...frame, weaponId }] }, first.resumeToken)).status, 400);
  }
  for (const weaponId of WEAPON_IDS) {
    assert.equal((await post(`/rooms/${first.roomCode}/inputs`, { frames: [{ ...frame, weaponId }] }, first.resumeToken)).status, 200);
  }
  assert.equal((await post(`/rooms/${first.roomCode}/inputs`, { frames: [frame, frame, { ...frame, epoch: frame.epoch + 1 }] }, first.resumeToken)).status, 200);
  const controller = new AbortController();
  const stream = await fetch(`${service.url}/rooms/${first.roomCode}/events`, { headers: { Authorization: `Bearer ${first.resumeToken}` }, signal: controller.signal });
  assert.equal(stream.status, 200);
  const reader = stream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /"players"/);
  const replacementController = new AbortController();
  const replacement = await fetch(`${service.url}/rooms/${first.roomCode}/events`, { headers: { Authorization: `Bearer ${first.resumeToken}` }, signal: replacementController.signal });
  const replacementReader = replacement.body.getReader();
  await replacementReader.read();
  const next = new TextDecoder().decode((await replacementReader.read()).value);
  const snapshot = JSON.parse(next.split('\n').find(line => line.startsWith('data: ')).slice(6));
  assert.equal(snapshot.players.find(player => player.id === first.playerId).connected, true);
  controller.abort();
  replacementController.abort();
  assert.equal((await post(`/rooms/${first.roomCode}/leave`, {}, second.resumeToken)).status, 200);
  assert.equal((await post(`/rooms/${first.roomCode}/leave`, {}, second.resumeToken)).status, 401);
});

test('rejects disallowed origins and malformed JSON', async t => {
  const service = await startFpsServer(); t.after(() => service.close());
  assert.equal((await fetch(`${service.url}/health`, { headers: { Origin: 'http://evil.example' } })).status, 403);
  assert.equal((await fetch(`${service.url}/health`, { headers: { Origin: 'http://localhost:5278' } })).headers.get('access-control-allow-origin'), 'http://localhost:5278');
  assert.equal((await fetch(`${service.url}/rooms`, { method: 'POST', body: '{' })).status, 400);
});

test('malformed request targets do not terminate the server', async t => {
  const service = await startFpsServer(); t.after(() => service.close());
  const status = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: service.address.port, path: '//[' }, response => {
      response.resume(); response.on('end', () => resolve(response.statusCode));
    }).on('error', reject);
  });
  assert.equal(status, 400);
  assert.equal((await fetch(`${service.url}/health`)).status, 200);
});

test('real HTTP inputs equip every registered ID in authoritative stream snapshots', async t => {
  const service = await startFpsServer();
  const controller = new AbortController();
  t.after(async () => { controller.abort(); await service.close(); });
  const post = (path, body, token) => fetch(`${service.url}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const first = await (await post('/rooms', { name: 'one' })).json();
  await post(`/rooms/${first.roomCode}/join`, { name: 'two' });
  const stream = await fetch(`${service.url}/rooms/${first.roomCode}/events`, { headers: { Authorization: `Bearer ${first.resumeToken}` }, signal: controller.signal });
  const reader = stream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const nextState = async () => {
    while (!buffer.includes('\n\n')) {
      const next = await reader.read();
      assert.equal(next.done, false);
      buffer += decoder.decode(next.value, { stream: true });
    }
    const end = buffer.indexOf('\n\n');
    const block = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    return JSON.parse(block.split('\n').find(line => line.startsWith('data: ')).slice(6));
  };
  await nextState();
  // Transition duration is checked in ticks below; the HTTP/SSE loop also needs scheduling time on shared CI.
  const deadline = setTimeout(() => controller.abort(), (WEAPON_IDS.length + 1) * WEAPON_SWITCH_SECONDS * 1000 + 60000);
  t.after(() => clearTimeout(deadline));
  for (const [index, weaponId] of [...WEAPON_IDS, 'rifle'].entries()) {
    const frame = { epoch: 1, lifeId: 1, seq: index + 1, weaponId, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jumpPressed: false, crouchHeld: false, sprintHeld: false, aimHeld: false, fireHeld: false, reloadPressed: false };
    assert.equal((await post(`/rooms/${first.roomCode}/inputs`, { frames: [frame] }, first.resumeToken)).status, 200);
    const previousId = index === 0 ? 'rifle' : WEAPON_IDS[index - 1];
    let player, state;
    const stages = new Set();
    do {
      state = await nextState();
      player = state.players.find(player => player.id === first.playerId);
      if (player.ack === frame.seq && player.actor.rifle.phase === 'switching') {
        const transition = player.actor.rifle.transition;
        assert.equal(transition.fromId, previousId);
        assert.equal(transition.toId, weaponId);
        assert.equal(player.checkpoint.arsenal.pendingSwitch.toId, weaponId);
        assert.ok(Math.abs(transition.progress - (1 - player.checkpoint.arsenal.pendingSwitch.remaining / .5)) < 1e-9);
        stages.add(player.actor.weaponId);
        assert.equal(player.actor.stats.shots, 0);
      }
    } while (player.ack < frame.seq || player.actor.weaponId !== weaponId || player.actor.rifle.phase !== 'ready');
    assert.equal(player.actor.weaponId, weaponId);
    assert.equal(player.checkpoint.arsenal.activeId, weaponId);
    assert.equal(player.actor.rifle.transition, null);
    assert.equal(player.checkpoint.arsenal.pendingSwitch, null);
    if (index > 0) {
      assert.deepEqual([...stages], [previousId, weaponId]);
      const start = state.events.find(event => event.type === 'weapon-switch-start' && event.toId === weaponId);
      const equipped = state.events.find(event => event.type === 'weapon-equipped' && event.weaponId === weaponId);
      const ended = state.events.find(event => event.type === 'weapon-switch-end' && event.weaponId === weaponId);
      assert.equal(equipped.tick - start.tick, 30);
      assert.equal(ended.tick - start.tick, 60);
    }
  }
});
