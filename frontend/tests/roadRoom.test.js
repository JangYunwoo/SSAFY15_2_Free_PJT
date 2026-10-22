// 같이 달리기 방 (서울섬 도로 레이스 · 같은 지도에서 방 사람끼리만)
import test from 'node:test';
import assert from 'node:assert/strict';
import SAMPLES from '../../shared/road-race-samples.json' with { type: 'json' };
import { roadRaceSamples } from '../src/game/roadRoomSamples.js';
import { RoadRoomSession, raceSpace, STANDARD_PHYSICS } from '../src/game/roadRoom.js';
import { isRace, sameRaceSpace } from '../src/game/raceSpace.js';
import { fallbackModels } from '../src/game/vehicleModels.js';
import { buildCourse } from '../src/game/roadRaceCourse.js';
import { seoul } from './roadRaceDrive.js';

test('the server copy of the road courses equals the current map geometry (regenerate with scripts/export-road-race-samples.mjs)', () => {
  const { map } = seoul();
  assert.deepEqual(SAMPLES, JSON.parse(JSON.stringify(roadRaceSamples(map))));
  for (const [id, c] of Object.entries(SAMPLES.courses)) {
    const course = buildCourse(map, id);
    assert.equal(c.n, course.points.length);
    assert.equal(c.checkpoints.at(-1), c.n - 1, `${id}: last checkpoint is the finish at the end of the route`);
    assert.deepEqual(c.checkpoints, course.checkpoints.map((cp) => cp.index));
  }
});

test('race space: same room sees each other only, island residents never see racers and racers never see the island', () => {
  assert.equal(isRace('race:abc'), true); assert.equal(isRace('world'), false);
  assert.equal(sameRaceSpace('race:A', 'race:A'), true);
  assert.equal(sameRaceSpace('race:A', 'race:B'), false);
  assert.equal(sameRaceSpace('race:A', 'world'), false);
  assert.equal(sameRaceSpace('world', 'race:A'), null, 'on the island the normal rule applies (race:* is not an island place)');
  const room = (phase, me = {}) => ({ id: 'R', me: 'm', phase, players: [{ id: 'm', spectator: false, left: false, ...me }] });
  assert.equal(raceSpace(room('waiting')), null, 'the lobby stays on the island');
  assert.equal(raceSpace(room('countdown')), 'race:R');
  assert.equal(raceSpace(room('racing')), 'race:R');
  assert.equal(raceSpace(room('finished')), 'race:R');
  assert.equal(raceSpace(room('racing', { spectator: true })), null);
  assert.equal(raceSpace(room('racing', { left: true })), null);
});

function harness({ driving = true } = {}) {
  const sent = [], toasts = [], ui = { state: {}, set(p) { Object.assign(this.state, p); } };
  const tpl = { physics: { ...fallbackModels().find((m) => m.modelCode === 'sports-elite').physics }, size: { width: 1.5, length: 2.6 } };
  const car = { driving, pos: { x: 0, z: 0, set(x, y, z) { this.x = x; this.z = z; } }, heading: 0, v: 3, tpl, sync() {} };
  const ring = [];
  let cbs;
  const client = { mine: async () => null, list: async (track) => [{ id: 'R', game: 'ROAD', track, kind: 'RANKED', name: '방', players: 1, capacity: 4, phase: 'waiting' }, { id: 'K', game: 'KART', track, kind: 'RANKED', name: '카트', players: 1, capacity: 4, phase: 'waiting' }],
    create: async (p) => { sent.push(['create', p]); }, join: async (id) => sent.push(['join', id]), ready: (on) => sent.push(['ready', on]), start: () => sent.push(['start']),
    position: (m) => sent.push(['pos', m]), leave: async () => sent.push(['leave']), close() {}, connect() {} };
  const { map } = seoul();
  const courses = new Map([['cityhall', buildCourse(map, 'cityhall')]]);
  const s = new RoadRoomSession({ car, ui, toast: (t) => toasts.push(t), member: () => true, courses, showCheckpoint: (c, n) => ring.push(n), clientFactory: (c) => { cbs = c; return client; } });
  return { s, car, ui, sent, toasts, ring, cbs: () => cbs, tpl };
}
const roomOf = (phase, me = {}, extra = {}) => ({ id: 'R', me: 'm', host: 'm', kind: 'RANKED', track: 'cityhall', name: '내 방', phase, countdown: 2.4, elapsed: 0,
  players: [{ id: 'm', nickname: '나', slot: 0, spectator: false, left: false, ready: true, connected: true, x: 51.05, z: -48.5, h: -1.571, rank: 1, checkpoints: 0, finished: false, dnf: false, ...me },
    { id: 'o', nickname: '친구', slot: 1, spectator: false, left: false, ready: true, connected: true, x: 51.95, z: -48.5, h: -1.571, rank: 2, checkpoints: 0, finished: false, dnf: false }], ...extra });

