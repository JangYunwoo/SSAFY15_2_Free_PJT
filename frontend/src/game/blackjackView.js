export function blackjackRoundMessage(room) {
  if (!room) return '';
  const unit = room.currency === 'COIN' ? '벨' : '칩';
  if (room.phase === 'START') return '방장이 게임을 시작할 때까지 기다려 주세요.';
  if (room.phase === 'BETTING') {
    if (!room.playing) return '다음 판부터 참여할 수 있어요.';
    return room.myWager == null ? '베팅 금액을 정해 주세요.' : '베팅 완료 · 다른 참가자를 기다리는 중';
  }
  if (room.phase === 'PLAYING') {
    if (room.turnPlayerId === room.me) return '내 차례 · 카드를 더 받을지 선택해 주세요.';
    const actor = room.members?.find((member) => member.playerId === room.turnPlayerId);
    return actor ? `${actor.nickname}${actor.bot ? ' 생각 중…' : '님의 차례'}` : '딜러가 카드를 확인하는 중…';
  }
  const mine = room.members?.find((member) => member.playerId === room.me);
  if (!mine?.playing) return '다음 판부터 참여할 수 있어요.';
  if (mine.status === 'FORFEIT') return '시간 초과로 이번 판을 포기했어요.';
  if (mine.wager == null || mine.payout == null) return '이번 판에 베팅하지 않았어요.';
  const wager = Number(mine.wager), payout = Number(mine.payout);
  if (payout > wager) return `승리 · ${Number(payout - wager).toLocaleString()}${unit} 획득`;
  if (payout === wager) return `무승부 · ${payout.toLocaleString()}${unit} 반환`;
  return '이번 판은 아쉽게 졌어요.';
}

export function blackjackSeatResult(seat, unit = '칩') {
  if (seat?.wager == null || seat.payout == null) return null;
  if (seat.status === 'FORFEIT') return { kind: 'lost', label: '시간 초과 · 포기' };
  const wager = Number(seat.wager), payout = Number(seat.payout);
  if (payout > wager) return { kind: 'won', label: `승리 · +${Number(payout - wager).toLocaleString()}${unit}${seat.dealerFee > 0 ? ` · 수수료 ${Number(seat.dealerFee).toLocaleString()}${unit}` : ''}` };
  if (payout === wager) return { kind: 'push', label: `무승부 · ${payout.toLocaleString()}${unit} 반환` };
  return { kind: 'lost', label: '패배' };
}
