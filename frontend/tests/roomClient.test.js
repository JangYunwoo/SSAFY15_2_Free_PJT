import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomClient, applyRoomMessage, roomActive, roomSocketUrl } from '../src/game/roomClient.js';
import { createRoomLobby } from '../src/game/roomLobby.js';

// 손으로 여닫는 가짜 WebSocket
class FakeSocket {
  static all = [];
  constructor(url) { this.url = url; this.readyState = 1; this.sent = []; this.closed = false; FakeSocket.all.push(this); }
  send(text) { this.sent.push(JSON.parse(text)); }
  close() { this.closed = true; this.readyState = 3; }
  push(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
  drop() { this.readyState = 3; this.onclose?.(); }
}

function fakeTimers() {
  const pending = [];
  return {
    setTimeout: (fn, ms) => { const t = { fn, ms }; pending.push(t); return t; },
    clearTimeout: (t) => { const i = pending.indexOf(t); if (i >= 0) pending.splice(i, 1); },
    run: () => { const due = pending.splice(0); due.forEach((t) => t.fn()); return due.map((t) => t.ms); },
    pending,
  };
}

const A = 'aaaa', B = 'bbbb';
const room = (patch = {}) => ({
  roomId: 'r1', name: '방', status: 'WAITING', serverNow: Date.now(), maxPlayers: 4, minPlayers: 2,
  players: [{ playerId: A, nickname: '가', score: 0, ready: false }, { playerId: B, nickname: '나', score: 0, ready: false }],
  ...patch,
});

function client(on = {}) {
  FakeSocket.all = [];
  const timers = fakeTimers();
  const c = new RoomClient('r1', on, { WebSocket: FakeSocket, url: 'ws://x/ws/v1/rooms/r1', ...timers });
  return { c, timers, ws: () => FakeSocket.all.at(-1) };
}

test('socket url follows page protocol and api base', () => {
  assert.equal(roomSocketUrl('r1', { protocol: 'https:', host: 'seoul.island' }, ''), 'wss://seoul.island/ws/v1/rooms/r1');
  assert.equal(roomSocketUrl('r1', { protocol: 'http:', host: 'localhost:5173' }, ''), 'ws://localhost:5173/ws/v1/rooms/r1');
  assert.equal(roomSocketUrl('r1', null, 'https://api.example/'), 'wss://api.example/ws/v1/rooms/r1');
});

test('room state comes only from server messages; scores update from hit events', () => {
  let r = applyRoomMessage(null, { t: 'welcome', you: A, room: room() });
  assert.equal(r.status, 'WAITING');
  r = applyRoomMessage(r, { t: 'hit', by: A, hole: 3, bugId: 1, points: 3, score: 3, scores: { [A]: 3, [B]: 0 } });
  assert.deepEqual(r.players.map((p) => p.score), [3, 0]);
  assert.equal(applyRoomMessage(r, { t: 'score', score: 9999 }), r, 'unknown messages are ignored');
  assert.equal(roomActive(r), true);
  assert.equal(roomActive({ status: 'FINISHED' }), false);
});

test('client sends only whack inputs and tracks server clock offset', () => {
  const { c, ws } = client();
  ws().push({ t: 'welcome', you: A, room: room({ serverNow: Date.now() + 5000 }) });
  assert.equal(c.me, A);
  assert.ok(Math.abs(c.serverNow() - (Date.now() + 5000)) < 200);
  c.whack(4);
  assert.deepEqual(ws().sent, [{ t: 'whack', hole: 4 }]);
});

test('client reconnects with backoff while the room is active and gets a fresh snapshot', () => {
  const rooms = [];
  const { c, timers, ws } = client({ room: (r) => rooms.push(r) });
  ws().push({ t: 'welcome', you: A, room: room({ status: 'PLAYING', startAt: 1, endsAt: 2 }) });
  ws().drop();
  assert.equal(c.connected, false);
  assert.deepEqual(timers.run(), [1000]);
  assert.equal(FakeSocket.all.length, 2, 'opened a new socket');
  ws().drop();
  assert.deepEqual(timers.run(), [2000], 'backs off while it keeps failing');
  ws().push({ t: 'welcome', you: A, room: room({ status: 'PLAYING', bugs: [{ id: 7, hole: 2 }] }) });
  assert.equal(c.connected, true);
  assert.deepEqual(rooms.at(-1).bugs, [{ id: 7, hole: 2 }]);
});

test('client stops reconnecting once the room has ended or server says bye', () => {
  const closed = [];
  const { c, timers, ws } = client({ closed: (reason) => closed.push(reason) });
  ws().push({ t: 'welcome', you: A, room: room({ status: 'PLAYING' }) });
  ws().push({ t: 'end', room: room({ status: 'FINISHED', results: [] }) });
  ws().drop();
  assert.equal(timers.pending.length, 0);

  const second = client({ closed: (reason) => closed.push(reason) });
  second.ws().push({ t: 'bye', reason: 'duplicate', message: '다른 창' });
  assert.deepEqual(closed, ['duplicate']);
  assert.equal(second.ws().closed, true);
  assert.equal(second.timers.pending.length, 0);
  c.stop();
});

test('two clients applying the same server stream end with the same room state', () => {
  const a = client(); const sa = a.ws();
  const b = client(); const sb = b.ws();
  const stream = [
    { t: 'start', room: room({ status: 'PLAYING', startAt: 10, endsAt: 20 }) },
    { t: 'bug', id: 1, hole: 0, kind: 'worm', spawnAt: 11, goneAt: 12 },
    { t: 'hit', by: B, hole: 0, bugId: 1, points: 1, score: 1, scores: { [A]: 0, [B]: 1 } },
    { t: 'miss', by: A, hole: 1, score: 0, scores: { [A]: 0, [B]: 1 } },
  ];
  sa.push({ t: 'welcome', you: A, room: room() });
  sb.push({ t: 'welcome', you: B, room: room() });
  for (const m of stream) { sa.push(m); sb.push(m); }
  const strip = ({ receivedAt, ...r }) => r;
  assert.deepEqual(strip(a.c.room), strip(b.c.room));
  assert.deepEqual(a.c.room.players.map((p) => p.score), [0, 1]);
});

// ---------- 로비 ----------

function lobbySetup(apiPatch = {}) {
  const calls = [];
  const clients = [];
  const api = {
    mine: async () => null,
    list: async () => ({ items: [{ roomId: 'r9', name: '열린 방', status: 'WAITING', playerCount: 1, maxPlayers: 4 }] }),
    create: async () => room(),
    join: async (id) => room({ roomId: id }),
    leave: async (id) => { calls.push(['leave', id]); return room({ status: 'CANCELLED' }); },
    ready: async (id, on) => { calls.push(['ready', id, on]); return room({ status: on ? 'READY' : 'WAITING' }); },
    ...apiPatch,
  };
  const states = [], messages = [];
  const lobby = createRoomLobby({
    api,
    makeClient: (roomId, on) => { const c = { roomId, on, me: A, room: null, stopped: false, stop() { this.stopped = true; } }; clients.push(c); return c; },
    onState: (s) => states.push(s),
    onMessage: (m) => messages.push(m),
  });
  return { lobby, calls, clients, states, messages };
}

test('opening the lobby resumes the room the server says I am in (refresh / re-login)', async () => {
  const { lobby, clients } = lobbySetup({ mine: async () => room({ roomId: 'r5', status: 'PLAYING' }) });
  await lobby.open();
  assert.equal(lobby.state.view, 'room');
  assert.equal(clients[0].roomId, 'r5');
});

test('opening the lobby without a room lists open rooms; create and join attach one socket', async () => {
  const { lobby, clients } = lobbySetup();
  await lobby.open();
  assert.equal(lobby.state.view, 'list');
  assert.equal(lobby.state.list[0].roomId, 'r9');
  await lobby.join('r9');
  assert.equal(clients.length, 1);
  assert.equal(lobby.state.room.roomId, 'r9');
});

test('leave stops the socket, calls the server and goes back to the list', async () => {
  const { lobby, clients, calls } = lobbySetup();
  await lobby.create();
  await lobby.ready(true);
  await lobby.leave();
  assert.equal(clients[0].stopped, true);
  assert.deepEqual(calls, [['ready', 'r1', true], ['leave', 'r1']]);
  assert.equal(lobby.state.view, 'list');
});

test('server errors are shown and do not leave the lobby busy', async () => {
  const { lobby } = lobbySetup({ join: async () => { throw Object.assign(new Error('방이 꽉 찼어요'), { status: 409, code: 'ROOM_FULL' }); } });
  await lobby.join('r9');
  assert.equal(lobby.state.error, '방이 꽉 찼어요');
  assert.equal(lobby.state.busy, false);
});

test('reset on logout drops the socket and ignores late messages from the old room', async () => {
  const { lobby, clients, messages } = lobbySetup();
  await lobby.create();
  const old = clients[0];
  lobby.reset();
  assert.equal(old.stopped, true);
  old.on.message({ t: 'reward', reward: 40 });
  old.on.room(room({ status: 'PLAYING' }));
  assert.deepEqual(messages, []);
  assert.equal(lobby.state.room, null);
});
