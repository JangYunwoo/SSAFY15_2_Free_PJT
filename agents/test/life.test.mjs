// node --test agents/test/life.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCards } from '../card.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life, lifeHabits } from '../life.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const cards = loadCards(join(ROOT, 'cards'));
const daesan = cards.find((c) => c.loginId === 'daesan01');

test('stairs body task preserves interrupted work identity and resume data; stale room queues are not restored',async()=>{
  const {life}=world(daesan);life.wander.place='world';life.stairs={blocked:false};
  assert.equal(life.forceStairs('room-a'),true);assert.equal(life.forceStairs('room-a'),false);assert.equal(life.stairsRefusal,'already_queued');
  // A newer invitation replaces one that never started (the server holds a resident for one room only).
  assert.equal(life.forceStairs('room-b'),true);assert.deepEqual(life.agenda.queue.filter(t=>t.args?.stairsRoom).map(t=>t.args.stairsRoom),['room-b']);
  const game=life.agenda.peek('minigame');assert.deepEqual(game.resources,['body']);assert.equal(game.interruptible,false);
  assert.equal(life.forceInteraction('conversation'),false);
  life.tracked=async(_activity,_source,run)=>run();
  life.perform=async()=>({cancelled:'PREEMPTED',resume:{target:'old-target',actionKey:'same-game-key'}});
  await life.execute({kind:'explore',priority:6,interruptible:true,key:'original-work',args:{},source:'rule'});
  const resumed=life.agenda.peek('explore');assert.equal(resumed.key,'original-work');assert.equal(resumed.args.resume.actionKey,'same-game-key');
  const saved=life.snapshot();const other=world(daesan).life;other.restore(saved);
  assert.equal(other.agenda.queue.some(t=>t.args?.stairsRoom),false);
});

test('4-1: invited residents come even while following, keeping a promise or in a non-interruptible task; only subway / indoors wait',()=>{
  for(const busy of [
    l=>{l.task={kind:'interaction',args:{planId:'p'},interruptible:false};},
    l=>{l.task={kind:'together',args:{},interruptible:false};},
    l=>{l.task={kind:'story',args:{},interruptible:false};},
    l=>{l.agenda.submit({kind:'interaction',priority:0,args:{planId:'q',conversation:true},key:'interaction:q',interruptible:false});},
  ]){
    const {life}=world(daesan);life.wander.place='world';life.stairs={blocked:false};busy(life);
    assert.equal(life.forceStairs('room',{point:{x:1,z:2},expiresAt:180_000}),true);
    const queued=life.agenda.queue.find(t=>t.args?.stairsRoom==='room');assert.deepEqual(queued.args.point,{x:1,z:2});assert.equal(queued.args.expiresAt,180_000);
  }
  const {life}=world(daesan);life.stairs={blocked:false};life.task={kind:'together',args:{},interruptible:false};
  life.forceStairs('room');
  assert.equal(life.calledAway(),true,'a promise or any work yields to the game invitation at its next check');
  life.wander.tripPhase='riding';assert.equal(life.calledAway(),false,'on the subway it waits for the ride to end');
  life.wander.tripPhase=null;life.wander.place='shop:cafe';assert.equal(life.calledAway(),false,'indoors it waits to come out');
  life.wander.place='world';life.task={kind:'minigame',args:{stairsRoom:'room'},interruptible:false};
  assert.equal(life.calledAway(),false,'the game task itself never yields to its own invitation');
  const other=world(daesan).life;other.stairs={running:true};
  assert.equal(other.forceStairs('room'),false);assert.equal(other.stairsRefusal,'OTHER_GAME');
  const cleanup=world(daesan).life;cleanup.stairs={blocked:true};
  assert.equal(cleanup.forceStairs('room'),false);assert.equal(cleanup.stairsRefusal,'CLEANUP');
});

test('activity trial expires while queued: no game action; live task keeps absolute deadline', async () => {
  for (const expiresAt of [99, 5100]) {
    const { life } = world(daesan);
    life.now = () => 100;
    let performed = 0, settled = null;
    life.perform = async () => { performed++; assert.equal(life.deadline, expiresAt); return { ok: true }; };
    life.tracked = async (_activity, _source, run) => run();
    life.shadow = { settle: async (_task, result) => { settled = result; return result; } };
    await life.execute({ kind: 'fishing', source: 'ai', active: true, decisionId: 1, priority: 50,
      args: { activityTrialExpiresAt: expiresAt }, timeoutMs: 900000 });
    assert.equal(performed, expiresAt < 100 ? 0 : 1);
    if (expiresAt < 100) assert.equal(settled.failure, 'PROD_RUN_EXPIRED');
    assert.equal(life.task, null);
  }
});

function seeded(seed) {
  let h = seed >>> 0 || 1;
  return () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
}

