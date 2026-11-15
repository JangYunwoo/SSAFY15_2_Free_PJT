// 평가기 (로드맵 1단계): 행동 기록 · 실패 코드 · 멈춤 · 무한 반복 · 실패 시나리오
// node --test agents/test/evaluation.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life } from '../life.mjs';
import { Goals } from '../goals.mjs';
import { ActionTracker, LoopDetector, StallDetector, dedupeControl, failureCodeOf, heartbeatOf } from '../telemetry.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const card = { loginId: 'evaltest', nickname: '평가', spot: { x: 6, z: 4 }, stats: { life: 60, story: 40, minigame: 40, social: 40, explore: 40 }, likes: [] };

/** 서버 흉내: 같은 actionKey 는 한 번만 저장, 상태는 앞으로만. down 이면 네트워크 실패 */
function fakeServer() {
  const rows = new Map(), sent = [];
  const rank = { SELECTED: 0, STARTED: 1, RUNNING: 2, DONE: 3, FAILED: 3, CANCELLED: 3 };
  const server = {
    down: false, status: 200, rows, sent,
    api: async (method, path, body) => {
      if (server.down) return null;
      if (server.status !== 200) return { ok: false, status: server.status, json: { code: 'X' } };
      sent.push(body);
      const row = rows.get(body.actionKey);
      if (!row) rows.set(body.actionKey, { ...body, replays: 0 });
      else if (rank[row.status] === 3 || rank[body.status] <= rank[row.status]) row.replays++;
      else Object.assign(row, body);
      return { ok: true, status: 200, json: {} };
    },
  };
  return server;
}

