// 행동 스케줄러와 자기 복구 (로드맵 4단계)
// node --test agents/test/scheduler.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life } from '../life.mjs';
import { Goals } from '../goals.mjs';
import { ActionTracker } from '../telemetry.mjs';
import { Agenda, PRIORITY, ResourceLocks } from '../scheduler.mjs';
import { ConversationInteractions } from '../interaction.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const card = { loginId: 'schedtest', nickname: '스케줄', spot: { x: 6, z: 4 }, stats: { life: 50, story: 50, minigame: 50, social: 50, explore: 50 }, likes: ['fishing'] };

test('우선순위: 안전 → 이벤트 → 약속 → 목표 → 일상 → 자유, 같은 순위는 먼저 온 것부터', () => {
  const a = new Agenda({ now: () => 0 });
  a.submit({ kind: 'explore', priority: PRIORITY.FREE });
  a.submit({ kind: 'fishing', priority: PRIORITY.DAILY });
  a.submit({ kind: 'story', priority: PRIORITY.GOAL });
  a.submit({ kind: 'together', priority: PRIORITY.PROMISE });
  a.submit({ kind: 'place', priority: PRIORITY.EVENT });
  a.submit({ kind: 'unstick', priority: PRIORITY.SAFETY });
  a.submit({ kind: 'farming', priority: PRIORITY.DAILY });
  assert.deepEqual([...Array(7)].map(() => a.take().kind), ['unstick', 'place', 'together', 'story', 'fishing', 'farming', 'explore']);
  assert.equal(a.take(), null);
});

test('멱등 키: 같은 일은 줄에 있거나 2시간 안에 받았으면 다시 받지 않는다', () => {
  let now = 0;
  const a = new Agenda({ now: () => now });
  assert.equal(a.submit({ kind: 'place', key: 'place:coex:t1' }), true);
  assert.equal(a.submit({ kind: 'place', key: 'place:coex:t1' }), false);
  a.take();
  assert.equal(a.submit({ kind: 'place', key: 'place:coex:t1' }), false, '이미 한 일');
  now += 3 * 60 * 60_000;
  assert.equal(a.submit({ kind: 'place', key: 'place:coex:t1' }), true);
});

test('실패: 다시 해 볼 만하면 지수 백오프 뒤 다시, 횟수를 다 쓰면 대체 기술, 다시 해도 소용없는 실패는 바로 대체', () => {
  let now = 0;
  const a = new Agenda({ now: () => now, retryBaseMs: 1000 });
  a.submit({ kind: 'farming', maxAttempts: 3 });
  let task = a.take();
  assert.equal(a.complete(task, false, 'SERVER_ERROR'), 'retry');
  assert.equal(a.take(), null, '백오프 동안은 꺼내지 않는다');
  now += 1000;
  task = a.take();
  assert.equal(task.attempts, 1);
  assert.equal(a.complete(task, false, 'SERVER_ERROR'), 'retry');
  now += 2000;
  task = a.take();
  assert.equal(a.complete(task, false, 'SERVER_ERROR'), 'fallback');
  const fallback = a.take();
  assert.equal(fallback.kind, 'fishing');
  assert.equal(fallback.source, 'recovery');
  a.submit({ kind: 'minigame' });
  assert.equal(a.complete(a.take(), false, 'CONTENT_LOCKED'), 'fallback');
  assert.equal(a.take().kind, 'explore');
  a.submit({ kind: 'sell' });
  assert.equal(a.complete(a.take(), false, 'INSUFFICIENT_COIN'), 'gave_up');
  assert.equal(a.complete({ kind: 'x', attempts: 0, maxAttempts: 3 }, true), 'done');
});

test('끼어들기: 중단 가능한 일(낚시)은 더 급한 일에게 자리를 내주고, 미니게임은 끝까지 한다', () => {
  const a = new Agenda({ now: () => 0 });
  a.submit({ kind: 'together', priority: PRIORITY.PROMISE });
  assert.equal(a.shouldPreempt({ kind: 'fishing', priority: PRIORITY.DAILY, interruptible: true }), true);
  assert.equal(a.shouldPreempt({ kind: 'minigame', priority: PRIORITY.DAILY, interruptible: false }), false);
  assert.equal(a.shouldPreempt({ kind: 'unstick', priority: PRIORITY.SAFETY, interruptible: true }), false, '더 급한 일이 아님');
});

