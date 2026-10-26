// 섬 위치 바이너리 v2 (서버 다듬기 S6): 왕복 · 양자화 오차 · 빠진 칸 · 장소 사건 · 서버와 같은 견본 바이트
import test from 'node:test';
import assert from 'node:assert/strict';
import { StateTable, encodeState, encodeMove, decodeMove, wrapTs, F, ANIMS } from '../src/game/netWire.js';

// backend IslandWireTest.GOLDEN 과 같음 (짧은 번호 3, x 12.34 · y 1 · z −5.5 · yaw 1 · walk · 장소 바뀜)
const GOLDEN = '0100032f0269feed242901';
const hex = (u) => [...u].map((b) => b.toString(16).padStart(2, '0')).join('');
const angleDiff = (a, b) => { const d = Math.abs(((a - b) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI); return d; };

let seed = 6;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

test('견본 바이트가 서버와 같다', () => {
  const u = encodeState([{ s: 3, p: { x: 12.34, y: 1, z: -5.5, yaw: 1, a: 'walk' }, place: true }]);
  assert.equal(hex(u), GOLDEN);
  const t = new StateTable();
  t.learn({ id: 'm1', s: 3, x: 0, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world' });
  const [p] = t.decode(u.buffer);
  assert.equal(p.id, 'm1');
  assert.ok(Math.abs(p.x - 12.34) <= 0.01 && Math.abs(p.z + 5.5) <= 0.01 && p.y === 1 && p.a === 'walk');
});

test('무작위 왕복: x·z ≤ 0.01m, y ≤ 0.125m (범위 밖 0.005m), yaw ≤ 0.71°, 차 · 중간 거리', () => {
  const t = new StateTable();
  for (let i = 0; i < 5000; i++) {
    const s = (i % 300) + 1;
    t.learn({ id: `m${s}`, s, x: 0, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world' });
    const y = i % 10 === 0 ? rnd() * 300 - 150 : rnd() * 60 - 8;
    const p = {
      x: rnd() * 1300 - 650, y, z: rnd() * 1300 - 650, yaw: rnd() * 40 - 20, a: ANIMS[i % 5],
      car: i % 3 === 0 ? { x: rnd() * 1300 - 650, z: rnd() * 1300 - 650, h: rnd() * 12 - 6, d: i % 2 === 0 } : null,
    };
    const [got] = t.decode(encodeState([{ s, p, mid: i % 4 === 0 }]));
    assert.equal(got.id, `m${s}`);
    assert.ok(Math.abs(got.x - p.x) <= 0.01 + 1e-9 && Math.abs(got.z - p.z) <= 0.01 + 1e-9, 'x · z');
    const coarse = y >= -8.125 && y < 55.625;
    assert.ok(Math.abs(got.y - y) <= (coarse ? 0.125 : 0.005) + 1e-9, `y ${y} → ${got.y}`);
    assert.ok(angleDiff(got.yaw, p.yaw) * 180 / Math.PI <= 0.71, 'yaw');
    assert.equal(got.a, p.a);
    assert.equal(got.hz, i % 4 === 0 ? 2 : undefined);
    if (p.car) {
      assert.ok(Math.abs(got.car.x - p.car.x) <= 0.01 + 1e-9 && Math.abs(got.car.z - p.car.z) <= 0.01 + 1e-9);
      assert.ok(angleDiff(got.car.h, p.car.h) * 180 / Math.PI <= 0.71);
      assert.equal(got.car.d, p.car.d);
    } else assert.equal(got.car, null);
  }
});

test('빠진 칸은 마지막 값 그대로: 걷기만 하면 8B, 차를 내리면 car null', () => {
  const t = new StateTable();
  t.learn({ id: 'a', s: 7, x: 0, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world' });
  const first = { x: 10, y: 2, z: 10, yaw: 1, a: 'walk', car: { x: 3, z: 4, h: 0.5, d: false } };
  t.decode(encodeState([{ s: 7, p: first }]));
  const walked = { ...first, x: 10.4 };
  const u = encodeState([{ s: 7, p: walked, known: first }]);
  assert.equal(u.length, 8);
  const [p] = t.decode(u);
  assert.ok(Math.abs(p.x - 10.4) <= 0.01);
  assert.equal(p.y, 2);
  assert.equal(p.a, 'walk');
  assert.ok(Math.abs(p.car.x - 3) <= 0.01, '차 칸이 없어도 차는 그대로');
  const [off] = t.decode(encodeState([{ s: 7, p: { ...walked, car: null }, known: walked }]));
  assert.equal(off.car, null);
  assert.equal(encodeState([{ s: 7, p: walked, known: walked }]).length, 1, '같으면 안 씀');
});

test('장소 사건이 먼저 오면 그다음 레코드에 pl · on 이 붙고, 모르는 번호 · 잘린 프레임은 건너뜀', () => {
  const t = new StateTable();
  t.learn({ id: 'a', s: 1, x: 0, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world' });
  t.places([{ id: 'a', pl: 'shop:cafe', on: 'm9' }]);
  const u = encodeState([
    { s: 99, p: { x: 1, y: 0, z: 1, yaw: 0, a: 'idle' } },
    { s: 1, p: { x: 2, y: 0, z: 2, yaw: 0, a: 'idle' }, place: true },
  ]);
  const ps = t.decode(u);
  assert.equal(ps.length, 1);
  assert.equal(ps[0].pl, 'shop:cafe');
  assert.equal(ps[0].on, 'm9');
  assert.deepEqual(t.decode(u.slice(0, u.length - 2)), [], '잘림');
  assert.deepEqual(t.decode(new Uint8Array([7, 0, 1, F.POS])), [], '종류가 다름');
  t.forget('a');
  assert.deepEqual(t.decode(u), []);
});

test('짧은 번호가 다른 주민에게 넘어가면 예전 주민은 잊는다', () => {
  const t = new StateTable();
  t.learn({ id: 'a', s: 5, x: 0, y: 0, z: 0, pl: 'world' });
  t.learn({ id: 'b', s: 5, x: 0, y: 0, z: 0, pl: 'world' });
  const [p] = t.decode(encodeState([{ s: 5, p: { x: 1, y: 0, z: 1, yaw: 0, a: 'idle' } }]));
  assert.equal(p.id, 'b');
  t.forget('a');
  assert.equal(t.decode(encodeState([{ s: 5, p: { x: 1, y: 0, z: 1, yaw: 0, a: 'idle' } }])).length, 1, 'a 를 잊어도 b 는 그대로');
});

test('move: 9B · 차 14B 왕복 (서버 IslandSocketTest 의 바이트와 같음), NaN 은 0', () => {
  const m = encodeMove({ x: 12.34, y: 1, z: -5.5, yaw: 1, a: 'run', car: null });
  assert.equal(hex(m), '0202026900' + '64feed29');
  const back = decodeMove(m);
  assert.ok(Math.abs(back.x - 12.34) <= 0.01 && back.a === 'run' && back.car === null);
  const c = encodeMove({ x: 1, y: 0, z: 2, yaw: 0, a: 'sit', car: { x: 5, z: 6, h: 1.2, d: true } });
  assert.equal(c.length, 14);
  assert.deepEqual(decodeMove(c).car.d, true);
  assert.equal(decodeMove(encodeMove({ x: NaN, y: Infinity, z: 0, yaw: NaN, a: '?' })).x, 0);
  assert.equal(decodeMove(new Uint8Array([2, 0x81, 0, 0, 0, 0, 0, 0, 0])), null);
});

test('벤치에 앉음(bench) · 바다 낚시(fish) 자세도 move · state 로 그대로 간다 (예전엔 idle 로 바뀌어 남들 눈에 그냥 서 있었음)', () => {
  for (const a of ['bench', 'fish']) {
    assert.equal(decodeMove(encodeMove({ x: 1, y: 0, z: 2, yaw: 0, a, car: null })).a, a);
    const t = new StateTable();
    t.learn({ id: 'p1', s: 7, x: 0, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world' });
    const [p] = t.decode(encodeState([{ s: 7, p: { x: 1, y: 0, z: 2, yaw: 0, a } }]));
    assert.equal(p.a, a);
  }
});

// ---------- v3: 보낸 시각 ts (실시간 동기화 S1) ----------

test('v3 move: 끝에 ts 2B (11B · 16B) · 감김 · v2 모양은 그대로', () => {
  const walk = encodeMove({ x: 1, y: 2, z: 3, yaw: 0.5, a: 'walk', car: null, ts: 70000.4 }, true);
  assert.equal(walk.length, 11);
  assert.equal(decodeMove(walk).ts, 70000 & 0xffff);
  const car = encodeMove({ x: 1, y: 0, z: 3, yaw: 0, a: 'sit', car: { x: 4, z: 5, h: 1, d: true }, ts: 65535 }, true);
  assert.equal(car.length, 16);
  const d = decodeMove(car);
  assert.equal(d.ts, 65535);
  assert.ok(d.car.d && Math.abs(d.car.x - 4) <= 0.01);
  const v2 = encodeMove({ x: 1, y: 2, z: 3, yaw: 0.5, a: 'walk', car: null, ts: 5 });
  assert.equal(v2.length, 9, 'withTs 가 아니면 ts 가 있어도 v2 9B');
  assert.equal('ts' in decodeMove(v2), false);
  assert.equal(wrapTs(65536 + 7.2), 7);
});

test('v3 state: F.TS 가 있으면 주민 칸 끝 u16 ts 를 p.ts 로 · 없으면 ts 없음 · 다음 주민도 제대로 읽힘', () => {
  const t = new StateTable();
  t.learn({ id: 'a', s: 1, x: 0, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world' });
  t.learn({ id: 'b', s: 2, x: 0, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world' });
  const u = encodeState([
    { s: 1, p: { x: 10, y: 0, z: 1, yaw: 0, a: 'sit', car: { x: 10, z: 1, h: 0.5, d: true } }, ts: 65530 },
    { s: 2, p: { x: -3, y: 0, z: 2, yaw: 1, a: 'walk' } },
  ]);
  const [a, b] = t.decode(u);
  assert.equal(a.ts, 65530);
  assert.ok(Math.abs(a.car.x - 10) <= 0.01 && a.car.d);
  assert.equal('ts' in b, false);
  assert.ok(Math.abs(b.x + 3) <= 0.01 && b.a === 'walk');
  // ts 2B 가 잘린 프레임: 그 주민부터 버림 (예외 없음)
  assert.equal(t.decode(u.slice(0, 1 + 3 + 4 + 1 + 1 + 1 + 5 + 1)).length, 0);
  assert.equal(F.TS, 128);
});
