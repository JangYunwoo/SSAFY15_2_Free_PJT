import { useSyncExternalStore } from 'react';
import { cellState, objectJosa, receivedLines } from '../game/attendance.js';
import ItemIcon from './ItemIcon.jsx';
import Portrait from './Portrait.jsx';
import { CUSTOM_ITEMS, CLINIC_PARTS } from '../data/customization.js';
import { defaultLook } from '../game/character.js';
import { useI18n } from '../i18n.js';

// 📅 7일 연속 출석: ❗ 편지 단추 아래 작은 달력 단추 (오늘 받을 게 있으면 점) · 누르면 14칸 달력 + [보상 받기]
//  받으면 가운데 팝업: 받은 것마다 그림(옷 · 얼굴 · 머리 아이콘 · 동전 · 메달) + 'OOO을 받았어요'
const NOOP_STORE = { get: () => null, subscribe: () => () => {} };
const FACE_PART = Object.fromEntries(CLINIC_PARTS.map(([slot, part]) => [slot, part]));

// 아이템 그림: 성형외과 눈 · 코 · 입 · 눈썹 · 볼은 얼굴에 그 부위만 (3D 아이콘이 없음) · 옷 · 머리는 3D 아이콘
function ItemPic({ id, size = 40 }) {
  const it = CUSTOM_ITEMS[id];
  if (it && FACE_PART[it.slot]) return <span className="item-icon"><Portrait look={{ ...defaultLook(), ...it.patch, hat: 'none' }} size={size} part={FACE_PART[it.slot]} /></span>;
  return <ItemIcon id={id} fallback="🎁" />;
}

function Reward({ d, t }) {
  // 그림: 아이템(성별에 맞는 머리 포함) > 냥 > 칭호 메달 · 글: 아이템 이름 · 냥(0 이면 안 씀) · 칭호
  const icon = d.items.length > 0 ? d.items.map((it) => <ItemPic key={it.id} id={it.id} size={30} />)
    : d.coins > 0 ? <span className="coin" aria-hidden="true" />
    : <span className="attend-emoji" aria-hidden="true">🏅</span>;
  const words = [...d.items.map((it) => it.name), ...(d.coins > 0 ? [t('attendCoins', { amount: d.coins.toLocaleString() })] : [])];
  return <span className="attend-reward">
    {icon}
    {words.length > 0 && <small>{words.join(' · ')}</small>}
    {d.title && <em>{t('attendTitle', { title: d.title })}</em>}
  </span>;
}

function Received({ claimed, onClose, t }) {
  const lines = receivedLines(claimed);
  return <div className="attend-got" role="dialog" aria-label={t('attendGotHead', { day: claimed.day })}>
    <h2>{t('attendGotHead', { day: claimed.day })}</h2>
    <ul>{lines.map((l, i) => <li key={i}>
      <span className="attend-got-pic" aria-hidden="true">{l.kind === 'item' ? <ItemPic id={l.id} size={46} /> : l.kind === 'coins' ? <span className="coin" /> : '🏅'}</span>
      <b>{t('attendGotLine', { name: l.label, josa: objectJosa(l.label) })}</b>
    </li>)}</ul>
    {claimed.swapped > 0 && <p className="attend-got-note">{t('attendGotSwapped')}</p>}
    <button type="button" className="btn green attend-claim" onClick={onClose} autoFocus>{t('attendGotOk')}</button>
  </div>;
}

export default function AttendanceBang({ engine }) {
  const { t } = useI18n();
  const store = engine?.attendance || NOOP_STORE;
  const state = useSyncExternalStore((fn) => store.subscribe(fn), store.get);
  if (!state || !store.started) return null;
  const { view, open, busy, error, received } = state;
  const ready = view && !view.claimedToday;
  const next = view?.days?.find((d) => d.day === (view.claimedToday ? (view.day % view.days.length) + 1 : view.day));
  return <>
    <button type="button" className={`attend-bang${ready ? ' ready' : ''}`} aria-label={ready ? t('attendReadyAria') : t('attendOpenAria')}
      onClick={() => (open ? store.close() : store.open())}>
      <span aria-hidden="true">📅</span>
      {ready && <span className="attend-dot" aria-hidden="true" />}
    </button>
    {open && <div className="attend-panel" role="dialog" aria-label={t('attendTitleHead')}>
      <div className="quest-help-head">
        <h2>{t('attendTitleHead')}</h2>
        <button type="button" className="quest-help-close" onClick={() => store.close()} aria-label={t('attendClose')}>✕</button>
      </div>
      {!view ? <p className="quest-help-empty">{error || t('attendLoading')}</p> : <>
        <p className="attend-sub">{view.claimedToday ? t('attendDoneToday', { day: view.day }) : t('attendStreak', { day: view.day })}</p>
        <ol className="attend-grid">{view.days.map((d) => {
          const s = cellState(view, d.day);
          return <li key={d.day} className={`attend-cell ${s}${d.big ? ' big' : ''}`}>
            <b>{t('attendDay', { day: d.day })}</b>
            <Reward d={d} t={t} />
            {(s === 'done' || s === 'todayDone') && <span className="attend-stamp" aria-label={t('attendStamped')}>✓</span>}
          </li>;
        })}</ol>
        {error && <p className="attend-error">{error}</p>}
        {ready ? <button type="button" className="btn green attend-claim" disabled={busy} onClick={() => void store.claim()}>{t('attendClaim')}</button>
          : next && <p className="attend-next">{t('attendTomorrow', { day: next.day })}</p>}
      </>}
    </div>}
    {received && <Received claimed={received} onClose={() => store.dismiss()} t={t} />}
  </>;
}
