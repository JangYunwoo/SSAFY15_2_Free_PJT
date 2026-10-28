import test from 'node:test';
import assert from 'node:assert/strict';
import { GANGNAM_KIMSSAFY } from '../src/game/mainStoryLocation.js';

test('Kimssafy waits at the transformed Gangnam Station position', () => {
  assert.deepEqual(GANGNAM_KIMSSAFY, { x: 41.7, z: 100.5, name: '강남의 김싸피' });
});
