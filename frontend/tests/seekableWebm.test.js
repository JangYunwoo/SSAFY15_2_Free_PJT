import assert from 'node:assert/strict';
import test from 'node:test';
import { makeSeekableWebm } from '../src/game/seekableWebm.js';

const HEADER = [
  0x1a, 0x45, 0xdf, 0xa3, 0x80, // EBML header
  0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, // unknown-size Segment
  0x15, 0x49, 0xa9, 0x66, 0x80, // empty Info
];

test('adds duration to a MediaRecorder WebM while preserving subsequent bytes', async () => {
  const original = new Blob([new Uint8Array([...HEADER, 0x1f, 0x43, 0xb6, 0x75, 0x80])], { type: 'video/webm' });
  const fixed = await makeSeekableWebm(original, 12_345);
  const bytes = new Uint8Array(await fixed.arrayBuffer());
  assert.equal(fixed.type, original.type);
  assert.equal(bytes.length, original.size + 11);
  assert.equal(bytes[21], 0x8b); // Info now contains the 11-byte Duration element.
  assert.deepEqual([...bytes.slice(22, 25)], [0x44, 0x89, 0x88]);
  assert.equal(new DataView(bytes.buffer).getFloat64(25), 12_345);
  assert.deepEqual([...bytes.slice(-5)], [0x1f, 0x43, 0xb6, 0x75, 0x80]);
  assert.equal(await makeSeekableWebm(fixed, 15_000), fixed);
});

test('leaves unsupported and already timed recordings unchanged', async () => {
  const webm = new Blob([new Uint8Array(HEADER)], { type: 'video/webm' });
  const mp4 = new Blob(['mp4'], { type: 'video/mp4' });
  assert.equal(await makeSeekableWebm(mp4, 1000), mp4);
  assert.equal(await makeSeekableWebm(webm, 0), webm);
  assert.equal(await makeSeekableWebm(new Blob(['invalid'], { type: 'video/webm' }), 1000).then((value) => value.size), 7);
});
