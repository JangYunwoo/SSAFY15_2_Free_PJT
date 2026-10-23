import test from 'node:test';
import assert from 'node:assert/strict';
import { DuckboatClient, duckboatSocketUrl } from '../src/game/minigames/duckboatClient.js';
import { call, invalidateSession } from '../src/api/v1.js';

test('오리배 멀티: 자기 REST·소켓 주소 · 빠른 참가 · 보내는 건 tap(번호 늘어남)·steer·start 뿐', async () => {
  const requests = [], sockets = [], updates = [];
  const room = { id: 'pond', you: 'a', phase: 'waiting', rosterVersion: 1, players: [{ id: 'a', boat: -1, look: { type: 'cat' } }] };
  class Socket { readyState = 1; sent = []; constructor(url) { this.url = url; sockets.push(this); } send(text) { this.sent.push(JSON.parse(text)); } close() {} }
  const c = new DuckboatClient({ Socket, url: (id) => 'ws://test/ws/duckboat/' + id, epoch: () => 1, request: async (method, path, body) => { requests.push([method, path, body]); return room; }, onRoom: (r) => updates.push(r) });
  await c.quick({ look: { type: 'cat' } });
  assert.deepEqual(requests[0], ['POST', '/duckboat/quick', { look: { type: 'cat' } }]);
  const s = sockets[0]; assert.equal(s.url, 'ws://test/ws/duckboat/pond');
  s.onmessage({ data: JSON.stringify({ t: 'state', room: { ...room, players: [{ id: 'a', boat: 0 }] } }) });
  assert.deepEqual(updates.at(-1).players[0].look, { type: 'cat' }); // 모습은 welcome 때 받은 걸 기억
  c.tap(); c.tap(); c.steer(-1); c.start();
  assert.deepEqual(s.sent, [{ t: 'tap', seq: 1 }, { t: 'tap', seq: 2 }, { t: 'steer', dir: -1 }, { t: 'start' }]);
  await c.leave(); assert.deepEqual(requests.at(-1), ['POST', '/duckboat/rooms/pond/leave', {}]);
  assert.equal(duckboatSocketUrl('abc', {}, { protocol: 'https:', host: 'island.test' }), 'wss://island.test/ws/duckboat/abc');
});

test('오리배 REST 쓰기는 CSRF 토큰을 보냄 (서버 SecurityConfig 와 같은 목록)', async () => {
  const previous = globalThis.fetch, requests = []; invalidateSession();
  globalThis.fetch = async (url, options) => { requests.push({ url, ...options }); return { ok: true, text: async () => JSON.stringify(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 'duck-token' } : { id: 'pond' }) }; };
  try { await call('POST', '/duckboat/quick', {}); assert.equal(requests[1].headers['X-CSRF-TOKEN'], 'duck-token'); }
  finally { globalThis.fetch = previous; invalidateSession(); }
});
