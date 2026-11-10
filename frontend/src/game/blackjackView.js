import { i18n } from '../i18n.js';

const t = (key, values) => i18n.t(key, values);
const n = (value) => Number(value).toLocaleString();

export const blackjackUnit = (currency) => t(currency === 'COIN' ? 'blackjackUnitBell' : 'blackjackUnitChip');

export function blackjackRoundMessage(room) {
  if (!room) return '';
  const unit = blackjackUnit(room.currency);
  if (room.phase === 'START') return t('blackjackWaitHost');
  if (room.phase === 'BETTING') {
    if (!room.playing) return t('blackjackJoinNext');
    return room.myWager == null ? t('blackjackChooseBet') : t('blackjackBetDoneWaiting');
  }
  if (room.phase === 'PLAYING') {
    if (room.turnPlayerId === room.me) return t('blackjackMyTurn');
    const actor = room.members?.find((member) => member.playerId === room.turnPlayerId);
    return actor ? t(actor.bot ? 'blackjackBotThinking' : 'blackjackPlayerTurn', { name: actor.nickname }) : t('blackjackDealerChecking');
  }
  const mine = room.members?.find((member) => member.playerId === room.me);
  if (!mine?.playing) return t('blackjackJoinNext');
  if (mine.status === 'FORFEIT') return t('blackjackForfeited');
  if (mine.wager == null || mine.payout == null) return t('blackjackNoBet');
  const wager = Number(mine.wager), payout = Number(mine.payout);
  if (payout > wager) return t('blackjackWonAmount', { amount: n(payout - wager), unit });
  if (payout === wager) return t('blackjackPushAmount', { amount: n(payout), unit });
  return t('blackjackLostRound');
}

export function blackjackSeatResult(seat, unit = blackjackUnit()) {
  if (seat?.wager == null || seat.payout == null) return null;
  if (seat.status === 'FORFEIT') return { kind: 'lost', label: t('blackjackStatusForfeit') };
  const wager = Number(seat.wager), payout = Number(seat.payout);
  if (payout > wager) return { kind: 'won', label: t('blackjackSeatWon', { amount: n(payout - wager), unit }) + (seat.dealerFee > 0 ? t('casinoFriendsFeeAmount', { v0: n(seat.dealerFee), v1: unit }) : '') };
  if (payout === wager) return { kind: 'push', label: t('blackjackPushAmount', { amount: n(payout), unit }) };
  return { kind: 'lost', label: t('blackjackSeatLost') };
}
