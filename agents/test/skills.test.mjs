// 행동 기술 공통 계약 (로드맵 3단계): 낚시 · 미니게임 · 퀘스트
// node --test agents/test/skills.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life } from '../life.mjs';
import { Minigame, GAMES } from '../minigame.mjs';
import { SkillError, assertSkill, backoffMs, defaultRecover, describe, runSkill, SKILL_METHODS } from '../skills/skill.mjs';
import { fishingSkill } from '../skills/fishing.mjs';
import { minigameSkill } from '../skills/minigame.mjs';
import { questSkill } from '../skills/quest.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const card = { loginId: 'skilltest', nickname: '기술', spot: { x: 6, z: 4 }, stats: { life: 50, story: 50, minigame: 50, social: 50, explore: 50 }, likes: [] };

function clock() {
  const c = { t: 0 };
  c.now = () => c.t;
  c.sleep = async (ms) => { c.t += ms; };
  return c;
}

/** 시험용 기술: steps 번 관찰하면 끝. errors[i] 가 있으면 그 관찰에서 던진다 */
function fakeSkill({ steps = 3, startErrors = [], errors = {}, recover = defaultRecover, can = true, partialOk = false } = {}) {
  const calls = [];
  let starts = 0, observes = 0;
  return {
    calls,
    skill: {
      id: 'fake', partialOk,
      canStart: () => can,
      estimatedCost: () => 10, estimatedDuration: () => 1000, expectedOutcome: () => ({ coins: 5 }),
      start() { calls.push('start'); const e = startErrors[starts++]; if (e) throw e; return { n: 0, done: 0 }; },
      async observe(ctx, run) { calls.push('observe'); const e = errors[observes++]; if (e) throw e; run.done++; },
      isComplete: (ctx, run) => run.done >= steps,
      cancel() { calls.push('cancel'); },
      recover: (error, ctx, run) => recover(error, run?.done ?? 0),
      result: (ctx, run) => ({ summary: `done ${run?.done ?? 0}`, count: run?.done ?? 0 }),
    },
  };
}

test('세 대표 기술은 계약 메서드를 모두 가진다', () => {
  for (const skill of [fishingSkill, minigameSkill, questSkill]) assert.equal(assertSkill(skill), skill);
  assert.throws(() => assertSkill({ id: 'x' }), /계약 메서드 없음/);
  assert.equal(SKILL_METHODS.length, 10);
});

test('계획 정보: 시작 가능 여부 · 비용 · 시간 · 기대 결과', () => {
  const fish = describe(fishingSkill, { fishSpots: 10, place: 'world', castsPerSession: [4, 10] });
  assert.equal(fish.can, true);
  assert.equal(fish.cost, 0);
  assert.ok(fish.durationMs > 0 && fish.outcome.coins > 0);
  assert.equal(describe(fishingSkill, { fishSpots: 10, place: 'shop:noryangjin' }).can, false);
  assert.match(describe(minigameSkill, { now: 10, minigameCappedUntil: 100, minigames: 3 }).reason, /한도/);
  assert.equal(describe(questSkill, { questPlan: null }).can, false);
});

test('시작 조건이 안 맞으면 시작하지 않고 PRECONDITION_FAILED', async () => {
  const { skill, calls } = fakeSkill({ can: { ok: false, reason: '돈 없음' } });
  const r = await runSkill(skill, {}, clock());
  assert.equal(r.failure, 'PRECONDITION_FAILED');
  assert.deepEqual(calls, []);
});

test('관찰 중 서버 오류는 지수 백오프로 다시 하고, 끝나면 늘 정리(cancel)한다', async () => {
  const c = clock();
  const retries = [];
  const { skill, calls } = fakeSkill({ steps: 2, errors: { 1: new SkillError('SERVER_ERROR') } });
  const r = await runSkill(skill, {}, { ...c, onRetry: (e) => retries.push(e.code) });
  assert.equal(r.count, 2);
  assert.equal(r.attempts, 2);
  assert.deepEqual(retries, ['SERVER_ERROR']);
  assert.equal(calls.at(-1), 'cancel');
  assert.ok(c.t >= 1000, '백오프 동안 기다림');
});

test('다시 해도 안 되면 실패 코드로 끝나고, 일부라도 해낸 기술(partialOk)은 성공', async () => {
  const always = new SkillError('SERVER_ERROR');
  const { skill } = fakeSkill({ steps: 5, errors: { 1: always, 2: always, 3: always } });
  const failed = await runSkill(skill, {}, clock());
  assert.equal(failed.ok, false);
  assert.equal(failed.failure, 'SERVER_ERROR');
  const partial = fakeSkill({ steps: 5, partialOk: true, errors: { 1: always, 2: always, 3: always } });
  const ok = await runSkill(partial.skill, {}, clock());
  assert.equal(ok.failure, undefined);
  assert.equal(ok.count, 1);
});

