// 메인스토리 실행기 (로드맵 7단계)
// node --test agents/test/story.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Agenda, PRIORITY, ResourceLocks } from '../scheduler.mjs';
import { PASS_RETRY_MS, RETRY_MINUTES, StoryOrchestrator, openingLine, storyFailure, LICENSE_COURSE } from '../story-orchestrator.mjs';
import { WalkGrid, Wanderer, COURSE_STOP_S } from '../walk.mjs';
import { fileURLToPath } from 'node:url';
import { Goals } from '../goals.mjs';

function fakeLife() {
  let t = 1_000_000;
  const life = {
    agenda: null, task: null, fish: 0, driving: [],
    grid: { spots: [{ id: 'coex', x: 10, z: 10 }] },
    wander: { driving: false, driveCourse(points, why) { this.course = { points, why }; this.driving = true; return true; } },
    travels: [],
    async gridWalkAndWait(why) { this.driving.push(this.wander.driving); t += 30_000; return why === this.wander.course?.why; },
    async travelAndWait(target, why) { this.travels.push(why); return !this.failTravel; },
    async walkAndWait(target, why, opts) { this.driving.push(this.wander.driving && opts?.drive); t += 4000; return true; },
    minigame: { session: async ({ gameId, target }) => ({ summary: `${gameId ?? 'any'} ${target ? 'map' : ''}`, count: 1, coins: 100 }) },
    sell: async () => ({ summary: 'sold', count: 1 }),
    goFish: async () => ({ summary: 'fished', count: 1 }),
  };
  life.agenda = new Agenda({ now: () => t });
  return { life, clock: { now: () => t, sleep: async (ms) => { t += ms; }, advance: (ms) => { t += ms; } } };
}

function server(routes) {
  const calls = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    for (const [match, fn] of routes) if (match(method, path)) return fn(body, method, path);
    return { ok: true, status: 200, json: {} };
  };
  return { api, calls };
}

const at = (m, p) => (method, path) => method === m && (typeof p === 'string' ? path === p : p.test(path));
const plan = (objective, extra = {}) => ({ ok: true, json: { act: objective.act, objective, alternatives: [], completedObjectives: [], execution: null, ...extra } });
const visit = { act: 'PROLOGUE', code: 'TOUR_GWANGHWAMUN', title: '경복궁', kind: 'VISIT_PLACE', place: 'gyeongbok', target: { x: 1, z: 2 } };

test('실패 분류: NPC 바쁨 · AI 꺼짐 · 429 · 돈 부족', () => {
  assert.equal(storyFailure({ status: 503, json: { code: 'NPC_UNAVAILABLE' } }, { npc: true }), 'NPC_AI_UNAVAILABLE');
  assert.equal(storyFailure({ status: 409, json: {} }, { npc: true }), 'NPC_BUSY');
  assert.equal(storyFailure({ status: 429, json: {} }), 'RATE_LIMITED');
  assert.equal(storyFailure({ status: 400, json: { code: 'INSUFFICIENT_COIN' } }), 'INSUFFICIENT_COIN');
  assert.equal(storyFailure(null), 'NETWORK');
  assert.match(openingLine({ speech: '존댓말' }, { code: 'CONSULT_REALTOR' }), /집/);
});

test('계획을 읽어 스토리 목표를 스케줄러 줄에 한 번만 넣고, 일시 정지 · 재시도 대기면 넣지 않는다', async () => {
  const { life, clock } = fakeLife();
  const s = server([[at('GET', '/api/v1/me/main-story/agent-plan'), () => plan(visit)]]);
  const story = new StoryOrchestrator({ api: s.api, life, card: { stats: { story: 100 } }, ...clock, rng: () => 0 });
  assert.equal(await story.tick(), 'TOUR_GWANGHWAMUN');
  assert.equal(life.agenda.peek('story_obj').priority, PRIORITY.GOAL);
  assert.equal(await story.tick(), null, '줄에 이미 있음');
  const paused = new StoryOrchestrator({ api: server([[at('GET', '/api/v1/me/main-story/agent-plan'), () => plan(visit, { execution: { paused: true } })]]).api,
    life: fakeLife().life, card: { stats: { story: 100 } }, ...clock, rng: () => 0 });
  assert.equal(await paused.tick(), null);
  const waiting = new StoryOrchestrator({ api: server([[at('GET', '/api/v1/me/main-story/agent-plan'), () => plan({ ...visit, retryAfterSeconds: 60 })]]).api,
    life: fakeLife().life, card: { stats: { story: 100 } }, ...clock, rng: () => 0 });
  assert.equal(await waiting.tick(), null);
});

