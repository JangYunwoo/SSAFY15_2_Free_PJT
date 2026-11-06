// 홀덤 도움말의 족보 순위 · 예시 카드. made = 족보를 이루는 카드 자리 (나머지는 키커라 흐리게 보인다).
const SUITS = { s: '♠', h: '♥', d: '♦', c: '♣' };

const hand = (key, codes, made = [0, 1, 2, 3, 4]) => ({
  key,
  cards: codes.split(' ').map((code, index) => {
    const suit = code.slice(-1);
    return { rank: code.slice(0, -1), suit: SUITS[suit], red: suit === 'h' || suit === 'd', made: made.includes(index) };
  }),
});

export const POKER_RANK_EXAMPLES = [
  hand('pokerRankRoyalFlush', 'As Ks Qs Js 10s'),
  hand('pokerRankStraightFlush', '9h 8h 7h 6h 5h'),
  hand('pokerRankFourKind', '7s 7h 7d 7c Kd', [0, 1, 2, 3]),
  hand('pokerRankFullHouse', 'Ks Kh Kd 4c 4s'),
  hand('pokerRankFlush', 'Ad Jd 8d 6d 2d'),
  hand('pokerRankStraight', '9c 8d 7s 6h 5c'),
  hand('pokerRankTriple', '9s 9h 9d Kc 3s', [0, 1, 2]),
  hand('pokerRankTwoPair', 'Jh Jc 3s 3d As', [0, 1, 2, 3]),
  hand('pokerRankOnePair', 'Ac Ad 9s 6h 3c', [0, 1]),
  hand('pokerRankHighCard', 'Ah Jc 8s 5d 2c', [0]),
];

export const pokerRankCardsText = (cards) => cards.map((card) => `${card.rank}${card.suit}`).join(' ');
