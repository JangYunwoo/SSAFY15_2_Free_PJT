// node --test agents/test/sellfirst.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCards } from '../card.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life } from '../life.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const card = loadCards(join(ROOT, 'cards'))[0];

test('물고기가 팔 만큼 모이면 남은 계획보다 먼저 판다', async () => {
  const wander = new Wanderer(grid, card, { rng: () => 0.5 });
  const life = new Life({ wander, card, api: async () => ({ ok: true, status: 200, json: {} }), rng: () => 0.5, sleep: async () => {}, now: () => 1_000_000 });
  life.plan = [{ pick: 'explore', why: '계획', by: 'rule' }, { pick: 'fishing', why: '계획', by: 'rule' }];
  life.planUntil = Infinity;
  life.fish = life.sellAt + 10;
  const choice = await life.choose();
  assert.equal(choice.pick, 'sell');
  assert.equal(life.plan.length, 2, '계획은 그대로 두고 팔기만 끼워 넣는다');
  life.fish = 0;
  assert.equal((await life.choose()).pick, 'explore', '팔 게 없으면 계획대로');
});
