import test from 'node:test';
import assert from 'node:assert/strict';
import { STOP_LIMITS, aggregate, conditionOf, median, runRow, stopReason, toCsv, toMarkdown } from '../../tools/perf/agent-society.mjs';
import { recoveryAfter, seededRandom } from '../../tools/perf/realtime.mjs';
import { frameStats } from '../../tools/perf/browser-fps.mjs';
import { baselineSql, npcQuality } from '../../tools/perf/npc-quality.mjs';

const ok = (at, extra = {}) => ({ at, cpu: 0.3, heap: 100, heapMax: 1000, hikariTimeout: 0, uptime: at / 1000, unreachable: false, win: { n: 40, fail: 0, p95: 200 }, ...extra });

test('stop guard stays quiet on a healthy run', () => {
  const h = Array.from({ length: 10 }, (_, i) => ok(i * 5000 + 100_000));
  assert.equal(stopReason(h, { hikariTimeout: 0 }), null);
  assert.equal(stopReason([], {}), null);
});

test('fixed seed produces a repeatable random stream', () => {
  const a = seededRandom(20261109), b = seededRandom(20261109), c = seededRandom(7);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  assert.notEqual(a(), c());
});

test('stop guard needs two consecutive bad windows for error rate and p95', () => {
  const bad = { win: { n: 40, fail: 4, p95: 200 } }; // 10%
  assert.equal(stopReason([ok(0), ok(5000, bad)]), null, 'one bad window is not enough');
  assert.equal(stopReason([ok(0, bad), ok(5000, bad)]), 'ERROR_RATE_5PCT');
  assert.equal(stopReason([ok(0, { win: { n: 5, fail: 5, p95: 1 } }), ok(5000, { win: { n: 5, fail: 5, p95: 1 } })]), null, 'tiny windows are ignored');
  const slow = { win: { n: 10, fail: 0, p95: 6000 } };
  assert.equal(stopReason([ok(0, slow), ok(5000)]), null);
  assert.equal(stopReason([ok(0, slow), ok(5000, slow)]), 'API_P95_5S');
});

test('stop guard catches pool timeouts, restarts, unreachable server and heap exhaustion at once', () => {
  assert.equal(stopReason([ok(0, { hikariTimeout: 1 })], { hikariTimeout: 1 }), null, 'old timeouts before the run do not count');
  assert.equal(stopReason([ok(0, { hikariTimeout: 2 })], { hikariTimeout: 1 }), 'DB_POOL_TIMEOUT');
  assert.equal(stopReason([ok(0, { uptime: 500 }), ok(5000, { uptime: 3 })]), 'SERVER_RESTARTED');
  const down = { unreachable: true, cpu: null, uptime: null };
  assert.equal(stopReason([ok(0), ok(5000, down), ok(10000, down)]), null);
  assert.equal(stopReason([ok(0, down), ok(5000, down), ok(10000, down)]), 'SERVER_UNREACHABLE');
  assert.equal(stopReason([ok(0, { heap: 990, heapMax: 1000 })]), 'HEAP_NEAR_OOM');
});

test('stop guard requires CPU at 95 percent for five unbroken minutes', () => {
  const hot = (at) => ok(at, { cpu: 0.97 });
  const four = Array.from({ length: 49 }, (_, i) => hot(i * 5000));
  assert.equal(stopReason(four), null, '4 minutes is not enough');
  const five = Array.from({ length: 61 }, (_, i) => hot(i * 5000));
  assert.equal(stopReason(five), 'CPU_95_5MIN');
  const broken = [...Array.from({ length: 40 }, (_, i) => hot(i * 5000)), ok(200_000), ...Array.from({ length: 40 }, (_, i) => hot(205_000 + i * 5000))];
  assert.equal(stopReason(broken), null, 'a cool sample resets the clock');
  assert.equal(STOP_LIMITS.cpu, 0.95);
});

test('run rows keep missing values as null and compute error rate from API totals', () => {
  const row = runRow({
    label: 's4-150-r2', scenario: 'A', users: 150, api: { '(전체)': { n: 200, fail: 3, p50: 10, p95: 90, p99: 300, max: 900 } },
    server: { hikari: { activeMax: 7, pendingMax: 0, timeouts: 0 }, serverClosed: { idle: 2 }, cpuAvgPct: 30, restarts: 0 }, clients: { closedByServer: 1 },
  });
  assert.equal(row.errorRatePct, 1.5);
  assert.equal(row.wsServerClosedTotal, 2);
  assert.equal(row.onlineAllMs, null);
  assert.equal(row.aborted, null);
  assert.equal(runRow({ label: 'x-r1' }).errorRatePct, null, 'no API calls means unknown, not 0%');
  assert.equal(runRow({ label: 'x-r1', abort: { reason: 'CPU_95_5MIN' } }).aborted, 'CPU_95_5MIN');
});

