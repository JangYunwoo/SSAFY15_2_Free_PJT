import test from 'node:test';
import assert from 'node:assert/strict';
import { startFpsServer } from '../server/fps-server.mjs';
import { FpsDuelClient } from '../src/game/fps/duel-client.js';
import { createFpsWorld } from '../src/game/fps/core.js';
import { WEAPON_IDS } from '../src/game/fps/weapons.js';

// Wall-clock waits must tolerate a heavily loaded CI runner (10x+ slower than a laptop); the per-test timeout still bounds a real hang.
async function until(predicate, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for duel state');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

test('the game stream connects while model preparation is still waiting',async t=>{
  const server=await startFpsServer();let release;const prepared=new Promise(resolve=>{release=resolve;});
  let finished=false;const statuses=[];
  const client=new FpsDuelClient({baseUrl:server.url,onStatus:value=>statuses.push(value),onMap:async()=>{await prepared;finished=true;}});
  t.after(async()=>{release();client.close();await server.close();});
  const starting=client.create('loading');await until(()=>client.connected);
  assert.equal(finished,false);assert.ok(client.snapshot());assert.equal(statuses.includes('reconnecting'),false);
  release();await starting;assert.equal(finished,true);
});

test('two clients join, predict movement and reconcile with the server', { timeout: 90000 }, async t => {
  const server = await startFpsServer();
  const originalFetch = globalThis.fetch;
  let failedInput = false;
  globalThis.fetch = (url, options) => {
    if (String(url).endsWith('/inputs') && !failedInput) { failedInput = true; return Promise.resolve(new Response('{}', { status: 503 })); }
    return originalFetch(url, options);
  };
  const first = new FpsDuelClient({ baseUrl: server.url });
  const second = new FpsDuelClient({ baseUrl: server.url });
  t.after(async () => { first.close(); second.close(); globalThis.fetch = originalFetch; await server.close(); });
  const session = await first.create('one');
  await second.join(session.roomCode, 'two');
  await until(() => first.snapshot()?.phase === 'playing' && second.snapshot()?.phase === 'playing');
  const before = first.localActor().player;
  for (let i = 0; i < 12; i++) first.advance({ moveX: 1, moveZ: 0, yaw: 0, pitch: 0 });
  assert.ok(first.localActor().player.x > before.x);
  await until(() => first.snapshot()?.players.find(p => p.id === first.session.playerId)?.ack >= 12);
  assert.equal(failedInput, true);
  assert.ok(first.snapshot().players.find(p => p.id === first.session.playerId).actor.player.x > before.x);
  const beforeSwitch = first.localActor().weaponId;
  first.advance({ ...input, weaponId: 'smg' });
  const switchSeq = first.seq;
  assert.equal(first.localActor().weaponId, beforeSwitch);
  await until(() => first.snapshot()?.players.find(p => p.id === first.session.playerId)?.ack >= switchSeq);
  assert.equal(first.localActor().rifle.phase, 'switching');
  await until(() => first.localActor().weaponId === 'smg' && first.localActor().rifle.phase === 'ready');
  assert.equal(first.localActor().weaponId, 'smg');
  assert.equal(first.localActor().rifle.magazine, 32);
  assert.equal(first.localActor().inventory.rifle.magazine, 30);
});

function snapshot(lifeId, { ack = 0, acceptedSeq = 0 } = {}) {
  return { epoch: 1, phase: 'playing', pausedForReconnect: false, players: [{ id: 'player', lifeId, ack, acceptedSeq, connected: true, hp: 100 }] };
}

function readyClient(roomCode = 'OLD') {
  const client = new FpsDuelClient();
  client.session = { roomCode, playerId: 'player', resumeToken: 'token' };
  client.world = { step() {}, player() { return {}; }, dispose() {} };
  client.connected = true;
  client.accept(snapshot(1));
  return client;
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('closing during world initialization disposes the late world without reopening the client', async () => {
  const client = new FpsDuelClient();
  const starting = client.start({ roomCode: 'ABC123', playerId: 'player', resumeToken: 'token' });
  client.close();
  await starting;
  assert.equal(client.session, null);
  assert.equal(client.world, null);
  assert.equal(client.timer, null);
});

test('closing during a create or join request prevents a late response from reopening the client', async () => {
  for (const action of ['create', 'join']) {
    const client = new FpsDuelClient();
    const response = deferred();
    client.request = () => response.promise;
    const starting = action === 'create' ? client.create('one') : client.join('ABC123', 'one');
    client.close();
    response.resolve({ roomCode: 'ABC123', playerId: 'player', resumeToken: 'token' });
    await starting;
    assert.equal(client.session, null);
    assert.equal(client.world, null);
    assert.equal(client.timer, null);
  }
});

const input = { moveX: 1, moveZ: 0, yaw: 0, pitch: 0 };

test('input frames keep valid axes and clamp invalid movement values', async () => {
  const client = readyClient();
  const requests = [];
  client.request = async (path, body) => { requests.push({ path, body }); };
  client.advance({ ...input, moveX: 0.5, moveZ: -0.5 });
  client.advance({ ...input, moveX: 2, moveZ: -2 });
  client.advance({ ...input, moveX: Infinity, moveZ: NaN });
  await client.flush();
  assert.deepEqual(requests[0].body.frames.map(({ moveX, moveZ }) => [moveX, moveZ]), [
    [0.5, -0.5], [1, -1], [0, 0],
  ]);
  client.close();
});

test('client frames carry valid desired weapons and missing or invalid IDs retain authority selection', async () => {
  const client = readyClient();
  const state = snapshot(1);
  state.players[0].actor = { weaponId: 'smg' };
  client.accept(state);
  client.advance({ ...input, weaponId: 'pistol' });
  client.advance(input);
  client.advance({ ...input, weaponId: '__proto__' });
  assert.deepEqual(client.pending.map(frame => frame.weaponId), ['pistol', 'smg', 'smg']);
  for (const weaponId of WEAPON_IDS) client.advance({ ...input, weaponId });
  assert.deepEqual(client.pending.slice(-WEAPON_IDS.length).map(frame => frame.weaponId), WEAPON_IDS);
  client.close();
});

test('pending swing reconciliation and duplicate snapshots never predict contact or consume fuel', async t => {
  const arena = { spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [{ x: 0, y: -0.3, z: 0, width: 40, height: 0.6, depth: 40 }], targets: [] };
  const authority = await createFpsWorld(arena);
  authority.addPlayer('player');
  const client = new FpsDuelClient();
  client.session = { roomCode: 'TEST', playerId: 'player', resumeToken: 'token' };
  client.world = await createFpsWorld(arena);
  client.world.addPlayer('player');
  client.connected = true;
  t.after(() => { authority.dispose(); client.close(); });
  authority.step({ player: { weaponId: 'bat' } });
  for (let i = 0; i < 100; i++) authority.step();
  authority.step({ player: { fireHeld: true } });
  const state = snapshot(1);
  state.players[0].actor = authority.player('player');
  state.players[0].checkpoint = authority.checkpoint('player');
  client.accept(JSON.parse(JSON.stringify(state)));
  for (let i = 0; i < 120; i++) client.advance({ ...input, weaponId: 'flamethrower', fireHeld: true, reloadPressed: true });
  for (let i = 0; i < 2; i++) {
    client.accept(JSON.parse(JSON.stringify(state)));
    assert.deepEqual(client.world.checkpoint('player').arsenal, state.players[0].checkpoint.arsenal);
    assert.deepEqual(client.world.checkpoint('player').stats, state.players[0].checkpoint.stats);
    assert.equal(client.localActor().rifle.phase, 'attacking');
    assert.equal(client.localActor().rifle.attackProgress, 0);
    assert.equal(client.localActor().inventory.flamethrower.magazine, 100);
  }
});

test('authoritative inventory reconciliation cannot be changed by pending movement replay', async t => {
  const arena = { spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [{ x: 0, y: -0.3, z: 0, width: 40, height: 0.6, depth: 40 }], targets: [] };
  const authority = await createFpsWorld(arena);
  authority.addPlayer('player');
  const client = new FpsDuelClient();
  client.session = { roomCode: 'TEST', playerId: 'player', resumeToken: 'token' };
  client.world = await createFpsWorld(arena);
  client.world.addPlayer('player');
  client.connected = true;
  t.after(() => { authority.dispose(); client.close(); });
  const state = snapshot(1);
  state.players[0].actor = authority.player('player');
  state.players[0].checkpoint = authority.checkpoint('player');
  client.accept(state);
  authority.step({ player: { weaponId: 'smg' } });
  for (let i = 0; i < 60; i++) authority.step();
  authority.step({ player: { fireHeld: true } });
  authority.step({ player: { reloadPressed: true, fireHeld: true } });
  for (let i = 0; i < 90; i++) client.advance({ ...input, weaponId: i % 2 ? 'pistol' : 'rifle', fireHeld: i % 2 === 0, reloadPressed: true });
  assert.equal(client.localActor().weaponId, 'rifle');
  state.players[0].actor = authority.player('player');
  state.players[0].checkpoint = authority.checkpoint('player');
  client.accept(state);
  const expected = authority.checkpoint('player');
  const reconciled = client.world.checkpoint('player');
  assert.equal(client.history.length, 90);
  assert.ok(client.localActor().player.x > authority.player('player').player.x);
  assert.deepEqual(reconciled.arsenal, expected.arsenal);
  assert.deepEqual(reconciled.rifle, expected.rifle);
  assert.deepEqual(reconciled.stats, expected.stats);
  assert.equal(client.localActor().weaponId, 'smg');
  assert.equal(client.localActor().rifle.phase, 'reloading');
});

test('both switch stages survive duplicate reconciliation and clear with life and epoch changes', async t => {
  const arena = { spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [{ x: 0, y: -0.3, z: 0, width: 40, height: .6, depth: 40 }], targets: [] };
  const authority = await createFpsWorld(arena);
  authority.addPlayer('player');
  const client = new FpsDuelClient();
  client.session = { roomCode: 'TEST', playerId: 'player', resumeToken: 'token' };
  client.world = await createFpsWorld(arena);
  client.world.addPlayer('player');
  client.connected = true;
  t.after(() => { authority.dispose(); client.close(); });
  for (const elapsed of [10, 40]) {
    authority.reset();
    authority.step({ player: { weaponId: 'bat', fireHeld: true } });
    for (let tick = 0; tick < elapsed; tick++) authority.step();
    const state = snapshot(1);
    state.players[0].actor = authority.player('player');
    state.players[0].checkpoint = authority.checkpoint('player');
    client.accept(structuredClone(state));
    for (let tick = 0; tick < 90; tick++) client.advance({ ...input, weaponId: 'pistol', fireHeld: tick % 2 === 0, reloadPressed: true });
    for (let repeat = 0; repeat < 2; repeat++) {
      client.accept(structuredClone(state));
      assert.deepEqual(client.world.checkpoint('player').arsenal, state.players[0].checkpoint.arsenal);
      assert.deepEqual(client.localActor().rifle, state.players[0].actor.rifle);
      assert.equal(client.localActor().weaponId, elapsed < 30 ? 'rifle' : 'bat');
      assert.equal(client.localActor().rifle.phase, 'switching');
    }
    authority.setAlive('player', false);
    authority.resetPlayer('player');
    state.players[0] = { ...state.players[0], lifeId: 2, actor: authority.player('player'), checkpoint: authority.checkpoint('player') };
    client.accept(structuredClone(state));
    assert.equal(client.history.length, 0);
    assert.equal(client.pending.length, 0);
    assert.equal(client.localActor().rifle.transition, null);
    assert.equal(client.world.checkpoint('player').arsenal.triggerDown, false);
    client.advance({ ...input, weaponId: 'sniper', fireHeld: true });
    authority.reset();
    state.epoch = 2;
    state.players[0] = { ...state.players[0], lifeId: 3, actor: authority.player('player'), checkpoint: authority.checkpoint('player') };
    client.accept(structuredClone(state));
    assert.equal(client.history.length, 0);
    assert.equal(client.pending.length, 0);
    assert.equal(client.localActor().weaponId, 'rifle');
    assert.equal(client.localActor().rifle.transition, null);
  }
});

test('resumed input sequence follows the highest accepted sequence and includes lifeId', async () => {
  const client = readyClient();
  const requests = [];
  client.request = async (path, body) => { requests.push({ path, body }); };
  client.accept(snapshot(7, { ack: 1, acceptedSeq: 120 }));
  client.advance(input);
  await client.flush();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.frames[0].seq, 121);
  assert.equal(requests[0].body.frames[0].lifeId, 7);
  client.close();
});

test('a failed old-life input is not retried after a new life begins', async () => {
  const client = readyClient();
  const first = deferred();
  const requests = [];
  client.request = (path, body) => {
    requests.push({ path, body });
    return requests.length === 1 ? first.promise : Promise.resolve();
  };
  client.advance(input);
  const oldFlush = client.flush();
  client.accept(snapshot(2));
  client.advance(input);
  first.reject(new Error('network failure'));
  await oldFlush;
  await client.flush();
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1].body.frames.map(frame => frame.lifeId), [2]);
  client.close();
});

