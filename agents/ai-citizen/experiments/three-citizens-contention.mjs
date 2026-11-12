// ============================================================
//  세 시민 모두 목표 진행 중 · 동시 판단 격리 시험 (docs/agents/ai-citizen-three-citizens-operations.md 7-4절)
//
//  node agents/ai-citizen/experiments/three-citizens-contention.mjs --base http://127.0.0.1:18086 --password <비번> \
//       --env <AI_CITIZEN_* JSON> --logins a,b,c [--cards a=카드.json,…] [--rounds 3] [--hook 파일.mjs] [--out 파일]
//
//  --cards: 로그인 id → 시민 카드 파일 (운영 실행기처럼 전체 카드 = 성격 줄 포함). 없으면 이름 · 로그인 id 만 (7-4절 첫 실행 조건 — 성격 줄 없음).
//
//  - 일회용 로컬 서버(127.0.0.1)만. 실행기 하나 = 이 프로세스의 공용 판단 차례(PlanScheduler 기본값 그대로) 하나.
//  - 실제 로그인 세션 · 실제 ShadowObserver · relay 경로 (AI_CITIZEN_MODEL_TRANSPORT=relay → 서버 Planner → plan 전용 relay → Ollama).
//  - 라운드마다 세 시민이 판단을 요청하고, 시험용 문(GatedPlanScheduler)으로 셋 다 줄에 선 뒤 한꺼번에 연다. 요청 순서는 라운드마다 돌린다.
//  - 라운드 사이: 진행 · 대기 0 확인 → 기존 시민 최소 간격(30초)이 풀릴 때까지만 기다린다 (설정 그대로).
//  - Shadow: AI 추천은 실행하지 않는다.
//  --hook: onFirstGrant({ round, waiting: [시민 UUID…] }) 를 내보내면 라운드 첫 차례 때 부른다 (예: 기다리는 시민 잔액을 격리 DB 에서 바꾸기).
// ============================================================
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { ShadowObserver, shadowConfigOf } from '../shadow.mjs';
import { planSchedulerConfigOf } from '../plan-scheduler.mjs';
import { GatedPlanScheduler, tracedApi, rotate, decisionSummaryOf } from './contention-tools.mjs';

const args = process.argv.slice(2);
const opt = (k, d = null) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const base = opt('base', 'http://127.0.0.1:18086');
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('격리 로컬 서버만');
const iso = (t) => (t == null ? null : new Date(t).toISOString());

