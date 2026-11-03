export function pendingStorageKey(playerId) {
  if (!playerId || typeof playerId !== 'string') throw new Error('로그인한 플레이어 확인이 필요해요.');
  return `casino-lounge-pending:server:${playerId}`;
}
export function requireSamePlayer(expected, actual) {
  if (!actual || (expected && actual !== expected)) {
    const error = new Error('로그인한 플레이어가 바뀌었어요. 라운지를 다시 열어 주세요.');
    error.code = 'SESSION_CHANGED';
    throw error;
  }
  return actual;
}
export function loadOwnedPending(storage, playerId) {
  const key = pendingStorageKey(playerId);
  try { return JSON.parse(storage.getItem(key) || 'null'); } catch { return null; }
}