test('24시간 넘게 증거가 안 늘면 스토리 성향이 낮아도 약속 순위로 올린다', async () => {
  const { life, clock } = fakeLife();
  const s = server([[at('GET', '/api/v1/me/main-story/agent-plan'), () => plan(visit)]]);
  const story = new StoryOrchestrator({ api: s.api, life, card: { stats: { story: 0 } }, ...clock, rng: () => 0.99 });
  assert.equal(await story.tick(), null, '성향이 낮으면 이번엔 안 함');
  clock.advance(25 * 60 * 60_000);
  assert.equal(await story.tick(), 'TOUR_GWANGHWAMUN');
  assert.equal(life.agenda.peek('story_obj').priority, PRIORITY.PROMISE);
});

test('장소 방문: 실제로 가서 발견을 남기고, 대화-행동-결과를 한 묶음 이벤트로 남긴다', async () => {
  const { life, clock } = fakeLife();
  const s = server([]);
  const story = new StoryOrchestrator({ api: s.api, life, card: {}, ...clock, uuid: () => 'c-1' });
  const r = await story.perform({ args: { objective: visit, act: 'PROLOGUE' } });
  assert.equal(r.count, 1);
  assert.deepEqual(life.travels, ['story:TOUR_GWANGHWAMUN']);
  const discover = s.calls.find((c) => c.path === '/api/v1/me/place-discoveries/visit');
  assert.deepEqual(discover.body, { placeCode: 'gyeongbok' });
  const events = s.calls.find((c) => c.path === '/api/v1/agent/story/events').body.events;
  assert.deepEqual(events.map((e) => e.eventType), ['travel', 'discover', 'result']);
  assert.ok(events.every((e) => e.correlationId === 'c-1'));
  const exec = s.calls.filter((c) => c.path === '/api/v1/agent/story/execution').map((c) => c.body.status);
  assert.deepEqual(exec, ['RUNNING', 'PLANNED']);
});

test('NPC 대화: 대화 가능 확인 → 자리 잡기 → 한 문장. AI 가 꺼졌으면 30분 뒤 다시 하도록 기다림으로 남긴다', async () => {
  const { life, clock } = fakeLife();
  const chat = { act: 'ACT2', code: 'RIDE_TO_BORI', title: '보리', kind: 'NPC_CHAT', npcCode: 'bori', target: { x: 5, z: 5 } };
  const s = server([[at('POST', '/api/v1/npcs/bori/chat'), () => ({ ok: false, status: 503, json: { code: 'NPC_UNAVAILABLE' } })]]);
  const story = new StoryOrchestrator({ api: s.api, life, card: {}, ...clock });
  const r = await story.perform({ args: { objective: chat, act: 'ACT2' } });
  assert.equal(r.failure, 'NPC_AI_UNAVAILABLE');
  assert.deepEqual(s.calls.filter((c) => c.path.startsWith('/api/v1/npcs/bori')).map((c) => c.path.split('/').at(-1)), ['mode', 'hold', 'chat']);
  const last = s.calls.filter((c) => c.path === '/api/v1/agent/story/execution').at(-1).body;
  assert.equal(last.status, 'WAITING');
  assert.equal(last.blockerCode, 'NPC_AI_UNAVAILABLE');
  assert.equal(Date.parse(last.nextRetryAt) - clock.now(), RETRY_MINUTES.NPC_AI_UNAVAILABLE * 60_000);
  assert.equal(story.choose({ objective: chat, alternatives: [] }), null, '재시도 시각 전엔 다시 고르지 않는다');
});

