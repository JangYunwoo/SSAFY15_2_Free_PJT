import test from 'node:test';
import assert from 'node:assert/strict';
import {
  battleNetworkInput,
  createBattleNetworkStats,
  expandBattleNetworkMix,
  parseBattleNetworkMix,
  runBattleNetworkRoom,
  validateBattleNetworkOptions,
} from '../../tools/perf/battle-network.mjs';

function users(visibility = 'private', count = 8) {
  return Array.from({ length: count }, (_, i) => ({ cookie: `cookie-${i}`, visibility }));
}

function apiWith({ failJoin = -1, returnedWs } = {}) {
  const calls = [];
  const api = async (method, path, cookie, body) => {
    calls.push({ method, path, cookie, body });
    if (path.endsWith('/rooms')) return { status: 200, json: { id: 'room-1', you: 'player-0', joinCode: 'ABC234', ws: returnedWs } };
    if (path.endsWith('/join')) {
      const index = Number(cookie.split('-')[1]);
      if (index === failJoin) return { status: 409, json: { code: 'ROOM_FULL' } };
      return { status: 200, json: { id: 'room-1', you: `player-${index}` } };
    }
    return { status: 200, json: { ok: true } };
  };
  return { api, calls };
}

function immediateIntervals() {
  let serial = 0;
  const cancelled = new Set();
  return {
    setEvery(fn) { const id = ++serial; queueMicrotask(() => { if (!cancelled.has(id)) fn(); }); return id; },
    clearEvery(id) { cancelled.add(id); },
  };
}

function socketServer({ failConnect = -1, failSendCookie = '', denyAfterStart = false, deadAfterStart = false, silentClose = false } = {}) {
  const sockets = [];
  const factory = (url, options) => {
    const cookie = options.headers.Cookie;
    const index = Number(cookie.split('-')[1]);
    if (index === failConnect) throw new Error('connect failed');
    const socket = {
      cookie, url, sent: [], __closed: false,
      send(text) {
        const message = JSON.parse(text);
        if (cookie === failSendCookie && message.t === 'input') throw new Error('send failed');
        this.sent.push(message);
        if (message.t === 'start') queueMicrotask(() => {
          if (denyAfterStart || deadAfterStart) {
            for (let i = 0; i < sockets.length; i++) {
              const room = { you: `player-${i}`, players: [{ id: `player-${i}`, ack: 1, alive: !deadAfterStart }], phase: deadAfterStart ? 'playing' : 'countdown' };
              sockets[i].onmessage?.({ data: JSON.stringify({ t: 'state', room }) });
            }
            if (denyAfterStart) sockets[0].onmessage?.({ data: JSON.stringify({ t: 'denied', message: 'not actionable' }) });
            return;
          }
          for (let i = 0; i < sockets.length; i++) {
            const room = { you: `player-${i}`, players: [{ id: `player-${i}`, ack: 1 }], phase: 'countdown' };
            sockets[i].onmessage?.({ data: JSON.stringify({ t: 'state', room }) });
          }
          for (let i = 0; i < sockets.length; i++) {
            const room = { you: `player-${i}`, players: [{ id: `player-${i}`, ack: 1 }], phase: 'finished' };
            sockets[i].onmessage?.({ data: JSON.stringify({ t: 'state', room }) });
          }
        });
      },
      close(code = 1000) {
        if (this.__closed) return;
        if (silentClose) return;
        this.__closed = true;
        this.onclose?.({ code });
      },
    };
    sockets.push(socket);
    queueMicrotask(() => socket.onopen?.());
    return socket;
  };
  return { factory, sockets };
}

async function run(options = {}) {
  const count = options.players ?? 8;
  const gameMode = options.gameMode ?? 'solo';
  const teamOnePlayers = options.teamOnePlayers ?? 0;
  const stats = createBattleNetworkStats(1, count, gameMode, teamOnePlayers);
  const invalid = [];
  const apiState = apiWith(options);
  const server = socketServer(options);
  const intervals = immediateIntervals();
  await runBattleNetworkRoom({
    index: 0, users: users(options.visibility, count), api: apiState.api, wsBase: 'ws://example.test', running: () => true,
    invalidate: (reason) => invalid.push(reason), stats, socketFactory: server.factory,
    gameMode, teamOnePlayers,
    setEvery: intervals.setEvery, clearEvery: intervals.clearEvery,
    ...(options.setAfter ? { setAfter: options.setAfter, clearAfter: () => {} } : {}),
  });
  return { stats, invalid, apiState, server };
}

test('battle network room uses eight accounts, starts, exchanges state, and cleans up', async () => {
  const { stats, invalid, apiState, server } = await run();
  assert.deepEqual(invalid, []);
  assert.equal(stats.created, 1);
  assert.equal(stats.connectionsOpened, 8);
  assert.equal(stats.started, 1);
  assert.equal(stats.finished, 1);
  assert.equal(stats.stateMessages, 16);
  assert.ok(stats.bytes > 0);
  assert.ok(stats.ackedInputs > 0);
  assert.equal(apiState.calls.filter((call) => call.path.endsWith('/join')).length, 7);
  assert.ok(apiState.calls.filter((call) => call.path.endsWith('/join')).every((call) => call.path === '/api/v1/survival/battle/join' && call.body.code === 'ABC234'));
  assert.equal(apiState.calls.filter((call) => call.path.endsWith('/leave')).length, 8);
  assert.ok(server.sockets.every((socket) => socket.sent.some((message) => message.t === 'ready')));
  assert.ok(server.sockets.every((socket) => socket.sent.some((message) => message.t === 'input')));
});