test('an old room flush neither blocks nor releases a new room flush', async () => {
  const client = readyClient();
  const oldRequest = deferred();
  const newRequest = deferred();
  const requests = [];
  client.request = (path, body) => {
    requests.push({ path, body });
    return requests.length === 1 ? oldRequest.promise : requests.length === 2 ? newRequest.promise : Promise.resolve();
  };
  client.advance(input);
  const oldFlush = client.flush();
  client.close();
  client.session = { roomCode: 'NEW', playerId: 'player', resumeToken: 'new-token' };
  client.world = { step() {}, player() { return {}; }, dispose() {} };
  client.connected = true;
  client.accept(snapshot(2));
  client.advance(input);
  const newFlush = client.flush();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].path, '/rooms/NEW/inputs');
  oldRequest.resolve();
  await oldFlush;
  client.advance(input);
  await client.flush();
  assert.equal(requests.length, 2);
  newRequest.resolve();
  await newFlush;
  await client.flush();
  assert.equal(requests.length, 3);
  assert.equal(requests[2].path, '/rooms/NEW/inputs');
  client.close();
});

test('leave stops input immediately and drains the captured request before revoking credentials', async () => {
  const client = readyClient(); const held = deferred(); const calls = [];
  client.request = (path, body, options) => { calls.push({ path, options }); return path.endsWith('/inputs') ? held.promise : Promise.resolve(); };
  client.advance(input); const flushing = client.flush();
  const leaving = client.leave(); const duplicate = client.leave();
  assert.equal(client.session, null); assert.equal(client.advance(input), null);
  assert.equal(calls.length, 1);
  held.resolve(); await flushing; await Promise.all([leaving, duplicate]);
  assert.equal(calls.length, 2); assert.equal(calls[1].path, '/rooms/OLD/leave');
  assert.equal(calls[1].options.session.resumeToken, 'token');
});

