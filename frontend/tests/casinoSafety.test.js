import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CASINO_RTP_NOTICE, blackjackBetError, casinoLossSummary, slotResultTitle } from '../src/components/casinoSafety.js';

test('loss summary shows the 92 percent notice, today net and cap alerts', () => {
  assert.equal(casinoLossSummary(null).notice, CASINO_RTP_NOTICE);
  assert.match(CASINO_RTP_NOTICE, /100냥 걸면 평균 92냥/);
  const calm = casinoLossSummary({ enabled: true, cap: 3000, netLossToday: 200, remaining: 2800, reached: false });
  assert.match(calm.today, /오늘 순손실 200냥 · 하루 한도 3,000냥/);
  assert.equal(calm.alert, '');
  assert.match(casinoLossSummary({ enabled: true, cap: 3000, netLossToday: 1000, remaining: 2000 }).alert, /1,000냥을 잃었어요/);
  assert.match(casinoLossSummary({ enabled: true, cap: 3000, netLossToday: 2100, remaining: 900 }).alert, /쉬어 갈까요/);
  const reached = casinoLossSummary({ enabled: true, cap: 3000, netLossToday: 3000, remaining: 0, reached: true });
  assert.equal(reached.reached, true);
  assert.match(reached.alert, /오늘은 여기까지/);
  assert.match(casinoLossSummary({ enabled: true, cap: 3000, netLossToday: -500, remaining: 3000 }).today, /오늘 순이익 500냥/);
  const off = casinoLossSummary({ enabled: false, cap: 3000, netLossToday: 5000, reached: false });
  assert.equal(off.reached, false);
  assert.equal(off.alert, '');
});

test('slot title separates jackpot, win, push and loss', () => {
  assert.equal(slotResultTitle({ wager: 1, payout: 200 }, 200), '777 당첨!');
  assert.equal(slotResultTitle({ wager: 1, payout: 38 }, 200), '당첨!');
  assert.equal(slotResultTitle({ wager: 1, payout: 1 }, 200), '본전이에요');
  assert.equal(slotResultTitle({ wager: 1, payout: 0 }, 200), '다음 행운을 기다려요');
});

test('blackjack bet input follows the server 10 to 500 bounds', () => {
  assert.equal(blackjackBetError('100', 1000), '');
  assert.equal(blackjackBetError('10', 1000), '');
  assert.equal(blackjackBetError('500', 1000), '');
  for (const bad of ['9', '501', '-1', '0', '1e30', '1.5', '', '99999999999999999999']) assert.notEqual(blackjackBetError(bad, 1e9), '');
  assert.match(blackjackBetError('200', 100), /모자라요/);
});