test('시작 실패(이동 실패)는 recover 가 허락하면 다시 시작한다', async () => {
  const { skill, calls } = fakeSkill({ startErrors: [new SkillError('TRAVEL_FAILED')], recover: (e) => ({ retry: e.code === 'TRAVEL_FAILED' }) });
  const r = await runSkill(skill, {}, clock());
  assert.equal(r.count, 3);
  assert.deepEqual(calls.slice(0, 2), ['start', 'start']);
});

test('시간 초과 · 중단도 정리하고 TIMEOUT · cancelled 로 끝난다', async () => {
  const slow = fakeSkill({ steps: 100 });
  const c = clock();
  slow.skill.observe = async (ctx, run) => { c.t += 60_000; run.done++; };
  const timeout = await runSkill(slow.skill, {}, { ...c, timeoutMs: 120_000 });
  assert.equal(timeout.failure, 'TIMEOUT');
  assert.equal(slow.calls.at(-1), 'cancel');
  let stop = false;
  const stopped = fakeSkill({ steps: 100 });
  const r = await runSkill(stopped.skill, {}, { ...clock(), stopped: () => { const s = stop; stop = true; return s; } });
  assert.equal(r.cancelled, 'PREEMPTED');
});

test('지수 백오프: 1초 → 2초 → 4초 … 최대 60초', () => {
  assert.deepEqual([1, 2, 3, 10].map((n) => backoffMs(n)), [1000, 2000, 4000, 60_000]);
  assert.equal(defaultRecover(new SkillError('RATE_LIMITED', 'x', { retryAfterMs: 7000 })).delayMs, 7000);
  assert.equal(defaultRecover(new SkillError('INSUFFICIENT_COIN')).retry, false);
});

function life(api) {
  const c = clock();
  const wander = new Wanderer(grid, card, { rng: () => 0.5 });
  const sleep = async (ms) => { for (let left = ms; left > 0; left -= 100) { c.t += Math.min(100, left); wander.step(Math.min(100, left) / 1000); } };
  return new Life({ wander, card, api, sleep, now: c.now, rng: () => 0.5 });
}

test('낚시 기술: 429 쿨다운은 던진 횟수에 넣지 않고 다시 던진다', async () => {
  let casts = 0, castId = 0;
  const api = async (method, path) => {
    if (path === '/api/v1/fishing/casts') { casts++; return casts === 2 ? { ok: false, status: 429, json: { code: 'FISH_CAST_COOLDOWN' } } : { ok: true, json: { castId: `c${++castId}`, biteInMs: 4000 } }; }
    if (path.endsWith('/claim')) return { ok: true, json: { salePrice: 80 } };
    return { ok: true, json: {} };
  };
  const l = life(api);
  l.habits = { ...l.habits, castsPerSession: [3, 3], missChance: 0 };
  const spot = grid.fishSpots[0];
  l.wander.x = spot.x; l.wander.z = spot.z;
  const r = await l.fishSession(spot);
  assert.equal(r.count, 3, '429 뒤에도 정한 3번을 다 낚음');
  assert.equal(casts, 4);
  assert.equal(l.phase, 'off');
});

test('미니게임 기술: 결과 보내기가 500 이면 같은 티켓으로 다시 보내 한 판만 센다', async () => {
  const c = clock();
  const results = [];
  const api = async (method, path, body) => {
    if (path.endsWith('/start')) return { ok: true, json: { ticketId: 'T1' } };
    results.push(body.ticketId);
    return results.length === 1 ? { ok: false, status: 500, json: {} } : { ok: true, json: { accepted: true, coins: 120 } };
  };
  const mg = new Minigame({ card, api, wander: new Wanderer(grid, card, { rng: () => 0.5 }), rng: () => 0.5, sleep: c.sleep, now: c.now });
  const progress = [];
  const r = await mg.session({ gameId: GAMES[0].id, travel: async () => true, onProgress: () => progress.push(c.t) });
  assert.deepEqual(results, ['T1', 'T1']);
  assert.equal(r.coins, 120);
  assert.equal(mg.played, 1);
  assert.ok(progress.length >= 3, '플레이 중에도 진행을 알린다');
});

test('미니게임 기술: 잠긴 게임은 CONTENT_LOCKED 로 끝나고 한참 후보에서 빠진다', async () => {
  const c = clock();
  const mg = new Minigame({ card, api: async () => ({ ok: false, status: 423, json: { code: 'GAME_LOCKED' } }),
    wander: new Wanderer(grid, card, { rng: () => 0.5 }), rng: () => 0.5, sleep: c.sleep, now: c.now });
  const r = await mg.session({ gameId: GAMES[0].id, travel: async () => true });
  assert.equal(r.failure, 'CONTENT_LOCKED');
  assert.equal(mg.candidate(), null);
});

