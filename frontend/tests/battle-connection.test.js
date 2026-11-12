import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomSocket, ROOM_CLOSE_FINAL } from '../src/net/RoomSocket.js';
import { BattleClient } from '../src/game/minigames/battleClient.js';

function clock() {
  let time = 0;
  const pending = new Map();
  return {
    now: () => time,
    pending,
    timers: {
      setTimeout(callback, delay) { pending.set(callback, time + delay); return callback; },
      clearTimeout(callback) { pending.delete(callback); },
    },
    jump(ms) { time += ms; },
    advance(ms) {
      const target = time + ms;
      for (;;) {
        const next = [...pending].sort((a, b) => a[1] - b[1])[0];
        if (!next || next[1] > target) break;
        time = Math.max(time, next[1]); pending.delete(next[0]); next[0]();
      }
      time = target;
    },
  };
}

function socketHarness(readyState = 1) {
  const sockets = [];
  class Socket {
    readyState = readyState;
    sent = [];
    constructor(url) { this.url = url; sockets.push(this); }
    send(value) { this.sent.push(JSON.parse(value)); }
    close() { this.readyState = 3; this.closed = true; }
    message(value) { this.onmessage?.({ data: JSON.stringify(value) }); }
    drop(code = 1006, reason = '') { this.readyState = 3; this.onclose?.({ code, reason }); }
  }
  return { Socket, sockets };
}

function transport(options = {}) {
  const time = clock(), { Socket, sockets } = socketHarness(options.readyState), statuses = [], ends = [], messages = [];
  let account = 1;
  const net = new RoomSocket({
    Socket, timers: time.timers, now: time.now, current: () => account === 1,
    url: id => `ws://test/${id}`, base: () => 'wss://test',
    stateTimeoutMs: 5000, reconnectMs: 30_000, backoffMs: 500,
    onStatus: status => statuses.push(status), onEnd: (message, code) => ends.push([message, code]),
    onMessage: message => { messages.push(message); if (message.room) net.online(); }, ...options,
  });
  return { net, sockets, statuses, ends, messages, time, changeAccount() { account++; } };
}

const room = (id = 'room', ack = 6) => ({ id, you: 'me', rosterVersion: 1, players: [{ id: 'me', ack, art: {} }] });

function battle() {
  const time = clock(), { Socket, sockets } = socketHarness(), statuses = [], errors = [], updates = [], messages = [], calls = [];
  let account = 1;
  const client = new BattleClient({
    Socket, timers: time.timers, now: time.now, epoch: () => account, url: id => `ws://test/battle/${id}`,
    request: async (...args) => { calls.push(args); return room(); },
    onStatus: status => statuses.push(status), onError: error => errors.push(error),
    onRoom: value => updates.push(value), onMessage: message => messages.push(message),
  });
  return { client, sockets, statuses, errors, updates, messages, calls, time, changeAccount() { account++; } };
}

test('an OPEN battle connection with no room state expires and retries the same routed room', () => {
  const h = transport(); h.net.connect('room', '/ws/blue/battle/room');
  const first = h.sockets[0]; first.message({ t: 'welcome', room: { id: 'room' } });
  h.time.advance(4999); assert.equal(h.net.connected, true);
  h.time.advance(1);
  assert.equal(first.closed, true);
  assert.equal(h.net.connected, false);
  assert.equal(h.statuses.at(-1), 'offline');
  h.time.advance(500);
  assert.equal(h.sockets[1].url, 'wss://test/ws/blue/battle/room');
});

test('an initially CONNECTING battle connection ends within the initial thirty-second budget', () => {
  const h = transport({ readyState: 0 }); h.net.connect('room');
  h.time.advance(29_999); assert.equal(h.ends.length, 0);
  h.time.advance(1);
  assert.deepEqual(h.ends, [['재접속 시간이 끝났어요.', 1006]]);
  assert.equal(h.net.want, false);
  assert.equal(h.net.socket, null);
  assert.equal(h.time.pending.size, 0);
});

