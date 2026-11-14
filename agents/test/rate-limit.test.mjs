// 요청 제한(429) 대기 · 재전송 소유권 · 로그인 오류 분리 · 요청량 계측 (2026-11-11 운영 부하 실험 후속)
// node --test agents/test/rate-limit.test.mjs
// 실제 서버 · LLM 없이 가짜 서버(RateLimitFilter 와 같은 규칙)와 가상 시간으로 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RateGate, RequestStats, QueueMeter, RetryClock, heldResponse, isAccountLimit, limitBackoffMs, normalizeRoute,
  parseRetryAfter, serverWaitMs,
} from '../core/rate-gate.mjs';
import { createHttp, loginOrSignup, LoginError, signupMayHelp } from '../core/http-client.mjs';
import { IdempotencyKeys, idempotentApi } from '../core/idempotency.mjs';
import { LeaseClient } from '../core/lease.mjs';
import { ActionTracker } from '../telemetry.mjs';
import { EventLog } from '../world.mjs';
import { MemoryClient } from '../memory.mjs';
import { Relations } from '../society.mjs';
import { Learner } from '../learning.mjs';
import { questSkill as quest } from '../skills/quest.mjs';
import { defaultRecover, rateLimitDelayMs } from '../skills/skill.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const FILTER = readFileSync(join(ROOT, 'backend/src/main/java/com/ssafy/seoulisland/global/ratelimit/RateLimitFilter.java'), 'utf8');
const RUNNER = readFileSync(join(HERE, '..', 'runner.mjs'), 'utf8');

/** 가상 시계 */
function clock(start = Date.parse('2026-11-11T05:00:00Z')) {
  const c = { t: start, now: () => c.t, advance: (ms) => { c.t += ms; } };
  return c;
}

/**
 * RateLimitFilter.java 와 같은 규칙의 가짜 서버:
 *  - /api/v1/ 아래만 센다 · OPTIONS 제외 · GET/HEAD 는 조회 바구니(600) · 그 밖은 쓰기 바구니(60) · 창 1분
 *  - 행위자는 로그인했으면 player, 아니면 IP (로그인 · 회원가입은 IP)
 *  - 창 시작 + 1분이 지금보다 "앞"이면 새 창 · 넘으면 429 + Retry-After = max(1, 남은 시간 초 내림) · 본문 details
 */
function rateLimitedServer(c, { maxRequests = 60, maxReadRequests = 600, windowMs = 60_000, handler = null } = {}) {
  const windows = new Map();
  const server = { calls: [], windows };
  server.fetch = (actor) => async (url, init) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const method = init.method ?? 'GET';
    server.calls.push({ actor, method, path, headers: { ...init.headers }, body: init.body ? JSON.parse(init.body) : undefined, at: c.now() });
    if (path.startsWith('/api/v1/') && method !== 'OPTIONS') {
      const read = method === 'GET' || method === 'HEAD';
      const anon = path === '/api/v1/auth/login' || path === '/api/v1/auth/signup';
      const key = `${read ? 'read' : 'write'}:${anon ? 'ip:127.0.0.1' : `player:${actor}`}`;
      let w = windows.get(key);
      if (!w || w.startedAt + windowMs < c.now()) { w = { startedAt: c.now(), count: 0 }; windows.set(key, w); }
      const limit = read ? maxReadRequests : maxRequests;
      if (++w.count > limit) {
        const retryAfter = Math.max(1, Math.floor((w.startedAt + windowMs - c.now()) / 1000));
        return response(429, { code: 'RATE_LIMITED', message: '요청이 너무 잦습니다.', requestId: 'r', details: { retryAfterSeconds: retryAfter, maxRequests: limit } },
          { 'retry-after': String(retryAfter) });
      }
    }
    const custom = handler?.({ method, path, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers, actor });
    return custom ?? response(200, { ok: true });
  };
  return server;
}

function response(status, json, headers = {}) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { status, ok: status >= 200 && status < 300, headers: { get: (k) => h[k.toLowerCase()] ?? null }, text: async () => JSON.stringify(json) };
}

/** 시민 한 명의 통신층 (runner.mjs Agent 와 같은 조립) */
function citizen(c, server, actor = 'a', opts = {}) {
  const gate = new RateGate({ now: c.now, random: () => 0.5, ...opts });
  const stats = new RequestStats({ now: c.now });
  const http = createHttp({ base: 'http://game', fetchImpl: server.fetch(actor), gate, stats, csrf: () => ({ headerName: 'X-XSRF-TOKEN', token: 't' }) });
  return { gate, stats, http };
}