/** 가상 시계: sleep 하면 그만큼 걸음도 같이 진행 (0.1초씩) */
function world(card, seed = 1) {
  let t = 0;
  const rng = seeded(seed);
  const wander = new Wanderer(grid, card, { rng });
  const phases = [], places = [], calls = [];
  const sleep = async (ms) => {
    for (let left = ms; left > 0; left -= 100) {
      t += Math.min(100, left);
      wander.step(Math.min(100, left) / 1000);
      places.push(wander.place);
    }
    await Promise.resolve();
  };
  // 서버 규칙 흉내: 던지기 3초 간격 · 입질 + 3초 뒤에만 낚기 · 가게 안에서만 팔기
  let last = null, inv = 0, castN = 0;
  const api = async (method, path, body, opts = {}) => {
    calls.push({ t, method, path, idem: !!opts.idem, place: wander.place });
    if (path === '/api/v1/agent/decide') return { ok: true, status: 200, json: { id: calls.length, pick: body.rulePick, why: '시험 판단', by: 'rule' } };
    if (path === '/api/v1/agent/journal' || path.includes('/api/v1/agent/decisions/')) return { ok: true, status: 200, json: {} };
    if (path === '/api/v1/fishing/catches') return { ok: true, status: 200, json: [] };
    if (path === '/api/v1/fishing/casts') {
      if (wander.place !== 'world') return { ok: false, status: 403, json: { code: 'FISH_NOT_OUTDOORS' } };
      if (last && t - last.at < 3000) return { ok: false, status: 429, json: { code: 'FISH_CAST_COOLDOWN' } };
      if (Math.hypot(body.x - wander.x, body.z - wander.z) > 24) return { ok: false, status: 400, json: { code: 'FISH_CAST_TOO_FAR' } };
      last = { id: `c${++castN}`, at: t, bite: 4000 + (castN % 5) * 1000 };
      return { ok: true, status: 201, json: { castId: last.id, biteInMs: last.bite } };
    }
    const m = path.match(/casts\/(.+)\/claim$/);
    if (m) {
      if (!last || last.id !== m[1] || t < last.at + last.bite + 3000) return { ok: false, status: 409, json: { code: 'FISH_CAST_INVALID' } };
      last = null; inv++;
      return { ok: true, status: 201, json: { name: '붕어', lengthCm: 30, salePrice: 80 } };
    }
    if (path === '/api/v1/fishing/catches/sell-all') {
      if (wander.place !== 'shop:noryangjin') return { ok: false, status: 403, json: { code: 'FISH_NOT_AT_MARKET' } };
      const n = inv; inv = 0;
      return { ok: true, status: 200, json: { soldCount: n, paidCoins: n * 80, coinBalance: n * 80, keptCount: 0 } };
    }
    return { ok: false, status: 404, json: null };
  };
  const logs = [];
  const life = new Life({ wander, card, api, rng, sleep, now: () => t, log: (m) => logs.push(m) });
  let phase = 'off';
  Object.defineProperty(life, 'phase', { get: () => phase, set: (v) => { phase = v; phases.push(v); } });
  return { life, wander, phases, places, calls, logs, clock: () => t };
}

test('걷기 지도: 노량진 시장과 낚시 자리가 걸을 수 있는 칸', () => {
  assert.ok(grid.markets.some((m) => m.id === 'noryangjin'));
  for (const m of grid.markets) assert.ok(grid.canWalk(m.x, m.z), m.id);
  assert.ok(grid.fishSpots.length >= 10);
  for (const f of grid.fishSpots) {
    assert.ok(grid.canWalk(f.x, f.z));
    assert.ok(Math.abs(Math.hypot(f.dx, f.dz) - 1) < 0.01, '물 쪽 방향은 단위 벡터');
  }
});

test('낚시: 서버 규칙을 지키고(3초 간격 · 입질+3초), 유저처럼 단계가 이어짐', async () => {
  const { life, wander, phases, calls } = world(daesan, 3);
  const spot = grid.fishSpots[0];
  wander.x = spot.x; wander.z = spot.z;
  const anims = [];
  let anim = null;
  Object.defineProperty(wander, 'anim', { get: () => anim, set: (v) => { anim = v; anims.push(v); }, configurable: true });
  await life.fishSession(spot);
  const casts = calls.filter((c) => c.path === '/api/v1/fishing/casts');
  const claims = calls.filter((c) => c.path.endsWith('/claim'));
  assert.ok(casts.length >= 8, `던진 횟수 ${casts.length}`);
  assert.ok(claims.length >= casts.length * 0.6, '대부분 낚음 (가끔 놓침)');
  assert.ok(life.fish === claims.length, '낚은 수 = 들고 있는 물고기');
  assert.ok([...casts, ...claims].every((c) => c.idem), 'Idempotency-Key');
  for (const p of ['ready', 'charge', 'fly', 'wait', 'bite', 'reel', 'claim', 'caught']) assert.ok(phases.includes(p), `단계 ${p}`);
  assert.equal(anims[0], null, '먼저 탑승 자세를 해제');
  assert.equal(anims[1], 'fish', '하차 뒤 낚시 자세');
  assert.equal(wander.anim, null, '끝나면 자세를 정리한다 (기술 계약 cancel)');
  for (let i = 1; i < casts.length; i++) assert.ok(casts[i].t - casts[i - 1].t >= 3000, '던지기 3초 간격');
});

