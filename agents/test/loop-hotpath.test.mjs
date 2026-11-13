// 0.1초 시민 루프 최적화 — 예전 구현과 결과가 같은지 (동승 검사 · 이동 전송 비교 · 이웃 목록 · 감정표현 가까운 사람)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Rides } from '../ride.mjs';
import { sameMove, snapshot } from '../core/move-pose.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Social } from '../social.mjs';
import { loadCards } from '../card.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GRID = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const CARD = loadCards(join(ROOT, 'cards'))[0];

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 예전 Rides.tick (배열 복사 · filter) */
function legacyRideTick(rides, driverName) {
  const driver = rides.members.get(driverName);
  if (!driver?.driving()) return false;
  const from = driver.pos();
  const passengers = [...rides.members.entries()].filter(([name, member]) => name !== driverName && member.free()
    && Math.hypot(member.pos().x - from.x, member.pos().z - from.z) <= 5.5);
  if (!passengers.length || rides.rng() > 0.35) return false;
  const [passengerName, passenger] = passengers[Math.floor(rides.rng() * passengers.length)];
  const key = `${passengerName}>${driverName}`;
  if (rides.now() - (rides.lastAsk.get(key) ?? -Infinity) < 60_000) return false;
  const driverId = passenger.residentId(driverName);
  if (!driverId) return false;
  rides.lastAsk.set(key, rides.now());
  passenger.ask(driverId);
  return true;
}

test('동승 검사: 무작위 3,000가지에서 예전과 결과 · 고른 사람 · 난수 사용 · 기록이 같다', () => {
  const pick = seeded(17);
  for (let round = 0; round < 3000; round++) {
    const size = 1 + Math.floor(pick() * 15);
    const spec = Array.from({ length: size }, (_, i) => ({ name: `m${i}`, driving: pick() < 0.3, free: pick() < 0.6, x: pick() * 12 - 6, z: pick() * 12 - 6, hasId: pick() < 0.9 }));
    const driver = spec[Math.floor(pick() * size)].name;
    const seed = Math.floor(pick() * 1e9);
    const run = (impl) => {
      const rng = seeded(seed); let draws = 0;
      const asked = [];
      const rides = new Rides({ rng: () => { draws++; return rng(); }, now: () => 100_000 });
      for (const s of spec) rides.register(s.name, { driving: () => s.driving, free: () => s.free, pos: () => ({ x: s.x, z: s.z }),
        residentId: (n) => (s.hasId ? `id-${n}` : null), ask: (id) => asked.push(`${s.name}>${id}`) });
        const out = impl(rides, driver);
      return { out, asked, draws, lastAsk: [...rides.lastAsk] };
    };
    assert.deepEqual(run((r, d) => r.tick(d)), run(legacyRideTick), `round ${round}`);
  }
});

test('동승 검사: 1분 안 같은 요청은 다시 하지 않는 규칙도 그대로', () => {
  let now = 1000;
  const asked = [];
  const rides = new Rides({ rng: () => 0, now: () => now });
  rides.register('운전자', { driving: () => true, free: () => false, pos: () => ({ x: 0, z: 0 }) });
  rides.register('먼사람', { driving: () => false, free: () => true, pos: () => ({ x: 50, z: 0 }) });
  rides.register('동승자', { driving: () => false, free: () => true, pos: () => ({ x: 3, z: 2 }), residentId: () => 'd', ask: (id) => asked.push(id) });
  assert.equal(rides.tick('운전자'), true);
  now += 59_000;
  assert.equal(rides.tick('운전자'), false);
  now += 2_000;
  assert.equal(rides.tick('운전자'), true);
  assert.deepEqual(asked, ['d', 'd']);
});

