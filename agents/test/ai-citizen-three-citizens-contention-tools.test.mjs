// 세 시민 동시 판단 시험 도구 (agents/ai-citizen/experiments/contention-tools.mjs)
// 시험용 문 · 기록이 실제 PlanScheduler 규칙(동시 1 · FIFO · 만료 · 예산)을 바꾸지 않는지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GatedPlanScheduler, tracedApi, rotate, decisionSummaryOf } from '../ai-citizen/experiments/contention-tools.mjs';
import { PLAN_DEFAULTS } from '../ai-citizen/plan-scheduler.mjs';

function clock(start = 1_000_000) {
  let t = start;
  const timers = [];
  return {
    now: () => t,
    setTimer: (fn, ms) => { const h = { at: t + ms, fn, live: true }; timers.push(h); return h; },
    clearTimer: (h) => { if (h) h.live = false; },
    advance(ms) { t += ms; for (const h of timers) if (h.live && h.at <= t) { h.live = false; h.fn(); } },
  };
}
const tick = () => new Promise((r) => setImmediate(r));

test('문이 닫혀 있으면 차례 없이 줄만 선다 → 열면 줄 선 순서대로 하나씩 (동시 1 · 기본값 그대로)', async () => {
  const c = clock();
  const s = new GatedPlanScheduler({ ...PLAN_DEFAULTS }, c);
  s.hold();
  const got = [];
  const ps = ['b', 'c', 'a'].map((k) => s.acquire(k).then((r) => { got.push(k); return r; }));
  await tick();
  assert.deepEqual(got, []);
  assert.deepEqual(s.waiting.map((w) => w.citizen), ['b', 'c', 'a']);
  assert.equal(s.maxWaitMs, 45_000);
  assert.equal(s.minIntervalMs, 30_000);
  s.open();
  await tick();
  assert.deepEqual(got, ['b']);
  assert.equal(s.active.size, 1);
  c.advance(3000);
  (await ps[0]).release();
  await tick();
  assert.deepEqual(got, ['b', 'c']);
  c.advance(4000);
  (await ps[1]).release();
  await tick();
  assert.deepEqual(got, ['b', 'c', 'a']);
  const a = await ps[2];
  assert.equal(a.waitedMs, 7000);
  a.release();
  assert.equal(s.stats.maxActive, 1);
  assert.deepEqual(s.trace.filter((t) => t.event === 'grant').map((t) => [t.citizen, t.waitedMs]), [['b', 0], ['c', 3000], ['a', 7000]]);
  assert.equal(s.trace.filter((t) => t.event === 'release').length, 3);
});

test('첫 차례 훅은 그때 기다리는 시민 목록을 받는다 · 훅이 던져도 차례는 그대로', async () => {
  const c = clock();
  const s = new GatedPlanScheduler({ ...PLAN_DEFAULTS }, c);
  const seen = [];
  s.onGrant = (g) => { seen.push([g.citizen, g.waitingAfter]); throw new Error('훅 실패'); };
  s.hold();
  const ps = ['x', 'y', 'z'].map((k) => s.acquire(k));
  s.open();
  const x = await ps[0];
  assert.equal(x.ok, true);
  assert.deepEqual(seen[0], ['x', ['y', 'z']]);
  x.release();
  (await ps[1]).release();
  (await ps[2]).release();
});

test('45초 넘게 기다리면 EXPIRED (drop) 로 남고 차례를 받지 않는다', async () => {
  const c = clock();
  const s = new GatedPlanScheduler({ ...PLAN_DEFAULTS }, c);
  s.hold();
  const p1 = s.acquire('a');
  const p2 = s.acquire('b');
  s.open();
  const a = await p1;
  c.advance(45_000);
  const b = await p2;
  assert.deepEqual(b, { ok: false, code: 'EXPIRED' });
  a.release();
  assert.equal(s.stats.expired, 1);
  assert.deepEqual(s.trace.filter((t) => t.event === 'drop').map((t) => [t.citizen, t.code]), [['b', 'EXPIRED']]);
  assert.equal(s.trace.some((t) => t.citizen === 'b' && t.event === 'grant'), false);
});

test('최소 간격 안의 요청은 줄에 서지 않고 reject 로 남고, budgetWaitMs 는 남은 간격을 알려 준다', async () => {
  const c = clock();
  const s = new GatedPlanScheduler({ ...PLAN_DEFAULTS }, c);
  (await s.acquire('a')).release();
  c.advance(10_000);
  const r = await s.acquire('a');
  assert.deepEqual(r, { ok: false, code: 'BUDGET_INTERVAL' });
  assert.equal(s.trace.at(-1).event, 'reject');
  assert.equal(s.budgetWaitMs(['a', 'b']), 20_000);
  c.advance(20_000);
  assert.equal(s.budgetWaitMs(['a', 'b']), 0);
});

