// 실행기 v2 바이너리 state 받기 — 브라우저 해석기(frontend netWire.js)와 같은 결과인지, 시민이 아는 주변 사람 자리가 JSON state 때와 같은지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ISLAND_WIRE_VERSION, StateTable } from '../core/island-wire.mjs';
import { StateTable as BrowserTable, encodeState } from '../../frontend/src/game/netWire.js';
import { Social } from '../social.mjs';

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ANIMS = ['idle', 'walk', 'run', 'air', 'sit', 'bench', 'fish', 'study'];
const PLACES = ['world', 'shop:cafe', 'world', 'home:3'];

function pose(rng) {
  const car = rng() < 0.3 ? { x: rng() * 400 - 200, z: rng() * 300 - 150, h: rng() * 6 - 3, d: rng() < 0.5 } : null;
  return { x: rng() * 500 - 200, y: rng() < 0.1 ? 70 + rng() * 10 : rng() * 20 - 5, z: rng() * 350 - 165, yaw: rng() * 6.28 - 3.14,
    a: ANIMS[Math.floor(rng() * ANIMS.length)], aw: rng() < 0.1, car };
}

test('실행기 해석기는 브라우저 해석기와 같은 결과를 낸다 (무작위 프레임 · 배우기 · 잊기 · 장소 바뀜 · 잘린 프레임)', () => {
  const rng = seeded(31);
  for (let round = 0; round < 300; round++) {
    const mine = new StateTable(), theirs = new BrowserTable();
    const people = Array.from({ length: 1 + Math.floor(rng() * 12) }, (_, i) => ({ id: `p${round}-${i}`, s: 1 + Math.floor(rng() * 65535), p: pose(rng) }));
    for (const who of people) { const profile = { id: who.id, s: who.s, ...who.p, pl: 'world' }; mine.learn(profile); theirs.learn(profile); }
    if (rng() < 0.3) { const gone = people[Math.floor(rng() * people.length)].id; mine.forget(gone); theirs.forget(gone); }
    const pl = people.filter(() => rng() < 0.2).map((w) => ({ id: w.id, pl: PLACES[Math.floor(rng() * PLACES.length)], on: rng() < 0.2 ? 'driver' : null }));
    mine.places(pl); theirs.places(pl);
    for (let frame = 0; frame < 3; frame++) {
      const rows = people.map((w) => {
        const known = frame > 0 && rng() < 0.7 ? w.p : null;
        w.p = rng() < 0.5 ? pose(rng) : w.p;
        return { s: w.s, p: w.p, known, mid: rng() < 0.3, place: rng() < 0.1, ts: rng() < 0.2 ? Math.floor(rng() * 65536) : undefined };
      });
      rows.push({ s: 65000 + frame, p: pose(rng) }); // 모르는 번호는 건너뜀
      let bytes = encodeState(rows);
      if (rng() < 0.15) bytes = bytes.subarray(0, Math.max(1, Math.floor(bytes.length * rng()))); // 잘린 프레임
      assert.deepEqual(mine.decode(bytes.slice().buffer), theirs.decode(bytes.slice().buffer), `round ${round} frame ${frame}`);
    }
  }
});

test('state 가 아닌 프레임 · 빈 프레임은 아무것도 돌려주지 않는다', () => {
  const t = new StateTable();
  t.learn({ id: 'a', s: 1, x: 0, z: 0 });
  assert.deepEqual(t.decode(new Uint8Array([]).buffer), []);
  assert.deepEqual(t.decode(new Uint8Array([3, 0, 1, 0, 0, 0, 0, 0, 0, 0]).buffer), []); // 동승 빠른 길(rc) 등 다른 종류
});

test('onMessage 로 번호표를 맞춘다: welcome 은 새로 · join 은 더하기 · leave 는 빼기 · pl 은 장소', () => {
  const t = new StateTable();
  t.learn({ id: 'old', s: 9 });
  t.onMessage({ t: 'welcome', players: [{ id: 'a', s: 1, x: 1, z: 2 }, { id: 'b', s: 2, x: 3, z: 4, pl: 'shop:cafe' }, { id: 'no-s', x: 0, z: 0 }] });
  assert.deepEqual([...t.sidOf.keys()].sort(), ['a', 'b']);
  t.onMessage({ t: 'join', p: { id: 'c', s: 3, x: 5, z: 6 } });
  t.onMessage({ t: 'leave', id: 'a' });
  t.onMessage({ t: 'pl', ps: [{ id: 'b', pl: 'world', on: null }] });
  t.onMessage({ t: 'state', ps: [] }); // 다른 메시지는 그대로
  assert.deepEqual([...t.sidOf.keys()].sort(), ['b', 'c']);
  assert.equal(t.bySid.get(2).pl, 'world');
  assert.equal(ISLAND_WIRE_VERSION, 2);
});

function social() {
  return new Social({ card: { nickname: '나', speech: '반말', habits: {} }, agentNames: ['A', 'B'], send: () => {}, rng: () => 0.5, now: () => 0 });
}

test('시민이 아는 주변 사람 자리 · 장소는 JSON state 와 v2 바이너리가 같다 (0.02m 단위 안)', () => {
  const rng = seeded(5);
  const ids = Array.from({ length: 40 }, (_, i) => `id-${i}`);
  const welcome = { t: 'welcome', you: 'me', players: ids.map((id, i) => ({ id, s: i + 1, name: i % 3 ? `시민${i}` : `사람${i}`, x: 0, z: 0, pl: 'world' })) };
  const viaJson = social(), viaWire = social(), table = new StateTable();
  viaJson.onMessage(welcome, { x: 0, z: 0 });
  viaWire.onMessage(welcome, { x: 0, z: 0 });
  table.onMessage(welcome);
  const known = new Map();
  for (let tick = 0; tick < 50; tick++) {
    const moved = ids.filter(() => rng() < 0.4).map((id) => ({ id, p: { x: rng() * 300 - 150, y: 0, z: rng() * 300 - 150, yaw: 0, a: 'walk' } }));
    const placeChanged = moved.filter(() => rng() < 0.1).map(({ id }) => ({ id, pl: PLACES[Math.floor(rng() * PLACES.length)], on: null }));
    for (const c of placeChanged) moved.find((m) => m.id === c.id).pl = c.pl;
    // JSON state (옛 접속): 움직인 주민 자세 그대로
    viaJson.onMessage({ t: 'state', ps: moved.map(({ id, p, pl }) => ({ id, x: p.x, z: p.z, ...(pl ? { pl } : {}) })) }, { x: 0, z: 0 });
    // v2: 장소는 pl 사건으로 먼저, 자세는 바이너리로 (지난번 보낸 값과 같은 칸은 빠짐)
    if (placeChanged.length) table.onMessage({ t: 'pl', ps: placeChanged });
    const bytes = encodeState(moved.map(({ id, p }) => ({ s: ids.indexOf(id) + 1, p, known: known.get(id), place: placeChanged.some((c) => c.id === id) })));
    for (const { id, p } of moved) known.set(id, p);
    const ps = table.decode(bytes.slice().buffer);
    if (ps.length) viaWire.onMessage({ t: 'state', ps }, { x: 0, z: 0 });
  }
  for (const id of ids) {
    const a = viaJson.others.get(id), b = viaWire.others.get(id);
    assert.equal(b.name, a.name, id);
    assert.equal(b.pl, a.pl, id);
    assert.ok(Math.abs(a.x - b.x) <= 0.011 && Math.abs(a.z - b.z) <= 0.011, `${id}: ${a.x},${a.z} vs ${b.x},${b.z}`);
  }
});
