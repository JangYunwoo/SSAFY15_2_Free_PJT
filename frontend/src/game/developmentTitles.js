import { call } from '../api/v1.js';

const REFRESH_MS = 5 * 60 * 1000;
let titles = new Map(), loadedAt = 0, loading = null;

function refresh() {
  if (loading || loadedAt && performance.now() - loadedAt < REFRESH_MS) return;
  loading = call('GET', '/learning/public/titles', null, null, 8000)
    .then((rows) => { titles = new Map((rows || []).map((row) => [row.nickname, row.title])); })
    .catch(() => {})
    .finally(() => { loadedAt = performance.now(); loading = null; });
}

export function developmentTitleOf(nickname) {
  refresh();
  return nickname && titles.get(nickname) || '';
}

export function invalidateDevelopmentTitles() { loadedAt = 0; }