test('an OPEN socket without its first snapshot shares the initial thirty-second budget', () => {
  const h = transport(); h.net.connect('room');
  h.net.send({ t: 'input' }); assert.deepEqual(h.sockets[0].sent, []);
  h.time.advance(30_000);
  assert.equal(h.ends.length, 1); assert.equal(h.time.pending.size, 0);
  assert.ok(h.sockets.every(socket => socket.closed));
  h.time.advance(60_000); assert.equal(h.ends.length, 1);
});

test('healthy state extends the silence deadline and clears the initial connection budget', () => {
  const h = transport(); h.net.connect('room');
  const socket = h.sockets[0];
  for (let i = 0; i < 8; i++) {
    h.time.advance(4999); socket.message({ t: 'state', room: { id: 'room' } });
    h.net.send({ t: 'input', seq: i });
  }
  assert.equal(socket.sent.length, 8); assert.equal(h.sockets.length, 1); assert.equal(h.ends.length, 0);
  h.time.advance(4999); assert.equal(h.net.connected, true);
  h.time.advance(1); assert.equal(h.net.connected, false);
});

test('recovery attempts that remain CONNECTING cannot extend an established connection budget', () => {
  const h = transport({ readyState: 0 }); h.net.connect('room');
  h.sockets[0].readyState = 1; h.sockets[0].message({ t: 'welcome', room: { id: 'room' } });
  h.time.advance(1000); h.sockets[0].drop();
  h.time.advance(29_999); assert.equal(h.ends.length, 0);
  h.time.advance(1);
  assert.equal(h.ends.length, 1); assert.equal(h.time.pending.size, 0);
  assert.ok(h.sockets.every(socket => socket.closed));
});

test('same-room state just before the recovery horizon restores sends and gives later loss a new budget', () => {
  const h = transport(); h.net.connect('room');
  h.sockets[0].message({ t: 'welcome', room: { id: 'room' } }); h.sockets[0].drop();
  h.time.advance(29_999);
  const recovered = h.sockets.at(-1); recovered.message({ t: 'welcome', room: { id: 'room' } });
  h.net.send({ t: 'input' }); assert.deepEqual(recovered.sent, [{ t: 'input' }]);
  recovered.drop(); h.time.advance(29_999); assert.equal(h.ends.length, 0);
  h.time.advance(1); assert.equal(h.ends.length, 1);
});

test('a recovery horizon also expires while the client is waiting in backoff', () => {
  const h = transport({ backoffMs: 60_000, maxBackoffMs: 60_000 }); h.net.connect('room');
  h.sockets[0].drop(); h.time.advance(30_000);
  assert.equal(h.ends.length, 1); assert.equal(h.sockets.length, 1); assert.equal(h.time.pending.size, 0);
});

test('absolute deadlines reject sends, online and room messages even when timers have not run', () => {
  for (const event of ['send', 'online', 'message', 'close', 'open', 'error']) {
    const h = transport(); h.net.connect('room'); const socket = h.sockets[0];
    socket.message({ t: 'welcome', room: { id: 'room' } }); h.time.jump(5000);
    if (event === 'send') h.net.send({ t: 'input' });
    else if (event === 'online') assert.equal(h.net.online(), false);
    else if (event === 'message') socket.message({ t: 'state', room: { id: 'room' } });
    else if (event === 'close') socket.drop();
    else socket[`on${event}`]();
    assert.equal(socket.closed, true, event); assert.equal(h.net.connected, false, event);
    assert.deepEqual(socket.sent, [], event); assert.equal(h.messages.length, 1, event);
    assert.equal(h.statuses.at(-1), 'offline', event);
  }
});

test('delayed timers do not extend the initial horizon or the elapsed silence recovery horizon', () => {
  for (const established of [false, true]) {
    for (const event of ['send', 'online', 'message', 'timer']) {
      const h = transport(); h.net.connect('room'); const socket = h.sockets[0];
      if (established) socket.message({ t: 'welcome', room: { id: 'room' } });
      const callback = [...h.time.pending.keys()][0];
      h.time.jump(established ? 35_000 : 30_000);
      if (event === 'send') h.net.send({ t: 'input' });
      else if (event === 'online') assert.equal(h.net.online(), false);
      else if (event === 'message') socket.message({ t: 'state', room: { id: 'room' } });
      else { h.time.pending.delete(callback); callback(); }
      assert.equal(h.ends.length, 1, `${established} ${event}`); assert.equal(h.net.want, false);
      assert.equal(h.time.pending.size, 0); assert.deepEqual(socket.sent, []);
    }
  }
});