const sent = (server, actor, filter = () => true) => server.calls.filter((x) => x.actor === actor && filter(x)).length;

// ---------------------------------------------------------------------------
test('가짜 서버는 실제 RateLimitFilter 의 기본 한도 · 창 · 머리글 · 본문을 따른다', () => {
  assert.match(FILTER, /max-requests:60\}/, '쓰기 60회');
  assert.match(FILTER, /max-read-requests:600\}/, '조회 600회');
  assert.match(FILTER, /window:1m\}/, '창 1분');
  assert.match(FILTER, /"GET"\.equalsIgnoreCase\(request\.getMethod\(\)\) \|\| "HEAD"\.equalsIgnoreCase/, 'GET · HEAD 만 조회');
  assert.match(FILTER, /"player:" \+ authentication\.getName\(\)/, '로그인 사용자는 player 별');
  assert.match(FILTER, /"ip:" \+ request\.getRemoteAddr\(\)/, '로그인 전은 IP 별');
  assert.match(FILTER, /startedAt\.plus\(window\)\.isBefore\(now\)/, '창이 지나면 새 창');
  assert.match(FILTER, /Math\.max\(1, Duration\.between\(Instant\.now\(\), retryAt\)\.toSeconds\(\)\)/, 'Retry-After 는 초 내림 · 최소 1');
  assert.match(FILTER, /setHeader\("Retry-After", Long\.toString\(retryAfter\)\)/);
  assert.match(FILTER, /ErrorCode\.RATE_LIMITED/);
  assert.match(FILTER, /Map\.of\("retryAfterSeconds", retryAfter, "maxRequests", limit\)/, '본문 details');
});

test('Retry-After: 초 · HTTP 날짜 · 없음 · 틀린 값', () => {
  const now = Date.parse('2026-11-11T05:00:00Z');
  assert.equal(parseRetryAfter('47', now), 47_000);
  assert.equal(parseRetryAfter(' 0 ', now), 0);
  assert.equal(parseRetryAfter('Wed, 11 Nov 2026 05:00:30 GMT', now), 30_000);
  assert.equal(parseRetryAfter('Wed, 11 Nov 2026 04:59:00 GMT', now), 0, '지난 날짜는 0');
  for (const bad of [null, undefined, '', '   ', '-5', '1.5', 'soon', '12:00', 'Xyz, 99 Foo 2026']) assert.equal(parseRetryAfter(bad, now), null, String(bad));
  // 본문 retryAfterSeconds · retryAt 도 보고, 가장 긴 유효값을 쓴다
  assert.equal(serverWaitMs({ retryAfter: '5', json: { details: { retryAfterSeconds: 41 } } }, now), 41_000);
  assert.equal(serverWaitMs({ retryAfter: null, json: { details: { retryAt: '2026-11-11T05:02:00Z', retryAfterSeconds: 3 } } }, now), 120_000);
  assert.equal(serverWaitMs({ retryAfter: 'bad', json: { details: { retryAfterSeconds: 'x' } } }, now), null);
  assert.equal(serverWaitMs({ retryAfter: '-1', json: { details: { retryAfterSeconds: -3 } } }, now), null);
});

test('서버 대기시간이 없거나 틀리면 제한된 백오프 + jitter (상한을 넘지 않음)', () => {
  for (const r of [0, 0.5, 0.999]) {
    for (let n = 1; n <= 30; n++) {
      const ms = limitBackoffMs(n, { random: () => r });
      assert.ok(ms >= 1500 && ms <= 60_000, `${n}: ${ms}`);
    }
  }
  assert.ok(limitBackoffMs(1, { random: () => 0 }) < limitBackoffMs(4, { random: () => 0 }), '실패가 이어질수록 길게');
  const c = clock();
  const gate = new RateGate({ now: c.now, random: () => 0 });
  const a = gate.observe('POST', '/api/v1/agent/actions', { status: 429, json: { code: 'RATE_LIMITED', details: { maxRequests: 60 } }, retryAfter: 'garbage' });
  assert.equal(a.serverWaitMs, null);
  assert.equal(a.waitMs, 1500, '머리글이 틀리면 백오프');
  const b = gate.observe('POST', '/api/v1/agent/actions', { status: 429, json: { code: 'RATE_LIMITED', details: { maxRequests: 60 } } });
  assert.equal(b.waitMs, 3000, '머리글이 없으면 다음 백오프');
});

