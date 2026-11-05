import { useEffect, useState } from 'react';
import { storyApi } from '../api/storyApi.js';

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
  if (!goal) return null;
  return <section className="content-passport-next" aria-label="다음 스탬프 목표">
    <span>다음 목표 · {goal.areaTitle}</span>
    <strong>{goal.title}</strong>
    <p>{goal.objective}</p>
    {goal.soloHint && <small>혼자라면: {goal.soloHint}</small>}
    {goal.guide && onGuide && <button type="button" className="btn green" onClick={() => onGuide(goal.guide)}>길 안내</button>}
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
  const items = passport?.items || [];
  const percent = passport?.requiredTotal ? Math.round((passport.requiredDone / passport.requiredTotal) * 100) : 0;
  const shown = filterPassportItems(items, filter);
  return <section className="content-passport" aria-label="콘텐츠 스탬프">
    <header>
      <span>{passport?.epilogueChallenge ? '에필로그 도전 · ' : ''}{passportActLabel(passport, storyCompleted)}</span>
      <strong>콘텐츠 스탬프 {passport?.requiredDone ?? 0}/{passport?.requiredTotal ?? 0}</strong>
      <div className="content-passport-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="스탬프 진행률">
        <i style={{ width: `${percent}%` }} />
      </div>
      {passport?.complete && <small>스탬프 완성! 서울섬의 모든 삶을 경험했어.</small>}
    </header>
    {!passport?.complete && <PassportNextGoal goal={passport?.nextGoal} onGuide={onGuide} />}
    <div className="content-passport-filters" role="group" aria-label="스탬프 필터">
      {[...PASSPORT_FILTERS, ...passportAreas(items).map((a) => [a.code, `${a.title} ${a.done}/${a.total}`])].map(([code, label]) =>
        <button key={code} type="button" aria-pressed={filter === code} className={filter === code ? 'active' : ''} onClick={() => onFilter(code)}>{label}</button>)}
    </div>
    <ul className="content-passport-items">
      {shown.map((item) => <li key={item.code} className={item.done ? 'done' : ''}>
        <span aria-hidden="true">{item.done ? '✓' : '○'}</span>
        <div><strong>{item.title}</strong><small>{item.areaTitle} · {item.objective}</small></div>
      </li>)}
      {shown.length === 0 && <li className="empty">이 조건에 맞는 칸이 없어요.</li>}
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
  return <button type="button" className="content-passport-toggle" aria-expanded={open} aria-label="콘텐츠 스탬프" onClick={onToggle}>
    📘<span>{passport ? ` ${passport.requiredDone}/${passport.requiredTotal}` : ' 스탬프'}</span>
  </button>;
}

/** 열린 여권 내용 (불러오는 중 · 오류 · 여권) */
export function ContentPassportPanel({ passport, error, onGuide, storyCompleted = false }) {
  const [filter, setFilter] = useState('ALL');
  if (error) return <p role="alert">{error}</p>;
  return passport ? <ContentPassportView passport={passport} filter={filter} onFilter={setFilter} onGuide={onGuide} storyCompleted={storyCompleted} /> : <p>불러오는 중…</p>;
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
