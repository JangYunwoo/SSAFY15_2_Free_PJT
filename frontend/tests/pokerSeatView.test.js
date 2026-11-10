import test from 'node:test';
import assert from 'node:assert/strict';
import { pokerSeatView } from '../src/game/pokerSeatView.js';
import { i18n } from '../src/i18n.js';
i18n.set('ko');

const player = { id: 'other', cards: [12, 25], chips: 980, bet: 20, inHand: true, lastAction: 'call', actionAmount: 20 };
const room = { me: 'me', phase: 'playing', turn: 'other' };
test('before showdown opponents show public actions instead of cards even if cards are supplied', () => {
  const view = pokerSeatView(player, room);
  assert.equal(view.showCards, false); assert.equal(view.label, '콜 20'); assert.equal(view.thinking, true);
  assert.equal(pokerSeatView({ ...player, id: 'me' }, room).showCards, true);
});
test('showdown opens only non-folded opponents and never hides the owners own folded cards', () => {
  const showdown = { ...room, phase: 'showdown' };
  assert.equal(pokerSeatView(player, showdown).showCards, true);
  assert.equal(pokerSeatView({ ...player, folded: true }, showdown).showCards, false);
  assert.equal(pokerSeatView({ ...player, cards: [] }, showdown).showCards, false);
  const folded = pokerSeatView({ ...player, id: 'me', folded: true }, showdown);
  assert.equal(folded.showCards, true); assert.equal(folded.label, '폴드'); assert.equal(folded.thinking, false);
});
test('check fold raise all-in timeout and waiting labels remain distinguishable', () => {
  assert.equal(pokerSeatView({ ...player, lastAction: 'check', automatic: true }, room).label, '체크 · 시간 초과');
  assert.equal(pokerSeatView({ ...player, lastAction: 'raise', actionAmount: 100 }, room).label, '레이즈 100');
  assert.equal(pokerSeatView({ ...player, lastAction: 'allin', actionAmount: 980 }, room).label, '올인 980');
  assert.equal(pokerSeatView({ ...player, chips: 0 }, room).label, '콜 20 · 올인');
  assert.equal(pokerSeatView({ ...player, lastAction: '', bet: 0 }, room).label, '차례 대기');
  assert.equal(pokerSeatView({ ...player, left: true }, room).label, '퇴장');
});
