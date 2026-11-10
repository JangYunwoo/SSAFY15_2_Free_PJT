// 통합 세계 상태 · 이벤트 공통 형식 (로드맵 2단계)
// node --test agents/test/world.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life } from '../life.mjs';
import { ActionTracker } from '../telemetry.mjs';
import { Checkpoint, EventLog, WorldModel, reconcile } from '../world.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const card = { loginId: 'worldtest', nickname: '세계', spot: { x: 6, z: 4 }, stats: { life: 50, story: 50, minigame: 50, social: 50, explore: 50 }, likes: [] };
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

test('이벤트는 공통 형식으로 쌓이고, 서버가 꺼졌다 켜지면 같은 eventId 로 한 번씩 저장된다', async () => {
  const stored = new Map();
  let down = true;
  const api = async (method, path, body) => {
    if (down) return null;
    for (const e of body.events) if (!stored.has(e.eventId)) stored.set(e.eventId, e);
    return { ok: true, status: 200, json: {} };
  };
  const log = new EventLog({ api, uuid, now: () => Date.parse('2026-11-06T10:00:00Z') });
  const id = log.emit('fishing.caught', { payload: { price: 80 }, participants: ['친구', '', null], place: 'world', result: 'ok', correlationId: 'c-1' });
  assert.equal(log.emit('Bad Type'), null, '형식이 틀린 type 은 버린다');
  log.emit('summary.day', { source: 'ai' });
  log.emit('x.y', { source: 'server' }); // 실행기는 사실을 만들 수 없다 → runner 로
  assert.equal(await log.flush(), false);
  assert.equal(log.queue.length, 3);
  down = false;
  await log.flush();
  await log.flush();
  assert.equal(stored.size, 3);
  const e = stored.get(id);
  assert.deepEqual(Object.keys(e).sort(), ['correlationId', 'eventId', 'occurredAt', 'participants', 'payload', 'place', 'result', 'source', 'type']);
  assert.deepEqual(e.participants, ['친구']);
  assert.equal(e.occurredAt, '2026-11-06T10:00:00.000Z');
  assert.deepEqual([...stored.values()].map((x) => x.source), ['runner', 'ai', 'runner']);
});

test('원장 사실이 실행기 기억보다 우선한다 (물고기 · 지갑을 고침)', async () => {
  const life = { fish: 7 }, farm = { coins: 100 };
  assert.deepEqual(reconcile({ fish: { owned: 3 }, money: { coins: 900 } }, { life, farm }), ['물고기 7→3', '지갑 100→900']);
  assert.equal(life.fish, 3);
  assert.equal(farm.coins, 900);
  assert.deepEqual(reconcile({ fish: { error: 'unavailable' } }, { life, farm }), [], '읽지 못한 섹션은 건드리지 않는다');
  const world = new WorldModel({ api: async () => ({ ok: true, json: { facts: { fish: { owned: 0 }, money: { coins: 900 } } } }) });
  assert.deepEqual(await world.refresh({ life, farm }), ['물고기 3→0']);
  assert.deepEqual(await new WorldModel({ api: async () => null }).refresh({ life, farm }), []);
});

test('체크포인트: version 은 늘 커지고, 같은 상태는 다시 저장하지 않으며, 오래된 상태는 되살리지 않는다', async () => {
  let now = 1_000_000;
  const saved = [];
  const server = { version: 0, state: null };
  const api = async (method, path, body) => {
    if (method === 'PUT') {
      saved.push(body.version);
      if (body.version > server.version) { server.version = body.version; server.state = body.state; }
      return { ok: true, json: { saved: true, version: server.version } };
    }
    return { ok: true, json: { version: server.version, state: server.state } };
  };
  const cp = new Checkpoint({ api, now: () => now });
  assert.equal(await cp.save({ savedAt: now, plan: [] }), true);
  assert.equal(await cp.save({ savedAt: now, plan: [] }), false, '같은 상태');
  assert.equal(await cp.save({ savedAt: now, plan: [{ pick: 'fishing' }] }), true);
  assert.ok(saved[1] > saved[0]);
  const restarted = new Checkpoint({ api, now: () => now }); // 재시작: 메모리 비어 있음
  assert.deepEqual((await restarted.load()).plan, [{ pick: 'fishing' }]);
  assert.ok(restarted.version >= saved[1], '다음 저장도 서버 version 보다 크게');
  now += 7 * 60 * 60_000;
  assert.equal(await restarted.load(), null, '6시간 넘게 지난 상태');
});

test('재시작 복원: 계획 · 최근 활동 · 쉬는 활동을 되살리고 하다 만 행동은 같은 키로 취소한다', () => {
  let t = 5_000_000;
  const sent = [];
  const tracker = new ActionTracker({ api: async (m, p, body) => { sent.push(body); return { ok: true, status: 200 }; }, uuid });
  const make = () => new Life({ wander: new Wanderer(grid, card, { rng: () => 0.5 }), card, api: async () => ({ ok: true, json: {} }), now: () => t, tracker });
  const before = make();
  before.plan = [{ pick: 'fishing', decisionId: 9, why: 'AI 가 고른 이유 문장', by: 'ai' }, { pick: 'hacking', by: 'ai' }];
  before.planUntil = t + 60 * 60_000;
  before.recent = ['explore', 'fishing'];
  before.sellAt = 11;
  for (let i = 0; i < 3; i++) before.loops.record('farming', false, 'TRAVEL_FAILED');
  before.action = { key: 'k-1', activity: 'fishing', source: 'ai' };
  const snap = JSON.parse(JSON.stringify(before.snapshot()));
  assert.ok(!JSON.stringify(snap).includes('AI 가 고른 이유'), 'AI 이유 문장은 저장하지 않는다');

  t += 10 * 60_000; // 실행기 재시작
  const after = make();
  const what = after.restore(snap);
  assert.match(what, /계획 1개/);
  assert.deepEqual(after.plan.map((x) => x.pick), ['fishing'], '모르는 활동은 버린다');
  assert.deepEqual(after.recent, ['explore', 'fishing']);
  assert.equal(after.sellAt, 11);
  assert.equal(after.loops.blocked('farming'), true);
  assert.deepEqual(sent.map((x) => [x.actionKey, x.status, x.failureCode]), [['k-1', 'CANCELLED', 'RESTARTED']]);
  assert.equal(after.restore(null), null);
});