function session() {
  let cookie = null, csrf = null;
  const http = async (method, path, body, headers = {}) => {
    const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(csrf ? { [csrf.h]: csrf.t } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(',').map((c) => c.split(';')[0].trim()).filter((c) => /=/.test(c)).join('; ');
    let json = null; try { json = await r.json(); } catch { /* 빈 응답 */ }
    return { ok: r.ok, status: r.status, json };
  };
  return { http, async login(loginId, password) {
    if (!(await http('POST', '/api/v1/auth/login', { loginId, password })).ok) throw new Error(`로그인 실패 ${loginId}`);
    const c = await http('GET', '/api/v1/auth/csrf');
    if (c.json?.headerName) csrf = { h: c.json.headerName, t: c.json.token };
    return (await http('GET', '/api/v1/me')).json.player;
  } };
}

/** 목표 응답에서 long.home 찾기 (모양에 기대지 않고 key · goalKey 로) */
function findGoal(node, key = 'long.home') {
  if (!node || typeof node !== 'object') return null;
  if (node.key === key || node.goalKey === key) return node;
  for (const v of Object.values(node)) { const f = findGoal(v, key); if (f) return f; }
  return null;
}

async function precheck(c) {
  const goals = await c.http('GET', '/api/v1/agent/goals');
  const g = findGoal(goals.json);
  const snap = await c.http('GET', '/api/v1/agent/world-snapshot');
  const eco = snap.json?.economy ?? {};
  return { login: c.login, name: c.name, playerId: c.id, goal: g ? { key: g.key ?? g.goalKey, status: g.status ?? null } : null,
    coins: eco.coins ?? null, debt: eco.debt ?? null, residentialHomes: eco.residentialHomes ?? null };
}

async function main() {
  const env = JSON.parse(readFileSync(opt('env'), 'utf8'));
  const hook = opt('hook') ? await import(pathToFileURL(opt('hook')).href) : null;
  const schedulerConfig = planSchedulerConfigOf({}); // 기본값 그대로 (대기 45초 · 30초 간격 · 60/시간 · 150/시간 · 동시 1)
  const scheduler = new GatedPlanScheduler(schedulerConfig);
  const logs = [];
  const citizens = [];
  const cards = new Map((opt('cards') ?? '').split(',').filter(Boolean).map((kv) => kv.split('=')));
  for (const login of opt('logins').split(',')) {
    const s = session();
    const me = await s.login(login, opt('password'));
    const events = [];
    const api = tracedApi(s.http, { events });
    const cardFile = cards.get(login);
    const card = cardFile ? { ...JSON.parse(readFileSync(cardFile, 'utf8')), loginId: login } : { nickname: me.nickname, loginId: login };
    const obs = new ShadowObserver({ api, card, config: shadowConfigOf(env), scheduler,
      log: (m) => logs.push(`${new Date().toISOString()} [${me.nickname}] ${m}`) });
    obs.identify(me.id);
    citizens.push({ login, name: me.nickname, id: String(me.id).toLowerCase(), http: s.http, obs, events, card: cardFile ? 'full' : 'name-only' });
  }

  const before = [];
  for (const c of citizens) before.push(await precheck(c));
  console.log(JSON.stringify({ precheck: before }));
  const notActive = before.filter((b) => b.goal?.status !== 'ACTIVE' || (b.residentialHomes ?? 0) > 0);
  if (notActive.length && !args.includes('--allow-not-active')) throw new Error(`목표 진행 중이 아님: ${notActive.map((b) => b.name).join(',')}`);

  const rounds = [];
  const nRounds = Number(opt('rounds', 3));
  for (let r = 0; r < nRounds; r++) {
    // 라운드 사이: 앞 요청이 모두 끝났는지 · 최소 간격이 풀렸는지 (설정 그대로 지킨다)
    const leftover = { active: scheduler.active.size, waiting: scheduler.waiting.length, inflight: citizens.filter((c) => c.obs.inflight).length };
    const budgetWaitMs = scheduler.budgetWaitMs(citizens.map((c) => c.id));
    if (budgetWaitMs > 0) await new Promise((res) => setTimeout(res, budgetWaitMs + 50));
    const order = rotate(citizens, r);
    let firstGrant = true;
    const hookOut = [];
    scheduler.onGrant = (g) => {
      if (!firstGrant) return;
      firstGrant = false;
      if (hook?.onFirstGrant) hookOut.push(Promise.resolve(hook.onFirstGrant({ round: r + 1, granted: g.citizen, waiting: g.waitingAfter })).catch((e) => ({ error: String(e?.message ?? e) })));
    };
    scheduler.hold();
    const started = [];
    for (const c of order) {
      const requestAt = Date.now();
      const correlationId = randomUUID();
      c.obs.observe({ pick: 'fishing', why: '규칙', by: 'rule' }, { correlationId });
      started.push({ c, requestAt, correlationId, run: c.obs.inflight ?? null, skipped: c.obs.inflight ? null : (c.obs.goalDoneAt ? 'GOAL_DONE' : c.obs.link?.ready?.() === false ? 'LINK_DOWN' : 'NOT_STARTED') });
    }
    const expect = started.filter((s) => s.run).length;
    const queued = await scheduler.waitQueued(expect, 20_000);
    const enqueueOrder = scheduler.waiting.map((w) => w.citizen);
    const openedAt = Date.now();
    scheduler.open();
    const outs = await Promise.all(started.map((s) => (s.run ?? Promise.resolve(null))));
    const hookResults = await Promise.all(hookOut);
    const results = started.map((s, i) => {
      const sum = decisionSummaryOf({ citizen: s.c.id, requestAt: s.requestAt, trace: scheduler.trace, events: s.c.events, out: outs[i] });
      return { name: s.c.name, playerId: s.c.id, sentCorrelationId: s.correlationId, skipped: s.skipped, ...sum,
        requestAt: iso(sum.requestAt), enqueuedAt: iso(sum.enqueuedAt), grantedAt: iso(sum.grantedAt), snapshotAt: iso(sum.snapshotAt), releasedAt: iso(sum.releasedAt),
        model: sum.model.map((m) => ({ ...m, start: iso(m.start), end: iso(m.end) })) };
    });
    const round = { round: r + 1, order: order.map((c) => c.name), enqueueOrder: enqueueOrder.map((id) => citizens.find((c) => c.id === id)?.name ?? id),
      allQueued: queued, leftoverBefore: leftover, budgetWaitMs, openedAt: iso(openedAt), hook: hookResults, results,
      scheduler: { active: scheduler.active.size, waiting: scheduler.waiting.length, ...scheduler.stats } };
    rounds.push(round);
    console.log(JSON.stringify({ round: round.round, order: round.order, enqueueOrder: round.enqueueOrder,
      results: results.map((x) => [x.name, x.outcome, x.queueWaitMs, x.modelMs, x.totalMs, x.snapshotCoins]), hook: hookResults }));
  }
  const after = [];
  for (const c of citizens) after.push(await precheck(c));
  const out = { at: new Date().toISOString(), base: 'isolated-local', transport: env.AI_CITIZEN_MODEL_TRANSPORT ?? 'direct', schedulerConfig,
    cards: Object.fromEntries(citizens.map((c) => [c.name, c.card])),
    precheck: before, postcheck: after, rounds, schedulerTrace: scheduler.trace.map((t) => ({ ...t, at: iso(t.at), name: citizens.find((c) => c.id === t.citizen)?.name ?? t.citizen })),
    logs: logs.filter((l) => /판단 차례|Shadow:/.test(l)) };
  if (opt('out')) writeFileSync(opt('out'), JSON.stringify(out, null, 2));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