test('lobby lists only road rooms of this course; creating needs the car', async () => {
  const h = harness();
  await h.s.openLobby('cityhall');
  assert.equal(h.ui.state.roadRoom.state, 'lobby');
  assert.deepEqual(h.ui.state.roadRoom.list.map((r) => r.id), ['R']);
  await h.s.create('RANKED');
  assert.deepEqual(h.sent.at(-1), ['create', { kind: 'RANKED', track: 'cityhall', capacity: 4 }]);
  h.car.driving = false;
  await h.s.create('FRIENDLY');
  assert.match(h.ui.state.roadRoom.error, /차를 탄 채로/);
});

test('countdown puts my car on the server grid, locks input and swaps to standard physics in ranked; finish restores my car', () => {
  const h = harness();
  h.s.onRoom(roomOf('waiting'));
  assert.equal(h.s.place, null);
  h.s.onRoom(roomOf('countdown'));
  assert.equal(h.s.place, 'race:R');
  assert.equal(h.car.pos.x, 51.05); assert.equal(h.car.heading, -1.571); assert.equal(h.car.v, 0);
  assert.equal(h.s.inputLocked, true);
  assert.equal(h.car.tpl.physics.maxSpeed, STANDARD_PHYSICS.maxSpeed, 'everyone races with the same physics');
  assert.notEqual(h.tpl.physics.maxSpeed, STANDARD_PHYSICS.maxSpeed);
  h.s.update(0.1);
  assert.equal(h.sent.filter((x) => x[0] === 'pos').length, 0, 'no reports before racing');
  h.s.onRoom(roomOf('racing'));
  h.car.pos.x += 0.6; h.s.update(0.07);
  const pos = h.sent.find((x) => x[0] === 'pos')?.[1];
  assert.ok(pos && pos.seq === 1 && pos.x === 51.65 && pos.v > 0 && pos.v < 45);
  assert.equal(h.ring.at(-1), 0, 'next checkpoint ring');
  h.s.onRoom(roomOf('racing', { finished: true, finishTime: 31.2, checkpoints: 8 }));
  assert.equal(h.car.tpl, h.tpl, 'my own car again after finishing');
  assert.equal(h.ui.state.roadRoom.state, 'room');
});

test('friendly keeps my car physics; snap moves the car back; leaving the car mid-race leaves the room (DNF)', async () => {
  const h = harness();
  h.s.onRoom(roomOf('countdown', {}, { kind: 'FRIENDLY' }));
  assert.equal(h.car.tpl, h.tpl);
  h.s.onRoom(roomOf('racing', {}, { kind: 'FRIENDLY' }));
  h.s.onSnap({ x: 60, z: -40, h: 0.5 });
  assert.equal(h.car.pos.x, 60); assert.equal(h.car.heading, 0.5);
  h.car.driving = false;
  h.s.update(0.1);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(h.sent.some((x) => x[0] === 'leave'));
  assert.equal(h.s.place, null);
  assert.match(h.toasts.at(-1), /포기/);
});

test('turbo-banned courses drop Shift during the race only', () => {
  const h = harness();
  h.s.d.courses.set('gangnam', { def: { turbo: false, name: '강남' }, checkpoints: [] });
  h.s.onRoom(roomOf('racing', {}, { track: 'gangnam' }));
  const keys = h.s.keys(new Set(['KeyW', 'ShiftLeft']));
  assert.deepEqual([...keys], ['KeyW']);
  h.s.room = null;
  assert.ok(h.s.keys(new Set(['ShiftLeft'])).has('ShiftLeft'));
});

test('after a login change the room connection is rebuilt: the previous account room and its late replies are dropped', async () => {
  let made = 0, epoch = 1;
  const clients = [];
  const s = new RoadRoomSession({ car: { driving: true, tpl: { physics: {} } }, ui: { set() {} }, member: () => true, courses: new Map(),
    clientFactory: (cbs) => { const at = epoch; made++; const c = { cbs, current: () => at === epoch, list: async () => [], mine: async () => null, close() { c.closed = true; } }; clients.push(c); return c; } });
  await s.openLobby('cityhall');
  assert.equal(made, 1);
  s.onRoom({ id: 'R', me: 'm', phase: 'waiting', track: 'cityhall', players: [{ id: 'm' }] });
  epoch = 2; // 다른 계정으로 로그인
  await s.refresh();
  assert.equal(made, 2, 'a fresh connection for the new account');
  assert.equal(clients[0].closed, true);
  assert.equal(s.room, null, 'the previous account room is gone');
});
