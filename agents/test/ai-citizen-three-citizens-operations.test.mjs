// 세 시민 운영 준비 — 판단 차례 · 호출 예산 · 장애 분리 (docs/agents/ai-citizen-three-citizens-operations.md). 모의 시험
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLAN_DEFAULTS, PlanScheduler, planSchedulerConfigOf } from '../ai-citizen/plan-scheduler.mjs';
import { GOAL_DONE_RECHECK_MS, ShadowObserver, shadowConfigOf } from '../ai-citizen/shadow.mjs';
import { ModelLink } from '../ai-citizen/model-link.mjs';
import { EXPERIENCE_PATH } from '../ai-citizen/experience.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const card = (f) => JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', f), 'utf8'));
const CARDS = { shinil: card('kangsinil.card.json'), seyeon: card('seyeon.card.json'), jinwoo: card('jinwoo.card.json') };
const ID = { shinil: '00000000-0000-0000-0000-0000000000a1', seyeon: '00000000-0000-0000-0000-0000000000a2', jinwoo: '00000000-0000-0000-0000-0000000000a3' };
const HOME = { shinil: 'H-A', seyeon: 'H-B', jinwoo: 'H-C' };
const NOW = Date.parse('2026-11-12T09:00:00Z');
const ENV = { AI_CITIZEN_MODE: 'SHADOW', AI_CITIZEN_PLAYER_ID: ID.shinil, AI_CITIZEN_TARGET_HOME_ID: HOME.shinil,
  AI_CITIZEN_CITIZENS: `${ID.seyeon}=${HOME.seyeon},${ID.jinwoo}=${HOME.jinwoo}` };
const tick = () => new Promise((r) => setImmediate(r));

/** 가짜 타이머 (시간 흐름을 손으로) */
function clock() {
  const c = { t: NOW, timers: [] };
  c.now = () => c.t;
  c.setTimer = (fn, ms) => { const h = { at: c.t + ms, fn }; c.timers.push(h); return h; };
  c.clearTimer = (h) => { c.timers = c.timers.filter((x) => x !== h); };
  c.advance = (ms) => { c.t += ms; for (const h of c.timers.filter((x) => x.at <= c.t)) { c.clearTimer(h); h.fn(); } };
  return c;
}

// ---------- 판단 차례 ----------

test('차례: 세 시민이 함께 와도 동시 1 · 들어온 순서대로 (공정) · 끝나야 다음', async () => {
  const c = clock();
  const s = new PlanScheduler({ minIntervalMs: 1 }, c);
  const order = [];
  const [a, b, j] = ['shinil', 'seyeon', 'jinwoo'].map((n) => s.acquire(n).then((slot) => { order.push(n); return slot; }));
  await tick();
  assert.deepEqual(order, ['shinil']);
  assert.deepEqual(s.snapshot().active, ['shinil']);
  (await a).release();
  await tick();
  assert.deepEqual(order, ['shinil', 'seyeon']);
  (await b).release();
  (await j).release();
  (await a).release(); // 두 번 풀어도 한 번
  await tick();
  assert.deepEqual(order, ['shinil', 'seyeon', 'jinwoo']);
  assert.equal(s.stats.maxActive, 1);
});

test('차례: 같은 시민의 새 요청이 오면 예전 대기 요청은 SUPERSEDED (최신 하나만) · 진행 중인 같은 시민과 동시에 돌지 않음', async () => {
  const c = clock();
  const s = new PlanScheduler({ minIntervalMs: 1 }, c);
  const first = await s.acquire('seyeon');
  c.advance(2); // 최소 간격(1ms) 지나서
  const old = s.acquire('seyeon');
  const latest = s.acquire('seyeon');
  assert.deepEqual(await old, { ok: false, code: 'SUPERSEDED' });
  assert.deepEqual(s.snapshot().waiting, ['seyeon']);
  c.advance(5);
  first.release();
  assert.equal((await latest).ok, true);
  assert.equal(s.stats.maxActive, 1);
});

test('차례: 한 시민이 계속 다시 와도 기다리던 다른 시민이 먼저 (독점 없음)', async () => {
  const c = clock();
  const s = new PlanScheduler({ minIntervalMs: 1 }, c);
  const order = [];
  const a1 = await s.acquire('shinil');
  const b = s.acquire('jinwoo').then((x) => { order.push('jinwoo'); return x; });
  c.advance(2);
  a1.release();
  const a2 = s.acquire('shinil').then((x) => { order.push('shinil'); return x; }); // 신일이 곧바로 다시
  await tick();
  assert.deepEqual(order, ['jinwoo']);
  (await b).release();
  await tick();
  assert.deepEqual(order, ['jinwoo', 'shinil']);
  (await a2).release();
});