test('재시작 복원: 줄에 남은 일과 멱등 키가 돌아온다', () => {
  const a = new Agenda({ now: () => 0 });
  a.submit({ kind: 'story', priority: PRIORITY.GOAL, key: 'quest:r1:2', args: { plan: { runId: 'r1' } } });
  a.requeue({ kind: 'fishing', priority: PRIORITY.DAILY, args: {}, attempts: 0 }, { castsLeft: 4 });
  const saved = JSON.parse(JSON.stringify(a.snapshot()));
  const b = new Agenda({ now: () => 0 });
  b.restore(saved);
  assert.equal(b.submit({ kind: 'story', key: 'quest:r1:2' }), false);
  assert.equal(b.take().kind, 'story');
  const fishing = b.take();
  assert.deepEqual(fishing.args.resume, { castsLeft: 4 });
  assert.equal(fishing.interruptible, true);
});

test('자원 잠금: 같은 지갑을 두 곳에서 동시에 쓰지 않는다', () => {
  const locks = new ResourceLocks();
  assert.equal(locks.acquireAll(['body', 'wallet'], 'life'), true);
  assert.equal(locks.acquire('wallet', 'goals'), false);
  assert.equal(locks.acquire('wallet', 'life'), true, '같은 주인은 다시 잡아도 됨');
  locks.releaseAll('life');
  assert.equal(locks.acquire('wallet', 'goals'), true);
  assert.equal(locks.acquireAll(['body', 'wallet'], 'life'), false);
  locks.release('wallet', 'goals');
  assert.equal(locks.holder('wallet'), null);
});

/** 가상 시계 세계 (sleep 하면 걸음도 진행) */
function world({ onCast = () => {},apiOverride=()=>undefined } = {}) {
  let t = 0, casts = 0, castId = 0;
  const wander = new Wanderer(grid, card, { rng: () => 0.5 });
  const sleep = async (ms) => { for (let left = ms; left > 0; left -= 100) { t += Math.min(100, left); wander.step(Math.min(100, left) / 1000); } };
  const sent = [];
  const tracker = new ActionTracker({ api: async (m, p, body) => { sent.push(body); return { ok: true, status: 200 }; } });
  const calls = [];
  const life = new Life({ wander, card, sleep, now: () => t, rng: () => 0.5, tracker,
    api: async (method, path, body) => {
      calls.push(path);
      const override=apiOverride(method,path,body,{life,wander});if(override!==undefined)return override;
      if (path === '/api/v1/fishing/casts') { casts++; onCast(casts, life); return { ok: true, json: { castId: `c${++castId}`, biteInMs: 4000 } }; }
      if (path.endsWith('/claim')) return { ok: true, json: { salePrice: 80 } };
      if (path === '/api/v1/agent/decide') return { ok: true, json: { id: 1, pick: body.rulePick, by: 'rule' } };
      return { ok: true, json: {} };
    } });
  life.habits = { ...life.habits, castsPerSession: [6, 6], missChance: 0 };
  return { life, wander, sent, calls, clock: () => t, casts: () => casts };
}

test('낚시 중 관리자 장소 지시가 오면 던지기 사이에 멈추고 다녀온 뒤 남은 만큼 이어서 낚는다', async () => {
  const w = world({ onCast: (n, life) => { if (n === 2) life.forcePlace('coex', 'k1'); } });
  w.life.forcedNext = 'fishing';
  await w.life.next();          // 낚시 → 2번째 던지기 뒤 멈춤
  const fishingKey = w.sent.find((x) => x.activity === 'fishing').actionKey;
  assert.equal(w.sent.find((x) => x.actionKey === fishingKey && x.status === 'CANCELLED').failureCode, 'PREEMPTED');
  assert.equal(w.life.phase, 'off', '멈추면 자세 정리');
  await w.life.next();          // 장소 지시
  const coex = grid.spots.find((s) => s.id === 'coex');
  assert.ok(Math.hypot(w.wander.x - coex.x, w.wander.z - coex.z) < 2);
  const before = w.casts();
  await w.life.next();          // 남은 낚시
  assert.equal(w.casts() - before, 4, '6번 중 남은 4번만');
});

