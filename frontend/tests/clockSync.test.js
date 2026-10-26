import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ClockSync, clockSample, bestOffset } from '../src/game/clockSync.js';
import { npcTalkLabel } from '../src/game/npcTalkLabel.js';

test('표본 하나: offset = 서버now + RTT/2 - 받은 시각 · 거꾸로 된 시각은 버림', () => {
  // 서버가 내 시계보다 1000ms 빠름, 왕복 100ms (가는 길 50 · 오는 길 50)
  assert.deepEqual(clockSample(0, 1050, 100), { rtt: 100, offset: 1000 });
  assert.equal(clockSample(100, 0, 50), null);
  assert.equal(clockSample(NaN, 0, 50), null);
});

test('여러 표본 중 RTT 가 가장 짧은 것을 쓴다 (줄에서 오래 기다린 표본은 반쪽 가정이 틀림)', () => {
  const s = [
    clockSample(0, 1300, 400),   // 가는 길에 막힘: offset 1100 (틀림)
    clockSample(500, 1550, 560), // RTT 60 → 1020
    clockSample(1000, 2010, 1020), // RTT 20 → 1000 (가장 정확)
  ];
  assert.equal(bestOffset(s), 1000);
  assert.equal(bestOffset([]), null);
});

test('처음은 바로 맞추고, 그다음엔 1초에 10ms 까지만 따라간다', () => {
  const c = new ClockSync();
  assert.equal(c.read(0), null, '연결 전엔 null');
  c.rough(900, 0);
  assert.equal(c.read(0), 900, 'welcome 대강 값');
  c.add(0, 1050, 100);
  c.add(200, 1210, 220);
  assert.equal(c.settle(220), 1000);
  assert.equal(c.read(220), 1000, 'RTT 보정한 첫 값은 바로 (대강 값에서 튀어도 됨)');
  c.rough(500, 300);
  assert.equal(c.read(300), 1000, '맞춘 뒤엔 welcome 대강 값이 덮어쓰지 않음');

  c.add(1000, 2050 + 100, 1100); // 서버가 100ms 더 앞섬 → 1100
  assert.equal(c.settle(1100), 1100);
  assert.equal(c.read(1100), 1000, '바로 뛰지 않음');
  assert.equal(c.read(2100), 1010, '1초 → 10ms');
  assert.equal(c.read(6100), 1050);
  assert.equal(c.read(20000), 1100, '다 따라가면 그 값');
  assert.equal(c.read(19000), 1100, '시계가 뒤로 가도 움직이지 않음');

  assert.equal(c.settle(21000), null, '표본이 없으면 (옛 서버) 그대로');
  assert.equal(c.read(21000), 1100);
});

test('NPC 대화 중 표시: 받침에 따라 와 / 과', () => {
  assert.equal(npcTalkLabel('철수'), '💬 철수와 이야기 중');
  assert.equal(npcTalkLabel('김싸피'), '💬 김싸피와 이야기 중');
  assert.equal(npcTalkLabel('종빈'), '💬 종빈과 이야기 중');
  assert.equal(npcTalkLabel('Tom'), '💬 Tom와 이야기 중');
  assert.equal(npcTalkLabel(''), '💬 이야기 중');
});