test('aggregation reports median and range, and markdown leaves aborted runs out of the median', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([null, undefined]), null);
  assert.deepEqual(aggregate([{ a: 1 }, { a: 5 }, { a: 3 }], ['a']).a, { median: 3, min: 1, max: 5, n: 3 });
  assert.equal(conditionOf('stagger-150-r3'), 'stagger-150');
  const rows = [{ run: 's1-10-r1', apiP95: 100 }, { run: 's1-10-r2', apiP95: 300 }, { run: 's1-10-r3', apiP95: 9999, aborted: 'API_P95_5S' }];
  const md = toMarkdown(rows);
  assert.match(md, /\| s1-10 \| 2\/3 \| s1-10-r3:API_P95_5S \|/);
  assert.match(md, /200 \(100~300\)/);
  assert.equal(toCsv([{ a: 1, b: 'x,y' }]), 'a,b\n1,"x,y"\n');
  assert.equal(toCsv([]), '');
});

test('burst recovery waits for three calm samples after everyone is online', () => {
  const s = (at, cpu, pending) => ({ at, cpu, hikariPending: pending });
  const samples = [s(0, 0.9, 3), s(5000, 0.9, 0), s(10000, 0.5, 0), s(15000, 0.5, 0), s(20000, 0.4, 0)];
  assert.equal(recoveryAfter(samples, 1000), 9000);
  assert.equal(recoveryAfter(samples, null), null);
  assert.equal(recoveryAfter([s(0, 0.9, 0), s(5000, 0.9, 0), s(10000, 0.9, 0)], 0), null, 'never calm');
});

test('frame stats compute average and 1% low fps from frame deltas', () => {
  const deltas = [...Array(99).fill(16.67), 100];
  const f = frameStats(deltas);
  assert.equal(f.frames, 100);
  assert.equal(f.low1Fps, 10);
  assert.ok(f.avgFps > 55 && f.avgFps < 60);
  assert.equal(f.over33Pct, 1);
  assert.equal(frameStats([]).avgFps, null);
});

test('npc quality prefers the exact SQL window and keeps unknown rates null', () => {
  const q = npcQuality({ totals: { stalls: 2, ai: { calls: 0, avgLatencyMs: null } } }, {
    b1: { selected: 50, started: 48, done: 40, verified_done: 36, failed: 5, cancelled: 5, not_started_30s: 2, start_eligible: 50 },
    recovery: { failures: 5, recovered: 4 }, stuck: { beats: 100, stuck: 1 }, b4: { lines: 0, repeated: 0 },
    b3: [{ kind: 'LIFE', goals: 2, avg_stuck_min: 3.5 }],
    b6: { plans: 2, invited: 4, accepted: 3, arrived: 2, accepted_all: 3, done: 1, finished: 2 },
  });
  assert.equal(q.verifiedSuccessRate, 0.8);
  assert.equal(q.startLagOver30sRate, 0.04);
  assert.equal(q.recoveryRate, 0.8);
  assert.equal(q.stuckHeartbeatRate, 0.01);
  assert.equal(q.chatRepetitionRate, null, 'no chat lines means unknown');
  assert.equal(q.stalls, 2);
  assert.deepEqual(q.goalStagnation, [{ kind: 'LIFE', goals: 2, avg_stuck_min: 3.5 }]);
  assert.equal(q.appointments.acceptanceRate, 0.75);
  assert.equal(q.appointments.arrivalRate, 0.6667);
  assert.equal(q.appointments.completionRate, 0.5);
  assert.equal(npcQuality(null, {}).verifiedSuccessRate, null);
  const sql = baselineSql('2026-11-08T00:00:00Z', '2026-11-08T01:00:00Z');
  assert.match(sql.b1, /evidence_level='both'/);
  assert.match(sql.b3, /status IN \('ACTIVE','BLOCKED'\)/);
  assert.match(sql.b6, /agent_social_plan_members/);
  assert.match(sql.recovery, /n.status='DONE'/);
});
