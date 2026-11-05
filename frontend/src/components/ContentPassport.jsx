import { useEffect, useState } from 'react';
import { storyApi } from '../api/storyApi.js';
import { useI18n } from '../i18n.js';
import { englishContent } from '../i18n/content.js';

// 콘텐츠 스탬프 (2번작업 3막 '서울 시민'): 서버 원장으로만 채워지는 체험 도장. 열려 있는 동안 스토리 진행이 바뀌면 다시 불러온다.
export const PASSPORT_FILTERS = [['ALL', '전체'], ['TODO', '남은 칸'], ['DONE', '완료']];
const REFRESH_MS = 30_000;

/** 필터 · 영역으로 칸 고르기 (ALL · TODO · DONE 또는 영역 코드) */
export function filterPassportItems(items = [], filter = 'ALL') {
  if (filter === 'TODO') return items.filter((item) => !item.done);
  if (filter === 'DONE') return items.filter((item) => item.done);
  if (filter === 'ALL') return items;
  return items.filter((item) => item.area === filter);
}

/** 영역 목록 (나온 순서대로 · 영역별 완료 수) */
export function passportAreas(items = []) {
  const areas = new Map();
  for (const item of items) {
    const area = areas.get(item.area) || { code: item.area, title: item.areaTitle, done: 0, total: 0 };
    area.total += 1;
    if (item.done) area.done += 1;
    areas.set(item.area, area);
  }
  return [...areas.values()];
}

/** 3막 현재 목표: 다음 필수 칸 · 혼자 할 때의 경로 · 길 안내 */
export function PassportNextGoal({ goal, onGuide }) {
  const { language, t } = useI18n();
  if (!goal) return null;
  return <section className="content-passport-next" aria-label={t('passportNextAria')}>
    <span>{t('passportNext')} · {englishContent(goal.areaTitle, { language, code: goal.area, fallback: 'Area' })}</span>
    <strong>{englishContent(goal.title, { language, code: goal.code, fallback: 'Activity' })}</strong>
    <p>{englishContent(goal.objective, { language, code: `${goal.code}_OBJECTIVE`, fallback: 'Complete this activity to earn the stamp.', overrides: { [`${goal.code}_OBJECTIVE`]: 'Complete this activity to earn the stamp.' } })}</p>
    {goal.soloHint && <small>{t('passportSolo')}: {englishContent(goal.soloHint, { language, code: `${goal.code}_SOLO`, fallback: 'This activity can be completed solo.', overrides: { [`${goal.code}_SOLO`]: 'This activity can be completed solo.' } })}</small>}
    {goal.guide && onGuide && <button type="button" className="btn green" onClick={() => onGuide(goal.guide)}>{t('questLogGuide')}</button>}
  </section>;
}

/**
 * 여권 머리말의 막 이름 (표시만 — 서버 막 코드는 그대로).
 * 6장 진행 중에는 'N막' 이 'N단계' 와 겹치니 막 번호를 떼고, 6장을 끝낸 뒤(ACT3~5)는 '메인 스토리 완료' (7막 퀘스트는 2026-11-05 에 없앰).
 */
export function passportActLabel(passport, storyCompleted = false) {
  const act = passport?.act;
  if (storyCompleted && ['ACT3', 'ACT4', 'ACT5'].includes(act)) return POST_STORY_ACT_TITLE;
  if (act === 'FINALE') return '피날레';
  if (act === 'FREE_PLAY') return '자유 플레이';
  return String(passport?.actTitle || '').replace(/^\d+막\s*·\s*/, '');
}
export const POST_STORY_ACT_TITLE = '메인 스토리 완료';

