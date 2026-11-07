const PREFIX = 'seoulisland.emote-order.v2'; // v1 은 더보기 항목만 저장했음. v2 는 빠른 칸까지 전체 배치

export const emoteOrderStorageKey = (accountId) => `${PREFIX}:${accountId || 'guest'}`;

export function normalizeEmoteOrder(ids, saved) {
  const allowed = new Set(ids), seen = new Set();
  const ordered = [];
  for (const id of Array.isArray(saved) ? saved : []) if (allowed.has(id) && !seen.has(id)) { seen.add(id); ordered.push(id); }
  for (const id of ids) if (!seen.has(id)) ordered.push(id);
  return ordered;
}

export function loadEmoteOrder(storage, accountId, ids) {
  try { return normalizeEmoteOrder(ids, JSON.parse(storage?.getItem(emoteOrderStorageKey(accountId)) || 'null')); }
  catch { return [...ids]; }
}

export function saveEmoteOrder(storage, accountId, ids) {
  try { storage?.setItem(emoteOrderStorageKey(accountId), JSON.stringify(ids)); } catch { /* 저장 제한이면 이번 접속 순서만 유지 */ }
}

export function swapEmoteOrder(ids, from, to) {
  const a = ids.indexOf(from), b = ids.indexOf(to);
  if (a < 0 || b < 0 || a === b) return [...ids];
  const next = [...ids];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

export function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
