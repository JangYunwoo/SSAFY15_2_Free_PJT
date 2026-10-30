import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceDialogChars, shouldPlayDialogTick } from '../src/game/dialogTyping.js';

test('NPC 대화와 컷신 자막은 같은 속도와 타자 소리 간격을 쓴다', () => {
  assert.equal(advanceDialogChars(0, 0.1, 20), 4);
  assert.equal(advanceDialogChars(18, 0.1, 20), 20);
  assert.equal(advanceDialogChars(0, 0.1, 20, 20), 2);
  assert.equal(shouldPlayDialogTick(0, 0.7), false);
  assert.equal(shouldPlayDialogTick(0.7, 1.1), true);
  assert.equal(shouldPlayDialogTick(1.1, 2.1), false);
  assert.equal(shouldPlayDialogTick(3.1, 4.1), true);
});
