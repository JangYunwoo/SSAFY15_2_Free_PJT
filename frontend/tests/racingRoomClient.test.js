import test from 'node:test';
import assert from 'node:assert/strict';
import { racingSocketUrl } from '../src/api/racingRoomApi.js';
import { RoomClient } from '../src/racing/net/RoomClient.ts';

test('레이싱 멀티 방 소켓: 주소 · 방 상태 · 위치 묶음으로 서버 시계 · snap · 나가기', () => {
  assert.equal(racingSocketUrl('r1', { VITE_API_BASE: 'https://api.test/' }), 'wss://api.test/ws/racing/r1');
  const sockets = [];
  const saved = globalThis.WebSocket;
  globalThis.WebSocket = class { readyState = 1; sent = []; constructor(url) { this.url = url; sockets.push(this); } send(t) { this.sent.push(JSON.parse(t)); } close() { this.closed = true; } };
  try {
    const room = { id: 'r1', me: 'a', host: 'a', phase: 'waiting', serverTime: Date.now() + 5000, players: [] };
    const c = new RoomClient(room, (id) => `ws://test/ws/racing/${id}`);
    assert.equal(sockets[0].url, 'ws://test/ws/racing/r1');
    assert.ok(Math.abs(c.serverNow() - Date.now() - 5000) < 50); // 처음엔 방 응답 시각으로
    const rooms = [], states = [], snaps = [], arcade = [];
    c.onRoom = (r) => rooms.push(r);
    c.onStates = (cars) => states.push(cars);
    c.onSnap = (m) => snaps.push(m);
    c.onArcade = (slot, action) => arcade.push({ slot, action });
    sockets[0].onmessage({ data: JSON.stringify({ t: 'room', room: { ...room, phase: 'loading' } }) });
    assert.equal(rooms[0].phase, 'loading');
    assert.equal(c.room.phase, 'loading');
    sockets[0].onmessage({ data: JSON.stringify({ t: 's', time: Date.now() + 9000, cars: [[1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]] }) });
    assert.equal(states[0][0][0], 1);
    assert.ok(c.serverNow() - Date.now() > 8900); // 지연이 가장 짧은 표본(큰 값)
    sockets[0].onmessage({ data: JSON.stringify({ t: 'snap', slot: 0, placed: true, p: [1, 2, 3], q: [0, 0, 0, 1] }) });
    assert.deepEqual(snaps[0].p, [1, 2, 3]);
    sockets[0].onmessage({ data: JSON.stringify({ t: 'arcade', slot: 2, action: 'mortar' }) });
    assert.deepEqual(arcade, [{ slot: 2, action: 'mortar' }]);
    c.ready(true); c.setCar({ carId: 'gt3-corsa-red', carKey: 'default', stats: {}, assistProfile: 'GT3_LIMITED' }); c.arcade(2, 'repair'); c.start(); c.loaded();
    assert.deepEqual(sockets[0].sent.map((m) => m.t), ['ready', 'car', 'arcade', 'start', 'loaded']);
    c.close();
    assert.equal(sockets[0].sent.at(-1).t, 'leave');
    assert.ok(sockets[0].closed);
  } finally {
    globalThis.WebSocket = saved;
  }
});

test('레이싱 멀티 방: 소켓이 붙기 전에 누른 준비는 버리지 않고 붙자마자(welcome) 보냄', () => {
  const sockets = [];
  const saved = globalThis.WebSocket;
  globalThis.WebSocket = class { readyState = 0; sent = []; constructor(url) { this.url = url; sockets.push(this); } send(t) { this.sent.push(JSON.parse(t)); } close() { this.closed = true; } };
  try {
    const room = { id: 'r2', me: 'b', host: 'a', phase: 'waiting', serverTime: Date.now(), players: [] };
    const c = new RoomClient(room, (id) => `ws://test/ws/racing/${id}`);
    c.ready(true); // 아직 연결 중
    assert.deepEqual(sockets[0].sent, []);
    sockets[0].readyState = 1;
    sockets[0].onopen?.();
    sockets[0].onmessage({ data: JSON.stringify({ t: 'welcome', room }) });
    assert.deepEqual(sockets[0].sent.filter((m) => m.t === 'ready'), [{ t: 'ready', ready: true }]);
    // 다시 welcome(재접속) 이 와도 두 번 보내지 않음
    sockets[0].onmessage({ data: JSON.stringify({ t: 'welcome', room }) });
    assert.equal(sockets[0].sent.filter((m) => m.t === 'ready').length, 1);
    c.close();
  } finally {
    globalThis.WebSocket = saved;
  }
});