test('an old snapshot timer cannot expire a newer healthy snapshot', () => {
  const h = transport(); h.net.connect('room'); const socket = h.sockets[0];
  socket.message({ t: 'welcome', room: { id: 'room' } }); const oldTimer = [...h.time.pending.keys()][0];
  h.time.advance(4000); socket.message({ t: 'state', room: { id: 'room' } });
  h.time.advance(1000); oldTimer();
  assert.equal(h.net.connected, true); assert.equal(h.sockets.length, 1); assert.equal(h.ends.length, 0);
});

test('stale socket callbacks and timers cannot change a replacement connection', () => {
  const h = transport(); h.net.connect('room'); const socket = h.sockets[0];
  const callbacks = { message: socket.onmessage, close: socket.onclose, open: socket.onopen, error: socket.onerror };
  const deadline = [...h.time.pending.keys()][0];
  h.time.advance(5000); const retry = [...h.time.pending].find(([, dueAt]) => dueAt === 5500)[0];
  h.time.advance(500); const replacement = h.sockets[1];
  replacement.message({ t: 'welcome', room: { id: 'room' } });
  const statuses = [...h.statuses], messages = [...h.messages];
  callbacks.message({ data: JSON.stringify({ t: 'state', room: { id: 'old' } }) });
  callbacks.close({ code: 4009 }); callbacks.open(); callbacks.error(); deadline(); retry();
  assert.equal(h.net.socket, replacement); assert.equal(h.net.connected, true);
  assert.deepEqual(h.statuses, statuses); assert.deepEqual(h.messages, messages); assert.equal(h.ends.length, 0);
  assert.equal(h.sockets.length, 2);
});

test('each final close code ends once during first connection, healthy play or recovery', () => {
  for (const stage of ['first', 'healthy', 'recovery']) {
    for (const code of ROOM_CLOSE_FINAL) {
      const h = transport({ messages: { takeover: 'takeover', ended: reason => `ended ${reason}` } }); h.net.connect('room');
      if (stage !== 'first') h.sockets[0].message({ t: 'welcome', room: { id: 'room' } });
      if (stage === 'recovery') { h.sockets[0].drop(); h.time.advance(500); }
      const socket = h.sockets.at(-1), close = socket.onclose, timers = [...h.time.pending.keys()];
      socket.drop(code, 'bye'); close({ code }); for (const timer of timers) timer(); h.time.advance(60_000);
      assert.deepEqual(h.ends, [[code === 4009 ? 'takeover' : 'ended bye', code]]);
      assert.equal(h.net.want, false); assert.equal(h.time.pending.size, 0);
    }
  }
});

test('account invalidation closes silently on socket events, send and either pending timer', () => {
  for (const event of ['message', 'close', 'open', 'error', 'send', 'deadline', 'retry']) {
    const h = transport(); h.net.connect('room'); const socket = h.sockets[0];
    if (event === 'retry') socket.drop();
    const before = [...h.statuses]; h.changeAccount();
    if (event === 'message') socket.message({ t: 'state', room: { id: 'room' } });
    else if (event === 'close') socket.drop(4009);
    else if (event === 'open' || event === 'error') socket[`on${event}`]();
    else if (event === 'send') h.net.send({ t: 'input' });
    else h.time.advance(event === 'retry' ? 500 : 5000);
    assert.equal(h.net.want, false, event); assert.equal(h.net.socket, null, event);
    assert.equal(h.time.pending.size, 0, event); assert.deepEqual(h.statuses, before, event);
    assert.deepEqual(h.ends, [], event); assert.deepEqual(h.messages, [], event);
  }
});