test('Retry-After 이전에는 실제로 보내지 않는다 · 끝나면 보낸다 (초 내림에도 같은 창 재429 없음)', async () => {
  const c = clock();
  const server = rateLimitedServer(c);
  const { http, stats } = citizen(c, server);
  c.advance(100); // 창 시작이 정수 초가 아니게
  for (let i = 0; i < 60; i++) assert.equal((await http('POST', '/api/v1/agent/heartbeat', {})).status, 200);
  c.advance(12_300);
  const limited = await http('POST', '/api/v1/agent/actions', { actionKey: 'k1' });
  assert.equal(limited.status, 429);
  assert.equal(limited.held, undefined, '서버가 준 429');
  assert.equal(limited.rateLimit.scope, 'account_write');
  assert.equal(limited.rateLimit.serverWaitMs, 47_000, '남은 47.6초 → 서버는 47 로 내림');
  const before = sent(server, 'a');
  for (const step of [1000, 20_000, 25_000]) {
    c.advance(step);
    const r = await http('POST', '/api/v1/agent/actions', { actionKey: 'k1' });
    assert.equal(r.status, 429); assert.equal(r.held, true, '보류 응답');
    assert.ok(r.retryAfterMs > 0);
  }
  assert.equal(sent(server, 'a'), before, '대기 중 실제 전송 0');
  assert.equal((await http('GET', '/api/v1/me')).status, 200, '조회는 쓰기 제한과 별개');
  assert.equal(sent(server, 'a', (x) => x.method === 'GET'), 1);
  c.advance(3000); // 429 뒤 49초 (서버 창은 47.6초 뒤 끝남 · 대기는 47초 + 여유 1초)
  const ok = await http('POST', '/api/v1/agent/actions', { actionKey: 'k1' });
  assert.equal(ok.status, 200, '서버 창이 끝난 뒤 다시 보내면 받아 준다');
  const s = stats.snapshot({ limit: 50 });
  assert.equal(s.totals.rateLimited, 1, '서버 429 는 한 번');
  assert.equal(s.totals.held, 3, '보류는 따로 센다');
  const row = s.routes.find((r) => r.route === 'POST /api/v1/agent/actions');
  assert.equal(row.rateLimited, 1); assert.equal(row.held, 3); assert.equal(row.sent, 2);
  assert.ok(row.heldWaitMsMax > 20_000);
});

test('반복 429 는 대기 끝 시각을 앞당기지 않는다', () => {
  const c = clock();
  const gate = new RateGate({ now: c.now, marginMs: 0 });
  const limit = (s) => ({ status: 429, json: { code: 'RATE_LIMITED', details: { retryAfterSeconds: s, maxRequests: 60 } }, retryAfter: String(s) });
  const first = gate.observe('POST', '/api/v1/agent/heartbeat', limit(50));
  c.advance(1000);
  const second = gate.observe('POST', '/api/v1/agent/journal', limit(5)); // 이미 보내 놓은 요청의 늦은 429
  assert.equal(second.until, first.until, '짧은 값이 와도 끝 시각은 그대로');
  assert.equal(gate.check('POST', '/api/v1/agent/events').until, first.until);
  // 성공 응답이 와도 막힌 시각을 지우지 않는다
  gate.observe('POST', '/api/v1/agent/events', { status: 200, json: {} });
  assert.ok(gate.check('POST', '/api/v1/agent/events'));
  c.advance(49_000);
  assert.equal(gate.check('POST', '/api/v1/agent/events'), null);
});

test('시민별 대기 상태는 따로: 시민 A 가 막혀도 시민 B 는 보낸다', async () => {
  const c = clock();
  const server = rateLimitedServer(c);
  const A = citizen(c, server, 'A');
  const B = citizen(c, server, 'B');
  for (let i = 0; i < 61; i++) await A.http('POST', '/api/v1/agent/events', {});
  assert.equal(A.gate.writeBlocked(), true);
  assert.equal(B.gate.writeBlocked(), false);
  const before = sent(server, 'B');
  const r = await B.http('POST', '/api/v1/agent/events', {});
  assert.equal(r.status, 200);
  assert.equal(sent(server, 'B'), before + 1);
  assert.equal((await A.http('POST', '/api/v1/agent/events', {})).held, true);
});