test('시간 제한을 넘기면 TIMEOUT 으로 끝나고 대체 기술(산책)이 줄 선다', async () => {
  const w = world();
  w.life.agenda.submit({ kind: 'fishing', timeoutMs: 20_000, maxAttempts: 1 });
  await w.life.next();
  const end = w.sent.filter((x) => x.activity === 'fishing').at(-1);
  assert.equal(end.status, 'FAILED');
  assert.equal(end.failureCode, 'TIMEOUT');
  assert.equal(w.life.agenda.peek('explore')?.source, 'recovery');
});
test('conversation follows after a completed cast, then resumes only remaining casts without duplicate claims',async()=>{
  const id='00000000-0000-4000-8000-000000000017';let status='PROPOSED',reads=0,target;
  const w=world({onCast:(n,life)=>{if(n===2)life.forceInteraction(id);},apiOverride:(method,path,body,{wander})=>{
    if(!path.startsWith('/api/v1/agent/interactions/'))return undefined;
    target??=grid.nearest(wander.x+6,wander.z,10);
    if(body?.action==='START')status='ACTIVE';
    if(method==='GET' && status==='ACTIVE' && ++reads===3)status='CANCELLED';
    if(body?.action==='FAIL')status='FAILED';
    return {ok:true,status:200,json:{id,status,mode:'follow',target:{...target,place:'world'},self:{x:wander.x,z:wander.z}}};
  }});
  w.life.interactions=new ConversationInteractions({api:w.life.api,fencingToken:()=>1});w.life.forcedNext='fishing';
  await w.life.next();assert.equal(w.casts(),2);assert.equal(w.life.agenda.peek('fishing').args.resume.castsLeft,4);
  await w.life.next();assert.equal(status,'CANCELLED');assert.equal(w.wander.path,null);
  await w.life.next();assert.equal(w.casts(),6);
  const claims=w.calls.filter(p=>p.endsWith('/claim'));assert.equal(claims.length,6);assert.equal(new Set(claims).size,6);
  assert.equal(w.life.locks.held.size,0);
});

test('멈춤 풀기는 가장 급한 일로 먼저 하고, 가까운 명소까지 실제로 이동한다', async () => {
  const w = world();
  w.life.forceQuest({ runId: 'r9', checkpoints: [{ code: 'A', position: { x: 0, z: 0 } }] });
  assert.equal(w.life.recoverStall('fishing:fishing'), true);
  assert.equal(w.life.recoverStall('again'), false, '5분 안에 같은 복구는 한 번');
  w.wander.anim = 'fish';
  await w.life.next();
  const end = w.sent.filter((x) => x.activity === 'unstick').at(-1);
  assert.equal(end.status, 'DONE');
  assert.equal(w.wander.anim, null);
  assert.ok(w.life.agenda.peek('story'), '퀘스트는 그 다음');
});

test('큰 결정 루프는 생활 루프가 지갑을 쓰는 동안(농사) 돈을 쓰지 않는다', async () => {
  const locks = new ResourceLocks();
  locks.acquireAll(['body', 'wallet'], 'life:farming:1');
  let purchases = 0;
  const api = async (method, path) => {
    if (path === '/api/v1/vehicle-models') return { ok: true, json: { coinBalance: 9000, models: [{ modelCode: 'K5', price: 3000 }] } };
    if (path === '/api/v1/agent/decide') return { ok: true, json: { pick: 'buy_car' } };
    if (path.endsWith('/purchase')) { purchases++; return { ok: true, json: {} }; }
    return { ok: true, json: path.includes('items') ? [] : {} };
  };
  const goals = new Goals({ card: { ...card, wish: '슈퍼카' }, api, locks });
  assert.equal(await goals.check(), null);
  assert.equal(purchases, 0);
  locks.releaseAll('life:farming:1');
  assert.equal((await goals.check()).action, 'buy_car');
  assert.equal(purchases, 1);
  assert.equal(locks.holder('wallet'), null, '끝나면 지갑을 놓는다');
});

test('재시작하면 줄에 있던 퀘스트를 되살려 이어서 한다', () => {
  const w = world();
  w.life.forceQuest({ runId: 'r5', checkpoints: [{ code: 'A', position: { x: 1, z: 1 } }] });
  const snap = JSON.parse(JSON.stringify(w.life.snapshot()));
  const again = world();
  again.life.restore(snap);
  assert.equal(again.life.forcedQuest.runId, 'r5');
  assert.equal(again.life.forceQuest({ runId: 'r5', checkpoints: [{ code: 'A', position: { x: 1, z: 1 } }] }), false, '같은 퀘스트를 두 번 넣지 않는다');
});
