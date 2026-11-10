// 핵심 두뇌 공통 계약 (docs/agents/core-contract.md): 실패 분류 · 복구 · lease · 멱등 키 · 행동 기록 필드
// node --test agents/test/core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANCEL_REASONS, FailureStreaks, TABLE, classify, isCancelReason, needsAttention, recover } from '../core/failures.mjs';
import { LeaseClient } from '../core/lease.mjs';
import { IdempotencyKeys, idempotentApi, outcomeUnknown } from '../core/idempotency.mjs';
import { ActionTracker, proofOf } from '../telemetry.mjs';
import { Agenda } from '../scheduler.mjs';
import { Checkpoint } from '../world.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const JAVA = readFileSync(join(ROOT, 'backend/src/main/java/com/ssafy/seoulisland/agent/AgentFailures.java'), 'utf8');

function javaSet(name) {
  const m = JAVA.match(new RegExp(`static final Set<String> ${name} = Set\\.of\\(([^;]*)\\);`));
  assert.ok(m, `AgentFailures.java 에 ${name} 표가 있어야 한다`);
  return [...m[1].matchAll(/"([A-Z_]+)"/g)].map((x) => x[1]).sort();
}

test('실패 분류 표는 서버 AgentFailures.java 와 같다 (버전 failure-v1)', () => {
  const names = { TRANSIENT_NETWORK: 'TRANSIENT', RATE_LIMITED: 'RATE', STALE_WORLD_STATE: 'STALE', INSUFFICIENT_FUNDS: 'FUNDS',
    CONTENT_LOCKED: 'LOCKED', PATH_NOT_FOUND: 'PATH', VENUE_FULL: 'FULL', AI_UNAVAILABLE: 'AI', PERMANENT_INVALID: 'INVALID' };
  for (const [cls, javaName] of Object.entries(names)) assert.deepEqual([...TABLE[cls]].sort(), javaSet(javaName), cls);
  assert.deepEqual([...CANCEL_REASONS].sort(), javaSet('CANCEL_REASONS'));
  assert.match(JAVA, /VERSION = "failure-v1"/);
});

test('분류: 정확한 표 → 포함 · 접두 규칙 → 모르면 UNCLASSIFIED (숨기지 않음)', () => {
  assert.equal(classify('TIMEOUT'), 'TRANSIENT_NETWORK');
  assert.equal(classify('rate_limited'), 'RATE_LIMITED');
  assert.equal(classify('INSUFFICIENT_COIN'), 'INSUFFICIENT_FUNDS');
  assert.equal(classify('SHOP_COIN_INSUFFICIENT'), 'INSUFFICIENT_FUNDS');
  assert.equal(classify('ROOM_LOCKED'), 'CONTENT_LOCKED');
  assert.equal(classify('TRAVEL_FAILED'), 'PATH_NOT_FOUND');
  assert.equal(classify('TABLE_FULL'), 'VENUE_FULL');
  assert.equal(classify('ALREADY_OWNED'), 'PERMANENT_INVALID');
  assert.equal(classify('INVALID_SEAT'), 'PERMANENT_INVALID');
  assert.equal(classify('WEIRD_THING'), 'UNCLASSIFIED');
  assert.equal(classify(null), 'UNCLASSIFIED');
  assert.ok(isCancelReason('admin_stop') && isCancelReason('PREEMPTED') && !isCancelReason('TIMEOUT'));
});

test('복구 정책: 일시 오류는 재시도, 같은 원인 3번이면 재계획, 영구 오류는 바로 포기, 5번이면 관리자 주의', () => {
  assert.equal(recover('TRANSIENT_NETWORK', 1), 'RETRY');
  assert.equal(recover('RATE_LIMITED', 2), 'RETRY');
  assert.equal(recover('TRANSIENT_NETWORK', 3), 'REPLAN');
  assert.equal(recover('PATH_NOT_FOUND', 1), 'FALLBACK');
  assert.equal(recover('VENUE_FULL', 1), 'FALLBACK');
  assert.equal(recover('AI_UNAVAILABLE', 1), 'FALLBACK');
  assert.equal(recover('STALE_WORLD_STATE', 1), 'REPLAN');
  assert.equal(recover('INSUFFICIENT_FUNDS', 1), 'REPLAN');
  assert.equal(recover('PERMANENT_INVALID', 1), 'ABANDON');
  assert.equal(recover('PERMANENT_INVALID', 9), 'ABANDON');
  assert.ok(!needsAttention(4) && needsAttention(5));
});

