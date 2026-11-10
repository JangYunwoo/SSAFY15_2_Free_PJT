import assert from 'node:assert/strict';
import { test } from 'node:test';
import { casinoRtpNotice, blackjackBetError, slotResultTitle } from '../src/components/casinoSafety.js';
import { i18n } from '../src/i18n.js';
i18n.set('ko');

test('casino return notice remains available', () => {
  assert.match(casinoRtpNotice(), /100냥 걸면 평균 92냥/);
});

test('slot title separates jackpot, win, push and loss', () => {
  assert.equal(slotResultTitle({ wager: 1, payout: 200 }, 200), '777 당첨!');
  assert.equal(slotResultTitle({ wager: 1, payout: 38 }, 200), '당첨!');
  assert.equal(slotResultTitle({ wager: 1, payout: 1 }, 200), '본전이에요');
  assert.equal(slotResultTitle({ wager: 1, payout: 0 }, 200), '다음 행운을 기다려요');
});

test('blackjack bet input accepts wagers above the old cap within balance', () => {
  assert.equal(blackjackBetError('100', 1000), '');
  assert.equal(blackjackBetError('10', 1000), '');
  assert.equal(blackjackBetError('1', 1000), '', 'blackjack accepts a single chip');
  assert.equal(blackjackBetError('500', 1000), '');
  assert.equal(blackjackBetError('501', 1000), '');
  assert.equal(blackjackBetError('1000000', 1000000), '');
  for (const bad of ['-1', '0', '1e30', '1.5', '', '99999999999999999999']) assert.notEqual(blackjackBetError(bad, 1e9), '');
  assert.match(blackjackBetError('200', 100), /모자라요/);
});
