import { i18n } from '../../i18n.js';

export function soccerPlayerReadiness(player) {
  if (!player.connected) return { state: 'offline', label: i18n.t('miniSoccerLobbyOffline'), icon: '○' };
  return player.ready
    ? { state: 'ready', label: i18n.t('miniSoccerLobbyReady'), icon: '✓' }
    : { state: 'waiting', label: i18n.t('miniSoccerLobbyWaiting'), icon: '' };
}

export function soccerReadiness(room) {
  const players = [...(room.players || []), ...(room.companions || [])];
  const ready = players.filter(p => p.connected && p.ready).length;
  const canStart = players.length >= 2 && ready === players.length;
  return { ready, total: players.length, canStart,
    hint: i18n.t(players.length < 2 ? 'miniSoccerLobbyNeedFriend'
      : canStart ? 'miniSoccerLobbyAllReady'
        : 'miniSoccerLobbyPickTeam') };
}
