// 같은 차 빠른 길 (실시간 동기화 S2, docs/designs/realtime-sync.md A2): 동승자가 보는 운전자 차 버퍼
import test from 'node:test';
import assert from 'node:assert/strict';
import { pushFastCar, sampleFastCar, FAST_DELAY, FAST_EXTRAP, FAST_BLEND, FAST_STALE } from '../src/game/remoteMotion.js';
import { StateTable, encodeRideCar, decodeRideCar } from '../src/game/netWire.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

// 20m/s 로 x 를 달리는 차: 보낸 시각 ts = 보낸 순간, 도착은 늘 30ms 뒤 (offset = 30)
const at = (sent) => ({ ts: sent & 0xffff, x: sent * 0.02, z: 0, h: 0 });

test('지연 120ms: 120ms 전 자리를 보간해 그림', () => {
  const r = {};
  for (let s = 0; s <= 1000; s += 100) pushFastCar(r, at(s), s + 30);
  // 내 시계 1100 → 보낸 시각 타임라인(offset 30) 에서 1070 − 120 = 950 의 자리
  const c = sampleFastCar(r, 1100);
  assert.equal(FAST_DELAY, 120);
  near(c.x, (1100 - 30 - FAST_DELAY) * 0.02);
  assert.equal(c.d, true);
});

test('점이 모자라면 마지막 속도로 최대 100ms 까지만 앞질러 그림', () => {
  const r = {};
  for (let s = 0; s <= 1000; s += 100) pushFastCar(r, at(s), s + 30);
  // 마지막 점 t=1030 (내 시계). 지연을 빼고 50ms 넘김 → 50ms 외삽
  near(sampleFastCar(r, 1030 + FAST_DELAY + 50).x, (1000 + 50) * 0.02);
  // 300ms 넘김 → 100ms 에서 멈춤
  near(sampleFastCar(r, 1030 + FAST_DELAY + 300).x, (1000 + FAST_EXTRAP) * 0.02);
  // 오래 안 오면 빠른 길을 쓰지 않음 (tick 길로)
  assert.equal(sampleFastCar(r, 1030 + FAST_STALE + 1), null);
});

test('외삽하던 중 새 점이 오면 튀지 않고 0.15초에 걸쳐 맞춤', () => {
  const r = {};
  for (let s = 0; s <= 1000; s += 100) pushFastCar(r, at(s), s + 30);
  const now = 1030 + FAST_DELAY + 200; // 100ms 넘게 비어서 외삽 상한에 걸림 (x = 1100*0.02)
  const before = sampleFastCar(r, now);
  near(before.x, 1100 * 0.02);
  // 차가 실제로는 1200 에 20m/s 로 와 있던 게 아니라 멈췄다 (x 그대로 20) — 새 점 도착
  pushFastCar(r, { ts: 1200, x: 20, z: 0, h: 0 }, now); // 늦게 도착 (타임라인 t = 1200 + 30)
  const right = sampleFastCar(r, now);
  near(right.x, before.x, 1e-9); // 도착한 순간엔 보이던 자리 그대로
  const mid = sampleFastCar(r, now + FAST_BLEND / 2);
  assert.ok(mid.x < before.x && mid.x > 20 - 1e-9, `중간 ${mid.x}`);
  near(sampleFastCar(r, now + FAST_BLEND + 1).x, 20); // 맞춤 끝 → 새 점 그대로 (멈춘 자리)
});

test('운전자 탭 숨김: 같은 자리 두 번 → 속도 0, 외삽으로 미끄러지지 않음', () => {
  const r = {};
  for (let s = 0; s <= 1000; s += 100) pushFastCar(r, at(s), s + 30);
  pushFastCar(r, at(1000), 1032); // 같은 ts · 같은 자리 다시
  near(sampleFastCar(r, 1030 + FAST_DELAY + 80).x, 1000 * 0.02);
});

test('rc 프레임 왕복 (서버 IslandWire.rideCar 와 같은 10B)', () => {
  const table = new StateTable();
  table.learn({ id: 'drv', s: 513, x: 0, y: 0, z: 0, yaw: 0 });
  const f = encodeRideCar(513, 4242, -123.45, 67.89, -2);
  assert.equal(f.length, 10);
  assert.equal(f[0], 3);
  const rc = decodeRideCar(f.buffer, table);
  assert.equal(rc.id, 'drv');
  assert.equal(rc.ts, 4242);
  near(rc.x, -123.45, 0.011);
  near(rc.z, 67.89, 0.011);
  near(rc.h, -2, 0.013);
  assert.equal(decodeRideCar(encodeRideCar(9, 1, 0, 0, 0), table), null); // 모르는 번호
});
