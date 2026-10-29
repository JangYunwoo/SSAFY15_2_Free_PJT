import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketDetailNeedsCloseConfirmation } from '../admin/qaBoardUx.js';

test('QA 티켓 상세는 작성 중인 메모가 있을 때만 닫기 확인을 요구한다', () => {
  assert.equal(ticketDetailNeedsCloseConfirmation('고친 뒤 확인 필요'), true);
  assert.equal(ticketDetailNeedsCloseConfirmation('', true), true);
  assert.equal(ticketDetailNeedsCloseConfirmation('   '), false);
  assert.equal(ticketDetailNeedsCloseConfirmation(''), false);
});
