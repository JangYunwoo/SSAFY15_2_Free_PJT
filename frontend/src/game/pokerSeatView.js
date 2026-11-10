import { i18n } from '../i18n.js';

// Public action labels never infer anything from an opponent's private cards.
export function pokerSeatView(player, room) {
  const t = i18n.t;
  const own = player.id === room.me;
  const showCards = own || room.phase === 'showdown' && !player.folded && player.cards?.length === 2;
  const thinking = room.phase === 'playing' && player.id === room.turn && !player.folded && !player.left;
  const amount = Number.isFinite(player.actionAmount) ? player.actionAmount.toLocaleString() : '0';
  const labels = { call: t('pokerSeatCall', { amount }), check: t('pokerCheck'), fold: t('pokerFold'), raise: t('pokerSeatRaise', { amount }), allin: t('pokerSeatAllIn', { amount }), smallblind: t('pokerSeatSmallBlind', { amount }), bigblind: t('pokerSeatBigBlind', { amount }) };
  const kind = player.left ? 'left' : player.folded && player.inHand ? 'fold' : player.lastAction || 'waiting';
  const label = player.left ? t('pokerSeatLeft') : kind === 'fold' ? t('pokerFold') : labels[kind] || (player.chips === 0 && player.inHand ? t('pokerAllIn') : player.bet ? t('pokerSeatBet', { amount: player.bet.toLocaleString() }) : room.phase === 'waiting' ? t('pokerSeatJoined') : room.phase === 'showdown' ? t('pokerSeatHandOver') : t('pokerSeatWaitTurn'));
  return { showCards, thinking, kind, label: label + (player.automatic ? t('pokerSeatTimeoutSuffix') : '') + (kind === 'call' && player.chips === 0 ? t('pokerSeatAllInSuffix') : '') };
}

// 서버가 보낸 팟 이름에 '공동'(나눠 가짐)이 들어 있으면 공동 승리
const SPLIT_POT = String.fromCharCode(0xacf5, 0xb3d9);
export const pokerSplitWin = (award) => !!award?.pots?.some((pot) => String(pot).includes(SPLIT_POT));
