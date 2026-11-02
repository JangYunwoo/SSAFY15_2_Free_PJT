import test from 'node:test';
import assert from 'node:assert/strict';
import { moderationLabel } from '../admin/moderationLabel.js';

test('옛 LAYA 판정 기록은 화면에서 "자동 신고"로 보이고 Laya 글자가 없다', () => {
  for (const m of [{ provider: 'LAYA', model: 'laya-0.4', probability: 0.91 }, { model: 'x', probability: null }, {}]) {
    const label = moderationLabel(m);
    assert.match(label, /^자동 신고/);
    assert.doesNotMatch(label, /laya/i);
  }
  assert.equal(moderationLabel({ provider: 'LAYA', probability: 0.91 }), '자동 신고 · 옛 판정 점수 91%');
});

test('욕설 필터 판정과 판정 없음은 그대로다', () => {
  assert.equal(moderationLabel({ provider: 'PROFANITY' }), '욕설 필터 · 로컬 사전 규칙');
  assert.equal(moderationLabel(null), '');
});