test('차례: 대기 만료 EXPIRED (오래된 요청을 쌓지 않음)', async () => {
  const c = clock();
  const s = new PlanScheduler({ maxWaitMs: 20_000 }, c);
  const busy = await s.acquire('shinil');
  const waiting = s.acquire('jinwoo');
  c.advance(20_000);
  assert.deepEqual(await waiting, { ok: false, code: 'EXPIRED' });
  busy.release();
  assert.deepEqual(s.snapshot().waiting, []);
});

test('예산: 시민 최소 간격 · 시민 시간당 · 전체 시간당 — 넘으면 바로 거절 (대기 안 함), 시간이 지나면 다시', async () => {
  const c = clock();
  const s = new PlanScheduler({ minIntervalMs: 30_000, perCitizenHourly: 2, totalHourly: 3 }, c);
  (await s.acquire('shinil')).release();
  assert.deepEqual(await s.acquire('shinil'), { ok: false, code: 'BUDGET_INTERVAL' });
  c.advance(30_000);
  (await s.acquire('shinil')).release();
  c.advance(30_000);
  assert.deepEqual(await s.acquire('shinil'), { ok: false, code: 'BUDGET_CITIZEN_HOURLY' });
  (await s.acquire('seyeon')).release();
  assert.deepEqual(await s.acquire('jinwoo'), { ok: false, code: 'BUDGET_TOTAL_HOURLY' }, '전체 3');
  c.advance(60 * 60_000);
  assert.equal((await s.acquire('jinwoo')).ok, true, '한 시간 뒤 다시');
});

test('설정: 기본값 · 환경변수 (동시 상한 1~4)', () => {
  assert.deepEqual(planSchedulerConfigOf({}), { ...PLAN_DEFAULTS });
  const c = planSchedulerConfigOf({ AI_CITIZEN_PLAN_CONCURRENCY: '9', AI_CITIZEN_PLAN_WAIT_MS: '5000', AI_CITIZEN_PLAN_MIN_INTERVAL_MS: 'x' });
  assert.deepEqual([c.maxConcurrent, c.maxWaitMs, c.minIntervalMs], [4, 5000, PLAN_DEFAULTS.minIntervalMs]);
});

// ---------- 세 시민 Shadow ----------

/** 시민마다 따로인 가짜 서버 (자기 계정 스냅샷 · 경험 · 판단 기록) */
function world() {
  const calls = [], decisions = [];
  const state = { shinil: { coins: 1500, homes: 0 }, seyeon: { coins: 900, homes: 0 }, jinwoo: { coins: 1200, homes: 0 } };
  const apiOf = (name) => async (method, path, body) => {
    const p = path.split('?')[0];
    calls.push({ name, method, p, at: calls.length });
    if (p === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: { schema: 'world-state-v2', version: 10, observedAt: new Date(NOW).toISOString(),
      sourceVersions: { ledger: 3 }, identity: { playerId: ID[name] }, presence: { online: true, stale: false },
      economy: { coins: state[name].coins, residentialHomes: state[name].homes }, content: { cooldowns: {}, fishing: { owned: 0 } }, recentEvents: [] } };
    if (p === '/api/v1/properties') return { ok: true, status: 200, json: { items: [{ parcelId: HOME[name], name: `${name} 집`, propertyClass: 'HOME', price: 2000, status: 'AVAILABLE', requirements: { blockers: [] } }] } };
    if (p === EXPERIENCE_PATH) return { ok: true, status: 200, json: { schema: 'agent-experience-v2', playerId: ID[name], windowHours: 24,
      items: [{ actionKey: `aaaaaaaa-bbbb-4ccc-8ddd-0000000000${{ shinil: '01', seyeon: '02', jinwoo: '03' }[name]}`, activity: 'fishing', policy: 'RULE', status: 'DONE',
        finishedAt: new Date(NOW - 60_000).toISOString(), rewards: {} }] } };
    if (p === '/api/v1/agent/decide') { decisions.push({ name, body }); return { ok: true, status: 200, json: { id: decisions.length } }; }
    return { ok: true, status: 200, json: {} };
  };
  return { apiOf, calls, decisions, state };
}

