import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomSocket, roomSocketUrl, ROOM_CLOSE_FINAL } from '../src/net/RoomSocket.js';

// 게임방 소켓 공통 (S7): 주소 · backoff 다시 붙기 · 다시 붙기 시간 · 4009 · 지난 소켓 무시 · 로그인 버전
function harness(options = {}) {
  const sockets = [], messages = [], ends = [], statuses = [], timers = new Map();
  let clock = 0, epoch = 1;
  class Socket {
    readyState = 1;
    sent = [];
    constructor(url) { this.url = url; sockets.push(this); }
    send(text) { this.sent.push(JSON.parse(text)); }
    close() { this.readyState = 3; this.closed = true; }
    message(value) { this.onmessage?.({ data: JSON.stringify(value) }); }
    drop(code = 1006, reason = '') { this.readyState = 3; this.onclose?.({ code, reason }); }
  }
  const owner = epoch;
  const net = new RoomSocket({
    url: (id) => `ws://test/ws/game/${id}`, Socket, now: () => clock, current: () => owner === epoch,
    timers: { setTimeout: (fn, ms) => { timers.set(fn, ms); return fn; }, clearTimeout: (fn) => timers.delete(fn) },
    onMessage: (m) => { messages.push(m); if (m.room) net.online(); }, onEnd: (m, code) => ends.push([m, code]), onStatus: (s) => statuses.push(s), ...options,
  });
  return {
    net, sockets, messages, ends, statuses, timers,
    tick(ms) { clock += ms; },
    changeAccount() { epoch++; },
    retry() { const fn = timers.keys().next().value; timers.delete(fn); fn(); },
  };
}

test('주소는 VITE_WS_BASE · VITE_API_BASE · 지금 주소 순서', () => {
  assert.equal(roomSocketUrl('soccer', 'a b', {}, { protocol: 'https:', host: 'island.test' }), 'wss://island.test/ws/soccer/a%20b');
  assert.equal(roomSocketUrl('kart-race', 'r1', { VITE_API_BASE: 'https://api.test/' }, {}), 'wss://api.test/ws/kart-race/r1');
  assert.equal(roomSocketUrl('racing', 'r1', { VITE_WS_BASE: 'ws://ws.test', VITE_API_BASE: 'https://api.test' }, {}), 'ws://ws.test/ws/racing/r1');
});

test('끊기면 backoff 로 같은 방에 다시 붙고, 방 상태를 받으면 간격이 처음으로', () => {
  const h = harness();
  h.net.connect('r1');
  assert.equal(h.sockets[0].url, 'ws://test/ws/game/r1');
  h.sockets[0].drop(); assert.deepEqual([...h.timers.values()], [400]); h.retry();
  h.sockets[1].drop(); assert.deepEqual([...h.timers.values()], [800]); h.retry();
  h.sockets[2].drop(); h.retry(); h.sockets[3].drop(); h.retry(); h.sockets[4].drop();
  assert.deepEqual([...h.timers.values()], [3000]); // 최대 3초
  h.retry();
  h.sockets[5].message({ t: 'welcome', room: { id: 'r1' } });
  assert.equal(h.statuses.at(-1), 'online');
  h.sockets[5].drop(); assert.deepEqual([...h.timers.values()], [400]);
});

test('다시 붙기 시간(기본 20초)이 지나면 그만', () => {
  const h = harness();
  h.net.connect('r1');
  h.sockets[0].drop(); h.retry();
  h.tick(19_999); h.sockets[1].drop(); assert.equal(h.ends.length, 0); h.retry();
  h.tick(1); h.sockets[2].drop();
  assert.deepEqual(h.ends, [['재접속 시간이 끝났어요.', 1006]]);
  assert.equal(h.timers.size, 0);
});

test('4009 다른 창 · 4401 · 4403 · 1000 은 다시 붙지 않음 (게임마다 문구)', () => {
  for (const code of ROOM_CLOSE_FINAL) {
    const h = harness({ messages: { takeover: '다른 창!', ended: (reason) => `끝: ${reason}` } });
    h.net.connect('r1'); h.sockets[0].drop(code, 'bye');
    assert.equal(h.timers.size, 0);
    assert.deepEqual(h.ends, [[code === 4009 ? '다른 창!' : '끝: bye', code]]);
  }
});

test('지난 소켓의 늦은 메시지 · 닫힘은 무시, 로그인이 바뀌면 메시지를 버리고 닫음', () => {
  const h = harness();
  h.net.connect('r1'); const old = h.sockets[0]; old.drop(); h.retry();
  old.message({ t: 'state', room: {} }); old.onclose?.({ code: 4009 });
  assert.equal(h.messages.length, 0); assert.equal(h.ends.length, 0); assert.equal(h.net.socket, h.sockets[1]);
  h.changeAccount(); h.sockets[1].message({ t: 'state', room: {} });
  assert.equal(h.messages.length, 0); assert.equal(h.net.socket, null); assert.ok(h.sockets[1].closed);
});

test('send 는 열려 있을 때만, close 는 다시 붙기를 취소', () => {
  const h = harness();
  h.net.send({ t: 'x' }); assert.equal(h.sockets.length, 0);
  h.net.connect('r1'); h.net.send({ t: 'ready' }); assert.deepEqual(h.sockets[0].sent, [{ t: 'ready' }]);
  h.sockets[0].drop(); assert.equal(h.timers.size, 1);
  h.net.close(); assert.equal(h.timers.size, 0); h.net.send({ t: 'y' });
  assert.equal(h.sockets.length, 1);
});

test('방 입장 응답의 ws 경로(인스턴스 색)를 그대로 쓰고, 다시 붙을 때도 같은 경로 (S8)', () => {
  const h = harness({ base: () => 'wss://island.test' });
  h.net.connect('r1', '/ws/blue/soccer/r1');
  assert.equal(h.sockets[0].url, 'wss://island.test/ws/blue/soccer/r1');
  h.sockets[0].drop(); h.retry();
  assert.equal(h.sockets[1].url, 'wss://island.test/ws/blue/soccer/r1');
  // 경로가 없거나 이상하면 예전 주소
  h.net.connect('r2');
  assert.equal(h.sockets.at(-1).url, 'ws://test/ws/game/r2');
  h.net.connect('r3', 'https://evil.test/ws/x');
  assert.equal(h.sockets.at(-1).url, 'ws://test/ws/game/r3');
  h.net.connect('r4', '/ws//evil');
  assert.equal(h.sockets.at(-1).url, 'ws://test/ws/game/r4');
});