test('퀘스트 기술: 이미 도착 처리된 체크포인트(409)는 도착으로 보고, 다 돌면 보상을 받는다', async () => {
  const coex = grid.spots.find((s) => s.id === 'coex');
  const paths = [];
  const api = async (method, path) => {
    paths.push(`${method} ${path}`);
    if (path.includes('/checkpoints/A')) return { ok: false, status: 409, json: { code: 'ALREADY_REACHED' } };
    if (path.includes('/checkpoints/')) return { ok: true, json: {} };
    if (path === '/api/v1/me/quest-runs/r1') return { ok: true, json: { status: 'READY_TO_CLAIM' } };
    if (path.endsWith('/claim')) return { ok: true, json: { grantedCoins: 300 } };
    return { ok: true, json: {} };
  };
  const l = life(api);
  const plan = { runId: 'r1', title: '여행', checkpoints: [{ code: 'A', position: { x: coex.x, z: coex.z } }, { code: 'B', position: { x: coex.x, z: coex.z } }] };
  const r = await l.goQuest(plan);
  assert.equal(r.count, 2);
  assert.equal(r.coins, 300);
  assert.equal(r.failure, undefined);
  assert.equal(l.state, 'free');
  assert.ok(paths.includes('POST /api/v1/quest-runs/r1/claim'));
});

test('퀘스트 기술: 위치 없는 체크포인트는 다시 하지 않고 INVALID_TARGET 실패', async () => {
  const l = life(async () => ({ ok: true, json: {} }));
  const r = await l.goQuest({ runId: 'r2', checkpoints: [{ code: 'X', position: null }] });
  assert.equal(r.ok, false);
  assert.equal(r.failure, 'INVALID_TARGET');
});

test('낚시 자리 예약 (14단계): 예약한 자리로 · 도착해 사람이 있으면 다른 자리 한 번 · 모두 차면 다른 일 · 서버가 안 되면 예전 방식', async () => {
  const fs0 = grid.fishSpots[0], fs1 = grid.fishSpots[1];
  const mk = (replies) => {
    const calls = [];
    const api = async (method, path, body) => {
      calls.push({ method, path, body });
      if (path === '/api/v1/agent/spots/reserve') return replies.shift() ?? { ok: true, json: { reserved: false, reason: '자리가 모두 찼음' } };
      if (path === '/api/v1/fishing/casts') return { ok: true, json: { castId: 'c1', biteInMs: 4000 } };
      if (path.endsWith('/claim')) return { ok: true, json: { salePrice: 80 } };
      return { ok: true, json: {} };
    };
    const l = life(api);
    l.habits = { ...l.habits, castsPerSession: [1, 1], missChance: 0 };
    return { l, calls };
  };
  const spot = (s, id) => ({ ok: true, json: { reserved: true, spotId: id, x: s.x, z: s.z, faceX: s.x + s.dx * 10, faceZ: s.z + s.dz * 10 } });

  const a = mk([spot(fs0, 'fish_0_0')]);
  const ra = await a.l.runSkill(fishingSkill);
  assert.equal(ra.count, 1);
  assert.ok(Math.hypot(a.l.wander.x - fs0.x, a.l.wander.z - fs0.z) < 2, '예약한 자리에 섬');
  assert.ok(a.calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/fish_0_0')), '끝나면 자리 반납');

  const b = mk([spot(fs0, 'fish_0_0'), spot(fs1, 'fish_1_0')]);
  let first = true;
  b.l.occupants = () => (first ? [{ x: fs0.x, z: fs0.z }] : []);
  const occupied = b.l.occupied.bind(b.l);
  b.l.occupied = (t) => { const o = occupied(t); first = false; return o; };
  const rb = await b.l.runSkill(fishingSkill);
  assert.equal(rb.count, 1);
  const second = b.calls.filter((c) => c.path === '/api/v1/agent/spots/reserve')[1];
  assert.deepEqual(second.body.exclude, ['fish_0_0'], '먼저 잡은 자리는 빼고 다시 예약');
  assert.ok(b.calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/fish_0_0')), '사람이 있던 자리는 반납');

  const c = mk([{ ok: true, json: { reserved: false, reason: '자리가 모두 찼음' } }]);
  const rc = await c.l.runSkill(fishingSkill);
  assert.equal(rc.ok, false);
  assert.equal(rc.failure, 'NOT_AVAILABLE', '모두 차면 억지로 겹치지 않고 다른 일로');
  assert.ok(!c.calls.some((x) => x.path === '/api/v1/fishing/casts'));

  const d = mk([{ ok: false, status: 503, json: null }]);
  const rd = await d.l.runSkill(fishingSkill);
  assert.equal(rd.count, 1, '서버 예약이 안 되면 예전처럼 가까운 물가에서');
});
