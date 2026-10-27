import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeAppearancePixels } from '../src/appearance/photoSuggestions.js';

const image = (r, g, b) => { const data = new Uint8ClampedArray(32 * 32 * 4); for (let i = 0; i < data.length; i += 4) data.set([r, g, b, 255], i); return data; };
const palette = ['#3b2416', '#f2d38a', '#7bc8f6', '#ff9fb8'];

test('face analysis returns three distinct purchasable style combinations', () => {
  const result = analyzeAppearancePixels(image(120, 80, 60), 32, 32, 'face', palette);
  assert.equal(result.length, 3); assert.equal(new Set(result.map((item) => item.label)).size, 3);
  assert.ok(result.every((item) => item.itemIds.length === 3 && item.confidence >= 42));
});

test('hair and fur suggestions stay inside the supplied colour catalog', () => {
  const hair = analyzeAppearancePixels(image(60, 40, 25), 32, 32, 'hair', palette);
  const fur = analyzeAppearancePixels(image(240, 210, 170), 32, 32, 'fur', palette);
  assert.ok(hair.every((item) => palette.includes(item.patch.hair)));
  assert.ok(fur.every((item) => palette.includes(item.patch.fur)));
  assert.equal(new Set(fur.map((item) => item.patch.fur)).size, 3);
});

test('analysis is deterministic and rejects empty pixels', () => {
  const data = image(100, 150, 200);
  assert.deepEqual(analyzeAppearancePixels(data, 32, 32, 'hair', palette), analyzeAppearancePixels(data, 32, 32, 'hair', palette));
  assert.throws(() => analyzeAppearancePixels(new Uint8ClampedArray(32 * 32 * 4), 32, 32, 'face', palette), /색을 찾지/);
});
