// ============================================================
//  레이싱 리그 칭호 · 명예의 전당 (6a) — 손님도 보는 읽기 전용
//  GET /api/v1/racing/public/titles → [{ playerId, nickname, title, color, expiresAt, custom, chosen }]  (이름표 위 "🏆 시즌 챔피언" 등)
//  서버가 사람마다 하나로 정함: 관리자 칭호(custom) > 주민이 고른 대표 칭호(chosen · 게임 숙련 · 시즌) > 레이싱 칭호
//  GET /api/v1/racing/public/hall-of-fame → { season, nickname, rp } | 204
//  5분마다 한 번만 받아 두고, 이름표는 회원 닉네임으로 찾는다.
// ============================================================
import { call } from '../api/v1.js';

const REFRESH_MS = 5 * 60 * 1000;
let titles = new Map(), loadedAt = 0, loading = null, stale = false;

function refresh() {
  if (loading || performance.now() - loadedAt < REFRESH_MS && loadedAt) return;
  loading = call('GET', '/racing/public/titles', null, null, 8000)
    .then((rows) => { titles = new Map((rows || []).map((r) => [r.nickname, { text: r.title, color: r.color, colorTarget: r.colorTarget || 'TITLE', effect: r.effect || 'NONE', custom: !!r.custom, chosen: !!r.chosen }])); })
    .catch(() => {})
    .finally(() => { loadedAt = stale ? 0 : performance.now(); stale = false; loading = null; }); // 받는 중에 바뀌었으면 곧 다시
}

/** 회원 닉네임의 칭호 (없으면 ''). 처음 부르면 받아 오기 시작. */
export function racingTitleOf(nickname) {
  refresh();
  return (nickname && titles.get(nickname)) || null;
}

export function invalidateRacingTitles() { loadedAt = 0; if (loading) stale = true; }

/** 명예의 전당 동상에 세울 지난 시즌 다이아 1위 (없으면 null). */
export async function hallOfFame() {
  try { return (await call('GET', '/racing/public/hall-of-fame', null, null, 8000)) || null; }
  catch { return null; }
}