test('failed input drain rejects leave without revoking membership', async () => {
  const client = readyClient(); const held = deferred(); const calls = [];
  client.request = path => { calls.push(path); return held.promise; };
  client.advance(input); const flushing = client.flush(); const leaving = client.leave();
  held.reject(new Error('network failure')); await flushing;
  await assert.rejects(leaving, /network failure/); assert.deepEqual(calls, ['/rooms/OLD/inputs']);
});

test('leave deadline aborts a stalled input and never sends leave', async () => {
  const client = readyClient(); const held = deferred(); const calls = []; let deadline;
  const original = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...args) => ms === 5000 ? (deadline = fn, 12345) : original(fn, ms, ...args);
  try {
    client.request = (path, body, options) => { calls.push({ path, options }); return held.promise; };
    client.advance(input); const flushing = client.flush(); const leaving = client.leave();
    deadline(); await assert.rejects(leaving, /timed out/);
    assert.equal(calls.length, 1); assert.equal(calls[0].options.signal.aborted, true);
    held.resolve(); await flushing; await Promise.resolve(); assert.equal(calls.length, 1);
  } finally { globalThis.setTimeout = original; }
});

test('old leave and late stream data cannot change a fresh session', async () => {
  const oldFetch = globalThis.fetch; const read = deferred(); const leaveRequest = deferred(); const states = [];
  const client = readyClient(); client.onState = state => states.push(state);
  globalThis.fetch = async () => ({ ok: true, body: { getReader: () => ({ read: () => read.promise }) } });
  client.request = () => leaveRequest.promise;
  try {
    const stream = client.connect(client.generation); await Promise.resolve();
    const leaving = client.leave();
    client.session = { roomCode: 'NEW', playerId: 'player', resumeToken: 'new-token' };
    client.world = { step() {}, player() { return {}; }, dispose() {} }; client.connected = true;
    client.accept(snapshot(2)); const freshState = client.snapshot();
    read.resolve({ value: new TextEncoder().encode(`data: ${JSON.stringify(snapshot(1))}\n\n`), done: false });
    await stream; leaveRequest.resolve(); await leaving;
    assert.equal(client.session.roomCode, 'NEW'); assert.equal(client.snapshot(), freshState); assert.equal(states.length, 1);
  } finally { client.close(); globalThis.fetch = oldFetch; }
});

test('leave deadline aborts a stalled leave request without an input', async () => {
  const client = readyClient(); const held = deferred(); let deadline, signal;
  const original = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...args) => ms === 5000 ? (deadline = fn, 12345) : original(fn, ms, ...args);
  try {
    client.request = (path, body, options) => { signal = options.signal; return held.promise; };
    const leaving = client.leave(); deadline();
    await assert.rejects(leaving, /timed out/); assert.equal(signal.aborted, true);
    held.resolve();
  } finally { globalThis.setTimeout = original; }
});