test('팔기: 노량진까지 걸어가 가게 안에서 팔고 다시 밖으로', async () => {
  const { life, wander, places, calls, logs } = world(daesan, 5);
  life.fish = 20; life.sellAt = 5;
  await life.next();
  const sell = calls.find((c) => c.path === '/api/v1/fishing/catches/sell-all');
  assert.ok(sell, '팔기 호출');
  assert.equal(sell.place, 'shop:noryangjin', '가게 안에서 팖');
  assert.ok(places.includes('shop:noryangjin'));
  assert.equal(wander.place, 'world', '끝나면 밖으로');
  assert.equal(life.state, 'free');
  const m = grid.markets[0];
  assert.ok(Math.hypot(wander.x - m.x, wander.z - m.z) < 1.5, '시장 문 앞까지 걸어감');
  assert.ok(logs.some((l) => l.startsWith('할 일: sell')));
  assert.ok(calls.some((c) => c.path === '/api/v1/agent/decide'));
  assert.ok(calls.some((c) => c.path === '/api/v1/agent/journal'));
  assert.ok(calls.some((c) => c.path.includes('/api/v1/agent/decisions/')));
});

test('할 일 이유가 로그에 남음 (낚시 · 구경)', async () => {
  const { life, logs } = world(daesan, 11);
  for (let k = 0; k < 6; k++) { life.wander.rest = 0; await life.next(); while (life.wander.path) await life.sleep(1000); }
  assert.ok(logs.some((l) => l.startsWith('할 일: fishing') || l.startsWith('할 일: explore')));
});

test('계획: 세 행동을 미리 고르고 AI가 꺼져도 저장한 계획을 따른다', async () => {
  const { life, calls } = world(daesan, 19);
  await life.makePlan();
  assert.equal(life.plan.length, 3);
  assert.ok(life.planUntil > 0);
  assert.equal(calls.filter((c) => c.path === '/api/v1/agent/decide').length, 3);
  assert.ok(calls.some((c) => c.path === '/api/v1/agent/journal'));
});

test('관리자 장소 지시를 받으면 해당 명소까지 이동하고 일기를 남긴다', async () => {
  const { life, wander, calls } = world(daesan, 23);
  life.forcePlace('coex');
  await life.next();
  const coex = grid.spots.find((spot) => spot.id === 'coex');
  assert.ok(Math.hypot(wander.x - coex.x, wander.z - coex.z) < 2);
  assert.ok(calls.some((call) => call.path === '/api/v1/agent/journal'));
  assert.equal(life.state, 'free');
});

test('같이 구경 약속을 받으면 같은 명소로 가고 together 일기를 남긴다', async () => {
  const { life, wander, calls } = world(daesan, 29);
  assert.equal(life.forceTogether({ spot: 'coex', names: ['돼산', '와카치카'] }), true);
  await life.next();
  const coex = grid.spots.find((spot) => spot.id === 'coex');
  assert.ok(Math.hypot(wander.x - coex.x, wander.z - coex.z) < 2);
  const journal = calls.find((call) => call.path === '/api/v1/agent/journal');
  assert.ok(journal);
  assert.equal(life.state, 'free');
});

test('이야기 퀘스트 체크포인트를 찾아가고 준비되면 보상을 받는다', async () => {
  const { life, calls } = world(daesan, 31);
  const coex = grid.spots.find((spot) => spot.id === 'coex');
  const original = life.api;
  life.api = async (method, path, body, opts) => {
    if (path === '/api/v1/me/quest-runs/run-1') return { ok: true, json: { status: 'READY_TO_CLAIM' } };
    if (path === '/api/v1/quest-runs/run-1/claim') return { ok: true, json: { grantedCoins: 100 } };
    if (path.includes('/checkpoints/')) return { ok: true, json: {} };
    return original(method, path, body, opts);
  };
  assert.equal(life.forceQuest({ runId: 'run-1', questCode: 'SEOUL', title: '서울 여행',
    checkpoints: [{ code: 'COEX', position: { x: coex.x, z: coex.z } }] }), true);
  await life.next();
  assert.ok(Math.hypot(life.wander.x - coex.x, life.wander.z - coex.z) < 2);
  assert.ok(calls.some((call) => call.path === '/api/v1/agent/journal'));
  assert.equal(life.state, 'free');
});