test('연속 실패 세기: 같은 종류만 이어지고, 취소는 세지 않으며, 성공이면 끊긴다', () => {
  const s = new FailureStreaks();
  assert.equal(s.record('fishing', false, 'TIMEOUT'), 1);
  assert.equal(s.record('fishing', false, 'NETWORK'), 2, 'TIMEOUT · NETWORK 는 같은 종류');
  assert.equal(s.record('fishing', false, 'PREEMPTED'), 2, '끼어들기 취소는 실패가 아님');
  assert.equal(s.record('fishing', false, 'TRAVEL_FAILED'), 1, '다른 종류면 다시 1');
  assert.equal(s.record('fishing', true), 0);
  assert.equal(s.get('fishing'), 0);
});

test('스케줄러 복구: 같은 원인 3번이면 단순 재시도 대신 대체, 영구 오류는 바로 포기, 다시 한 일은 실패한 실행과 이어진다', () => {
  let now = 0;
  const logs = [];
  const a = new Agenda({ now: () => now, retryBaseMs: 1000, log: (m) => logs.push(m) });
  a.submit({ kind: 'farming', maxAttempts: 10 });
  let task = a.take();
  assert.equal(a.complete(task, false, 'SERVER_ERROR', { actionKey: 'k1' }), 'retry');
  now += 1000;
  task = a.take();
  assert.equal(task.recoveredFrom, 'k1', '재시도는 실패한 실행과 연결');
  assert.equal(a.complete(task, false, 'TIMEOUT', { actionKey: 'k2' }), 'retry');
  now += 2000;
  task = a.take();
  assert.equal(a.complete(task, false, 'NETWORK', { actionKey: 'k3' }), 'fallback', '같은 원인 3번: 횟수가 남아도 재계획');
  const fb = a.take();
  assert.equal(fb.kind, 'fishing');
  assert.equal(fb.recoveredFrom, 'k3');

  a.submit({ kind: 'minigame', maxAttempts: 5 });
  assert.equal(a.complete(a.take(), false, 'ALREADY_DONE'), 'gave_up', '영구 오류는 대체도 재시도도 없이 포기');
  assert.equal(a.size, 0);
});

test('스케줄러 복구: 돈 부족은 수입 확보(낚시)로 재계획하고, 5번 같은 원인이면 주의 목록', () => {
  const logs = [];
  const a = new Agenda({ now: () => 0, log: (m) => logs.push(m) });
  a.submit({ kind: 'shopping' });
  assert.equal(a.complete(a.take(), false, 'INSUFFICIENT_COIN', { actionKey: 'buy1' }), 'replan');
  const earn = a.take();
  assert.equal(earn.kind, 'fishing');
  assert.equal(earn.source, 'recovery');
  assert.equal(earn.recoveredFrom, 'buy1');
  assert.match(earn.why, /수입 확보/);
  for (let i = 0; i < 5; i++) a.complete({ kind: 'casino', attempts: 0, maxAttempts: 1 }, false, 'TABLE_FULL');
  assert.deepEqual(a.attention.get('casino'), { failureClass: 'VENUE_FULL', times: 5 });
  assert.ok(logs.some((m) => m.includes('관리자 주의')));
  a.complete({ kind: 'casino', attempts: 0, maxAttempts: 1 }, true);
  assert.equal(a.attention.has('casino'), false, '성공하면 주의 해제');
});

