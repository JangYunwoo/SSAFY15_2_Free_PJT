export function pendingStorageKey(mode, playerId) {
  if (mode === 'practice') return 'casino-lounge-pending:practice';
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
export function loadOwnedPending(storage, mode, playerId) {
  const key = pendingStorageKey(mode, playerId);
  try { return JSON.parse(storage.getItem(key) || 'null'); } catch { return null; }
}
