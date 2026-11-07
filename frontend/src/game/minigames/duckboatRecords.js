// 오리배 기록 (혼자 하기): 척 수마다 가장 빠른 골인 시간 · 브라우저에만 저장 (못 쓰면 기록 없이 진행)
//  추월 · 역전 알림: 순위가 오르면 한 번씩 (마지막 구간에서 오르면 '역전')
import { i18n } from '../../i18n.js';

const KEY = 'seoulisland.duckboat.best.v2'; // v2: 굽은 코스 · 물살 · 아이템 (예전 곧은 코스 기록과 따로)
const store = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

export function loadBest(n, storage = store()) {
  try { const t = JSON.parse(storage?.getItem(KEY) || '{}')[n]; return Number.isFinite(t) && t > 0 ? t : null; } catch { return null; }
}

// 골인 시간 t 를 넣고 { best, prev, isNew } — 처음이거나 더 빠르면 저장
export function recordBest(n, t, storage = store()) {
  const prev = loadBest(n, storage);
  if (!(Number.isFinite(t) && t > 0)) return { best: prev, prev, isNew: false };
  const isNew = prev == null || t < prev;
  if (isNew) {
    try {
      const all = JSON.parse(storage?.getItem(KEY) || '{}');
      all[n] = Math.round(t * 100) / 100;
      storage?.setItem(KEY, JSON.stringify(all));
    } catch { /* 저장 못 해도 판은 그대로 */ }
  }
  return { best: isNew ? t : prev, prev, isNew };
}

// 순위 변화 알림: prev → now (작을수록 앞). 오르면 '추월!' / 마지막 구간(final)이면 '역전!' · 1위로 오르면 '선두!'
export function rankCall(prev, now, final) {
  if (!prev || !now || now >= prev) return null;
  if (now === 1) return final ? i18n.t('miniDuckboatRankComeback') : i18n.t('miniDuckboatRankLead');
  return i18n.t(final ? 'miniDuckboatRankReversal' : 'miniDuckboatRankOvertake', { rank: now });
}