test('같은 목표 3번 실패면 대안 목표를 고르고, 5번이면 건너뛰고(패스) 6시간 뒤 다시', async () => {
  const { life, clock } = fakeLife();
  const s = server([]);
  life.failTravel = true;
  const story = new StoryOrchestrator({ api: s.api, life, card: {}, ...clock });
  const alt = { ...visit, code: 'WALK_TO_HONGDAE', place: 'hongdaepark' };
  for (let i = 0; i < 3; i++) { await story.perform({ args: { objective: visit, act: 'PROLOGUE' } }); clock.advance(60 * 60_000); }
  assert.equal(story.choose({ objective: visit, alternatives: [alt] }).code, 'WALK_TO_HONGDAE');
  for (let i = 0; i < 2; i++) { await story.perform({ args: { objective: visit, act: 'PROLOGUE' } }); clock.advance(60 * 60_000); }
  const last = s.calls.filter((c) => c.path === '/api/v1/agent/story/execution').at(-1).body;
  assert.equal(last.status, 'BLOCKED');
  assert.equal(Date.parse(last.nextRetryAt) - clock.now(), PASS_RETRY_MS - 60 * 60_000); // 마지막 실패 뒤 1시간 지남
  clock.advance(60 * 60_000);
  assert.equal(story.choose({ objective: visit, alternatives: [alt] }).code, 'WALK_TO_HONGDAE', '막힌 단계 대신 다음 단계');
  assert.equal(story.choose({ objective: visit, alternatives: [] }), null, '건너뛴 단계는 6시간 동안 다시 안 고른다');
});

test('주민 부탁(전하기): 대상 주민에게 전하고 → 부탁한 주민에게 돌아가 결과를 받는다', async () => {
  const { life, clock } = fakeLife();
  const s = server([[at('POST', '/api/v1/npcs/rangi/request'), () => ({ ok: true, json: { state: 'done', bells: 80 } })]]);
  const story = new StoryOrchestrator({ api: s.api, life, card: {}, ...clock });
  const objective = { act: 'ACT3', code: 'FULFILL_NPC_COMMISSION', title: '부탁', kind: 'NPC_REQUEST', openRequest: { npcCode: 'rangi', kind: 'tell', goal: 'mongsil', state: 'open' } };
  const r = await story.perform({ args: { objective, act: 'ACT3' } });
  assert.equal(r.count, 1);
  const chats = s.calls.filter((c) => c.path.endsWith('/chat')).map((c) => c.path.split('/')[4]);
  assert.deepEqual(chats, ['mongsil', 'rangi']);
  assert.match(s.calls.find((c) => c.path === '/api/v1/npcs/mongsil/chat').body.message, /rangi/);
});

test('주민 부탁(가져다주기)에 물건이 없으면 MISSING_ITEM 으로 남기고 농사를 준비 행동으로 넣는다', async () => {
  const { life, clock } = fakeLife();
  const story = new StoryOrchestrator({ api: server([]).api, life, card: {}, ...clock });
  const objective = { act: 'ACT3', code: 'FULFILL_NPC_COMMISSION', title: '부탁', kind: 'NPC_REQUEST', openRequest: { npcCode: 'rangi', kind: 'deliver', goal: 'CROP_TOMATO', state: 'open' } };
  const r = await story.perform({ args: { objective, act: 'ACT3' } });
  assert.equal(r.failure, 'MISSING_ITEM');
  assert.equal(life.agenda.peek('farming')?.source, 'story');
});

