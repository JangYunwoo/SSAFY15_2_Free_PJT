import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { questState } from '../src/game/storyQuest.js';
import { npcRequestQuests } from '../src/game/requestMarks.js';
// @covers ../src/components/QuestLog.jsx
// @covers ../src/components/QuestAbandonDialog.jsx
// @covers ../src/api/questApi.js
// @covers ../src/api/npcApi.js

test('abandoned daily and limited repeat runs release their slots without marking the quest complete', () => {
  for (const repeatType of ['DAILY', 'UNLIMITED', 'ONCE']) {
    const q = { code: 'test', repeatType, dailyAvailable: true, periodStart: '2026-11-06T00:00:00Z', objectiveConfig: { dailyLimit: 1 } };
    const abandoned = { questCode: 'test', status: 'ABANDONED', acceptedAt: '2026-11-06T01:00:00Z', currentCount: 2 };
    assert.equal(questState(q, [abandoned]).state, 'open');
    assert.equal(questState(q, [abandoned, { ...abandoned, status: 'ACCEPTED', currentCount: 0 }]).state, 'active');
    assert.equal(questState(q, [{ ...abandoned, status: 'CLAIMED' }]).state, 'done');
  }
});

test('resident quest rows retain the exact server request id so stale requests cannot abandon a new one', () => {
  const residents = [{ code: 'bori', name: '보리', request: { id: 'request-1', label: '💬 인사하기', state: 'open' } }];
  assert.equal(npcRequestQuests(residents)[0].requestId, 'request-1');
  residents[0].request = { id: 'request-2', label: '💬 인사하기', state: 'ready' };
  assert.equal(npcRequestQuests(residents)[0].requestId, 'request-2');
  residents[0].request.state = 'done';
  assert.deepEqual(npcRequestQuests(residents), []);
});

test('abandon confirmation uses a modal, safe initial focus, Escape cancellation and disabled pending actions', () => {
  const dialog = readFileSync(new URL('../src/components/QuestAbandonDialog.jsx', import.meta.url), 'utf8');
  const log = readFileSync(new URL('../src/components/QuestLog.jsx', import.meta.url), 'utf8');
  assert.match(dialog, /showModal\(\); cancel\.current\?\.focus\(\)/);
  assert.match(dialog, /onCancel=.*preventDefault\(\).*if \(!busy\) onCancel\(\)/);
  assert.match(dialog, /disabled=\{busy\} onClick=\{onConfirm\}/);
  assert.match(log, /abandoning\.current \|\| busy/);
  assert.match(log, /await questApi\.abandon\(target\.run\.questRunId/);
  assert.match(log, /await npcApi\.abandonRequest\(target\.requestId\)/);
  assert.match(log, /if \(e\.defaultPrevented \|\| e\.target\.closest\?\.\('dialog'\)\) return/);
});