/** 같은 로컬 모델 하나: 동시 호출 수를 센다. bad = 이 시민의 입력에는 깨진 답 */
function sharedModel({ bad = null } = {}) {
  const m = { inFlight: 0, maxInFlight: 0, calls: 0, up: true, byName: {} };
  m.clientFor = (name) => ({ model: 'qwen3:8b', probe: async () => { if (!m.up) throw Object.assign(new Error('down'), { code: 'MODEL_UNAVAILABLE' }); return true; },
    chat: async (messages) => {
      m.calls++; m.byName[name] = (m.byName[name] ?? 0) + 1;
      m.inFlight++; m.maxInFlight = Math.max(m.maxInFlight, m.inFlight);
      try {
        await new Promise((r) => setTimeout(r, 5));
        if (!m.up) throw Object.assign(new Error('ECONNREFUSED'), { code: 'MODEL_UNAVAILABLE' });
        if (bad === name) return '이건 JSON 이 아님';
        const v = JSON.parse(messages[1].content.slice('input: '.length));
        return JSON.stringify({ schema: 'home-plan-v1', selectedAction: 'WORK', arguments: { activity: 'fishing' },
          reasonSummary: `목표 집까지 부족한 돈 ${v.shortfall}냥을 낚시로 번다`, expectedCost: 0, expectedResult: '돈', constraintsChecked: ['OK'] });
      } finally { m.inFlight--; }
    } });
  return m;
}

function citizens(w, model, scheduler, { now = () => NOW } = {}) {
  return Object.fromEntries(['shinil', 'seyeon', 'jinwoo'].map((name) => {
    const o = new ShadowObserver({ api: w.apiOf(name), card: CARDS[name], config: { ...shadowConfigOf(ENV), probeMinMs: 1000, probeMaxMs: 2000 },
      client: new ModelLink({ client: model.clientFor(name), deadlineMs: 2000, now, probeMinMs: 1000, probeMaxMs: 2000, random: () => 0.5 }), now, scheduler });
    o.identify(ID[name]); // 실행기는 로그인 응답의 계정 UUID 로 먼저 확인한다
    return [name, o];
  }));
}
const observeAll = async (obs) => { for (const o of Object.values(obs)) o.observe({ pick: 'fishing', why: '규칙', by: 'rule' }); await Promise.all(Object.values(obs).map((o) => o.inflight)); };

test('세 시민 Shadow: 함께 와도 모델 동시 호출 1 · 각자 자기 스냅샷 · 자기 경험 · 자기 판단 기록 (섞이지 않음) · 실행 0', async () => {
  const w = world(), model = sharedModel(), s = new PlanScheduler({ minIntervalMs: 1 });
  const obs = citizens(w, model, s);
  await observeAll(obs);
  assert.equal(model.maxInFlight, 1);
  assert.equal(model.calls, 3);
  assert.equal(w.decisions.length, 3);
  for (const { name, body } of w.decisions) {
    assert.equal(body.shadow.executedPolicy, 'RULE');
    assert.equal(body.shadow.home.target.propertyId, HOME[name], `${name} 자기 목표 집`);
    assert.deepEqual(body.shadow.experience.actionKeys, [`aaaaaaaa-bbbb-4ccc-8ddd-0000000000${{ shinil: '01', seyeon: '02', jinwoo: '03' }[name]}`], `${name} 자기 경험만`);
  }
  assert.deepEqual(new Set(w.decisions.map((d) => d.body.shadow.correlationId)).size, 3, 'correlationId 따로');
  assert.deepEqual(w.decisions.map((d) => d.body.shadow.coins).sort((a, b) => a - b), [900, 1200, 1500]);
  // 차례가 와야 스냅샷을 읽는다: 두 번째 시민의 스냅샷 읽기는 첫 시민의 판단 기록 뒤
  const firstDecide = w.calls.find((c) => c.p === '/api/v1/agent/decide');
  const others = w.calls.filter((c) => c.p === '/api/v1/agent/world-snapshot' && c.name !== firstDecide.name);
  assert.ok(others.every((c) => c.at > firstDecide.at), '대기 중에 미리 읽은 낡은 스냅샷 없음');
});

test('한 시민의 잘못된 모델 답은 그 시민만 폴백 — 다른 두 시민은 유효 추천 · 연결 상태도 각자', async () => {
  const w = world(), model = sharedModel({ bad: 'seyeon' }), s = new PlanScheduler({ minIntervalMs: 1 });
  const obs = citizens(w, model, s);
  await observeAll(obs);
  const by = Object.fromEntries(w.decisions.map((d) => [d.name, d.body.shadow.ai]));
  assert.equal(by.seyeon.valid, false);
  assert.equal(by.shinil.valid, true);
  assert.equal(by.jinwoo.valid, true);
  assert.ok(Object.values(obs).every((o) => o.link.ready()), '모델 오류 한 번으로 아무도 끊김 처리 안 됨');
});

