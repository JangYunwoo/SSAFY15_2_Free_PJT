import { test } from 'node:test';
import assert from 'node:assert/strict';

test('낚시 중 부름이 오면 입질을 기다리지 않고 바로 낚시를 거두고 간다', async () => {
  const { fishingSkill, CALL_CHECK_MS } = await import('../skills/fishing.mjs');
  let now = 0, called = false, casts = 0, claims = 0;
  const ctx = { stopped: false, fishingGeneration: 1, lastCastAt: -99999, habits: { missChance: 0 }, rng: () => 0.5, phase: 'ready',
    wander: { x: -15.5, z: 88.5, driving: false }, now: () => now, log() {}, onEvent() {},
    sleep: async (ms) => { now += ms; if (now >= 1500) called = true; }, // 던진 직후 누가 부름
    calledAway: () => called,
    api: async (method, path) => { if (path.endsWith('/claim')) { claims++; return { ok: true, json: {} }; } casts++; return { ok: true, json: { castId: 'c', biteInMs: 9000 } }; } };
  const run = { generation: 1, spot: { dx: 0, dz: -1, water: 'han' }, k: 0, casts: 5, caught: 0, earned: 0, retries: 0 };
  await assert.rejects(() => fishingSkill.observe(ctx, run), (e) => e.code === 'PREEMPTED');
  assert.equal(claims, 0, '입질 · 끌어올리기를 기다리지 않음');
  assert.ok(now < 1500 + CALL_CHECK_MS * 2, `부름 뒤 ${now - 1500}ms 안에 멈춤`);
});

test('기술이 부름으로 스스로 멈추면 실패가 아니라 이어서 할 중단(PREEMPTED)으로 끝난다', async () => {
  const { runSkill, SkillError } = await import('../skills/skill.mjs');
  const skill = { id: 'x', canStart: () => true, start: async () => ({ k: 0 }), isComplete: () => false,
    observe: async () => { throw new SkillError('PREEMPTED', '부름'); }, cancel() {}, recover: () => ({ retry: false }),
    result: () => ({ summary: 'x', count: 0, resume: { castsLeft: 3 } }) };
  const r = await runSkill(skill, {}, { timeoutMs: 10_000, now: () => 0 });
  assert.equal(r.cancelled, 'PREEMPTED');
  assert.equal(r.failure, undefined);
});
