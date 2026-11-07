import test from 'node:test';
import assert from 'node:assert/strict';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';
import { POKER_RANK_EXAMPLES, pokerRankCardsText } from '../src/game/pokerRankExamples.js';

// Value: protects=홀덤 도움말 족보가 높은 순서 10개이고 예시마다 5장 · 족보 카드 수가 맞음; fails_when=순서가 바뀌거나 예시 카드가 족보와 어긋남; why_new=족보 예시 카드; seam=예시 데이터; no_claim=서버 족보 판정
test('poker help lists ten hand ranks with five-card examples, highest first', () => {
  assert.deepEqual(POKER_RANK_EXAMPLES.map(({ key }) => key), [
    'pokerRankRoyalFlush', 'pokerRankStraightFlush', 'pokerRankFourKind', 'pokerRankFullHouse', 'pokerRankFlush',
    'pokerRankStraight', 'pokerRankTriple', 'pokerRankTwoPair', 'pokerRankOnePair', 'pokerRankHighCard',
  ]);
  const made = Object.fromEntries(POKER_RANK_EXAMPLES.map(({ key, cards }) => [key, cards.filter((card) => card.made).length]));
  assert.deepEqual(made, {
    pokerRankRoyalFlush: 5, pokerRankStraightFlush: 5, pokerRankFourKind: 4, pokerRankFullHouse: 5, pokerRankFlush: 5,
    pokerRankStraight: 5, pokerRankTriple: 3, pokerRankTwoPair: 4, pokerRankOnePair: 2, pokerRankHighCard: 1,
  });
  for (const { key, cards } of POKER_RANK_EXAMPLES) {
    assert.equal(cards.length, 5, key);
    assert.equal(new Set(pokerRankCardsText(cards).split(' ')).size, 5, `${key} repeats a card`);
    assert.equal(typeof ko[key], 'string', key);
    assert.equal(typeof en[key], 'string', key);
  }
  const flush = POKER_RANK_EXAMPLES.find(({ key }) => key === 'pokerRankFlush').cards;
  assert.equal(new Set(flush.map((card) => card.suit)).size, 1);
  assert.ok(flush.every((card) => card.red));
  assert.equal(pokerRankCardsText(POKER_RANK_EXAMPLES[0].cards), 'A♠ K♠ Q♠ J♠ 10♠');
});