test('explicit close cancels active or backoff timers and old callbacks cannot reopen', () => {
  for (const backoff of [false, true]) {
    const h = transport(); h.net.connect('room'); const socket = h.sockets[0], message = socket.onmessage;
    if (backoff) socket.drop();
    const timers = [...h.time.pending.keys()], statuses = [...h.statuses];
    h.net.close(); h.net.close(); for (const timer of timers) timer();
    message({ data: JSON.stringify({ t: 'welcome', room: { id: 'room' } }) }); h.time.advance(60_000);
    assert.equal(h.sockets.length, 1); assert.equal(h.time.pending.size, 0);
    assert.deepEqual(h.statuses, statuses); assert.deepEqual(h.ends, []); assert.deepEqual(h.messages, []);
  }
});

test('explicit connect replaces old sockets and retries for opted-in and legacy games', () => {
  for (const stateTimeoutMs of [0, 5000]) {
    for (const backoff of [false, true]) {
      const h = transport({ stateTimeoutMs }); h.net.connect('old'); const old = h.sockets[0], oldMessage = old.onmessage;
      if (backoff) old.drop();
      const timers = [...h.time.pending.keys()]; h.net.connect('new', '/ws/green/game/new');
      const replacement = h.sockets[1]; for (const timer of timers) timer();
      oldMessage({ data: JSON.stringify({ t: 'welcome', room: { id: 'old' } }) });
      assert.equal(old.closed, true); assert.equal(old.onmessage, null); assert.equal(old.onclose, null);
      assert.equal(h.net.socket, replacement); assert.equal(replacement.url, 'wss://test/ws/green/game/new');
      assert.deepEqual(h.messages, []); assert.equal(h.sockets.length, 2);
      if (stateTimeoutMs) replacement.message({ t: 'welcome', room: { id: 'new' } });
      h.net.send({ t: 'input' }); assert.deepEqual(replacement.sent, [{ t: 'input' }]);
      h.net.close(); assert.equal(h.time.pending.size, 0);
    }
  }
});

test('disabled or invalid state timeout keeps legacy OPEN sends and event-driven retry policy', () => {
  for (const stateTimeoutMs of [undefined, 0, -1, NaN, Infinity]) {
    const h = transport({ stateTimeoutMs }); h.net.connect('room'); const socket = h.sockets[0];
    assert.equal(h.time.pending.size, 0); h.net.send({ t: 'ready' });
    h.time.advance(60_000); assert.equal(h.net.connected, true); assert.deepEqual(socket.sent, [{ t: 'ready' }]);
    assert.deepEqual(h.statuses, ['connecting']); socket.drop();
    h.time.advance(499); assert.equal(h.sockets.length, 1);
    h.time.advance(1); assert.equal(h.sockets.length, 2); assert.equal(h.time.pending.size, 0);
    h.time.advance(60_000); assert.equal(h.ends.length, 0);
    h.sockets[1].drop(); assert.equal(h.ends.length, 1);
  }
});

test('battle REST entry cannot authorize input, actions or chat before the socket welcome', async () => {
  const h = battle(); await h.client.create({}); const socket = h.sockets[0];
  const discardedSequence = h.client.input({ x: 1 }); h.client.action('reload'); h.client.chat('before');
  assert.deepEqual(socket.sent, []); assert.deepEqual(h.statuses, ['connecting']);
  socket.message({ t: 'welcome', room: room(), shotInputSequences: true });
  const sequence = h.client.input({ x: 0 }); h.client.action('reload'); h.client.chat('after');
  assert.equal(sequence, discardedSequence + 1); assert.equal(h.client.shotInputSequences, true);
  assert.deepEqual(socket.sent, [{ t: 'input', x: 0, seq: sequence }, { t: 'action', kind: 'reload', target: -1 }, { t: 'chat', text: 'after' }]);
  await h.client.leave(); assert.equal(h.time.pending.size, 0);
});

