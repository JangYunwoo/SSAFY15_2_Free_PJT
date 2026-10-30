import { call } from '../api/v1.js';

const REFRESH_MS = 5 * 60 * 1000;
let titles = new Map(), loadedAt = 0, loading = null, stale = false;

function refresh() {
  if (loading || loadedAt && performance.now() - loadedAt < REFRESH_MS) return;
  loading = call('GET', '/learning/public/titles', null, null, 8000)
    .then((rows) => { titles = new Map((rows || []).map((row) => [row.nickname, row.title])); })
    .catch(() => {})
    .finally(() => { loadedAt = stale ? 0 : performance.now(); stale = false; loading = null; }); // 받는 중에 바뀌었으면 곧 다시
}

export function developmentTitleOf(nickname) {
  refresh();
  return nickname && titles.get(nickname) || '';
}

export function invalidateDevelopmentTitles() { loadedAt = 0; if (loading) stale = true; }
