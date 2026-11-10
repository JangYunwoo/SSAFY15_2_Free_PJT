import { i18n } from '../../i18n.js';

export function pendingStorageKey(playerId) {
  if (!playerId || typeof playerId !== 'string') throw new Error(i18n.t('casinoLoungeLoginRequired'));
  return `casino-lounge-pending:server:${playerId}`;
}
export function requireSamePlayer(expected, actual) {
  if (!actual || (expected && actual !== expected)) {
    const error = new Error(i18n.t('casinoLoungePlayerChanged'));
    error.code = 'SESSION_CHANGED';
    throw error;
  }
  return actual;
}
export function loadOwnedPending(storage, playerId) {
  const key = pendingStorageKey(playerId);
  try { return JSON.parse(storage.getItem(key) || 'null'); } catch { return null; }
}