test('성격: 낚시 좋아하면 낚시를 더 고르고 더 오래, 저축형은 더 모아서 팖', () => {
  const fisher = lifeHabits({ likes: ['fishing'], saving: 20 });
  const other = lifeHabits({ likes: ['farming'], saving: 85 });
  assert.ok(fisher.fishChance > other.fishChance);
  assert.ok(fisher.castsPerSession[1] > other.castsPerSession[1]);
  assert.ok(other.sellAt[0] > fisher.sellAt[0]);
});

test('판단 설명: 후보별 점수 · 곱한 값 · 비율, 빠진 후보와 이유 코드, 목표 · 성격 — 문장 · 대화는 없다', async () => {
  const card = { ...daesan, goalTypes: ['FISH_DEX', 'HOME_OWNER'], personalityType: 'CALM', wish: '물고기 도감 채우기' };
  const { life } = world(card, 3);
  life.fish = 0;
  life.loops = { blocked: (id) => id === 'fishing' };
  const candidates = life.candidates();
  assert.ok(!candidates.some((c) => c.id === 'fishing'), '반복 실패로 쉬는 낚시는 후보에서 빠진다');
  const e = life.explain(candidates);
  assert.equal(e.rule, 'weighted');
  assert.deepEqual(e.goal.types, ['FISH_DEX', 'HOME_OWNER']);
  assert.equal(e.personality.type, 'CALM');
  assert.deepEqual(e.excluded, [{ id: 'fishing', reason: 'loop_blocked' }]);
  assert.deepEqual(e.scores.map((x) => x.id), candidates.map((c) => c.id));
  const share = e.scores.reduce((a, x) => a + x.share, 0);
  assert.ok(Math.abs(share - 1) < 0.01, `비율 합 ${share}`);
  for (const s of e.scores) {
    assert.ok(Number.isFinite(s.score) && s.score >= 0);
    assert.deepEqual(Object.keys(s.factors).sort(), ['bias', 'content', 'context', 'goalType', 'interest', 'learned', 'like', 'participation', 'personality', 'population', 'profile', 'repetition', 'weight']);
    const product = Object.values(s.factors).reduce((a, b) => a * b, 1);
    assert.ok(Math.abs(product - s.score) <= Math.max(0.01, s.score * 0.01), `${s.id} 점수 = 곱`);
  }
  assert.doesNotMatch(JSON.stringify(e), /about|summary|speech|prompt/, '후보 설명 문장 · 말투 · 프롬프트는 보내지 않는다');
});

test('판단 설명: 경제 한도로 빠진 후보는 economy_limit, 산책은 늘 남는다 · 결과는 성공/실패/건너뜀으로 보고', async () => {
  const { life, calls } = world(daesan, 4);
  life.allows = (id) => id !== 'fishing';
  assert.deepEqual(life.explain(life.candidates()).excluded, [{ id: 'fishing', reason: 'economy_limit' }]);
  assert.ok(life.candidates().some((c) => c.id === 'explore'));
  life.allows = () => true;
  const sent = [];
  const orig = life.api;
  life.api = async (m, p, b, o) => { if (p === '/api/v1/agent/decide') sent.push(b); return orig(m, p, b, o); };
  await life.makePlan();
  assert.equal(sent.length, 3);
  assert.ok(sent.every((b) => b.explain && Array.isArray(b.explain.scores) && b.explain.scores.length >= 1), '판단 요청마다 설명');
  assert.ok(calls.some((c) => c.path === '/api/v1/agent/decide'));
});

test('바다 상주 인원은 바다 자리만 예약하고, 물고기가 차면 판매를 먼저 한다', async () => {
  const { life } = world(daesan, 41);
  life.residentFishingWater = 'sea';
  life.plan = [{ pick: 'explore', decisionId: null, why: '기존 계획', by: 'rule' }];

  const fishing = await life.choose();
  assert.equal(fishing.pick, 'fishing');
  assert.match(fishing.why, /바다 상주/);
  for (let i = 0; i < 10; i++) assert.equal(life.pickFishSpot().water, 'sea');

  let requested = null;
  const original = life.api;
  life.api = async (method, path, body, opts) => {
    if (path === '/api/v1/agent/spots/reserve') {
      requested = body;
      return { ok: true, json: { reserved: false, reason: '시험' } };
    }
    return original(method, path, body, opts);
  };
  await life.reserveSpot('fishing');
  assert.equal(requested.activity, 'sea_fishing');

  life.fish = 20;
  life.sellAt = 5;
  const sell = await life.choose();
  assert.equal(sell.pick, 'sell');
});