test('public battle network room joins by room id', async () => {
  const { invalid, apiState } = await run({ visibility: 'public' });
  assert.deepEqual(invalid, []);
  const joins = apiState.calls.filter((call) => call.path.endsWith('/join'));
  assert.equal(joins.length, 7);
  assert.ok(joins.every((call) => call.path === '/api/v1/survival/battle/rooms/room-1/join' && call.body.code === undefined));
});

test('battle network uses server-provided color-pinned websocket path', async () => {
  const { invalid, server } = await run({ returnedWs: '/ws/green/battle/room-1' });
  assert.deepEqual(invalid, []);
  assert.ok(server.sockets.every((socket) => socket.url === 'ws://example.test/ws/green/battle/room-1'));
});

test('battle network settles when a websocket omits its close event', async () => {
  const { invalid, stats } = await run({
    silentClose: true,
    setAfter: (fn) => { queueMicrotask(fn); return 1; },
  });
  assert.deepEqual(invalid, []);
  assert.equal(stats.finished, 1);
});

test('team room supports 1v1, 2v2, and asymmetric 1v3 assignments', async () => {
  for (const [players, teamOnePlayers] of [[2, 1], [4, 2], [4, 1]]) {
    const { stats, invalid, apiState, server } = await run({ players, gameMode: 'team', teamOnePlayers });
    assert.deepEqual(invalid, []);
    assert.equal(stats.accounts, players);
    assert.equal(stats.connectionsOpened, players);
    assert.equal(apiState.calls[0].body.gameMode, 'team');
    assert.deepEqual(server.sockets.map((socket) => socket.sent.find((message) => message.t === 'team')?.team),
      Array.from({ length: players }, (_, index) => index < teamOnePlayers ? 1 : 2));
  }
});

test('active-room denial recycles all clients without invalidating the run', async () => {
  const { stats, invalid, server } = await run({ denyAfterStart: true });
  assert.deepEqual(invalid, []);
  assert.equal(stats.recycled, 1);
  assert.equal(stats.failed, 0);
  assert.ok(server.sockets.every((socket) => socket.__closed));
});

test('player death recycles room so combat load can be restored', async () => {
  const { stats, invalid, server } = await run({ deadAfterStart: true });
  assert.deepEqual(invalid, []);
  assert.equal(stats.recycled, 1);
  assert.equal(stats.failed, 0);
  assert.ok(server.sockets.every((socket) => socket.__closed));
});

test('participant failure invalidates run before opening sockets', async () => {
  const { stats, invalid, server } = await run({ failJoin: 4 });
  assert.equal(stats.apiFailures, 1);
  assert.match(invalid[0], /participant 5 join failed/);
  assert.equal(server.sockets.length, 0);
});

test('connection failure invalidates run and closes partial room', async () => {
  const { stats, invalid, server } = await run({ failConnect: 4 });
  assert.equal(stats.connectionsFailed, 1);
  assert.match(invalid[0], /participant 5 connect failed/);
  assert.ok(server.sockets.every((socket) => socket.__closed));
});

test('send failure invalidates run and closes all connections', async () => {
  const { stats, invalid, server } = await run({ failSendCookie: 'cookie-0' });
  assert.equal(stats.sendFailures, 1);
  assert.match(invalid[0], /send failed/);
  assert.ok(server.sockets.every((socket) => socket.__closed));
});

test('battle network options and input cover invalid and active paths', () => {
  assert.doesNotThrow(() => validateBattleNetworkOptions(16, 'public', 2, 'team', 1));
  assert.throws(() => validateBattleNetworkOptions(17, 'public'), /0 to 16/);
  assert.throws(() => validateBattleNetworkOptions(1, 'friends'), /public or private/);
  assert.throws(() => validateBattleNetworkOptions(1, 'public', 1), /2 to 8/);
  assert.throws(() => validateBattleNetworkOptions(1, 'public', 4, 'squad'), /solo or team/);
  assert.throws(() => validateBattleNetworkOptions(1, 'public', 4, 'team', 4), /at least one player/);
  const input = battleNetworkInput(120, 1_000);
  assert.equal(input.t, 'input');
  assert.equal(input.aim, true);
  assert.equal(input.autoAmmo, true);
});

test('battle network mix parses every team split into concrete room shapes', () => {
  const parsed = parseBattleNetworkMix('1v1=2,1v3=1,4v4=3,1v1=1');
  assert.deepEqual(parsed, [
    { label: '1v1', players: 2, teamOnePlayers: 1, teamTwoPlayers: 1, rooms: 3 },
    { label: '1v3', players: 4, teamOnePlayers: 1, teamTwoPlayers: 3, rooms: 1 },
    { label: '4v4', players: 8, teamOnePlayers: 4, teamTwoPlayers: 4, rooms: 3 },
  ]);
  const rooms = expandBattleNetworkMix(parsed);
  assert.equal(rooms.length, 7);
  assert.deepEqual(rooms.at(-1), { label: '4v4', players: 8, gameMode: 'team', teamOnePlayers: 4 });
});

test('battle network mix rejects malformed, noncanonical, oversized, and over-room inputs', () => {
  assert.throws(() => parseBattleNetworkMix('1v1x2'), /must use/);
  assert.throws(() => parseBattleNetworkMix('3v1=1'), /canonical/);
  assert.throws(() => parseBattleNetworkMix('1v8=1'), /2 to 8/);
  assert.throws(() => parseBattleNetworkMix('1v1=17'), /1 to 16/);
  assert.throws(() => parseBattleNetworkMix('1v1=9,1v2=8'), /must not exceed 16/);
});
