// 이름표 칭호 동기화: 서버가 칭호가 바뀌었다고 알리면({ t:titles, list }) 그 칭호 목록을 다시 받는다.
//  예전에는 바꾼 본인 화면만 바로 바뀌고 다른 주민 화면은 5분 캐시가 끝날 때까지 옛 칭호였다.
//  접속한 모두가 한꺼번에 받지 않게 0~TITLE_SPREAD_MS 사이로 흩뿌리고, 같은 목록은 한 번만 예약한다.
import { invalidateRacingTitles, racingTitleOf } from './racingTitles.js';
import { invalidateDevelopmentTitles, developmentTitleOf } from './developmentTitles.js';

/**
 * 이름표 칭호 — 내 이름표와 남의 이름표가 같은 계산을 쓴다 (서버 회원 닉네임으로 찾음).
 * 관리자 칭호 · 직접 고른 대표 칭호 > 개발 성장(학습) > 레이싱. style: 색 · 반짝임을 줄 서버 칭호 (개발 성장 칭호면 null)
 */
export function nameTagTitle(nickname) {
  const assigned = racingTitleOf(nickname);
  const picked = assigned?.custom || assigned?.chosen;
  const development = picked ? '' : developmentTitleOf(nickname);
  return { text: picked ? assigned.text : development || assigned?.text || '', style: development ? null : assigned };
}

/** 머리 위 상태 배지 (섬 서버 { t:status } · profile st). 모르는 값은 표시하지 않는다 */
export const STATUS_BADGES = Object.freeze({
  license_training: '🚗 면허 연습 중', license_testing: '🚦 면허 시험 중', license_failed: '❌ 면허 불합격',
  license_retry: '🔁 면허 재도전', license_done: '🪪 면허 합격',
});

/** 칭호 앞에 상태 배지를 붙인다 (칭호가 없으면 배지만) */
export function withStatus(title, status) {
  const badge = STATUS_BADGES[status];
  if (!badge) return title || '';
  return title ? `${badge} · ${title}` : badge;
}

export const TITLE_SPREAD_MS = 1500;
const INVALIDATE = { racing: invalidateRacingTitles, development: invalidateDevelopmentTitles };
const pending = new Set();

/** list: racing(관리자 · 대표 · 레이싱) | development(학습). 없거나 모르는 값이면 둘 다 (재접속 welcome) */
export function titlesChanged(list, { rand = Math.random, later = setTimeout } = {}) {
  const lists = INVALIDATE[list] ? [list] : Object.keys(INVALIDATE);
  for (const name of lists) {
    if (pending.has(name)) continue;
    pending.add(name);
    later(() => { pending.delete(name); INVALIDATE[name](); }, Math.floor(rand() * TITLE_SPREAD_MS));
  }
}