test('쓰기 제한 · 조회 제한 · 업무별 쿨다운을 구분한다', async () => {
  const c = clock();
  const gate = new RateGate({ now: c.now });
  // 낚시 쿨다운: 그 기능만
  gate.observe('POST', '/api/v1/fishing/casts', { status: 429, json: { code: 'FISH_CAST_COOLDOWN' } });
  assert.ok(gate.check('POST', '/api/v1/fishing/casts'));
  assert.equal(gate.check('POST', '/api/v1/agent/heartbeat'), null, '다른 쓰기는 그대로');
  assert.equal(gate.writeBlocked(), false, '새 행동 시작을 막지 않는다');
  // NPC 대화 간격: code 는 RATE_LIMITED 지만 maxRequests 가 없다 → 그 NPC 대화만
  gate.observe('POST', '/api/v1/npcs/bori/chat', { status: 429, json: { code: 'RATE_LIMITED', details: { retryAfterSeconds: 9 } } });
  assert.ok(gate.check('POST', '/api/v1/npcs/bori/chat'));
  assert.equal(gate.check('POST', '/api/v1/npcs/mongsil/chat'), null);
  assert.equal(gate.writeBlocked(), false);
  // 낚시 쉬어가기: details.retryAt 을 따른다
  const pace = gate.observe('POST', '/api/v1/fishing/casts', { status: 429, json: { code: 'FISH_PACE_COOLDOWN',
    details: { retryAt: new Date(c.now() + 600_000).toISOString(), retryAfterSeconds: 600 } } });
  assert.ok(pace.waitMs >= 600_000);
  // 조회 제한: 조회만
  gate.observe('GET', '/api/v1/agent/world-state', { status: 429, json: { code: 'RATE_LIMITED', details: { retryAfterSeconds: 30, maxRequests: 600 } } });
  assert.ok(gate.check('GET', '/api/v1/agent/relations'));
  assert.equal(gate.check('POST', '/api/v1/agent/heartbeat'), null);
  // 계정 쓰기 제한: 모든 쓰기, 조회는 아님 (조회 막힘은 따로 남아 있음)
  gate.observe('POST', '/api/v1/agent/heartbeat', { status: 429, json: { code: 'RATE_LIMITED', details: { retryAfterSeconds: 30, maxRequests: 60 } } });
  assert.equal(gate.writeBlocked(), true);
  assert.ok(gate.check('PUT', '/api/v1/agent/runtime-state'));
  assert.ok(gate.check('DELETE', '/api/v1/agent/spots/1'));
  // 로그인 전 요청(IP 바구니)은 로그인한 시민의 쓰기 바구니와 다르다
  assert.equal(gate.check('POST', '/api/v1/auth/login'), null);
  // /api/v1 밖은 계정 제한 대상이 아니다
  assert.equal(gate.check('POST', '/api/island/ping'), null);
  assert.equal(isAccountLimit({ code: 'RATE_LIMITED', details: { maxRequests: 60 } }), true);
  assert.equal(isAccountLimit({ code: 'RATE_LIMITED', details: {} }), false);
  assert.equal(isAccountLimit({ code: 'FISH_CAST_COOLDOWN', details: { maxRequests: 60 } }), false);
});

test('기능 바구니 수에 상한 (무제한 상태 없음)', () => {
  const c = clock();
  const gate = new RateGate({ now: c.now, maxFeatures: 5 });
  for (let i = 0; i < 40; i++) gate.observe('POST', `/api/v1/npcs/n${i}/chat`, { status: 429, json: { code: 'X' }, retryAfter: String(10 + i) });
  assert.ok([...gate.blocks.keys()].filter((k) => k.startsWith('feature:')).length <= 5);
});

