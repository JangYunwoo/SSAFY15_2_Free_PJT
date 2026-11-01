import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bytes, count, duration, levelClass, levelLabel, millis, nodeCards, nodeTitle, percent, shouldRefresh, sortedWarnings,
} from '../admin/opsOverview.js';

// 운영 상태 한 화면 (9번 2-e): 서버 등급 → 색, 단위 변환, 노드 × 칸 카드

test('등급 색: 서버가 준 ok · warn · critical 그대로, 모르는 값 · 없음은 회색', () => {
  assert.equal(levelClass('ok'), 'ops-ok');
  assert.equal(levelClass('warn'), 'ops-warn');
  assert.equal(levelClass('critical'), 'ops-critical');
  assert.equal(levelClass('info'), 'ops-info');
  assert.equal(levelClass(undefined), 'ops-unknown');
  assert.equal(levelClass('<script>'), 'ops-unknown');
  assert.equal(levelLabel('critical'), '위험');
  assert.equal(levelLabel(null), '알 수 없음');
});

test('단위: 비율 % · 바이트 MB/GB · 초 → 분/시간/일 · ms/초, 없는 값은 -', () => {
  assert.equal(percent(0.123), '12.3%');
  assert.equal(percent(1), '100%');
  assert.equal(percent(null), '-');
  assert.equal(percent(Number.NaN), '-');
  assert.equal(bytes(512 * 1024 * 1024), '512MB');
  assert.equal(bytes(1.5 * 1024 ** 3), '1.5GB');
  assert.equal(bytes(2048), '2KB');
  assert.equal(bytes(10), '10B');
  assert.equal(bytes(undefined), '-');
  assert.equal(duration(45), '45초');
  assert.equal(duration(601), '10분');
  assert.equal(duration(3 * 3600 + 5 * 60), '3시간 5분');
  assert.equal(duration(2 * 86400 + 4 * 3600), '2일 4시간');
  assert.equal(duration(-5), '0초');
  assert.equal(duration(null), '-');
  assert.equal(millis(12.34), '12.3ms');
  assert.equal(millis(1250), '1.3초');
  assert.equal(millis(null), '-');
  assert.equal(count(1234.4), (1234).toLocaleString('ko-KR'));
  assert.equal(count(null), '-');
});

test('카드: 칸별 등급은 서버 levels 그대로 · CPU 는 프로세스/시스템 중 큰 값 · 없는 지표는 - 이고 등급 없음', () => {
  const node = {
    url: 'self', ok: true, roles: 'main', color: 'blue',
    metrics: { cpuProcess: 0.4, cpuSystem: 0.97, heapRatio: 0.5, heapUsed: 512 * 1024 ** 2, heapMax: 1024 ** 3, tickLagP99Ms: 40, tickTimeP99Ms: 5, dbActive: 3, dbMax: 10, workerAlive: null },
    levels: { cpu: 'critical', heap: 'ok', tick: 'warn', db: 'ok' },
    capacity: { arena: { used: 100, budget: 2190 } },
  };
  const cards = Object.fromEntries(nodeCards(node).map((c) => [c.key, c]));
  assert.equal(cards.cpu.text, '97%');
  assert.equal(cards.cpu.level, 'critical');
  assert.equal(cards.heap.sub, '512MB / 1GB');
  assert.equal(cards.tick.text, '40ms');
  assert.equal(cards.tick.level, 'warn');
  assert.equal(cards.db.text, '3 / 10');
  assert.equal(cards.worker.text, '-');
  assert.equal(cards.worker.level, null);
  assert.equal(cards.capacity.text, `arena 100/${(2190).toLocaleString('ko-KR')}`);
  assert.equal(cards.ws.text, '-');
  assert.equal(nodeTitle(node), '이 서버 (main · blue)');
  assert.equal(nodeTitle({ url: 'http://127.0.0.1:8083' }), 'http://127.0.0.1:8083');
  assert.ok(nodeCards({ ok: false, metrics: null }).every((c) => c.level === null));
});

test('경고 목록은 위험 → 경고 → 알림 순, 탭이 숨겨지면 다시 부르지 않음', () => {
  const sorted = sortedWarnings([{ level: 'info', code: 'a' }, { level: 'warn', code: 'b' }, { level: 'critical', code: 'c' }]);
  assert.deepEqual(sorted.map((w) => w.code), ['c', 'b', 'a']);
  assert.deepEqual(sortedWarnings(undefined), []);
  assert.equal(shouldRefresh({ visibilityState: 'hidden' }), false);
  assert.equal(shouldRefresh({ visibilityState: 'visible' }), true);
  assert.equal(shouldRefresh(null), true);
});
