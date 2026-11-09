// 건설 알바 (1108 작업 1번 9) — node --test agents/test/construction.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Construction, SITE } from '../construction.mjs';

const view = (o = {}) => ({ sessionId: 's1', siteX: 83, siteZ: -111, status: 'PLAYING', phase: 'BUILD', hostId: 'me', serverNow: 0,
  players: [{ id: 'me', carry: 0, completedUnits: 0 }], materials: [{ id: 'm1', x: 80, z: -112 }],
  slots: [{ slot: 0, task: 10000, stock: 0, required: 2, by: null, x: 81, z: -108.75 }], ...o });

test('할 일 고르기: 빈손이면 자재로 → 가까우면 줍기 → 들고 있으면 칸에 나르기 → 다 차면 조립', () => {
  const c = new Construction({});
  c.view = view();
  assert.deepEqual(c.plan({ x: 83, z: -108 }).go, { id: 'm1', x: 80, z: -112 });
  assert.deepEqual(c.plan({ x: 80.5, z: -112 }).send, ['coop.pick', { id: 'm1' }]);
  c.view = view({ players: [{ id: 'me', carry: 2 }] });
  assert.equal(c.plan({ x: 80, z: -112 }).go.slot, 0);
  assert.deepEqual(c.plan({ x: 81, z: -109 }).send, ['coop.deliver', { slot: 0, task: 10000 }]);
  c.view = view({ slots: [{ slot: 0, task: 10000, stock: 2, required: 2, by: null, x: 81, z: -108.75 }] });
  assert.deepEqual(c.plan({ x: 81, z: -109 }).send, ['coop.assemble', { slot: 0, task: 10000 }]);
  assert.equal(c.plan({ x: 81, z: -109 }, { slot: 0 }).wait, true, '조립 칸을 잡고 있으면 타이밍만 기다림');
});

test('지붕 단계: 지붕 칸 옆에 서서 잡고 버틴다 · 준비 전에는 기다림', () => {
  const c = new Construction({});
  c.view = view({ phase: 'ROOF', materials: [], slots: [{ slot: 0, task: 1000000, stock: 0, required: 0, by: null, x: 83, z: -108.35 }] });
  assert.equal(c.plan({ x: 83, z: -113 }).go.slot, 0);
  assert.deepEqual(c.plan({ x: 83, z: -108.5 }).send, ['coop.assemble', { slot: 0, task: 1000000 }]);
  c.view.slots[0].by = 'me';
  assert.equal(c.plan({ x: 83, z: -108.5 }).wait, true);
  c.view = view({ status: 'READY' });
  assert.equal(c.plan({ x: 83, z: -108 }).wait, true);
});

test('걸음은 서버 속도 제한 · 현장 칸 안에서만 (coop.move)', () => {
  const sent = [];
  const c = new Construction({ send: (m) => sent.push(m) });
  c.view = view();
  const p = c.stepToward({ x: 83, z: -108 }, { x: 95, z: -108 }, 0.1);
  assert.ok(Math.hypot(p.x - 83, p.z + 108) <= 0.25, '0.1초에 2.5 이하');
  let q = { x: 87.8, z: -108 };
  for (let i = 0; i < 20; i++) q = c.stepToward(q, { x: 95, z: -108 }, 0.1);
  assert.ok(q.x <= 83 + 4.9, '현장 밖으로 안 나감');
  assert.equal(sent[0].t, 'coop.move');
  assert.equal(sent[0].sessionId, 's1');
});

test('현장 입구까지 못 가면 참가하지 않고 TRAVEL_FAILED · 서버가 현장 밖이라고 하면 TRAVEL_FAILED 로 쉼', async () => {
  const calls = [];
  const api = async (m, p) => { calls.push(p); return { ok: false, status: 409, json: { code: 'NOT_AT_SITE' } }; };
  const c = new Construction({ api, sleep: async () => {}, now: () => 1000 });
  const life = { wander: { place: 'world' }, travelAndWait: async () => false };
  assert.equal((await c.session(life)).failure, 'TRAVEL_FAILED');
  assert.equal(calls.length, 0);
  life.travelAndWait = async (t, why) => { assert.deepEqual(t, SITE.entrance); assert.equal(why, 'construction'); return true; };
  const c2 = new Construction({ api, sleep: async () => {}, now: () => 1000 });
  const r = await c2.session(life);
  assert.equal(r.failure, 'TRAVEL_FAILED');
  assert.equal(c2.candidate(), null, '실패 뒤 쉼');
});