test('행동 기록: 429 뒤 새 기록이 들어와도 대기 중에는 보내지 않고, 끝나면 같은 actionKey · 같은 순서로 한 번씩', async () => {
  const c = clock();
  const rows = [];
  const server = rateLimitedServer(c, { handler: ({ path, body }) => { if (path === '/api/v1/agent/actions') rows.push(body); return null; } });
  const { http } = citizen(c, server);
  for (let i = 0; i < 60; i++) await http('POST', '/api/v1/agent/heartbeat', {}); // 다른 기능이 이번 분 쓰기를 다 씀
  let n = 0;
  const t = new ActionTracker({ api: (m, p, b) => http(m, p, b), uuid: () => `key-${++n}`, now: c.now });
  const a = t.begin('fishing');
  await t.flush();
  const afterFirst = sent(server, 'a', (x) => x.path === '/api/v1/agent/actions');
  assert.equal(afterFirst, 1, '첫 기록 한 번 보냄 → 429');
  assert.equal(t.queue.length, 1);
  // 대기 중 새 기록 30개: push 마다 flush 를 부르지만 보내지 않는다
  t.start(a); t.progress(a);
  await t.flush();
  for (let i = 0; i < 10; i++) {
    c.advance(1000);
    const b = t.begin('explore'); t.done(b);
    await t.flush();
  }
  assert.equal(sent(server, 'a', (x) => x.path === '/api/v1/agent/actions'), afterFirst, '429 재전송 폭주 없음');
  c.advance(60_000);
  await t.flush();
  assert.equal(t.queue.length, 0);
  assert.equal(rows[0].actionKey, 'key-1');
  assert.equal(rows[0].status, 'SELECTED', '처음 보내려던 기록부터');
  assert.deepEqual(rows.filter((r) => r.actionKey === 'key-1').map((r) => r.status), ['SELECTED', 'STARTED', 'RUNNING'], '시작 · 진행 순서 보존');
  assert.deepEqual(rows.filter((r) => r.actionKey === 'key-2').map((r) => r.status), ['SELECTED', 'DONE'], '완료 기록을 지우지 않는다');
  const m = t.meter.snapshot(t.queue);
  assert.equal(m.retries, 1, '같은 기록 재전송 1번');
  assert.ok(m.maxWaitMs >= 60_000, '최고 대기시간 관측');
  assert.equal(m.dropped, 0);
});

test('사건 기록: 같은 eventId 로 다시 · 대기 중 보내지 않음 · 버려진 기록은 센다', async () => {
  const c = clock();
  const stored = new Map();
  let calls = 0, limited = true;
  const api = async (m, p, body) => {
    calls++;
    if (limited) return { status: 429, ok: false, json: { code: 'RATE_LIMITED' }, retryAfterMs: 30_000 };
    for (const e of body.events) stored.set(e.eventId, (stored.get(e.eventId) ?? 0) + 1);
    return { status: 200, ok: true, json: {} };
  };
  let n = 0;
  const log = new EventLog({ api, uuid: () => `e-${++n}`, now: c.now, maxQueue: 5 });
  log.emit('fishing.caught');
  assert.equal(await log.flush(), false);
  for (let i = 0; i < 6; i++) { log.emit('place.arrived'); assert.equal(await log.flush(), false); }
  assert.equal(calls, 1, '대기 중 새 사건이 생겨도 보내지 않음');
  assert.equal(log.meter.snapshot(log.queue).dropped, 2, '줄 상한을 넘은 기록은 누락으로 센다');
  limited = false;
  c.advance(30_000);
  assert.equal(await log.flush(), true);
  assert.deepEqual([...stored.keys()], ['e-3', 'e-4', 'e-5', 'e-6', 'e-7']);
  assert.ok([...stored.values()].every((x) => x === 1));
});

test('기억 · 관계 · 학습 큐도 429 대기시간 전에는 다시 보내지 않는다', async () => {
  for (const make of [
    (api, now) => { const q = new MemoryClient({ api, now }); q.remember('episode', { subject: 'fishing.caught', content: 'x' }); return q; },
    (api, now) => { const q = new Relations({ api, now }); q.report('친구', 'chat'); return q; },
    (api, now) => { const q = new Learner({ api, now }); q.observe('success.fishing', 1); return q; },
  ]) {
    const c = clock();
    let calls = 0, status = 429;
    const api = async () => { calls++; return { status, ok: status === 200, json: {}, retryAfterMs: 20_000 }; };
    const q = make(api, c.now);
    assert.equal(await q.flush(), false);
    c.advance(19_000);
    assert.equal(await q.flush(), false);
    assert.equal(calls, 1);
    status = 200; c.advance(1000);
    assert.equal(await q.flush(), true);
    assert.equal(calls, 2);
    assert.equal(q.queue.length, 0);
  }
});

test('RetryClock: 대기시간이 없으면 제한된 백오프 · 새 실패가 끝 시각을 앞당기지 않음', () => {
  const c = clock();
  const k = new RetryClock({ now: c.now, random: () => 0.5 });
  k.limited({ status: 429, json: { code: 'RATE_LIMITED' } });
  assert.equal(k.waitMs(), 2000);
  k.limited({ status: 429, retryAfterMs: 50_000 });
  const until = k.until;
  k.limited({ status: 429, retryAfterMs: 1000 });
  assert.equal(k.until, until);
  c.advance(50_000); assert.equal(k.ready(), true);
});

