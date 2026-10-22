// Public action labels never infer anything from an opponent's private cards.
export function pokerSeatView(player, room) {
  const own = player.id === room.me;
  const showCards = own || room.phase === 'showdown' && !player.folded && player.cards?.length === 2;
  const thinking = room.phase === 'playing' && player.id === room.turn && !player.folded && !player.left;
  const amount = Number.isFinite(player.actionAmount) ? player.actionAmount.toLocaleString() : '0';
  const labels = { call: `콜 ${amount}`, check: '체크', fold: '폴드', raise: `레이즈 ${amount}`, allin: `올인 ${amount}`, smallblind: `스몰 블라인드 ${amount}`, bigblind: `빅 블라인드 ${amount}` };
  const kind = player.left ? 'left' : player.folded && player.inHand ? 'fold' : player.lastAction || 'waiting';
  const label = player.left ? '퇴장' : kind === 'fold' ? '폴드' : labels[kind] || (player.chips === 0 && player.inHand ? '올인' : player.bet ? `베팅 ${player.bet.toLocaleString()}` : room.phase === 'waiting' ? '참가 완료' : room.phase === 'showdown' ? '판 종료' : '차례 대기');
  return { showCards, thinking, kind, label: label + (player.automatic ? ' · 시간 초과' : '') + (kind === 'call' && player.chips === 0 ? ' · 올인' : '') };
}
