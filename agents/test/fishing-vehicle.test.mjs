import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fishingSkill } from '../skills/fishing.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { fileURLToPath } from 'node:url';

const spot = { x: 1, z: 2, dx: 0, dz: 1 };
function context() {
  const events = [];
  const ctx = { wander: { x: 1, z: 2, driving: true, anim: 'sit', path: [{}] },
    phase: 'off', habits: { castsPerSession: [1, 1] }, rng: () => 0.5, randInt: () => 1,
    sleep: async () => {}, shown: () => events.push('fish'),
    syncPlace: async () => { assert.equal(ctx.wander.driving, false); assert.equal(ctx.wander.anim, null); events.push('dismount'); },
  };
  return { ctx, events };
}
test('direct fishing entry dismounts and synchronizes before showing fishing', async () => {
  const { ctx, events } = context();
  await fishingSkill.start(ctx, { spot });
  assert.deepEqual(events, ['dismount', 'fish']);
  assert.equal(ctx.wander.path, null);
  assert.equal(ctx.wander.anim, 'fish');
  fishingSkill.cancel(ctx);
  assert.equal(ctx.phase, 'off'); assert.equal(ctx.wander.anim, null);
});
test('passengers and train riders cannot start fishing', async () => {
  for (const riding of [{ isPassenger: () => true }, { train: true }]) {
    const { ctx, events } = context();
    if (riding.train) ctx.wander.carrier = () => ({ x: 1, z: 2 });
    else Object.assign(ctx, riding);
    await assert.rejects(fishingSkill.start(ctx, { spot }), { code: 'PRECONDITION_FAILED' });
    assert.deepEqual(events, []);
  }
});
test('wrong location and cancellation while synchronizing do not enable fishing', async () => {
  const { ctx, events } = context(); ctx.wander.x = 100;
  await assert.rejects(fishingSkill.start(ctx, { spot }), { code: 'TRAVEL_FAILED' });
  ctx.wander.x = 1; ctx.syncPlace = async () => { ctx.stopped = true; };
  await assert.rejects(fishingSkill.start(ctx, { spot }), { code: 'PRECONDITION_FAILED' });
  assert.deepEqual(events, []); assert.equal(ctx.phase, 'off');
});
test('boarding during fishing rejects the next cast', async () => {
  const { ctx } = context();
  await assert.rejects(fishingSkill.observe(ctx, { spot }), { code: 'PRECONDITION_FAILED' });
});
for (const interruption of ['charge', 'bite', 'claim']) test(`interruption during ${interruption} cannot revive fishing`, async () => {
  const { ctx } = context(); ctx.wander.driving = false;
  ctx.wander.anim = 'fish'; ctx.fishingGeneration = 1;
  ctx.now = () => 100_000; ctx.lastCastAt = 0; ctx.fish = 0;
  ctx.habits.missChance = 0; ctx.onEvent = () => {}; ctx.log = () => {};
  const calls = [];
  const interrupt = () => { ctx.wander.driving = true; fishingSkill.cancel(ctx, { generation: 1 }); };
  ctx.sleep = async () => {
    if (interruption === 'charge' && ctx.phase === 'charge' || interruption === 'bite' && ctx.phase === 'wait') interrupt();
  };
  ctx.api = async (method, path) => {
    calls.push(path);
    if (path.endsWith('/claim')) { if (interruption === 'claim') interrupt(); return { ok: true, json: { salePrice: 80 } }; }
    return { ok: true, json: { castId: 'c', biteInMs: 10 } };
  };
  await assert.rejects(fishingSkill.observe(ctx, { generation: 1, spot, k: 0, caught: 0, earned: 0 }), { code: 'PRECONDITION_FAILED' });
  assert.equal(ctx.phase, 'off'); assert.equal(ctx.wander.anim, null);
  if (interruption === 'charge') assert.deepEqual(calls, []);
  if (interruption === 'bite') assert.equal(calls.some((p) => p.endsWith('/claim')), false);
  assert.equal(ctx.fish, interruption === 'claim' ? 1 : 0);
});
test('on-foot snapshots always clear cars, including after coalesced dismount', () => {
  const grid = WalkGrid.load(fileURLToPath(new URL('../data/walkgrid.json', import.meta.url)));
  const w = new Wanderer(grid, { nickname: '하차', spot: grid.fishSpots[0] }, { rng: () => 0.5 });
  w.autopilot = false; w.anim = 'fish';
  for (let i = 0; i < 4; i++) assert.equal(w.step(0.1).car, null);
});