test('운전면허: 시험장 마당에서 연습차로 시작 → 사람과 같은 코스 한 바퀴 → 합격 신고, 끝나면 차에서 내린다', async () => {
  const { life, clock } = fakeLife();
  const s = server([
    [at('POST', '/api/v1/me/main-story/license/test'), () => ({ ok: true, json: { attemptId: 'a-1' } })],
    [at('POST', '/api/v1/me/main-story/license'), (body) => ({ ok: body.attemptId === 'a-1', json: {} })],
  ]);
  const story = new StoryOrchestrator({ api: s.api, life, card: {}, ...clock });
  const start = clock.now();
  const r = await story.perform({ args: { objective: { act: 'ACT1', code: 'GET_DRIVING_LICENSE', title: '면허', kind: 'DRIVING_LICENSE' }, act: 'ACT1' } });
  assert.equal(r.summary, '운전면허 합격');
  assert.ok(life.driving.length > 0 && life.driving.every(Boolean), '달리는 동안 연습차');
  assert.equal(life.wander.course.points, LICENSE_COURSE, '사람과 같은 코스');
  assert.equal(life.wander.driving, false);
  const passAt = s.calls.findIndex((c) => c.path === '/api/v1/me/main-story/license');
  assert.ok(passAt > s.calls.findIndex((c) => c.path === '/api/v1/me/main-story/license/test'));
  assert.ok(clock.now() - start >= 25_000);
});

test('첫 집(대출 끼고): 꿈과 상관없이 계약금이 있으면 대출로 산다 · 돈이 없으면 돈 벌기를 준비 행동으로', async () => {
  const { life, clock } = fakeLife();
  const writes = [];
  const goalsApi = async (method, path, body) => {
    if (path === '/api/v1/properties') return { ok: true, json: { items: [{ parcelId: 'p1', name: '원룸', price: 10000, status: 'AVAILABLE', requirements: { blockers: ['INSUFFICIENT_COIN'] } }] } };
    if (path === '/api/v1/vehicle-models') return { ok: true, json: { coinBalance: life.coins, models: [] } };
    if (method !== 'GET') { if (!path.startsWith('/api/v1/agent/')) writes.push(path); return { ok: true, json: {} }; }
    return { ok: true, json: path.includes('items') ? [] : {} };
  };
  const goals = new Goals({ card: { wish: '맛집 도장깨기' }, api: goalsApi, locks: new ResourceLocks() });
  const story = new StoryOrchestrator({ api: server([]).api, life, goals, card: {}, ...clock });
  const objective = { act: 'ACT2', code: 'BUY_FIRST_HOME', title: '첫 집', kind: 'BUY_HOME' };
  life.coins = 3000;
  assert.equal((await story.perform({ args: { objective, act: 'ACT2' } })).count, 1);
  assert.deepEqual(writes, ['/api/v1/loans/mortgage']);
  life.coins = 100;
  assert.equal((await story.perform({ args: { objective, act: 'ACT2' } })).failure, 'INSUFFICIENT_COIN');
  assert.equal(life.agenda.peek('fishing')?.why, '스토리 준비: 돈 벌기');
});

test('사업: 등록비가 감당되는 업종으로 등록, 등록돼 있으면 주간 정산', async () => {
  const { life, clock } = fakeLife();
  let registered = false;
  const s = server([
    [at('GET', '/api/v1/me/business'), () => ({ ok: true, json: { enabled: true, coinBalance: 5000, business: registered ? { id: 'b' } : null,
      sectors: [{ code: 'CAFE', label: '카페', registrationFee: 4000 }, { code: 'STALL', label: '노점', registrationFee: 1000 }], sites: [{ id: 's1' }] } })],
    [at('POST', '/api/v1/me/business/register'), (body) => { registered = true; return { ok: true, json: { sector: body.sector } }; }],
    [at('POST', '/api/v1/me/business/settle'), () => ({ ok: false, status: 409, json: { code: 'NOT_DUE' } })],
  ]);
  const story = new StoryOrchestrator({ api: s.api, life, card: {}, ...clock });
  const objective = { act: 'ACT4', code: 'REGISTER_BUSINESS', title: '사업', kind: 'BUSINESS' };
  assert.match((await story.perform({ args: { objective, act: 'ACT4' } })).summary, /노점/);
  assert.equal(s.calls.find((c) => c.path === '/api/v1/me/business/register').body.sector, 'STALL');
  assert.equal((await story.perform({ args: { objective: { ...objective, code: 'WEEKLY_SETTLEMENTS' }, act: 'ACT4' } })).failure, 'NOT_DUE');
});

