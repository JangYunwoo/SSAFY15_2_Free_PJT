import assert from 'node:assert/strict';
import { test } from 'node:test';
import SAMPLES from '../../shared/kart-track-samples.json' with { type: 'json' };
import { KART_PHYSICS } from '../src/game/minigames/kartConfig.js';
import { MULTI, InterpBuffer, Reporter, friendlyFactor, roomPhysics, trackSamples, maxLegalSpeed } from '../src/game/minigames/kartMulti.js';
import { KartRoomClient, kartSocketUrl } from '../src/game/minigames/kartRoomClient.js';
import { KartMultiSession } from '../src/game/minigames/kartMultiSession.js';
import { MODES, getTrack } from '../src/game/minigames/kartTracks.js';
import { startRecord, KartRecorder } from '../src/game/minigames/kartRecord.js';
import { createRace } from '../src/game/minigames/kartRace.js';
import { fallbackModels } from '../src/game/vehicleModels.js';

test('the server copy of the track centerlines equals the current track geometry (regenerate with scripts/export-kart-track-samples.mjs)', () => {
  assert.deepEqual(SAMPLES, JSON.parse(JSON.stringify(trackSamples())));
  for (const [id, t] of Object.entries(SAMPLES.tracks)) {
    const g = getTrack(id);
    assert.equal(t.n, g.N); assert.equal(t.gates.length, 8); assert.equal(t.laps, 3);
    assert.ok(Math.abs(t.pts[17][0] - g.pts[17].x) < 1e-4);
  }
});

test('ranked rooms share one physics; friendly rooms scale top speed by the owned model (0.9~1.15) and the server limit follows', () => {
  const by = Object.fromEntries(fallbackModels().map((m) => [m.modelCode, m.physics]));
  assert.equal(roomPhysics('RANKED', 1.15), KART_PHYSICS);
  assert.equal(friendlyFactor(by['open-common']), 1);
  assert.equal(friendlyFactor(by['kei-common']), 0.955);
  assert.equal(friendlyFactor(by['sports-elite']), 1.15); // 상한
  assert.equal(roomPhysics('FRIENDLY', 1.1).maxSpeed, 15.4);
  assert.ok(maxLegalSpeed(1.15) > maxLegalSpeed(1));
});

test('interpolation buffer: smooth between states, drops late (out-of-order) states, snaps on big jumps, extrapolates only briefly', () => {
  const b = new InterpBuffer();
  assert.equal(b.push({ t: 1, x: 0, z: 0, h: 0, v: 10 }), true);
  assert.equal(b.push({ t: 1.1, x: 1, z: 0, h: 0, v: 10 }), true);
  assert.equal(b.push({ t: 1.05, x: 50, z: 0, h: 0, v: 10 }), false); // 역순
  const mid = b.sample(1.05);
  assert.ok(Math.abs(mid.x - 0.5) < 1e-9);
  b.push({ t: 1.2, x: 40, z: 0, h: 0, v: 10 }); // 복귀 · snap
  assert.equal(b.sample(1.15).x, 40);
  const ahead = b.sample(5);
  assert.equal(ahead.x, 40); assert.ok(ahead.z > 0 && ahead.z <= 10 * MULTI.extrapolate + 1e-9);
});

test('position reports go out at 15Hz with an increasing sequence number', () => {
  const r = new Reporter(), kart = { position: { x: 1, z: 2 }, velocity: { x: 3, z: 4 }, heading: 0.5 };
  const sent = [];
  for (let i = 0; i < 60; i++) { const m = r.tick(1 / 60, kart); if (m) sent.push(m); }
  assert.ok(sent.length >= 14 && sent.length <= 15, String(sent.length));
  sent.forEach((m, i) => { assert.equal(m.seq, i + 1); assert.equal(m.t, 'pos'); assert.equal(m.v, 5); });
});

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

test('multi session: waits until the server races, then reports, snaps, interpolates others and ends on the server result', async () => {
  const track = getTrack('rookie'), race = createRace({ seed: 1, track, kartCount: 1 });
  const game = { trackId: 'rookie', race, snaps: [], switched: null, multiSnap(m) { this.snaps.push(m); }, multiPlace() {}, switchTrack(id) { this.switched = id; } };
  let cbs = null; const sent = [];
  const fake = { mine: async () => null, list: async () => [{ id: 'r1', name: '방', kind: 'RANKED', track: 'rookie', players: 1, capacity: 4, phase: 'waiting' }], position: (m) => sent.push(m), close() {}, leave: async () => {} };
  const s = new KartMultiSession(game, { member: () => true, modelCode: () => 'open-common', clientFactory: (c) => { cbs = c; return fake; } });
  await s.reset();
  assert.equal(s.list.length, 1); assert.equal(s.racing, false);
  cbs.onRoom(room({ phase: 'countdown', serverTime: Date.now() }));
  s.report(1, race.karts[0]);
  assert.equal(sent.length, 0, 'no reports before racing');
  const t0 = Date.now();
  cbs.onRoom(room({ phase: 'racing', serverTime: t0 - 300 }));
  cbs.onRoom(room({ phase: 'racing', serverTime: t0, players: room().players.map((p) => (p.id === 'b' ? { ...p, x: 10 } : p)) }));
  assert.equal(s.racing, true);
  for (let i = 0; i < 30; i++) s.report(1 / 30, race.karts[0]);
  assert.ok(sent.length >= 14); assert.equal(sent.at(-1).seq, sent.length);
  const others = s.remotePoses();
  assert.equal(others.length, 1); assert.ok(others[0].x > 0 && others[0].x <= 10);
  cbs.onSnap({ t: 'snap', x: 1, z: 2, h: 0 });
  assert.equal(game.snaps.length, 1);
  cbs.onRoom(room({ phase: 'racing', track: 'speed' }));
  assert.equal(game.switched, 'speed', 'joined a room on another track → switch');
  cbs.onRoom(room({ phase: 'finished', players: room().players.map((p) => (p.id === 'a' ? { ...p, finished: true, finishTime: 50.5, rank: 1 } : { ...p, dnf: true, rank: 2 })) }));
  assert.equal(s.done, true);
  assert.deepEqual(s.results(), [['1위 나 (나)', '50.50초'], ['2위 비', 'DNF']]);
});

test('a multi race result never calls the single-player record API (the server room records and pays)', () => {
  let calls = 0;
  const rec = startRecord({ difficulty: 'NORMAL', trackId: 'rookie', mode: 'MULTI' });
  new KartRecorder({ api: { submit: async () => { calls++; } }, member: true }).finalize(rec, { dnf: false, finishRank: 1, finishTime: 50, bestLapTime: 16, completedLaps: 3, checkpointCount: 24, driftCount: 0, boostCount: 0, offroadTime: 0 }, 'KEYBOARD');
  assert.equal(rec.state, 'multi'); assert.equal(calls, 0); assert.ok(MODES.MULTI.multi);
});
