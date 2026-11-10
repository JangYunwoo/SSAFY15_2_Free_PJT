// 제한된 경험 학습 (로드맵 9단계)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Learner } from '../learning.mjs';

const learner = (params) => { const l = new Learner({ api: async () => ({ ok: true, json: { params } }) }); l.params = params; return l; };

test('행동 하나가 끝나면 성공률 · 시간 · 벌이 · 미니게임 전략을 관찰로 남기고, 중단된 일은 배우지 않는다', () => {
  const l = new Learner({ api: async () => ({ ok: true }) });
  l.record('minigame', true, { coins: 300, gameId: 'karaoke' }, 90_000);
  l.record('fishing', false, { failure: 'TRAVEL_FAILED' }, 5000);
  l.record('explore', true, { cancelled: 'PREEMPTED' }, 1000);
  l.record('Bad Name', true, {}, 1);
  assert.deepEqual(l.queue.map((o) => o.key), ['success.minigame', 'duration_ms.minigame', 'income.minigame', 'strategy.minigame.karaoke',
    'success.fishing', 'duration_ms.fishing']);
});

test('배운 값은 행동 가중치를 0.7~1.3 안에서만 바꾸고, 표본 3개 전엔 그대로', () => {
  assert.equal(learner({ 'success.fishing': { value: 0, samples: 2 } }).activityMultiplier('fishing'), 1);
  const good = learner({
    'success.fishing': { value: 1, samples: 10 }, 'income.fishing': { value: 900, samples: 10 }, 'duration_ms.fishing': { value: 3_600_000, samples: 10 },
    'success.farming': { value: 0, samples: 10 }, 'income.farming': { value: 100, samples: 10 }, 'duration_ms.farming': { value: 3_600_000, samples: 10 },
  });
  assert.equal(good.activityMultiplier('fishing'), 1.3);
  assert.equal(good.activityMultiplier('farming'), 0.7);
  assert.equal(good.dailyIncomeEstimate(6), Math.round(((900 + 100) / 2) * 6));
  assert.equal(learner({}).dailyIncomeEstimate(), null);
});

test('미니게임 전략: 벌이가 좋은 게임을 더 고르되 0.6~1.6, 안 해 본 게임은 1', () => {
  const l = learner({ 'strategy.minigame.karaoke': { value: 600, samples: 5 }, 'strategy.minigame.claw': { value: 100, samples: 5 } });
  assert.ok(l.gameWeight('karaoke') > 1 && l.gameWeight('karaoke') <= 1.6);
  assert.equal(l.gameWeight('claw'), 0.6);
  assert.equal(l.gameWeight('stairs'), 1);
});

test('서버가 금지 키를 거절(4xx)하면 버리고, 서버가 죽었으면 다시 보낸다', async () => {
  let status = 503;
  const sent = [];
  const l = new Learner({ api: async (m, p, body) => { sent.push(body.observations.length); return { ok: status === 200, status, json: { code: 'FORBIDDEN_LEARNING_KEY' } }; } });
  l.observe('success.fishing', 1);
  assert.equal(await l.flush(), false);
  assert.equal(l.queue.length, 1);
  status = 400;
  assert.equal(await l.flush(), true);
  assert.equal(l.queue.length, 0);
  assert.equal(l.observe('x', NaN), false);
});