test('실행기가 못 하는 목표(직접 그린 차)는 바로 막힘으로 남기고 다른 생활을 계속한다', async () => {
  const { life, clock } = fakeLife();
  const s = server([]);
  const story = new StoryOrchestrator({ api: s.api, life, card: {}, ...clock });
  const r = await story.perform({ args: { objective: { act: 'ACT1', code: 'CREATE_STARTER_VEHICLE', title: '차 그리기', kind: 'CREATE_VEHICLE' }, act: 'ACT1' } });
  assert.equal(r.failure, 'UNSUPPORTED_OBJECTIVE');
  assert.equal(s.calls.filter((c) => c.path === '/api/v1/agent/story/execution').at(-1).body.status, 'BLOCKED');
});

test('재시작 뒤: 서버에 4번 실패가 저장돼 있으면 다음 실패는 5번째 막힘(BLOCKED)이 되고 6시간 건너뛴다', async () => {
  const { life, clock } = fakeLife();
  const exec = { objectiveCode: visit.code, status: 'WAITING', attempts: 4, nextRetryAt: new Date(clock.now() - 1000).toISOString() };
  const s = server([[at('GET', '/api/v1/me/main-story/agent-plan'), () => plan(visit, { execution: exec })]]);
  life.failTravel = true;
  const story = new StoryOrchestrator({ api: s.api, life, card: { stats: { story: 100 } }, ...clock, rng: () => 0 }); // 새 실행기
  assert.equal(await story.tick(), visit.code);
  assert.equal(story.failures.get(visit.code), 4);
  await story.perform({ args: { objective: visit, act: 'PROLOGUE' } });
  const saved = s.calls.filter((c) => c.path === '/api/v1/agent/story/execution').map((c) => c.body);
  assert.equal(saved[0].status, 'RUNNING');
  assert.equal(saved[0].attempts, 4, 'RUNNING 저장이 서버 실패 수를 0으로 덮지 않는다');
  assert.equal(saved.at(-1).status, 'BLOCKED');
  assert.equal(saved.at(-1).attempts, 5);
  assert.equal(Date.parse(saved.at(-1).nextRetryAt) - clock.now(), PASS_RETRY_MS);
});

test('재시작 뒤: 다시 할 시각이 미래면 바로 줄에 넣지 않고, 메모리 값이 더 크면 서버 값으로 줄이지 않는다', async () => {
  const { life, clock } = fakeLife();
  let exec = { objectiveCode: visit.code, status: 'BLOCKED', attempts: 2, nextRetryAt: new Date(clock.now() + 60 * 60_000).toISOString() };
  const s = server([[at('GET', '/api/v1/me/main-story/agent-plan'), () => plan(visit, { execution: exec })]]);
  const story = new StoryOrchestrator({ api: s.api, life, card: { stats: { story: 100 } }, ...clock, rng: () => 0 });
  assert.equal(await story.tick(), null, '재시도 시각 전');
  assert.equal(story.retryAt.get(visit.code), clock.now() + 60 * 60_000);
  story.failures.set(visit.code, 3);
  clock.advance(61 * 60_000);
  assert.equal(await story.tick(), visit.code);
  assert.equal(story.failures.get(visit.code), 3, '작은 서버 값으로 되돌리지 않는다');
});

