// 14단계: 대화로 시작하는 사회 약속 · 안 옴 · 겹침 · 반복 제안 금지
// node --test agents/test/plans.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SocialPlans, WAIT_FOR_FRIENDS_MS } from '../plans.mjs';
import { Meetups, acceptChance, declineLine, scoreOption } from '../together.mjs';

function fakeServer() {
  const plans = new Map();
  const calls = [];
  let n = 0;
  const api = (who) => async (method, path, body) => {
    calls.push({ who, method, path, body });
    if (path === '/api/v1/agent/social-plans') {
      const id = `p${++n}`;
      plans.set(id, { id, status: 'PROPOSED', members: [{ nickname: who, response: 'ACCEPTED', arrived: false },
        ...body.invitees.map((x) => ({ nickname: x, response: 'PENDING', arrived: false }))] });
      return { ok: true, status: 200, json: plans.get(id) };
    }
    const m = path.match(/social-plans\/(p\d+)\/(respond|status)/);
    if (m) {
      const p = plans.get(m[1]);
      if (m[2] === 'respond') {
        if (who === '바쁨' && body.response === 'ACCEPTED') return { ok: false, status: 409, json: { code: 'PLAN_CONFLICT' } };
        p.members.find((x) => x.nickname === who).response = body.response;
        if (body.response === 'ACCEPTED' && p.status === 'PROPOSED') p.status = 'ACCEPTED';
      } else {
        if (['MEETING', 'ACTIVE'].includes(body.status)) p.members.find((x) => x.nickname === who).arrived = true;
        p.status = body.status;
      }
      return { ok: true, status: 200, json: structuredClone(p) };
    }
    if (path.endsWith('/mine')) return { ok: true, status: 200, json: { plans: [...plans.values()].filter((p) => ['PROPOSED', 'ACCEPTED', 'MEETING', 'ACTIVE'].includes(p.status)).map((p) => structuredClone(p)) } };
    return { ok: true, status: 200, json: {} };
  };
  return { plans, calls, api };
}

const member = (name, server, extra = {}) => ({
  card: { nickname: name, talk: 60, stats: { social: 50, minigame: 50, explore: 50 }, ...extra.card }, available: () => true, randomSpot: () => 'coex',
  said: [], say(text) { this.said.push(text); }, invite: extra.invite ?? (() => true), met: () => {},
  plans: new SocialPlans({ api: server.api(name) }),
});

test('약속: 제안 → 수락 → 서버 기록 · 거절은 말로 · 겹치는 약속이 있으면 수락하지 않는다', async () => {
  const server = fakeServer();
  let r = 0;
  const rolls = [0, 0.1, 0.5, 0.0, 0, 0, 0, 0.99]; // 간격 · 3명 · 게임 · 후보 · B 대기 · B 수락 · C 대기 · C 거절
  const board = new Meetups({ rng: () => rolls[r++] ?? 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  const A = member('A', server), B = member('B', server), C = member('C', server);
  board.register('A', A); board.register('B', B); board.register('C', C);
  assert.equal(await board.tick('A'), true);
  const p = [...server.plans.values()][0];
  assert.equal(p.status, 'ACCEPTED');
  assert.equal(p.members.find((x) => x.nickname === 'B').response, 'ACCEPTED');
  assert.equal(p.members.find((x) => x.nickname === 'C').response, 'DECLINED');
  assert.equal(C.said[0], declineLine(C.card));

  const s2 = fakeServer();
  const b2 = new Meetups({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  b2.nextAt = 0;
  b2.register('A', member('A', s2)); b2.register('바쁨', member('바쁨', s2));
  assert.equal(await b2.tick('A'), false, '유일한 손님이 겹치는 약속이 있으면 모임이 안 된다');
});

test('같은 사람이 같은 제안을 2시간 안에 반복하지 않는다 · 점수는 성향과 새로움', async () => {
  let t = 0;
  const server = fakeServer();
  const board = new Meetups({ rng: () => 0, now: () => t, sleep: async () => {} });
  board.register('A', member('A', server)); board.register('B', member('B', server));
  const labels = [];
  for (let k = 0; k < 4; k++) {
    board.nextAt = 0;
    await board.tick('A');
    labels.push(board.recentLabels.at(-1));
    t += 10 * 60_000;
  }
  assert.equal(new Set(labels).size, labels.length, `반복 없음: ${labels.join(',')}`);
  const gamer = { stats: { minigame: 95, explore: 10, social: 50 } };
  assert.ok(scoreOption({ gameId: 'x', label: 'x' }, [gamer]) > scoreOption({ gameId: null, label: 'y' }, [gamer]));
  assert.ok(scoreOption({ gameId: 'x', label: 'x' }, [gamer], ['x']) < scoreOption({ gameId: 'x', label: 'x' }, [gamer]));
  assert.ok(acceptChance({ stats: { social: 90, minigame: 90 }, talk: 90 }, { gameId: 'x' }) > acceptChance({ stats: { social: 10, minigame: 10 }, talk: 10 }, { gameId: 'x' }));
});

test('약속 장소: 친구가 오면 ACTIVE · 정한 시간 안에 안 오면 FAILED(안 옴) · 서버가 안 되면 기다리지 않음', async () => {
  const server = fakeServer();
  const A = new SocialPlans({ api: server.api('A') }), B = new SocialPlans({ api: server.api('B') });
  const { plan } = await A.propose({ activity: 'explore', place: 'coex', invitees: ['B'] });
  await B.respond(plan.id, 'ACCEPTED');
  let t = 0;
  const waits = [];
  let polls = 0;
  const sleep = async (ms) => { t += ms; if (++polls === 2) await B.status(plan.id, 'MEETING'); };
  assert.equal(await A.meet(plan.id, { sleep, now: () => t, onWait: (on) => waits.push(on) }), 'ACTIVE');
  assert.equal(server.plans.get(plan.id).status, 'ACTIVE');
  assert.deepEqual(waits, [true, false], '기다리는 동안만 친구 기다림으로 보인다');

  const { plan: p2 } = await A.propose({ activity: 'explore', place: 'coex', invitees: ['B'] });
  await B.respond(p2.id, 'ACCEPTED');
  t = 0;
  assert.equal(await A.meet(p2.id, { sleep: async (ms) => { t += ms; }, now: () => t }), 'NO_SHOW');
  assert.equal(server.plans.get(p2.id).status, 'FAILED');
  assert.ok(t <= WAIT_FOR_FRIENDS_MS + 5000, '무한정 서 있지 않는다');

  const off = new SocialPlans({ api: async () => null });
  assert.equal((await off.propose({ activity: 'explore', place: 'coex', invitees: ['B'] })).offline, true);
  assert.equal(await off.meet('p9', { sleep: async () => {}, now: () => 0 }), 'OFFLINE');
});

test('바빠서 못 가게 된 사람은 LEFT 로 알린다 (말없이 안 오지 않게)', async () => {
  const server = fakeServer();
  const board = new Meetups({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  board.register('A', member('A', server));
  board.register('B', member('B', server, { invite: () => false }));
  board.register('C', member('C', server));
  await board.tick('A');
  const p = [...server.plans.values()][0];
  assert.equal(p.members.find((x) => x.nickname === 'B').response, 'LEFT');
});
