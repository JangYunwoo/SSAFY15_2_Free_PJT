import test from 'node:test';
import assert from 'node:assert/strict';
import { isTicketDetailDismissKey } from '../admin/qaBoardUx.js';

test('QA 티켓 상세는 Escape로 닫고 다른 키 입력은 유지한다', () => {
  assert.equal(isTicketDetailDismissKey('Escape'), true);
  assert.equal(isTicketDetailDismissKey('Enter'), false);
  assert.equal(isTicketDetailDismissKey('Tab'), false);
});
