// node --test agents/test/battle.test.mjs — 배틀로얄 상주 (작업지시 3번)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BattleResident, stateOf } from '../battle.mjs';
import { Agenda } from '../scheduler.mjs';

function fakeLife() {
  const states = [];
  const life = {
    grid: { spots: [{ id: 'hongdaePark', x: 1, z: 2, lx: 1, lz: 0 }] },
    wander: { place: 'world' },
    travelAndWait: async () => true,
    shouldYield: () => false,
    set state(v) { states.push(v); this._state = v; },
    get state() { return this._state; },
  };
  return { life, states };
}

function server(phases, { seat = { ok: true, json: { phase: 'waiting', humans: 0, agents: 1 } } } = {}) {
  const calls = [];
  const api = async (method, path) => {
    calls.push(`${method} ${path}`);
    if (path.endsWith('/seat')) return seat;
    if (path.endsWith('/me')) {
      const p = phases.shift();
      if (p === 'gone') return { ok: true, status: 204, json: null };
      return { ok: true, status: 200, json: { phase: p ?? 'waiting', placement: 2, kills: 1 } };
    }
    if (path.endsWith('/leave')) return { ok: true, json: { left: true } };
    return { ok: false, status: 404 };
  };
  return { api, calls };
}

test('상주: 앉아서 기다리다 사람이 와 시작 → 경기 → 끝 → 나감, 단계가 하트비트 상태로 남는다', async () => {
  let t = 0;
  const { api, calls } = server(['waiting', 'countdown', 'playing', 'playing', 'finished']);
  const r = new BattleResident({ card: { stats: { minigame: 70 } }, api, sleep: async (ms) => { t += ms; }, now: () => t, rng: () => 0.5 });
  const { life, states } = fakeLife();
  const res = await r.session(life);
  assert.equal(res.count, 1);
  assert.match(res.summary, /2등/);
  assert.deepEqual(res.serverProof, { battle: true, placement: 2, kills: 1 });
  assert.ok(states.includes('battle_waiting') && states.includes('battle_matching') && states.includes('battle_playing'));
  assert.equal(states.at(-1), 'free');
  assert.equal(calls.at(-1), 'POST /api/v1/survival/battle/agent/leave', '끝나면 나감');
  assert.equal(life.wander.place, 'world');
  assert.equal(r.candidate(), null, '바로 또 가지 않고 순환');
});

test('사람 없이 서버가 에이전트끼리 가상 경기를 돌리면 그 결과로 한 판 · 사람이 있으면 12분이 지나도 기다린다', async () => {
  let t = 0;
  const sim = async (method, path) => path.endsWith('/me')
    ? { ok: true, status: 200, json: { phase: 'finished', simulated: true, placement: 1, kills: 3 } }
    : path.endsWith('/seat') ? { ok: true, json: { phase: 'waiting', humans: 0, agents: 3 } } : { ok: true, json: {} };
  const r = new BattleResident({ card: {}, api: sim, sleep: async (ms) => { t += ms; }, now: () => t, rng: () => 0.5 });
  const res = await r.session(fakeLife().life);
  assert.equal(res.count, 1);
  assert.match(res.summary, /에이전트끼리 한 판 1등/);
  t = 0;
  let polls = 0;
  const human = async (method, path) => {
    if (path.endsWith('/seat')) return { ok: true, json: { phase: 'waiting', humans: 0, agents: 1 } };
    if (path.endsWith('/me')) return ++polls < 300 ? { ok: true, status: 200, json: { phase: 'waiting', humans: 1 } } : { ok: true, status: 200, json: { phase: 'finished', placement: 4, kills: 0 } };
    return { ok: true, json: {} };
  };
  const waited = await new BattleResident({ card: {}, api: human, sleep: async (ms) => { t += ms; }, now: () => t, rng: () => 0.5 }).session(fakeLife().life);
  assert.ok(t > 12 * 60_000);
  assert.equal(waited.count, 1);
});