test('멱등 키: 결과를 모르는 요청(타임아웃 · 500)은 다시 보낼 때 같은 키, 확실한 응답이면 잊는다', async () => {
  let n = 0;
  const keys = new IdempotencyKeys({ uuid: () => `key-${++n}` });
  const seen = [];
  const replies = [null, { status: 500, ok: false }, { status: 200, ok: true, json: { ok: true } }];
  const api = idempotentApi(async (method, path, body, headers) => {
    seen.push(headers['Idempotency-Key']);
    const r = replies.shift();
    if (!r) throw new Error('timeout');
    return r;
  }, keys);
  await assert.rejects(api('POST', '/api/v1/shop/buy', { item: 'hat01' }, { idem: true }));
  assert.equal((await api('POST', '/api/v1/shop/buy', { item: 'hat01' }, { idem: true })).status, 500);
  assert.equal((await api('POST', '/api/v1/shop/buy', { item: 'hat01' }, { idem: true })).status, 200);
  assert.deepEqual(seen, ['key-1', 'key-1', 'key-1'], '같은 구매는 결과를 알 때까지 같은 키 (서버가 한 번만 처리)');
  assert.equal(keys.size, 0, '200 을 받으면 잊는다');
  const next = keys.keyFor('POST', '/api/v1/shop/buy', { item: 'hat01' });
  assert.equal(next.reused, false, '다음 구매는 새 키');
  assert.equal(keys.keyFor('POST', '/x', { a: 1 }, 'farm:3:123').key, 'farm:3:123', '같은 일은 같은 키(opts.key)');
  assert.ok(outcomeUnknown({ status: 429 }) && !outcomeUnknown({ status: 409 }));
});

test('멱등 키: 재시작해도(체크포인트) 결과 모르는 요청 키가 이어지고, 오래되면 버린다', () => {
  let now = 0;
  const a = new IdempotencyKeys({ now: () => now, uuid: () => 'k-a' });
  const { key, fp } = a.keyFor('POST', '/api/v1/casino/bet', { amount: 100 });
  a.settle(fp, key, { status: 503 });
  const b = new IdempotencyKeys({ now: () => now, uuid: () => 'k-b' });
  b.import(a.export());
  assert.equal(b.keyFor('POST', '/api/v1/casino/bet', { amount: 100 }).key, 'k-a', '재시작 뒤에도 같은 베팅은 같은 키');
  now += 31 * 60_000;
  assert.equal(b.keyFor('POST', '/api/v1/casino/bet', { amount: 100 }).key, 'k-b', '30분 지나면 잊는다');
  const c = new IdempotencyKeys({ uuid: () => 'k-c' });
  c.import({ bad: { key: 1 } });
  assert.equal(c.size, 0);
});

test('lease: 얻으면 token, 다른 실행기가 쥐면 멈추고, 옛 서버(404)면 lease 없이 계속', async () => {
  const replies = [
    { status: 200, ok: true, json: { token: 3, expiresAt: new Date(60_000).toISOString(), takenOver: true } },
    { status: 409, ok: false, json: { code: 'LEASE_HELD' } },
  ];
  const logs = [];
  const lease = new LeaseClient({ api: async () => replies.shift(), holder: 'h1', now: () => 0, log: (m) => logs.push(m) });
  assert.equal(await lease.acquire(), true);
  assert.equal(lease.fencingToken(), 3);
  assert.ok(logs.some((m) => m.includes('인계')));
  assert.equal(await lease.renew(), false, '다른 실행기가 인계받음');
  assert.equal(lease.held, false);

  let t = 0;
  const net = new LeaseClient({ api: async () => (t++ === 0 ? { status: 200, ok: true, json: { token: 1, expiresAt: new Date(10_000).toISOString() } } : null), now: () => 5_000 });
  assert.equal(await net.acquire(), true);
  assert.equal(await net.renew(), true, '네트워크 오류여도 만료 전이면 계속');

  const down = new LeaseClient({ api: async () => ({ status: 500, ok: false }) });
  assert.equal(await down.acquire(), true, '서버 오류로는 멈추지 않는다 (확실한 409 만 멈춤)');
  const pushed = new LeaseClient({ api: async () => (pushed.calls++ === 0 ? { status: 409, ok: false, json: { code: 'LEASE_HELD' } } : null) });
  pushed.calls = 0;
  assert.equal(await pushed.acquire(), false);
  assert.equal(await pushed.acquire(), false, '밀려난 뒤 네트워크 오류여도 계속 멈춤');

  const old = new LeaseClient({ api: async () => ({ status: 404, ok: false }) });
  assert.equal(await old.acquire(), true);
  assert.equal(old.fencingToken(), null, '옛 서버에는 token 을 싣지 않는다');
});