test('재시작 뒤: 성공하면 되살린 실패 수 · 재시도 시각을 지우고, 다른 목표로 넘어가면 이전 목표 기록도 지운다', async () => {
  const { life, clock } = fakeLife();
  let current = visit;
  let exec = { objectiveCode: visit.code, status: 'WAITING', attempts: 2, nextRetryAt: null };
  const s = server([[at('GET', '/api/v1/me/main-story/agent-plan'), () => plan(current, { execution: exec })]]);
  const story = new StoryOrchestrator({ api: s.api, life, card: { stats: { story: 100 } }, ...clock, rng: () => 0 });
  await story.tick();
  assert.equal(story.failures.get(visit.code), 2);
  await story.perform(life.agenda.take());
  assert.equal(story.failures.has(visit.code), false);
  assert.equal(story.retryAt.has(visit.code), false);
  const last = s.calls.filter((c) => c.path === '/api/v1/agent/story/execution').at(-1).body;
  assert.equal(last.attempts, 0);

  // 다른 목표로 넘어감: 이전 목표 기록 제거
  const other = new StoryOrchestrator({ api: s.api, life: fakeLife().life, card: { stats: { story: 100 } }, ...clock, rng: () => 0 });
  other.failures.set(visit.code, 2);
  current = { ...visit, code: 'WALK_TO_HONGDAE', place: 'hongdaepark' };
  exec = { objectiveCode: current.code, status: 'PLANNED', attempts: 0 };
  await other.tick();
  assert.equal(other.failures.has(visit.code), false);
});

test('재시작 뒤: 서버 실행 상태가 없거나 형식이 틀려도 죽지 않고 0으로 처리한다', async () => {
  for (const execution of [null, {}, { objectiveCode: visit.code, status: 'WAITING', attempts: 'x', nextRetryAt: 'bad' },
    { objectiveCode: visit.code, status: 'WAITING', attempts: -3 }, { objectiveCode: visit.code, status: 'WAITING', attempts: 2.5 },
    { objectiveCode: visit.code, status: 'RUNNING', attempts: 4 }]) {
    const { life, clock } = fakeLife();
    const s = server([[at('GET', '/api/v1/me/main-story/agent-plan'), () => plan(visit, { execution })]]);
    const story = new StoryOrchestrator({ api: s.api, life, card: { stats: { story: 100 } }, ...clock, rng: () => 0 });
    assert.equal(await story.tick(), visit.code, JSON.stringify(execution));
    assert.equal(story.failures.get(visit.code) ?? 0, 0, JSON.stringify(execution));
    assert.equal(story.retryAt.has(visit.code), false);
  }
});

test('운전면허 결과는 합격·불합격 모두 60초 뒤 지우고 이전 타이머는 재도전을 지우지 않는다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { StoryOrchestrator } = await import('../story-orchestrator.mjs');
  const make = (passOk) => {
    const statuses = [];
    const api = async (method, path) => {
      if (path === '/api/v1/me/main-story/license/test') return { ok: true, json: { attemptId: 'a1' } };
      if (path === '/api/v1/me/main-story/license') return passOk ? { ok: true, json: {} } : { ok: false, status: 409, json: { message: '너무 빨리 끝냄' } };
      return { ok: true, json: {} };
    };
    let t = 0;
    const wander = { driving: false, driveCourse() { this.driving = true; return true; } };
    const life = { wander, walkAndWait: async () => true, travelAndWait: async () => true, gridWalkAndWait: async () => { t += 30_000; return true; } };
    const o = new StoryOrchestrator({ api, life, card: { nickname: '면허' }, now: () => t, sleep: async (ms) => { t += ms; } });
    o.travel = async () => true;
    o.status = (s) => statuses.push(s);
    return { o, statuses };
  };
  const pass = make(true);
  const r = await pass.o.license({}, () => {});
  assert.equal(r.summary, '운전면허 합격');
  assert.deepEqual(pass.statuses.slice(0, 3), ['license_training', 'license_testing', 'license_done']);
  t.mock.timers.tick(59_999);
  assert.equal(pass.statuses.at(-1), 'license_done');
  t.mock.timers.tick(1);
  assert.equal(pass.statuses.at(-1), '');
  const fail = make(false);
  await fail.o.license({}, () => {});
  t.mock.timers.tick(30_000);
  await fail.o.license({}, () => {});
  assert.deepEqual(fail.statuses, ['license_training', 'license_testing', 'license_failed', 'license_retry', 'license_testing', 'license_failed']);
  t.mock.timers.tick(30_000);
  assert.equal(fail.statuses.at(-1), 'license_failed', '이전 시험의 타이머는 새 결과를 지우지 않는다');
  t.mock.timers.tick(29_999);
  assert.equal(fail.statuses.at(-1), 'license_failed');
  t.mock.timers.tick(1);
  assert.equal(fail.statuses.at(-1), '');

  const retry = make(false);
  await retry.o.license({}, () => {});
  t.mock.timers.tick(30_000);
  let resume;
  const waiting = new Promise(resolve => { resume = resolve; });
  retry.o.sleep = async () => waiting;
  const attempt = retry.o.license({}, () => {});
  await Promise.resolve();
  assert.equal(retry.statuses.at(-1), 'license_retry');
  t.mock.timers.tick(30_000);
  assert.equal(retry.statuses.at(-1), 'license_retry', '이전 시험의 타이머는 진행 중인 재도전을 지우지 않는다');
  resume();
  await attempt;
});