test('battle only confirms matching valid socket snapshots and confirms before requesting a roster', () => {
  const h = battle(); h.client.connect(room()); const socket = h.sockets[0];
  h.time.advance(4000);
  for (const packet of [null, 7, { t: 'state', room: room('other') }, { t: 'state', room: { id: 'room' } },
    { t: 'state', room: { ...room(), players: [null] } }, { t: 'state', room: { ...room(), players: [4] } },
    { t: 'state', room: { ...room(), players: [{}] } }, { t: 'chat', room: room() }]) socket.message(packet);
  socket.onmessage({ data: '{' }); socket.message({ t: 'chat', message: { text: 'hello' } });
  assert.equal(h.updates.length, 1); assert.deepEqual(h.statuses, ['connecting']); assert.equal(h.messages.length, 1);
  h.time.advance(1000); assert.equal(socket.closed, true);
  h.time.advance(500); const recovered = h.sockets[1];
  recovered.message({ t: 'state', room: { ...room('room', 20), rosterVersion: 2 } });
  assert.equal(h.statuses.at(-1), 'online'); assert.deepEqual(recovered.sent, [{ t: 'roster' }]);
  assert.equal(h.client.input({ x: 1 }), 21); assert.equal(h.updates.at(-1).players[0].ack, 20);
  h.client.close();
});

test('battle chat and REST snapshots cannot keep a healthy socket alive without authoritative room state', () => {
  const h = battle(); h.client.connect(room()); const socket = h.sockets[0];
  socket.message({ t: 'welcome', room: room() }); h.time.advance(4000);
  socket.message({ t: 'chat', message: { text: 'still here' } }); h.client.accept({ t: 'welcome', room: room() });
  h.time.advance(1000); assert.equal(socket.closed, true); assert.equal(h.statuses.at(-1), 'offline');
  h.client.close();
});

test('battle recovery drops input, action and chat without replaying them on same-room welcome', () => {
  const h = battle(); h.client.connect(room()); const socket = h.sockets[0];
  socket.message({ t: 'welcome', room: room() }); h.time.advance(5000);
  h.client.input({ x: 1 }); h.client.action('reload'); h.client.chat('offline');
  h.time.advance(500); const recovered = h.sockets[1];
  h.client.input({ x: 1 }); h.client.action('reload'); h.client.chat('awaiting');
  recovered.message({ t: 'welcome', room: room('room', 25) });
  assert.deepEqual(recovered.sent, []); assert.equal(h.calls.length, 0); assert.equal(h.client.room.id, 'room');
  assert.equal(h.client.input({ x: 0 }), 26); assert.equal(recovered.sent.length, 1);
  h.client.close();
});

test('battle leave cancels active and recovery deadlines and releases the original room', async () => {
  for (const backoff of [false, true]) {
    const h = battle(); h.client.connect(room('original')); const socket = h.sockets[0];
    socket.message({ t: 'welcome', room: room('original') }); if (backoff) socket.drop();
    const callbacks = [...h.time.pending.keys()]; await h.client.leave(); for (const callback of callbacks) callback();
    h.time.advance(60_000);
    assert.deepEqual(h.calls, [['POST', '/survival/battle/rooms/original/leave', {}]]);
    assert.equal(h.client.room, null); assert.equal(h.client.socket, null); assert.equal(h.sockets.length, 1);
    assert.equal(h.time.pending.size, 0); assert.deepEqual(h.errors, []);
  }
});

test('battle room replacement cannot send to the old room during the new REST room callback', () => {
  const h = battle(); h.client.connect(room('old')); const old = h.sockets[0];
  old.message({ t: 'welcome', room: room('old') });
  h.client.onRoom = () => h.client.action('reload'); h.client.connect(room('new'));
  assert.equal(old.closed, true); assert.deepEqual(old.sent, []); assert.deepEqual(h.sockets[1].sent, []);
  h.sockets[1].message({ t: 'welcome', room: room('new') }); assert.equal(h.sockets[1].sent.length, 1);
  h.client.close();
});

test('battle loading keeps the lobby socket through a long main-thread freeze, then resumes the same room', () => {
  const h = battle(); h.client.connect(room()); const socket = h.sockets[0];
  socket.message({ t: 'state', room: { ...room(), phase: 'loading' } });
  h.time.advance(19_999); assert.equal(socket.closed, undefined); assert.equal(h.client.net.connected, true);
  h.time.advance(1); assert.equal(socket.closed, true);
  h.time.advance(500); const recovered = h.sockets[1];
  assert.equal(recovered.url, 'ws://test/battle/room');
  recovered.message({ t: 'welcome', room: { ...room(), phase: 'waiting' } });
  h.time.advance(4999); assert.equal(recovered.closed, undefined);
  h.time.advance(1); assert.equal(recovered.closed, true);
  h.client.close();
});