test('행동 기록: 판단 · 세계 상태 버전 · 복구 연결 · 증거 · fencing token 을 싣고, 서버 복구 조언을 받는다', async () => {
  const sent = [];
  const advice = [];
  let i = 0;
  const tracker = new ActionTracker({
    uuid: () => `a${++i}`, fencingToken: () => 7, onAdvice: (a) => advice.push(a),
    api: async (method, path, body) => {
      sent.push(body);
      if (body.status === 'FAILED') return { status: 200, ok: true, json: { recovery: 'RETRY', failureClass: 'TRANSIENT_NETWORK', streak: 1 } };
      return { status: 200, ok: true, json: {} };
    },
  });
  const act = tracker.begin('shopping', { decisionId: 42, worldStateVersion: 9, recoveredFrom: 'old-key', dedupeKey: 'buy_style:hat01' });
  tracker.start(act);
  tracker.settle(act, { ok: true, summary: '모자 삼', serverProof: { orderId: 'o-1', nested: { x: 1 } }, worldProof: { equipped: 'hat01' } });
  await tracker.flush();
  const done = sent.find((b) => b.status === 'DONE');
  assert.equal(done.decisionId, 42);
  assert.equal(done.worldStateVersion, 9);
  assert.equal(done.recoveredFrom, 'old-key');
  assert.equal(done.correlationId, 'a1');
  assert.equal(done.fencingToken, 7);
  assert.deepEqual(done.serverProof, { orderId: 'o-1' }, '증거는 평평한 짧은 값만');
  assert.deepEqual(done.worldProof, { equipped: 'hat01' });
  assert.ok(sent.every((b) => b.actionKey === 'a1'), '모든 단계가 같은 멱등 키');

  const f = tracker.begin('fishing');
  tracker.fail(f, 'TIMEOUT');
  await tracker.flush();
  assert.equal(advice.length, 1);
  assert.equal(advice[0].recovery, 'RETRY');
  assert.equal(proofOf([1, 2]), null);
  assert.equal(proofOf({}), null);
});

test('행동 기록: 인계된 뒤의 오래된 실행기 기록(409 STALE_LEASE)은 다시 보내지 않고 버린다', async () => {
  let calls = 0;
  const logs = [];
  const tracker = new ActionTracker({ uuid: () => 'k', log: (m) => logs.push(m),
    api: async () => { calls++; return { status: 409, ok: false, json: { code: 'STALE_LEASE' } }; } });
  tracker.begin('fishing');
  await tracker.flush();
  assert.equal(tracker.queue.length, 0);
  assert.equal(calls, 1);
  assert.ok(logs.some((m) => m.includes('STALE_LEASE')));
});

test('체크포인트: lease token 을 같이 보내 오래된 실행기의 저장을 서버가 막을 수 있게 한다', async () => {
  const bodies = [];
  const cp = new Checkpoint({ api: async (m, p, body) => { bodies.push(body); return { ok: true }; }, now: () => 1000, fencingToken: () => 5 });
  await cp.save({ a: 1 });
  assert.equal(bodies[0].fencingToken, 5);
  const plain = new Checkpoint({ api: async (m, p, body) => { bodies.push(body); return { ok: true }; }, now: () => 2000 });
  await plain.save({ a: 2 });
  assert.equal('fencingToken' in bodies[1], false);
});

test('1108 회귀: 멱등 API 는 호출자가 준 머리글(If-Match 등)을 버리지 않는다', async () => {
  const seen = [];
  const api = idempotentApi(async (method, path, body, headers) => { seen.push(headers); return { ok: true, status: 200, json: {} }; }, new IdempotencyKeys());
  await api('POST', '/x', undefined, { idem: true, key: 'k1', headers: { 'If-Match': '"2"' } });
  await api('GET', '/y', undefined, { headers: { 'If-Match': '"5"' } });
  assert.equal(seen[0]['If-Match'], '"2"');
  assert.ok(seen[0]['Idempotency-Key']);
  assert.equal(seen[1]['If-Match'], '"5"');
});