// 2026-11-13: 예전엔 모서리 넷을 찍으며 3초마다 내렸다 타서, 보는 사람에겐 차가 깜빡이다 바로 합격으로 보였다
test('면허 코스 한 바퀴: 출발선 → 종료선까지 한 번도 차에서 내리지 않고, 일시정지 · 신호에서 차에 앉은 채 서고, 15초 넘게 달린다', () => {
  const ROOT = fileURLToPath(new URL('..', import.meta.url));
  const grid = WalkGrid.load(ROOT + 'data/walkgrid.json');
  const w = new Wanderer(grid, { nickname: '면허', spot: { x: 41, z: -109 } }, { rng: () => 0.5 });
  w.autopilot = false; w.x = 41.25; w.z = -109.25;
  assert.ok(LICENSE_COURSE.length > 50 && LICENSE_COURSE.filter((p) => p.stop).length === 2, '일시정지 · 신호 두 곳');
  assert.equal(w.driveCourse(LICENSE_COURSE, 'license:course'), true);
  let secs = 0, carOff = 0, seat = 0, still = 0;
  const visited = new Set();
  for (; w.path && secs < 120; secs += 0.1) {
    const x0 = w.x, z0 = w.z, pose = w.step(0.1);
    if (!w.driving) carOff++;
    if (pose.a === 'sit') seat++;
    if (Math.hypot(w.x - x0, w.z - z0) < 1e-6) still += 0.1;
    LICENSE_COURSE.forEach((p, i) => { if (Math.hypot(p.x - w.x, p.z - w.z) < 0.3) visited.add(i); });
  }
  assert.equal(w.arrived, 'license:course');
  assert.equal(carOff, 0, '한 번도 내리지 않음');
  assert.ok(w.driving, '끝나도 운전석 (합격 신고는 운전 중에)');
  assert.ok(secs >= 15 && secs < 60, `한 바퀴 ${secs.toFixed(1)}초 (서버는 15초 넘게)`);
  assert.ok(still >= 2 * COURSE_STOP_S - 0.2, `두 곳에서 섬 (${still.toFixed(1)}초)`);
  assert.ok(seat / (secs * 10) > 0.95, '내내 차에 앉은 자세');
  assert.ok(visited.size >= LICENSE_COURSE.length - 1, `코스 점을 차례로 지남 (${visited.size}/${LICENSE_COURSE.length})`);
  const end = LICENSE_COURSE.at(-1);
  assert.ok(Math.hypot(w.x - end.x, w.z - end.z) < 0.01, '종료선');
});