test('교대 끝: 서버가 알린 보상 · 결과를 그대로 보고하고, 내 작업이 없으면 성공으로 치지 않는다', async () => {
  let t = 0;
  const api = async (m, p) => {
    if (p.endsWith('/join')) return { ok: true, status: 200, json: view({ status: 'WAITING' }) };
    if (p === '/api/v1/coop/ready') return { ok: true, status: 200, json: view({ status: 'READY' }) };
    return { ok: true, status: 200, json: {} };
  };
  const c = new Construction({ api, send: () => {}, now: () => t, sleep: async (ms) => {
    t += ms;
    if (t > 2000 && !c.view.outcome) { c.onMessage({ t: 'coop', session: view({ status: 'FINISHED', outcome: 'SHIFT_COMPLETE', assembled: 7, goal: 7, players: [{ id: 'me', completedUnits: 26 }] }) }); c.onMessage({ t: 'coop.reward', amount: 110 }); }
  } });
  const life = { wander: { place: 'world' }, travelAndWait: async () => true };
  const r = await c.session(life);
  assert.equal(r.ok, true, r.summary);
  assert.equal(r.coins, 110);
  assert.equal(r.serverProof.outcome, 'SHIFT_COMPLETE');
  assert.equal(r.serverProof.units, 26);
  assert.equal(life.wander.place, 'world', '끝나면 섬으로 돌아옴');
  c.onMessage({ t: 'coop', session: view({ outcome: 'SHIFT_COMPLETE', players: [{ id: 'me', completedUnits: 0 }] }) });
  c.reward = null;
  const r2 = await c.play();
  assert.equal(r2.ok, false);
  assert.equal(r2.failure, 'GAME_FAILED');
});

test('생활 후보: 두 시간에 한 번 · 이미 하는 중이면 없음 · 활동 이름은 construction', () => {
  let t = 10 * 60 * 60_000;
  const c = new Construction({ now: () => t });
  assert.equal(c.candidate().id, 'construction');
  c.lastAt = t; t += 60 * 60_000;
  assert.equal(c.candidate(), null);
  t += 61 * 60_000;
  assert.ok(c.candidate());
  c.active = true;
  assert.equal(c.candidate(), null);
});

test('1108 회귀: 조립 타이밍을 친 뒤 칸이 끝날 때까지 움직이지 않는다 — 예전엔 바로 자재로 가서 서버가 조립을 취소 (실측 조립 1/7)', async () => {
  let t = 0;
  const sent = [];
  const c = new Construction({ now: () => t, send: (m) => sent.push({ ...m, at: t }), sleep: async (ms) => {
    t += ms;
    const v = c.view;
    if (t === 200) v.slots[0] = { ...v.slots[0], by: 'me', since: 200, timingMs: 1000, stock: 0 };          // 조립 잡힘
    if (t === 1500) v.slots[0] = { ...v.slots[0], by: null, task: 10001, x: 86, z: -113, stock: 0 };       // 친 뒤 800ms 에 끝남 · 칸 옮김
    if (t === 1600) { v.outcome = 'SHIFT_COMPLETE'; v.players[0].completedUnits = 4; c.reward = { amount: 100 }; }
    c.viewAt = t; v.serverNow = t;
  } });
  c.view = view({ slots: [{ slot: 0, task: 10000, stock: 2, required: 2, by: null, x: 83, z: -108.5 }], materials: [{ id: 'm1', x: 79, z: -113 }] });
  const r = await c.play();
  const hitAt = sent.find((m) => m.t === 'coop.hit').at;
  assert.ok(hitAt >= 700 && hitAt <= 800, `타이밍 가운데 (${hitAt})`);
  const movedBeforeDone = sent.filter((m) => m.t === 'coop.move' && m.at > hitAt && m.at < 1500);
  assert.equal(movedBeforeDone.length, 0, '칸이 끝나기 전에는 안 움직임');
  assert.equal(r.ok, true);
});