test('tracedApi: 요청 시각 · 상태 · 코드만 남기고 스냅샷이면 그때 잔액 · 계정 · 사는 집 수 (본문 · 원문 없음)', async () => {
  let t = 100;
  const events = [];
  const api = tracedApi(async (m, p) => {
    t += 5;
    if (p.startsWith('/boom')) throw new Error('down');
    if (p.startsWith('/api/v1/agent/world-snapshot')) return { ok: true, status: 200, json: { economy: { coins: 1234, residentialHomes: 0 }, identity: { playerId: 'p1' } } };
    return { ok: false, status: 503, json: { code: 'MODEL_BUSY', content: 'secret' } };
  }, { events, now: () => t });
  await api('GET', '/api/v1/agent/world-snapshot?x=1');
  await api('POST', '/api/v1/agent/ai-citizen/planner-model', { messages: ['hidden'] });
  await assert.rejects(api('GET', '/boom'));
  assert.deepEqual(events[0], { method: 'GET', path: '/api/v1/agent/world-snapshot', start: 100, end: 105, status: 200, code: null, coins: 1234, playerId: 'p1', residentialHomes: 0 });
  assert.deepEqual(events[1], { method: 'POST', path: '/api/v1/agent/ai-citizen/planner-model', start: 105, end: 110, status: 503, code: 'MODEL_BUSY' });
  assert.equal(events[2].code, 'NETWORK');
  assert.equal(JSON.stringify(events).includes('hidden'), false);
  assert.equal(JSON.stringify(events).includes('secret'), false);
});

test('rotate: 라운드마다 첫 번째 시민이 바뀐다', () => {
  assert.deepEqual(rotate(['a', 'b', 'c'], 0), ['a', 'b', 'c']);
  assert.deepEqual(rotate(['a', 'b', 'c'], 1), ['b', 'c', 'a']);
  assert.deepEqual(rotate(['a', 'b', 'c'], 5), ['c', 'a', 'b']);
  assert.deepEqual(rotate([], 1), []);
});

test('decisionSummaryOf: 유효 · 폴백 · 만료를 구분하고 대기 · 모델 · 전체 시간을 계산', () => {
  const trace = [
    { citizen: 'a', event: 'enqueue', at: 10 }, { citizen: 'a', event: 'grant', at: 10, waitedMs: 0 }, { citizen: 'a', event: 'release', at: 3010 },
    { citizen: 'b', event: 'enqueue', at: 11 }, { citizen: 'b', event: 'grant', at: 3010, waitedMs: 2999 }, { citizen: 'b', event: 'release', at: 6000 },
    { citizen: 'c', event: 'enqueue', at: 12 }, { citizen: 'c', event: 'drop', at: 45_012, code: 'EXPIRED' },
  ];
  const events = [
    { method: 'GET', path: '/api/v1/agent/world-snapshot', start: 3011, end: 3020, coins: 900, playerId: 'b' },
    { method: 'POST', path: '/api/v1/agent/ai-citizen/planner-model', start: 3100, end: 5900, status: 200 },
  ];
  const rec = (valid, code) => ({ record: { correlationId: 'cid', coins: 900, shortfall: 4100, home: { target: { propertyId: 'h' } }, experience: { actionKeys: ['k'] },
    ai: { valid, code, action: valid ? 'WORK' : null, retries: 0, modelCalls: 1 } }, decisionId: 7 });
  const a = decisionSummaryOf({ citizen: 'a', requestAt: 10, trace, events: [], out: rec(true, null) });
  assert.equal(a.outcome, 'VALID');
  assert.equal(a.queueWaitMs, 0);
  const b = decisionSummaryOf({ citizen: 'b', requestAt: 11, trace, events, out: rec(false, 'REASON_MISMATCH') });
  assert.equal(b.outcome, 'REASON_MISMATCH');
  assert.equal(b.queueWaitMs, 2999);
  assert.equal(b.modelMs, 2800);
  assert.equal(b.totalMs, 5989);
  assert.equal(b.snapshotCoins, 900);
  assert.equal(b.decisionId, 7);
  const c = decisionSummaryOf({ citizen: 'c', requestAt: 12, trace, events: [], out: null });
  assert.equal(c.outcome, 'EXPIRED');
  assert.equal(c.queueWaitMs, 45_000);
  assert.equal(c.grantedAt, null);
  assert.equal(c.decisionId, null);
});
