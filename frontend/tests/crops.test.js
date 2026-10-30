import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CROPS, CROP, FARM_RULES, farmExpandPrice } from '../src/data/catalog.js';

test('the frontend reads the same three crops as the server catalog', () => {
  assert.deepEqual(CROPS.map((c) => c.code), ['LETTUCE', 'TOMATO', 'STRAWBERRY']);
  assert.deepEqual(CROP.LETTUCE.stageSeconds, [120, 180, 240]);
  assert.equal(CROP.STRAWBERRY.rare.item, 'CROP_GOLDEN_STRAWBERRY');
  for (const c of CROPS) assert.equal(CROP[c.code], c);
});

test('expansion price display matches the server formula and stops at the max', () => {
  assert.equal(FARM_RULES.basePlots, 4);
  assert.deepEqual([4, 6, 8, 10, 12, 14].map(farmExpandPrice), [400, 800, 1200, 1600, 2000, 2400]);
  assert.equal(farmExpandPrice(16), null);
});
