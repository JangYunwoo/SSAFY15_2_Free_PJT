import assert from 'node:assert/strict';
import test from 'node:test';
import { estimateEdgeBackground, styleTopPixels, validateTopImage } from '../src/appearance/topImageStyle.js';

function fixture() {
  const width = 8, height = 8, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, foreground = x >= 2 && x <= 5 && y >= 2 && y <= 5;
    data.set(foreground ? [210, 45, 70, 255] : [246, 244, 240, 255], i);
  }
  return { width, height, data };
}

test('edge colour is detected and removed without erasing the centred subject', () => {
  const { data, width, height } = fixture();
  assert.deepEqual(estimateEdgeBackground(data, width, height), [246, 244, 240]);
  const result = styleTopPixels(data, width, height, 'faithful');
  assert.equal(result.data[3], 0);
  assert.ok(result.data[((3 * width + 3) * 4) + 3] > 240);
  assert.equal(result.coverage, .25);
});

test('three style candidates are deterministic and visibly different', () => {
  const { data, width, height } = fixture();
  const outputs = ['faithful', 'simple', 'bold'].map((mode) => styleTopPixels(data, width, height, mode));
  assert.deepEqual(outputs[0].data, styleTopPixels(data, width, height, 'faithful').data);
  assert.notDeepEqual(outputs[0].data, outputs[1].data);
  assert.notDeepEqual(outputs[1].data, outputs[2].data);
  assert.ok(outputs.every((result) => result.confidence >= 35 && result.confidence <= 96));
});

test('an empty background never reports high separation confidence', () => {
  const data = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([255, 255, 255, 255], i);
  const result = styleTopPixels(data, 4, 4, 'faithful');
  assert.equal(result.coverage, 0);
  assert.equal(result.confidence, 35);
});

test('image intake enforces type, byte and pixel limits', () => {
  assert.doesNotThrow(() => validateTopImage({ type: 'image/png', size: 1024 }, 512, 512));
  assert.throws(() => validateTopImage({ type: 'image/gif', size: 1024 }, 512, 512), /PNG/);
  assert.throws(() => validateTopImage({ type: 'image/png', size: 11 * 1024 * 1024 }, 512, 512), /10MB/);
  assert.throws(() => validateTopImage({ type: 'image/png', size: 1024 }, 64, 512), /128px/);
  assert.throws(() => validateTopImage({ type: 'image/png', size: 1024 }, 5000, 5000), /4096/);
});
