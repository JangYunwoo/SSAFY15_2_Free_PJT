import test from 'node:test';
import assert from 'node:assert/strict';
import { RideLagStat, MIN_SAMPLES } from '../src/game/rideLagStat.js';
import { FAST_DELAY } from '../src/game/remoteMotion.js';
import { ClockSync } from '../src/game/clockSync.js';
import { IslandNet } from '../src/game/net.js';

// 동승 화면 지연 보고 (14번 T8): rc 지연 p95 를 1분마다 {t:stat, rideLagP95}

test('고르게 온 rc: 화면 지연 = FAST_DELAY + 내 왕복 (가장 빠른 길 추정)', () => {
  const s = new RideLagStat();
  for (let i = 0; i < 100; i++) s.add({ id: 'd', ts: (5000 + i * 100) & 0xffff, x: 0, z: 0, h: 0 }, 10_000 + i * 100, 40);
  assert.equal(s.take(), FAST_DELAY + 40);
  assert.equal(s.take(), null, '꺼내면 비움');
});

test('늦게 온 점 (5%보다 많이): 늦은 만큼 p95 에 보임 · 왕복 모르면 0 으로', () => {
  const s = new RideLagStat();
  for (let i = 0; i < 100; i++) {
    const late = i % 10 === 9 ? 400 : 0; // 10% 가 0.4초 늦음
    s.add({ id: 'd', ts: i * 100, x: 0, z: 0, h: 0 }, 1000 + i * 100 + late, null);
  }
  assert.equal(s.take(), 400);
});

test('표본이 모자라면 (잠깐 탐 · rc 안 옴) 보고 안 함 · 이상한 ts 는 안 셈 · 운전자가 바뀌면 타임라인 새로', () => {
  const s = new RideLagStat();
  for (let i = 0; i < MIN_SAMPLES - 1; i++) s.add({ id: 'd', ts: i * 100 }, 1000 + i * 100, 10);
  s.add({ id: 'd', ts: -1 }, 5000, 10);
  s.add({ id: 'd', ts: 1.5 }, 5000, 10);
  s.add({ id: 'd', ts: 70_000 }, 5000, 10);
  s.add(null, 5000, 10);
  assert.equal(s.take(), null);

  for (let i = 0; i < 30; i++) s.add({ id: 'a', ts: i * 100 }, 1000 + i * 100, 0);
  for (let i = 0; i < 30; i++) s.add({ id: 'b', ts: 40_000 + i * 100 }, 4000 + i * 100, 0); // 다른 운전자: 다른 시계
  assert.equal(s.take(), FAST_DELAY, '운전자 시계가 달라도 튀지 않음');
});

test('ClockSync.rtt: 맞출 때 가장 짧은 왕복, 표본 없으면 그대로', () => {
  const c = new ClockSync();
  assert.equal(c.rtt, null);
  c.add(0, 1050, 100);
  c.add(200, 1210, 230);
  c.settle(230);
  assert.equal(c.rtt, 30);
  c.settle(300);
  assert.equal(c.rtt, 30);
});

test('net: rc 를 모아 1분마다 stat 하나, 동승 아니면(rc 없음) 안 보냄 · reconnect 뒤 hello 에 handoff', () => {
  const sent = [];
  const net = new IslandNet({ hello: () => ({}), pose: () => null, on: {} });
  net.send = (m) => sent.push(m);
  Object.defineProperty(net, 'online', { get: () => true });
  net.reportRideLag();
  assert.equal(sent.length, 0, 'rc 없음 → 안 보냄');
  for (let i = 0; i < 40; i++) net.receive({ t: 'rc', id: 'd', ts: i * 100, x: 1, z: 2, h: 0 });
  net.reportRideLag();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].t, 'stat');
  assert.ok(Number.isInteger(sent[0].rideLagP95) && sent[0].rideLagP95 >= FAST_DELAY);
  net.reportRideLag();
  assert.equal(sent.length, 1, '다음 1분에 rc 가 없으면 안 보냄');

  net.moveLater = () => {};
  net.receive({ t: 'reconnect', in: 100 });
  assert.equal(net.handoff, true);
});