let uuidN = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++uuidN).padStart(12, '0')}`;

test('API 응답을 평가기 실패 코드로 바꾼다 (네트워크 · 타임아웃 · 429 · 500 · 돈 부족 · 잠김)', () => {
  assert.equal(failureCodeOf(null), 'NETWORK');
  assert.equal(failureCodeOf({ timeout: true }), 'TIMEOUT');
  assert.equal(failureCodeOf({ status: 429, json: {} }), 'RATE_LIMITED');
  assert.equal(failureCodeOf({ status: 503, json: {} }), 'SERVER_ERROR');
  assert.equal(failureCodeOf({ status: 400, json: { code: 'INSUFFICIENT_COIN' } }), 'INSUFFICIENT_COIN');
  assert.equal(failureCodeOf({ status: 409, json: { code: 'NOT_ENOUGH_COINS' } }), 'INSUFFICIENT_COIN');
  assert.equal(failureCodeOf({ status: 423, json: {} }), 'CONTENT_LOCKED');
  assert.equal(failureCodeOf({ status: 400, json: { code: 'fish-cast too far' } }), 'FISH_CAST_TOO_FAR');
});

test('행동 하나는 같은 키로 고름 → 시작 → 끝을 보내고, 두 번 끝내도 끝 보고는 한 번', async () => {
  const server = fakeServer();
  const t = new ActionTracker({ api: server.api, uuid });
  const a = t.begin('fishing', { source: 'ai' });
  t.start(a);
  t.progress(a);
  t.done(a, { coins: 80 });
  t.fail(a, 'SERVER_ERROR'); // 이미 끝남 → 무시
  await t.flush();
  assert.deepEqual(server.sent.map((x) => x.status), ['SELECTED', 'STARTED', 'RUNNING', 'DONE']);
  assert.ok(server.sent.every((x) => x.actionKey === a.key));
  assert.equal(server.rows.get(a.key).status, 'DONE');
  assert.equal(server.rows.get(a.key).coins, 80);
  assert.equal(t.current, null);
});

test('시나리오: 서버가 재시작되는 동안(네트워크 실패 · 500) 쌓인 기록은 돌아온 뒤 같은 키 · 같은 순서로 한 번씩 저장된다', async () => {
  const server = fakeServer();
  const t = new ActionTracker({ api: server.api, uuid });
  server.down = true;
  const a = t.begin('farming');
  t.start(a);
  await t.flush();
  server.down = false; server.status = 500;
  t.fail(a, 'TRAVEL_FAILED');
  await t.flush();
  assert.equal(t.queue.length, 3, '보내지 못한 기록은 줄에 남는다');
  server.status = 200;
  await t.flush();
  await t.flush(); // 두 번 비워도 중복 없음
  assert.equal(t.queue.length, 0);
  assert.equal(server.rows.size, 1);
  assert.equal(server.rows.get(a.key).status, 'FAILED');
  assert.equal(server.rows.get(a.key).failureCode, 'TRAVEL_FAILED');
  assert.equal(server.rows.get(a.key).replays, 0);
});

test('고칠 수 없는 4xx 기록은 버리고 다음 기록을 보낸다', async () => {
  let n = 0;
  const t = new ActionTracker({ api: async () => (++n === 1 ? { ok: false, status: 400, json: { code: 'INVALID_ACTION' } } : { ok: true, status: 200 }), uuid });
  t.begin('fishing');
  t.begin('explore');
  await t.flush();
  assert.equal(t.queue.length, 0);
  assert.equal(n, 2);
});

test('멈춤 감지: 진행 · 위치가 그대로 10분이면 멈춤, 기다리는 이유가 있거나 쉬는 중이면 아님', () => {
  const s = new StallDetector({ limitMs: 10 * 60_000 });
  assert.equal(s.observe({ state: 'fishing', progress: 3, x: 1, z: 1 }, 0), false);
  assert.equal(s.observe({ state: 'fishing', progress: 3, x: 1.2, z: 1 }, 9 * 60_000), false);
  assert.equal(s.observe({ state: 'fishing', progress: 3, x: 1.2, z: 1 }, 10 * 60_000), true);
  assert.equal(s.observe({ state: 'fishing', progress: 4, x: 1.2, z: 1 }, 11 * 60_000), false, '진행하면 다시 잰다');
  assert.equal(s.observe({ state: 'story', progress: 4, x: 1, z: 1, waiting: 'npc_busy' }, 30 * 60_000), false);
  assert.equal(s.observe({ state: 'free', progress: 4, x: 1, z: 1 }, 50 * 60_000), false);
});

test('무한 반복 감지: 같은 활동이 같은 이유로 3번 연달아 실패하면 30분 쉬고, 성공이 끼면 처음부터', () => {
  let now = 0;
  const loops = new LoopDetector({ now: () => now });
  assert.equal(loops.record('farming', false, 'TRAVEL_FAILED'), false);
  assert.equal(loops.record('farming', true), false);
  loops.record('farming', false, 'TRAVEL_FAILED');
  loops.record('farming', false, 'SERVER_ERROR');
  assert.equal(loops.blocked('farming'), false, '이유가 다르면 다른 반복');
  loops.record('farming', false, 'SERVER_ERROR');
  assert.equal(loops.record('farming', false, 'SERVER_ERROR'), true);
  assert.equal(loops.blocked('farming'), true);
  now += 31 * 60_000;
  assert.equal(loops.blocked('farming'), false);
});

test('시나리오: 같은 관리자 지시가 두 번 전달되면 한 번만 따른다', () => {
  const first = dedupeControl({ activity: 'fishing', updatedAt: '2026-11-06T10:00:00Z' }, null);
  assert.equal(first.activity, 'fishing');
  const again = dedupeControl({ activity: 'fishing', updatedAt: '2026-11-06T10:00:00Z' }, first.lastAt);
  assert.equal(again.activity, null);
  const next = dedupeControl({ activity: 'farming', updatedAt: '2026-11-06T10:05:00Z' }, again.lastAt);
  assert.equal(next.activity, 'farming');
  assert.equal(dedupeControl({ activity: null }, next.lastAt).lastAt, next.lastAt);
});

function lifeWorld({ api, tracker = null }) {
  let t = 0;
  const wander = new Wanderer(grid, card, { rng: () => 0.5 });
  const sleep = async (ms) => { for (let left = ms; left > 0; left -= 100) { t += Math.min(100, left); wander.step(Math.min(100, left) / 1000); } await Promise.resolve(); };
  const life = new Life({ wander, card, api, sleep, now: () => t, rng: () => 0.5, tracker });
  return { life, wander };
}

const quietApi = async (method, path, body) => {
  if (path === '/api/v1/agent/decide') return { ok: true, status: 200, json: { id: 1, pick: body.rulePick, by: 'rule' } };
  return { ok: true, status: 200, json: {} };
};

test('시나리오: 이동 중 목적지가 사라지면 30분을 기다리지 않고 TRAVEL_FAILED 로 끝난다', async () => {
  const server = fakeServer();
  const tracker = new ActionTracker({ api: server.api, uuid });
  const { life, wander } = lifeWorld({ api: quietApi, tracker });
  const spot = grid.spots[0];
  const far = grid.spots.find((s) => Math.hypot(s.x - spot.x, s.z - spot.z) > 40) ?? grid.spots.at(-1);
  wander.x = far.x; wander.z = far.z;
  life.startJitterMs = 0; // 관리자 지시 출발 분산은 아래 시험에서 따로 본다 (여기선 걸음 수로 길을 지움)
  life.forcePlace(spot.id);
  let steps = 0;
  const origStep = wander.step.bind(wander);
  wander.step = (dt) => { if (++steps === 20) { wander.path = null; wander.destination = null; } return origStep(dt); }; // 길이 사라짐
  await life.next();
  await tracker.flush();
  const row = [...server.rows.values()][0];
  assert.equal(row.activity, 'place');
  assert.equal(row.status, 'FAILED');
  assert.equal(row.failureCode, 'TRAVEL_FAILED');
  assert.equal(life.state, 'free');
});

test('관리자 지시는 받은 에이전트마다 0~20초 사이에 따로 출발한다 (한꺼번에 길찾기 · 입장이 몰리지 않게)', async () => {
  const starts = [];
  for (const r of [0.05, 0.5, 0.95]) {
    const { life } = lifeWorld({ api: quietApi });
    life.rng = () => r;
    let slept = 0;
    const realSleep = life.sleep;
    life.sleep = async (ms) => { if (!slept) slept = ms; return realSleep(Math.min(ms, 1)); };
    life.forcePlace(grid.spots[0].id);
    await life.next();
    starts.push(slept);
  }
  assert.ok(starts.every((ms) => ms >= 0 && ms <= 20_000), String(starts));
  assert.ok(new Set(starts.map((ms) => Math.round(ms / 1000))).size === 3, `출발 시각이 서로 다름 ${starts}`);
});

test('시나리오: 돈이 부족해 구매가 거절되면 INSUFFICIENT_COIN 실패 · 중복 키(같은 물건)가 남는다', async () => {
  const server = fakeServer();
  const tracker = new ActionTracker({ api: server.api, uuid });
  const api = async (method, path) => {
    if (path === '/api/v1/vehicle-models') return { ok: true, json: { coinBalance: 5000, models: [{ modelCode: 'K5', name: '케이', price: 3000 }] } };
    if (path === '/api/v1/properties' || path === '/api/v1/loans') return { ok: true, json: {} };
    if (path === '/api/v1/me/customization') return { ok: true, json: {} };
    if (path === '/api/v1/customization/items') return { ok: true, json: [] };
    if (path === '/api/v1/agent/decide') return { ok: true, json: { id: 3, pick: 'buy_car' } };
    if (path.endsWith('/purchase')) return { ok: false, status: 400, json: { code: 'INSUFFICIENT_COIN' } }; // 그사이 돈이 줄었다
    return { ok: true, json: {} };
  };
  const goals = new Goals({ card: { ...card, wish: '슈퍼카' }, api, tracker });
  const out = await goals.check();
  assert.equal(out.action, 'buy_car');
  await tracker.flush();
  const row = [...server.rows.values()][0];
  assert.equal(row.source, 'goal');
  assert.equal(row.status, 'FAILED');
  assert.equal(row.failureCode, 'INSUFFICIENT_COIN');
  assert.equal(row.dedupeKey, 'buy_car:K5');
});

test('시나리오: 낚시 중 429 는 재시도로 세고, 500 이 나면 SERVER_ERROR 로 끝난다', async () => {
  const server = fakeServer();
  const tracker = new ActionTracker({ api: server.api, uuid });
  let casts = 0;
  const api = async (method, path, body) => {
    if (path === '/api/v1/fishing/casts') {
      casts++;
      return casts === 1 ? { ok: false, status: 429, json: { code: 'FISH_CAST_COOLDOWN' } } : { ok: false, status: 500, json: {} };
    }
    return quietApi(method, path, body);
  };
  const { life } = lifeWorld({ api, tracker });
  life.forcedNext = 'fishing';
  await life.next();
  await tracker.flush();
  const row = [...server.rows.values()].find((r) => r.activity === 'fishing');
  assert.equal(row.status, 'FAILED');
  assert.equal(row.failureCode, 'SERVER_ERROR');
  assert.ok(row.attempts >= 2, '429 재시도가 시도 횟수에 남는다');
});

test('시나리오: 낚시 입질 중에 같이놀기 초대 · 관리자 장소 지시가 겹쳐도 하던 일을 끝낸 뒤 하나씩 한다', () => {
  const { life } = lifeWorld({ api: quietApi });
  life.state = 'fishing';
  assert.equal(life.forceTogether({ spot: grid.spots[0].id, names: ['친구'] }), false, '바쁠 때 초대는 받지 않는다');
  life.forcePlace(grid.spots[1].id);
  assert.equal(life.forcedPlace, grid.spots[1].id, '관리자 지시는 다음 차례로 줄 선다');
  life.state = 'free';
  assert.equal(life.forceTogether({ spot: grid.spots[0].id, names: ['친구'] }), true);
  assert.equal(life.forceTogether({ spot: grid.spots[0].id, names: ['친구'] }), false, '같은 초대가 두 번 와도 한 번');
});

test('시나리오: 계획 도중 조건이 바뀌면(팔 물고기가 사라짐) 그 계획을 건너뛰고 판단 결과에 남긴다', async () => {
  const results = [];
  const api = async (method, path, body) => {
    if (path.includes('/decisions/')) results.push(body.result);
    return quietApi(method, path, body);
  };
  const { life } = lifeWorld({ api });
  life.plan = [{ pick: 'sell', decisionId: 77, why: '팔 때', by: 'ai' }, { pick: 'explore', decisionId: 78, why: '산책', by: 'ai' }];
  life.planUntil = Infinity;
  life.fish = 0; // 계획을 세운 뒤 물고기를 이미 팔았다
  const choice = await life.choose();
  assert.equal(choice.pick, 'explore');
  assert.deepEqual(results, ['조건이 바뀌어 건너뜀']);
});

test('시나리오: 같은 이유로 3번 실패한 활동은 후보에서 빠진다 (무한 반복 방지)', () => {
  const { life } = lifeWorld({ api: quietApi });
  life.fish = 99;
  assert.ok(life.candidates().some((c) => c.id === 'sell'));
  for (let i = 0; i < 3; i++) life.loops.record('sell', false, 'TRAVEL_FAILED');
  assert.ok(!life.candidates().some((c) => c.id === 'sell'));
  assert.ok(life.candidates().some((c) => c.id === 'explore'), '산책은 항상 남는다');
});

test('하트비트는 서버 형식에 맞춘 상태 · 진행 · 믿는 값을 보낸다', () => {
  const tracker = new ActionTracker({ api: async () => ({ ok: true, status: 200 }), uuid });
  const a = tracker.begin('fishing', { source: 'admin' });
  const body = heartbeatOf({ tracker, life: { state: 'toFish', fish: 3 }, wander: { place: 'world', x: 1.234, z: 5 }, coins: 1200, forced: true });
  assert.equal(body.activity, 'fishing');
  assert.equal(body.state, 'toFish');
  assert.equal(body.beliefFish, 3);
  assert.equal(body.beliefCoins, 1200);
  assert.equal(body.x, 1.23);
  assert.equal(body.forced, true);
  assert.ok(body.progress >= 1);
  assert.equal(heartbeatOf({ tracker, life: null, wander: null, online: false }).state, 'offline');
  assert.equal(heartbeatOf({ tracker, life: { state: 'free' }, wander: null, away: true }).state, 'away');
  tracker.done(a);
});

test('따로 도는 큰 결정 기록은 하트비트의 지금 하는 일을 덮지 않는다', () => {
  const tracker = new ActionTracker({ api: async () => ({ ok: true, status: 200 }), uuid });
  const fishing = tracker.begin('fishing');
  const goal = tracker.begin('buy_style', { source: 'goal', background: true });
  assert.equal(tracker.current, fishing);
  tracker.done(goal);
  assert.equal(tracker.current, fishing);
});

test('1108 회귀: 필수 활동(source required)도 서버가 받는 출처로 보낸다 — 예전엔 400 INVALID_ACTION 으로 기록이 통째로 버려졌다', async () => {
  const SERVER_SOURCES = new Set(['rule', 'ai', 'plan', 'admin', 'goal', 'quest', 'together', 'story', 'social', 'recovery']); // AgentEvaluation.SOURCES · ck_agent_action_source
  const server = fakeServer();
  const t = new ActionTracker({ api: server.api, uuid });
  const a = t.begin('story_obj', { source: 'required' });
  t.fail(a, 'TRAVEL_FAILED');
  const b = t.begin('fishing', { source: '이상한값' });
  t.done(b);
  t.abandon({ key: 'k-1', activity: 'minigame', source: 'required' });
  await t.flush();
  assert.ok(server.sent.length >= 5);
  assert.ok(server.sent.every((x) => SERVER_SOURCES.has(x.source)), JSON.stringify(server.sent.map((x) => x.source)));
  assert.equal(server.rows.get(a.key).source, 'plan', '필수 활동 = 서버 계획(plan)');
  assert.equal(server.rows.get(b.key).source, 'rule', '모르는 출처는 rule');
});

test('4-2 회귀: 실행기를 끌 때 하던 행동을 RESTARTED 취소로 닫는다 — 배포마다 STARTED/RUNNING 기록이 영원히 남던 문제', async () => {
  const server = fakeServer();
  const t = new ActionTracker({ api: server.api, uuid });
  const done = t.begin('fishing');
  t.start(done);
  t.done(done);
  const running = t.begin('explore');
  t.start(running);
  t.progress(running);
  const sent = await t.shutdown();
  assert.equal(sent, true, '보낼 줄이 다 비었다');
  assert.equal(server.rows.get(running.key).status, 'CANCELLED');
  assert.equal(server.sent.at(-1).failureCode, 'RESTARTED');
  assert.equal(server.rows.get(done.key).status, 'DONE', '이미 끝난 행동은 그대로');
  assert.equal(t.current, null);
  // 두 번 꺼도 같은 행동을 다시 보내지 않는다
  const count = server.sent.length;
  await t.shutdown();
  assert.equal(server.sent.length, count);
});