test('공유 모델이 끊기면 세 시민 모두 규칙 생활 (모델 · 스냅샷 읽기 없이) · 복구 뒤 각자 최신 상태로 재개 · 모드는 그대로', async () => {
  const w = world(), model = sharedModel(), s = new PlanScheduler({ minIntervalMs: 1 });
  let t = NOW;
  const obs = citizens(w, model, s, { now: () => t });
  model.up = false;
  await observeAll(obs);
  assert.ok(Object.values(obs).every((o) => !o.link.ready()), '셋 다 끊김');
  const reads = w.calls.length;
  t += 500;
  await observeAll(obs);
  assert.equal(w.calls.length, reads, '끊긴 동안 읽기 0 (규칙 그대로)');
  w.state.seyeon.coins = 1999; // 끊긴 동안 규칙 생활로 바뀜
  model.up = true;
  t += 5000;
  await observeAll(obs);
  const resumed = w.decisions.filter((d) => d.body.shadow.link?.resumed);
  assert.equal(resumed.length, 3);
  assert.equal(resumed.find((d) => d.name === 'seyeon').body.shadow.coins, 1999, '최신 상태');
  assert.ok(Object.values(obs).every((o) => o.status.mode === 'SHADOW'));
  assert.equal(model.maxInFlight, 1);
});

test('목표 완료 시민은 모델 · 판단 차례 · 스냅샷 읽기 없음 (30분 안) — 다른 시민은 그대로', async () => {
  const w = world(), model = sharedModel(), s = new PlanScheduler({ minIntervalMs: 1 });
  w.state.shinil.homes = 1;
  let t = NOW;
  const obs = citizens(w, model, s, { now: () => t });
  await observeAll(obs);
  assert.equal(model.byName.shinil ?? 0, 0);
  assert.equal(obs.shinil.goalDoneAt, NOW);
  const shinilReads = w.calls.filter((c) => c.name === 'shinil').length;
  t += GOAL_DONE_RECHECK_MS - 1;
  await observeAll(obs);
  assert.equal(w.calls.filter((c) => c.name === 'shinil').length, shinilReads, '완료 뒤 다시 읽지 않음');
  assert.equal(model.byName.seyeon, 2);
  assert.ok(!w.decisions.some((d) => d.name === 'shinil'));
});

test('판단 차례를 못 받으면(예산 · 만료) 규칙 그대로 · 기록 없음 · 실패로 세지 않음', async () => {
  const w = world(), model = sharedModel(), s = new PlanScheduler({ minIntervalMs: 60_000 });
  const obs = citizens(w, model, s);
  await observeAll(obs);
  await observeAll(obs); // 1분 안 두 번째: 시민 최소 간격
  assert.equal(model.calls, 3);
  assert.ok(Object.values(obs).every((o) => o.lastSlotCode === 'BUDGET_INTERVAL' && o.stats.failed === 0 && o.link.ready()));
});

test('연결 장애 분류: Ollama 연결 거절 · 끊김(fetch 실패)은 MODEL_UNAVAILABLE (바로 끊김 처리), HTTP 오류 응답은 MODEL_ERROR', async () => {
  const { ollamaClient, isNetworkError } = await import('../ai-citizen/local-model.mjs');
  const refused = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  const reset = Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } });
  assert.equal(isNetworkError(refused), true);
  assert.equal(isNetworkError(reset), true);
  assert.equal(isNetworkError(new Error('JSON 깨짐')), false);
  const down = ollamaClient({ base: 'http://127.0.0.1:1', model: 'qwen3:8b', fetchImpl: async () => { throw refused; } });
  await assert.rejects(down.chatNow([]), { code: 'MODEL_UNAVAILABLE' });
  const http500 = ollamaClient({ base: 'http://127.0.0.1:1', model: 'qwen3:8b', fetchImpl: async () => ({ ok: false, status: 500 }) });
  await assert.rejects(http500.chatNow([]), { code: 'MODEL_ERROR' });
  // ModelLink: 연결 실패 한 번이면 바로 끊김 (모델 오류는 3번)
  const link = new ModelLink({ client: { model: 'q', chat: async () => { throw Object.assign(new Error('x'), { code: 'MODEL_UNAVAILABLE' }); } }, deadlineMs: 1000 });
  await assert.rejects(link.chat([]));
  assert.equal(link.ready(), false);
});
