import test from 'node:test';
import assert from 'node:assert/strict';
import { itemsOf, shopItemsOf, FURNITURE_CATEGORIES, inFurnitureCategory } from '../src/data/catalog.js';
import { slotItems } from '../src/data/customization.js';

const ids = FURNITURE_CATEGORIES.map(([id]) => id);

test('가구 카테고리: 모든 가구가 정해진 카테고리 하나를 가짐 (새 가구도 꼭 달기)', () => {
  const bad = itemsOf('furniture').filter((it) => !ids.includes(it.category)).map((it) => `${it.id}: ${it.category}`);
  assert.deepEqual(bad, []);
});

test('가구 카테고리: items.json 과 customization.json 이 같음', () => {
  const custom = Object.fromEntries(slotItems('furniture').map((it) => [it.id, it.category]));
  for (const it of itemsOf('furniture')) assert.equal(custom[it.id], it.category, it.id);
});

test('가구 카테고리: 이름 · id 가 겹치지 않고, 카테고리마다 파는 가구가 있음', () => {
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(FURNITURE_CATEGORIES.map(([, label]) => label)).size, ids.length);
  for (const id of ids) assert.ok(shopItemsOf('furniture').some(inFurnitureCategory(id)), id);
});

test('가구 카테고리: 전체 탭은 모두 · 카테고리 탭은 그 카테고리만', () => {
  const all = shopItemsOf('furniture');
  assert.equal(all.filter(inFurnitureCategory('all')).length, all.length);
  const split = ids.reduce((sum, id) => sum + all.filter(inFurnitureCategory(id)).length, 0);
  assert.equal(split, all.length);
  assert.ok(all.filter(inFurnitureCategory('light')).every((it) => it.category === 'light'));
});

test('가구 카테고리: 대표 가구가 알맞은 칸에', () => {
  const of = Object.fromEntries(itemsOf('furniture').map((it) => [it.id, it.category]));
  assert.equal(of.cream_sofa, 'seat');
  assert.equal(of.white_dining_table, 'table');
  assert.equal(of.darkwood_wardrobe, 'storage');
  assert.equal(of.log_bed_sage_floral, 'bed');
  assert.equal(of.silver_pendant_lamp, 'light');
  assert.equal(of.benjamin_tree, 'plant');
  assert.equal(of.side_by_side_fridge, 'kitchen');
  assert.equal(of.white_flat_tv, 'appliance');
  assert.equal(of.cuckoo_clock, 'wall');
  assert.equal(of.cream_teddy_bear, 'deco');
});
