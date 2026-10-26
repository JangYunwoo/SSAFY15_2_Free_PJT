import test from 'node:test';
import assert from 'node:assert/strict';
import { canReport, reportBody, REASONS, NOTE_MAX } from '../src/api/playerReportApi.js';

test('회원(m…)만, 나는 빼고 신고할 수 있다', () => {
  assert.equal(canReport('mAbc', 'mMe'), true);
  assert.equal(canReport('mMe', 'mMe'), false);
  assert.equal(canReport('gGuest', 'mMe'), false);
  assert.equal(canReport(undefined, 'mMe'), false);
});

test('신고 내용: 공개 번호 · 까닭 · 설명은 다듬어 300자', () => {
  const b = reportBody({ id: 'mA', reason: 'ABUSE', note: `  ${'가'.repeat(400)} ` });
  assert.equal(b.targetPublicId, 'mA');
  assert.equal(b.reason, 'ABUSE');
  assert.equal(b.note.length, NOTE_MAX);
  assert.deepEqual(reportBody({ id: 'mA', reason: 'SPAM' }).note, '');
});

test('까닭 다섯 가지는 서버 값과 같다', () => {
  assert.deepEqual(REASONS.map(([v]) => v), ['ABUSE', 'SPAM', 'SCAM', 'INAPPROPRIATE', 'OTHER']);
});
