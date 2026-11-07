import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Questing } from '../quest.mjs';

const quest = {
  code: 'SEOUL_TOUR', title: '서울 명소 여행', repeatType: 'ONCE', dailyAvailable: true,
  checkpoints: [{ code: 'COEX', position: { x: 10, z: 20 } }],
};

function apiOf({ runs = [], accept = null } = {}) {
  const calls = [];
  const api = async (method, path, body, opts) => {
    calls.push({ method, path, body, opts });
    if (path === '/api/v1/quests') return { ok: true, json: [quest] };
    if (path === '/api/v1/me/quest-runs') return { ok: true, json: runs };
    if (path.includes('/accept')) return { ok: true, json: accept ?? { questRunId: 'run-1', questCode: quest.code, status: 'ACCEPTED', reachedCheckpoints: [] } };
    return { ok: true, json: { grantedCoins: 100 } };
  };
  return { api, calls };
}

test('진행 중 퀘스트가 없으면 이야기 퀘스트를 받고 이동 계획에 넣는다', async () => {
  const plans = [];
  const { api, calls } = apiOf();
  const q = new Questing({ api, card: { stats: { story: 80 } }, life: { forceQuest: (plan) => { plans.push(plan); return true; } } });
  assert.deepEqual(await q.check(), { action: 'quest', quest: 'SEOUL_TOUR' });
  assert.equal(plans[0].checkpoints[0].code, 'COEX');
  assert.ok(calls.find((call) => call.path.includes('/accept')).opts.idem);
});

test('완료 대기 퀘스트는 이동하지 않고 보상을 받는다', async () => {
  const run = { questRunId: 'run-2', questCode: quest.code, status: 'READY_TO_CLAIM' };
  const { api, calls } = apiOf({ runs: [run] });
  const q = new Questing({ api, card: {}, life: { forceQuest: () => assert.fail() } });
  assert.equal((await q.check()).action, 'claim');
  assert.ok(calls.some((call) => call.path.endsWith('/run-2/claim')));
});
