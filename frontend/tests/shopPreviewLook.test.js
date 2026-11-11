import test from 'node:test';
import assert from 'node:assert/strict';
import { shopPreviewLook } from '../src/components/shopPreviewLook.js';
import { CUSTOM_ITEMS, wearPatch } from '../src/data/customization.js';
const items = Object.values(CUSTOM_ITEMS);
test('clothes preview follows equipment replacement rules without mutating the player', () => {
  const item = items.find(i => i.slot === 'top' && !i.reward);
  const look = { type: 'cat', onepiece: 'old', hair: '#123456', hat: 'none' };
  assert.deepEqual(shopPreviewLook(look, item.id), { ...look, ...wearPatch(item.slot, item.id, look) });
  assert.equal(look.onepiece, 'old');
  assert.equal(shopPreviewLook(look, item.id).type, 'cat');
});
test('hair preview applies the selected style and retains the current color', () => {
  const item = items.find(i => i.slot === 'hairItem');
  const look = { type: 'human', hair: '#123456' };
  const result = shopPreviewLook(look, item.id);
  assert.equal(result.hairItem, item.id);
  assert.equal(result.hair, look.hair);
  for (const [key, value] of Object.entries(item.patch || {})) assert.equal(result[key], value);
});
test('clinic preview combines all trial face parts and restores removed parts', () => {
  const eye = items.find(i => i.slot === 'eyeItem');
  const mouth = items.find(i => i.slot === 'mouthItem');
  const look = { type: 'human', mouthItem: 'original' };
  const result = shopPreviewLook(look, eye.id, { eyeItem: eye.id, mouthItem: mouth.id });
  assert.equal(result.eyeItem, eye.id); assert.equal(result.mouthItem, mouth.id);
  for (const [key, value] of Object.entries(mouth.patch)) assert.equal(result[key], value);
  assert.equal(shopPreviewLook(look, eye.id, { eyeItem: eye.id }).mouthItem, 'original');
});
test('missing selections and furniture leave appearance unchanged', () => {
  const look = { type: 'dog' };
  assert.deepEqual(shopPreviewLook(look, null), look);
  assert.deepEqual(shopPreviewLook(look, items.find(i => i.slot === 'furniture').id), look);
});