test('멱등 키: 429 · 보류 · 다시 보내기 내내 같은 키 (구매를 통신층이 새 키로 다시 하지 않음)', async () => {
  const c = clock();
  const server = rateLimitedServer(c);
  const { http, gate } = citizen(c, server);
  for (let i = 0; i < 60; i++) await http('POST', '/api/v1/agent/heartbeat', {});
  const keys = new IdempotencyKeys({ now: c.now, uuid: (() => { let i = 0; return () => `idem-${++i}`; })() });
  const api = idempotentApi((m, p, b, h) => http(m, p, b, h), keys);
  const buy = () => api('POST', '/api/v1/shop/purchases', { itemId: 7 }, { idem: true });
  const first = await buy();
  assert.equal(first.status, 429);
  assert.equal(first.ok, false, '429 를 성공으로 바꾸지 않는다');
  const held = await buy();
  assert.equal(held.held, true);
  assert.equal(sent(server, 'a', (x) => x.path === '/api/v1/shop/purchases'), 1, '통신층은 구매를 스스로 다시 보내지 않는다');
  c.advance(70_000);
  assert.equal(gate.writeBlocked(), false);
  const ok = await buy();
  assert.equal(ok.status, 200);
  const purchases = server.calls.filter((x) => x.path === '/api/v1/shop/purchases');
  assert.equal(purchases.length, 2);
  assert.ok(purchases.every((x) => x.headers['Idempotency-Key'] === 'idem-1'), '같은 멱등 키');
  assert.equal(keys.reused >= 1, true);
});