test('사람이 12분 안에 안 오면 일어나 다른 콘텐츠로 · 사람에게 자리를 비켜 주면(204) 경기 없이 끝', async () => {
  let t = 0;
  const a = new BattleResident({ card: {}, api: server([]).api, sleep: async (ms) => { t += ms; }, now: () => t, rng: () => 0.5 });
  const waited = await a.session(fakeLife().life);
  assert.equal(waited.count, 0);
  assert.equal(waited.skipped, true);
  assert.match(waited.summary, /사람이 안 옴/);
  t = 0;
  const b = new BattleResident({ card: {}, api: server(['waiting', 'gone']).api, sleep: async (ms) => { t += ms; }, now: () => t, rng: () => 0.5 });
  const yielded = await b.session(fakeLife().life);
  assert.match(yielded.summary, /비켜 줌/);
});

test('상주 방이 다 찼으면(ARENA_FULL) 20분 쉬고 · 게임 성향이 낮으면 안 감 · 서버 단계 → 상태 이름', async () => {
  let t = 0;
  const full = { ok: false, status: 409, json: { code: 'ARENA_FULL' } };
  const r = new BattleResident({ card: { stats: { minigame: 60 } }, api: server([], { seat: full }).api, sleep: async () => {}, now: () => t });
  const res = await r.session(fakeLife().life);
  assert.equal(res.failure, 'NOT_AVAILABLE');
  assert.equal(r.candidate(), null);
  t += 21 * 60_000;
  assert.ok(r.candidate());
  assert.equal(new BattleResident({ card: { stats: { minigame: 10 } }, api: async () => null }).candidate(), null);
  assert.equal(stateOf('waiting'), 'battle_waiting');
  assert.equal(stateOf('playing'), 'battle_playing');
  assert.equal(stateOf('finished'), 'battle_finished');
});

// ai-perf-20261112g: 상주 자리 정상 거절이 500 으로 오던 동안은 SERVER_ERROR → 일정이 다시 시도(백오프)하며 자리를 또 요청했다.
// 서버가 409 ARENA_FULL 을 주면 다시 시도하지 않고 20분 쉰다 — 거절 뒤 요청이 몰리지 않는다.
async function seatCallsOver(seatResponse, minutes) {
  let t = 0, seats = 0;
  const api = async (method, path) => { if (path.endsWith('/seat')) { seats++; return seatResponse; } return { ok: true, json: {} }; };
  const r = new BattleResident({ card: { stats: { minigame: 60 } }, api, sleep: async () => {}, now: () => t });
  const agenda = new Agenda({ now: () => t, retryBaseMs: 1000 });
  const outcomes = [];
  for (; t < minutes * 60_000; t += 1000) {
    let task = agenda.take();
    if (!task && r.candidate()) { agenda.submit({ kind: 'battle', maxAttempts: 3 }); task = agenda.take(); }
    if (!task || task.kind !== 'battle') continue;
    const res = await r.session(fakeLife().life);
    outcomes.push([res.failure, agenda.complete(task, !!res.ok, res.failure)]);
  }
  return { seats, outcomes };
}

test('정상 거절(409 ARENA_FULL · 만석 · 교대 쉼)은 다시 시도하지 않고 20분 뒤에야 다시 요청한다', async () => {
  for (const reason of ['ROOMS_FULL', 'RESTING']) {
    const { seats, outcomes } = await seatCallsOver({ ok: false, status: 409, json: { code: 'ARENA_FULL', details: { reason } } }, 30);
    assert.equal(seats, 2, `${reason}: 0분 · 20분 두 번만`);
    assert.deepEqual(outcomes[0], ['NOT_AVAILABLE', 'gave_up']);
  }
});

test('진짜 서버 오류(500)는 예전처럼 SERVER_ERROR 로 백오프 재시도한다 (실패 경로 그대로)', async () => {
  const { seats, outcomes } = await seatCallsOver({ ok: false, status: 500, json: { code: 'INTERNAL_SERVER_ERROR' } }, 1);
  assert.equal(outcomes[0][0], 'SERVER_ERROR');
  assert.equal(outcomes[0][1], 'retry');
  assert.ok(seats >= 2, '재시도로 자리를 다시 요청');
});
