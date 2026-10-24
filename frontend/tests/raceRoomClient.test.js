import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KartRoomClient, kartSocketUrl, MULTI } from '../src/game/raceRoomClient.js';

// 섬 도로 레이스 같이 달리기 방 연결 (옛 kartMulti.test.js 에서 옮김 — 레이싱 리그 7단계)
// 가짜 WebSocket
class FakeSocket {
  static all = [];
  constructor(url) { this.url = url; this.readyState = 1; this.sent = []; FakeSocket.all.push(this); }
  send(m) { this.sent.push(JSON.parse(m)); }
  close() { this.closed = true; }
  emit(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
}
const room = (over = {}) => ({ id: 'r1', name: '방', kind: 'RANKED', track: 'rookie', phase: 'waiting', host: 'a', me: 'a', serverTime: 1000, elapsed: 0, countdown: 0,
  players: [{ id: 'a', nickname: '나', slot: 0, ready: false, spectator: false, x: 0, z: 0, h: 0, v: 0, rank: 1, lap: 0, finished: false, dnf: false, factor: 1, connected: true },
    { id: 'b', nickname: '비', slot: 1, ready: true, spectator: false, x: 5, z: 0, h: 0, v: 0, rank: 2, lap: 0, finished: false, dnf: false, factor: 1, connected: true }], ...over });

test('room client: REST + socket, snap/denied callbacks, ignores stale sockets, reconnects within the window, stops on 4009', async () => {
  FakeSocket.all = [];
  const calls = [], events = [], timers = { setTimeout: (fn) => { events.push('retry'); fn(); return 1; }, clearTimeout() {} };
  let clock = 0;
  const c = new KartRoomClient({ Socket: FakeSocket, timers, epoch: () => 1, now: () => clock, url: (id) => `ws://x/${id}`,
    request: async (m, p, b) => { calls.push([m, p, b]); return m === 'GET' ? { items: [] } : room(); },
    onRoom: (r) => events.push(`room:${r.phase}`), onSnap: (m) => events.push(`snap:${m.x}`), onError: (e) => events.push(`err:${e}`) });
  await c.create({ kind: 'RANKED', track: 'rookie' });
  assert.deepEqual(calls[0], ['POST', '/kart-rooms', { kind: 'RANKED', track: 'rookie' }]);
  const s1 = FakeSocket.all[0];
  s1.emit({ t: 'state', room: room({ phase: 'racing' }) });
  s1.emit({ t: 'snap', x: 3, z: 4 });
  s1.emit({ t: 'denied', message: '안 돼요' });
  c.ready(true); c.position({ t: 'pos', seq: 1 });
  assert.deepEqual(s1.sent.map((m) => m.t), ['ready', 'pos']);
  // 끊김 → 다시 연결 (새 소켓) · 지난 소켓 메시지는 무시
  s1.onclose({ code: 1006 });
  const s2 = FakeSocket.all[1];
  assert.ok(s2 && events.includes('retry'));
  s1.emit({ t: 'state', room: room({ phase: 'finished' }) });
  assert.ok(!events.includes('room:finished'));
  // 재접속 시간 지남 → 그만
  clock = 0; s2.onclose({ code: 1006 }); const s3 = FakeSocket.all[2];
  clock = (MULTI.reconnectSeconds + 1) * 1000; s3.onclose({ code: 1006 });
  assert.ok(events.some((e) => e.startsWith('err:재접속')));
  assert.deepEqual(events.filter((e) => e.startsWith('room') || e.startsWith('snap') || e === 'err:안 돼요').slice(0, 4), ['room:waiting', 'room:racing', 'snap:3', 'err:안 돼요']);
  // 4009 = 다른 창
  await c.join('r2'); FakeSocket.all.at(-1).onclose({ code: 4009 });
  assert.ok(events.some((e) => e.includes('다른 창')));
  await c.leave();
  assert.deepEqual(calls.at(-1), ['POST', '/kart-rooms/r1/leave', {}]);
  assert.equal(kartSocketUrl('r 1', {}, { protocol: 'https:', host: 'island.kr' }), 'wss://island.kr/ws/kart-race/r%201');
});