test('종료 · 취소: 보류는 타이머 · 대기열을 만들지 않고 clear() 로 대기 상태가 비워진다', async () => {
  const c = clock();
  const server = rateLimitedServer(c);
  const { http, gate } = citizen(c, server);
  for (let i = 0; i < 61; i++) await http('POST', '/api/v1/agent/heartbeat', {});
  const timersBefore = process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length;
  const held = await Promise.all(Array.from({ length: 500 }, () => http('POST', '/api/v1/agent/events', {})));
  assert.ok(held.every((r) => r.held));
  assert.equal(process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length, timersBefore, '보류마다 타이머를 만들지 않음');
  assert.equal(Object.keys(gate.snapshot()).length, 1);
  gate.clear();
  assert.deepEqual(gate.snapshot(), {});
  assert.match(RUNNER, /stop\(\) \{[\s\S]*?this\.gate\.clear\(\)/, '실행기 stop() 이 대기 상태를 정리한다');
});

test('로그인 429 · 5xx · 네트워크 실패 뒤 회원가입을 시도하지 않는다', async () => {
  for (const [name, reply, kind] of [
    ['429', () => ({ status: 429, ok: false, json: { code: 'RATE_LIMITED', details: { retryAfterSeconds: 20, maxRequests: 60 } }, retryAfterMs: 21_000 }), 'RATE_LIMITED'],
    ['보류', () => heldResponse({ bucket: 'anon:write', until: 1, waitMs: 9000, scope: 'anon_write' }), 'RATE_LIMITED'],
    ['500', () => ({ status: 500, ok: false, json: null }), 'SERVER_ERROR'],
    ['503', () => ({ status: 503, ok: false, json: { code: 'MAINTENANCE' } }), 'SERVER_ERROR'],
    ['network', () => { throw new TypeError('fetch failed'); }, 'NETWORK'],
    ['403', () => ({ status: 403, ok: false, json: { code: 'SANCTIONED' } }), 'REJECTED'],
  ]) {
    const calls = [];
    const http = async (m, p) => { calls.push(p); return reply(); };
    await assert.rejects(loginOrSignup(http, { loginId: 'agent01', password: 'pw-12345678', nickname: '시민' }), (err) => {
      assert.ok(err instanceof LoginError, name);
      assert.equal(err.kind, kind, name);
      if (kind === 'RATE_LIMITED') assert.ok(err.retryAfterMs > 0, '대기시간을 올린다');
      assert.doesNotMatch(err.message, /pw-12345678/, '비밀번호를 메시지에 넣지 않는다');
      return true;
    });
    assert.deepEqual(calls, ['/api/v1/auth/login'], `${name}: 회원가입 시도 없음`);
  }
});

test('정상 로그인 · 신규 등록 회귀 없음', async () => {
  const calls = [];
  const ok = await loginOrSignup(async (m, p) => { calls.push(p); return { status: 200, ok: true, json: { player: { id: 'p1' } } }; },
    { loginId: 'a', password: 'pw', nickname: 'n' });
  assert.equal(ok.json.player.id, 'p1');
  assert.deepEqual(calls, ['/api/v1/auth/login']);
  // 계정 없음(401) → 회원가입 → 다시 로그인
  const seq = [];
  let registered = false;
  const logs = [];
  const r = await loginOrSignup(async (m, p, body) => {
    seq.push(p);
    if (p === '/api/v1/auth/signup') { registered = true; assert.equal(body.nickname, '새시민'); return { status: 201, ok: true, json: {} }; }
    return registered ? { status: 200, ok: true, json: { player: { id: 'p2' } } } : { status: 401, ok: false, json: { code: 'AUTH_REQUIRED' } };
  }, { loginId: 'new', password: 'pw', nickname: '새시민', log: (m) => logs.push(m) });
  assert.equal(r.json.player.id, 'p2');
  assert.deepEqual(seq, ['/api/v1/auth/login', '/api/v1/auth/signup', '/api/v1/auth/login']);
  assert.deepEqual(logs, ['회원가입 완료']);
  // 회원가입이 요청 제한이면 RATE_LIMITED (실패를 숨기지 않음)
  await assert.rejects(loginOrSignup(async (m, p) => (p === '/api/v1/auth/signup' ? { status: 429, ok: false, json: {}, retryAfterMs: 5000 }
    : { status: 401, ok: false, json: {} }), { loginId: 'x', password: 'pw', nickname: 'n' }), (e) => e.kind === 'RATE_LIMITED');
  await assert.rejects(loginOrSignup(async (m, p) => (p === '/api/v1/auth/signup' ? { status: 409, ok: false, json: { code: 'DUPLICATE' } }
    : { status: 401, ok: false, json: {} }), { loginId: 'x', password: 'pw', nickname: 'n' }), (e) => e.kind === 'SIGNUP_FAILED');
  assert.equal(signupMayHelp({ status: 401 }), true);
  assert.equal(signupMayHelp({ status: 401, held: true }), false);
  assert.equal(signupMayHelp({ status: 429 }), false);
});

test('실행기: 로그인 흐름 · 세션 확인 · 오류 대기가 요청 제한을 따른다', () => {
  const login = RUNNER.slice(RUNNER.indexOf('async login()'), RUNNER.indexOf('async loggedIn()'));
  assert.match(login, /loginOrSignup\(/);
  assert.doesNotMatch(login, /auth\/signup/, '회원가입 판단은 loginOrSignup 한 곳');
  const loggedIn = RUNNER.slice(RUNNER.indexOf('async loggedIn()'), RUNNER.indexOf('stay() {'));
  assert.match(loggedIn, /r\?\.status === 429/, '조회 제한을 세션 만료로 보지 않는다 (다시 로그인 폭주 방지)');
  assert.match(RUNNER, /sleep\(Math\.max\(backoff, Number\.isFinite\(err\?\.retryAfterMs\) \? err\.retryAfterMs : 0\)\)/, '로그인 429 대기시간 이전 재로그인 없음');
});

test('실행기: AI 는 AI 에게 친구 신청을 보내지 않고, AI 가 보낸 신청은 받지 않는다 (사람 신청만 수락)', () => {
  const loop = RUNNER.slice(RUNNER.indexOf('async friendsLoop()'), RUNNER.indexOf('async messagesLoop()'));
  assert.doesNotMatch(loop, /friends\/requests/, 'AI 끼리 친구 신청을 보내지 않는다');
  assert.match(loop, /for \(const f of r\.json\?\.incoming \?\? \[\]\) \{\s*if \(this\.agentNames\.has\(f\.nickname\)\) continue;/, 'AI 가 보낸 신청은 건너뛴다');
  assert.match(loop, /friends\/\$\{id\}\/accept/, '사람이 보낸 신청은 그대로 수락');
});

test('실행기: 쓰기가 막힌 동안 · lease 만료 뒤에는 새 행동을 고르지 않고, 장소 보고는 1분 보고로 합친다', () => {
  assert.match(RUNNER, /available: \(\) => this\.online && !this\.leaseLost && !this\.routine\.atHome\(\)\s*&& !this\.riding && !this\.interactions\?\.blockedInteraction && !this\.stairs\?\.blocked && !this\.gate\.writeBlocked\(\) && this\.lease\.usable\(\)/);
  const beat = RUNNER.slice(RUNNER.indexOf('  placeBeat() {'), RUNNER.indexOf('  vehicleUsed() {'));
  assert.match(beat, /if \(this\.gate\.writeBlocked\(\)\) \{ this\.httpStats\.coalesced/);
});

test('lease: 갱신이 429 면 막힌 것으로 보지 않지만, 만료시각이 지나면 새 행동을 시작하지 않는다', async () => {
  const c = clock();
  let reply = { status: 200, ok: true, json: { token: 7, expiresAt: new Date(c.now() + 180_000).toISOString() } };
  const lease = new LeaseClient({ api: async () => reply, now: c.now, log: () => {} });
  assert.equal(lease.usable(), true, '얻기 전에는 막지 않는다 (예전처럼)');
  assert.equal(await lease.acquire(), true);
  assert.equal(lease.usable(), true);
  reply = { status: 429, ok: false, json: { code: 'RATE_LIMITED' }, retryAfterMs: 40_000 };
  c.advance(60_000);
  assert.equal(await lease.renew(), true, '429 는 다른 실행기가 쥐었다는 뜻이 아님');
  assert.equal(lease.held, true);
  assert.equal(lease.fencingToken(), 7, '토큰은 그대로 (서버 검증 우회 없음)');
  c.advance(121_000);
  assert.equal(await lease.renew(), true);
  assert.equal(lease.usable(), false, '만료된 뒤에는 새 상태 변경 행동 금지');
  reply = { status: 200, ok: true, json: { token: 7, expiresAt: new Date(c.now() + 180_000).toISOString() } };
  assert.equal(await lease.renew(), true);
  assert.equal(lease.usable(), true, '갱신되면 다시');
  reply = { status: 409, ok: false, json: { code: 'LEASE_HELD' } };
  assert.equal(await lease.renew(), false);
  assert.equal(lease.usable(), false, '다른 실행기에 넘어가면 그대로 멈춤');
});

test('기술 재시도: 429 는 통신층이 알려 준 대기시간보다 일찍 다시 하지 않는다', () => {
  assert.equal(rateLimitDelayMs({ retryAfterMs: 47_000 }, 3500), 47_000);
  assert.equal(rateLimitDelayMs({}, 3500), 3500);
  assert.equal(defaultRecover({ code: 'RATE_LIMITED', retryAfterMs: 30_000 }).delayMs, 30_000);
  const run = { retries: 0 };
  assert.equal(quest.recover({ code: 'RATE_LIMITED', retryAfterMs: 41_000 }, {}, run).delayMs, 41_000, '퀘스트 체크포인트 1초 재시도 → 서버 대기시간');
  assert.equal(quest.recover({ code: 'SERVER_ERROR' }, {}, run).delayMs, 2000, '서버 오류는 예전 백오프');
});

test('계측: 경로 정규화 · 본문 · 쿠키를 남기지 않음 · 경로 수 상한', async () => {
  assert.equal(normalizeRoute('/api/v1/me/friends/12345/accept'), '/api/v1/me/friends/:id/accept');
  assert.equal(normalizeRoute('/api/v1/quest-runs/9/checkpoints/ASSEMBLY?x=1'), '/api/v1/quest-runs/:id/checkpoints/ASSEMBLY');
  assert.equal(normalizeRoute('/api/v1/agent/decisions/0b3f2c1e-1111-4a2b-9c3d-123456789abc/result'), '/api/v1/agent/decisions/:id/result');
  const c = clock();
  const server = rateLimitedServer(c, { handler: () => response(400, { code: 'BAD_INPUT', message: '비밀 대화 원문' }) });
  const { http, stats } = citizen(c, server);
  await http('POST', '/api/v1/me/messages/77', { text: '비밀 대화 원문', password: 'pw-secret' }, { Cookie: 'SESSION=abc' });
  const line = JSON.stringify(stats.snapshot());
  assert.doesNotMatch(line, /비밀|pw-secret|SESSION|abc/);
  assert.match(line, /BAD_INPUT/);
  const many = new RequestStats({ maxRoutes: 3 });
  for (let i = 0; i < 20; i++) many.sent('POST', `/api/v1/x${i}`);
  assert.equal(many.routes.size, 4, '상한 + OTHER');
  const q = new QueueMeter();
  assert.deepEqual(q.snapshot([]), { length: 0, oldestWaitMs: 0, maxWaitMs: 0, retries: 0, dropped: 0 });
});
