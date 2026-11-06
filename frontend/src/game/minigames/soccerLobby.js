export function soccerPlayerReadiness(player) {
  if (!player.connected) return { state: 'offline', label: '연결 대기', icon: '○' };
  return player.ready
    ? { state: 'ready', label: '준비 완료', icon: '✓' }
    : { state: 'waiting', label: '준비 전...', icon: '' };
}

export function soccerReadiness(room) {
  const players = room.players || [];
  const ready = players.filter(p => p.connected && p.ready).length;
  const canStart = players.length >= 2 && ready === players.length;
  return { ready, total: players.length, canStart,
    hint: players.length < 2 ? '친구가 입장하면 경기를 시작할 수 있어요.'
      : canStart ? '모두 준비됐어요! 방장이 경기를 시작할 수 있어요.'
        : '팀을 고르고 준비하기를 눌러 주세요.' };
}
