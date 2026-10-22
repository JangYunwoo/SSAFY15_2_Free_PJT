import test from 'node:test';
import assert from 'node:assert/strict';
import { SurvivalClient, survivalSocketUrl } from '../src/game/minigames/survivalClient.js';
import { call, invalidateSession } from '../src/api/v1.js';

const room = (id = 'room') => ({ id, you: 'a', rosterVersion: 1, phase: 'waiting', players: [{ id: 'a', art: { pixels: [1] }, look: { type: 'cat' } }, { id: 'b', art: { pixels: [2] } }] });
function harness(request = async () => room()) {
  const sockets = [], updates = [], statuses = [], errors = [], timers = new Map(), calls = []; let epoch = 1;
  class Socket {
    readyState = 1;
    sent = [];
    constructor(url) { this.url = url; sockets.push(this); }
    send(text) { this.sent.push(JSON.parse(text)); }
    close() { this.readyState = 3; }
    message(value) { this.onmessage?.({ data: JSON.stringify(value) }); }
    disconnect(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
  }
  const client = new SurvivalClient({ Socket, request: (...args) => { calls.push(args); return request(...args); }, url: (id) => `ws://test/${id}`, epoch: () => epoch,
    timers: { setTimeout: (fn, ms) => { timers.set(fn, ms); return fn; }, clearTimeout: (fn) => timers.delete(fn) },
    onRoom: (r) => updates.push(r), onStatus: (s) => statuses.push(s), onError: (e) => errors.push(e) });
  return { client, sockets, updates, statuses, errors, timers, calls, changeAccount: () => epoch++, retry() { const fn = timers.keys().next().value; timers.delete(fn); fn(); } };
}
test('survival socket uses same origin or configured secure backend', () => {
  assert.equal(survivalSocketUrl('abc', {}, { protocol: 'https:', host: 'game.test' }), 'wss://game.test/ws/survival/abc');
  assert.equal(survivalSocketUrl('a b', { VITE_API_BASE: 'https://api.test/' }, {}), 'wss://api.test/ws/survival/a%20b');
});
test('snapshots preserve artwork and request changed roster only once', () => {
  const h = harness(); h.client.connect(room()); const socket = h.sockets[0];
  socket.message({ t: 'state', room: { ...room(), rosterVersion: 2, players: [{ id: 'a', xp: 6 }, { id: 'b', xp: 6 }] } });
  socket.message({ t: 'state', room: { ...room(), rosterVersion: 2, players: [{ id: 'a', xp: 12 }] } });
  assert.deepEqual(socket.sent, [{ t: 'roster' }]); assert.deepEqual(h.updates.at(-1).players[0].art, { pixels: [1] });
  const roster = room(); roster.rosterVersion = 2; roster.players[1].look = { type: 'bear' };
  socket.message({ t: 'roster', room: roster }); assert.deepEqual(h.updates.at(-1).players[1].look, { type: 'bear' });
});
test('unexpected close retries and receives authoritative upgrade deadline again', () => {
  const h = harness(); h.client.connect(room()); h.sockets[0].disconnect(); assert.deepEqual([...h.timers.values()], [500]);
  h.retry(); assert.equal(h.sockets.length, 2); h.sockets[1].message({ t: 'welcome', room: { ...room(), players: [{ id: 'a', state: 'upgrading', upgradeMs: 2100 }] } });
  assert.equal(h.updates.at(-1).players[0].upgradeMs, 2100); assert.equal(h.statuses.at(-1), 'online');
});
test('takeover and authentication failure never reconnect automatically', () => {
  for (const code of [4009, 4401, 4403, 1000]) { const h = harness(); h.client.connect(room()); h.sockets[0].disconnect(code); assert.equal(h.timers.size, 0); assert.equal(h.errors.length, 1); }
});
test('a delayed frame from a dead socket cannot close the replacement connection', () => {
  const h = harness(); h.client.connect(room()); const old = h.sockets[0]; old.disconnect(); h.retry();
  old.message({ t: 'state', room: room() }); assert.equal(h.client.socket, h.sockets[1]); assert.equal(h.sockets[1].readyState, 1);
});
test('account change discards old socket frames and prevents reconnect', () => {
  const h = harness(); h.client.connect(room()); const n = h.updates.length; h.changeAccount(); h.sockets[0].message({ t: 'state', room: room() });
  assert.equal(h.updates.length, n); assert.equal(h.client.socket, null); assert.equal(h.timers.size, 0);
});
test('leaving targets old room and cancels reconnect', async () => {
  const h = harness(); h.client.connect(room('old')); h.sockets[0].disconnect(); await h.client.leave();
  assert.equal(h.timers.size, 0); assert.deepEqual(h.calls.at(-1), ['POST', '/survival/rooms/old/leave', {}]);
});
test('late room creation after exit is cleaned up without reopening a socket', async () => {
  let resolve; const h = harness((method, path) => path === '/survival/rooms' ? new Promise((r) => resolve = r) : Promise.resolve({ ok: true }));
  const creating = h.client.create({}); await h.client.leave(); resolve(room('late')); await creating;
  assert.equal(h.sockets.length, 0); assert.deepEqual(h.calls.at(-1), ['POST', '/survival/rooms/late/leave', {}]);
});
test('survival REST mutations carry the session CSRF token', async () => {
  const previous = globalThis.fetch, calls = []; invalidateSession();
  globalThis.fetch = async (url, options) => {
    calls.push({ url, ...options });
    return { ok: true, text: async () => JSON.stringify(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 'test-token' } : { id: 'room' }) };
  };
  try {
    await call('POST', '/survival/rooms', { capacity: 2 });
    assert.equal(calls[0].url, '/api/v1/auth/csrf'); assert.equal(calls[1].headers['X-CSRF-TOKEN'], 'test-token'); assert.equal(calls[1].credentials, 'include');
  } finally { globalThis.fetch = previous; invalidateSession(); }
});