test('이동 전송 비교: 무작위 자세 열에서 값 비교 결과가 JSON 문자열 비교와 같다', () => {
  const pick = seeded(23);
  const val = () => [0, 1.25, -3.5, 12.34, Number.NaN][Math.floor(pick() * 5)];
  const car = () => { const r = pick(); return r < 0.4 ? undefined : r < 0.55 ? null : { x: val(), z: val(), h: val(), d: pick() < 0.5 }; };
  let prev = null, prevPl = null, checked = 0;
  for (let i = 0; i < 20_000; i++) {
    const pose = { x: val(), y: val(), z: val(), yaw: val(), a: ['idle', 'walk', 'sit'][Math.floor(pick() * 3)] };
    const c = car();
    if (c !== undefined || pick() < 0.2) pose.car = c;
    const pl = pick() < 0.9 ? 'world' : 'shop:cafe';
    if (prev && pick() < 0.5) { Object.assign(pose, { x: prev.x, y: prev.y, z: prev.z, yaw: prev.yaw, a: prev.a }); if ('car' in prev) pose.car = prev.car && { ...prev.car }; else delete pose.car; }
    if (prev) {
      const byJson = JSON.stringify({ t: 'move', ...prev, pl: prevPl }) === JSON.stringify({ t: 'move', ...pose, pl });
      assert.equal(sameMove(snapshot(prev, prevPl), pose, pl), byJson, JSON.stringify([prev, pose]));
      checked++;
    }
    prev = pose; prevPl = pl;
  }
  assert.equal(sameMove(null, { x: 0 }, 'world'), false, '처음엔 보낸다');
  assert.ok(checked > 19_000);
});

test('이웃 목록: bodiesNear 를 쓰든 bodies 를 쓰든 nearBodies 가 같다 (순서 포함)', () => {
  const pick = seeded(3);
  for (let round = 0; round < 200; round++) {
    const others = Array.from({ length: 40 }, (_, i) => ({ x: pick() * 30 - 15, z: pick() * 30 - 15, name: `p${i}`, pl: pick() < 0.8 ? 'world' : 'shop:cafe' }));
    if (round % 10 === 0) others.push({ x: Number.NaN, z: 0, name: 'nan', pl: 'world' });
    const occupants = () => others.filter((o) => o.pl === 'world').map((o) => ({ x: o.x, z: o.z, name: o.name, agent: false }));
    const near = (x, z, r) => others.filter((o) => o.pl === 'world' && Math.hypot(o.x - x, o.z - z) < r).map((o) => ({ x: o.x, z: o.z, name: o.name, agent: false }));
    const a = new Wanderer(GRID, CARD, { rng: () => 0.5 }), b = new Wanderer(GRID, CARD, { rng: () => 0.5 });
    for (const w of [a, b]) { w.x = pick() * 4 - 2; w.z = pick() * 4 - 2; }
    b.x = a.x; b.z = a.z;
    a.bodies = occupants;
    b.bodies = () => { throw new Error('bodiesNear 가 있으면 전원 목록을 쓰지 않는다'); };
    b.bodiesNear = near;
    assert.deepEqual(b.neighbours(1), a.neighbours(1), `round ${round}`);
    assert.deepEqual([...b.bodySeen], [...a.bodySeen]);
  }
});

test('감정표현: 가까운 사람 기억은 멀어지면 지우고, 시민끼리만 있으면 비어 있다', () => {
  const social = new Social({ card: { nickname: '나', speech: '반말', habits: {} }, agentNames: ['A'], send: () => {}, rng: () => 0.99, now: () => 0 });
  social.onMessage({ t: 'welcome', you: 'me', players: [{ id: 'a', name: 'A', x: 1, z: 0, pl: 'world' }, { id: 'h', name: '사람', x: 1, z: 0, pl: 'world' }] }, { x: 0, z: 0 });
  social.tick({ x: 0, z: 0, pl: 'world' });
  assert.deepEqual([...social.near], ['h']);
  social.onMessage({ t: 'state', ps: [{ id: 'h', x: 80, z: 0, pl: 'world' }] }, { x: 0, z: 0 });
  social.tick({ x: 0, z: 0, pl: 'world' });
  assert.deepEqual([...social.near], []);
  social.tick({ x: 0, z: 0, pl: 'world' });
  assert.deepEqual([...social.near], []);
});

test('동승 검사: 두 번 훑는 사이 free 가 바뀌어 고를 사람이 없으면 요청하지 않는다 (오류 없음)', () => {
  let calls = 0;
  const rides = new Rides({ rng: () => 0, now: () => 0 });
  rides.register('운전자', { driving: () => true, free: () => false, pos: () => ({ x: 0, z: 0 }) });
  rides.register('흔들', { driving: () => false, free: () => (calls++ === 0), pos: () => ({ x: 1, z: 0 }), residentId: () => 'x', ask: () => assert.fail('요청하면 안 됨') });
  assert.equal(rides.tick('운전자'), false);
});