export function ContentPassportView({ passport, filter = 'ALL', onFilter = () => {}, onGuide, storyCompleted = false }) {
  const { language, t } = useI18n();
  const items = passport?.items || [];
  const percent = passport?.requiredTotal ? Math.round((passport.requiredDone / passport.requiredTotal) * 100) : 0;
  const shown = filterPassportItems(items, filter);
  const localized = (item) => ({ ...item,
    title: englishContent(item.title, { language, code: item.code, fallback: 'Activity' }),
    areaTitle: englishContent(item.areaTitle, { language, code: item.area, fallback: 'Area' }),
    objective: englishContent(item.objective, { language, code: `${item.code}_OBJECTIVE`, fallback: 'Complete this activity.', overrides: { [`${item.code}_OBJECTIVE`]: 'Complete this activity.' } }),
  });
  return <section className="content-passport" aria-label={t('passportAria')}>
    <header>
      <span>{passport?.epilogueChallenge ? `${t('passportEpilogue')} · ` : ''}{englishContent(passportActLabel(passport, storyCompleted), { language, code: passport?.act, fallback: 'Story chapter' })}</span>
      <strong>{t('passportProgress', { done: passport?.requiredDone ?? 0, total: passport?.requiredTotal ?? 0 })}</strong>
      <div className="content-passport-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={t('passportProgressAria')}>
        <i style={{ width: `${percent}%` }} />
      </div>
      {passport?.complete && <small>{t('passportComplete')}</small>}
    </header>
    {!passport?.complete && <PassportNextGoal goal={passport?.nextGoal} onGuide={onGuide} />}
    <div className="content-passport-filters" role="group" aria-label={t('passportFilters')}>
      {[...PASSPORT_FILTERS.map(([code]) => [code, t(`passportFilter${code[0]}${code.slice(1).toLowerCase()}`)]), ...passportAreas(items).map((a) => [a.code, `${englishContent(a.title, { language, code: a.code, fallback: 'Area' })} ${a.done}/${a.total}`])].map(([code, label]) =>
        <button key={code} type="button" aria-pressed={filter === code} className={filter === code ? 'active' : ''} onClick={() => onFilter(code)}>{label}</button>)}
    </div>
    <ul className="content-passport-items">
      {shown.map(localized).map((item) => <li key={item.code} className={item.done ? 'done' : ''}>
        <span aria-hidden="true">{item.done ? '✓' : '○'}</span>
        <div><strong>{item.title}</strong><small>{item.areaTitle} · {item.objective}</small></div>
      </li>)}
      {shown.length === 0 && <li className="empty">{t('passportEmpty')}</li>}
    </ul>
  </section>;
}

/** 여권을 열어 둔 동안 불러오고 30초마다 · refreshKey 가 바뀌면(스토리 진행 · 지갑 변화) 다시 불러온다. */
export function usePassport(open, refreshKey, api = storyApi) {
  const [passport, setPassport] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    const load = () => api.passport()
      .then((value) => { if (alive) { setPassport(value); setError(''); } })
      .catch(() => { if (alive) setError('스탬프를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.'); });
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [open, refreshKey, api]);
  return { passport, error };
}

/** 메인 미션 카드 머리의 여권 버튼 (진행 수는 한 번 불러온 뒤부터) */
export function ContentPassportButton({ open, passport, onToggle }) {
  const { t } = useI18n();
  return <button type="button" className="content-passport-toggle" aria-expanded={open} aria-label={t('passportAria')} onClick={onToggle}>
    📘<span>{passport ? ` ${passport.requiredDone}/${passport.requiredTotal}` : ` ${t('passportStamp')}`}</span>
  </button>;
}

/** 열린 여권 내용 (불러오는 중 · 오류 · 여권) */
export function ContentPassportPanel({ passport, error, onGuide, storyCompleted = false }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState('ALL');
  if (error) return <p role="alert">{t('passportLoadFailed')}</p>;
  return passport ? <ContentPassportView passport={passport} filter={filter} onFilter={setFilter} onGuide={onGuide} storyCompleted={storyCompleted} /> : <p>{t('loading')}</p>;
}

/** 여권 열기 버튼 + 패널 (단독 사용). */
export default function ContentPassport({ refreshKey, api = storyApi, onGuide, storyCompleted = false }) {
  const [open, setOpen] = useState(false);
  const { passport, error } = usePassport(open, refreshKey, api);
  return <div className="content-passport-wrap">
    <ContentPassportButton open={open} passport={passport} onToggle={() => setOpen((value) => !value)} />
    {open && <ContentPassportPanel passport={passport} error={error} onGuide={onGuide} storyCompleted={storyCompleted} />}
  </div>;
}
