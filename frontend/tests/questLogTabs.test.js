import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_QUEST_LOG_TAB, QUEST_LOG_TABS } from '../src/game/questLogTabs.js';

test('quest log exposes daily, repeat, available, active and done tabs in display order', () => {
  assert.deepEqual(QUEST_LOG_TABS, [
    ['daily', '일일 퀘스트'],
    ['repeat', '반복 퀘스트'],
    ['open', '시작 가능'],
    ['active', '진행 중'],
    ['done', '완료'],
  ]);
  assert.equal(DEFAULT_QUEST_LOG_TAB, 'daily');
});
