import { useState, useSyncExternalStore } from 'react';
import { prefs } from '../game/prefs.js';
import { QUEST_SEEN_KEY, questItems, unseenItems } from '../game/letterQuest.js';
import { senderLook } from '../game/letterSenders.js';
import Portrait from './Portrait.jsx';
import { useI18n } from '../i18n.js';

// ❗ 새 퀘스트 1차: 오른쪽에 늘 있는 느낌표 · 새 부탁이 있으면 번쩍임 (스타듀밸리처럼)
//  누르면 가운데에 '도움이 필요해!' 목록 (부탁한 주민 얼굴 + 짧은 할 일 · 길면 스크롤) → 슬롯을 누르면 그 편지
const NOOP_STORE = { get: () => null, subscribe: () => () => {} };
const readSeen = () => { const v = prefs.get(QUEST_SEEN_KEY); return Array.isArray(v) ? v : []; };

function Face({ face, size }) {
  const look = senderLook(face);
  return <span className="quest-face" aria-hidden="true">{look ? <Portrait look={look} size={size} /> : '💌'}</span>;
}

export default function QuestBang({ engine }) {
  const { t } = useI18n();
  const store = engine?.letters || NOOP_STORE;
  const state = useSyncExternalStore((fn) => store.subscribe(fn), store.get);
  const [seen, setSeen] = useState(readSeen);
  const [panel, setPanel] = useState(null); // null · { fresh: [code] } (목록) · { fresh, letter } (편지 한 장)
  if (!state || !store.started) return null;
  const items = questItems(state.letters);
  const fresh = unseenItems(items, seen);
  const openList = () => {
    // 목록을 열면 번쩍임은 멈추고, 이번에 처음 본 것에는 NEW 표시
    const codes = fresh.map((it) => it.code);
    if (codes.length) { const next = [...seen, ...codes]; setSeen(next); prefs.set(QUEST_SEEN_KEY, next); }
    setPanel({ fresh: codes });
  };
  const close = () => setPanel(null);
  const letter = panel?.letter;
  return <>
    <button type="button" className={`quest-bang${fresh.length ? ' fresh' : ''}`} aria-label={fresh.length ? t('questBangNewAria', { count: fresh.length }) : t('questBangListAria')}
      onClick={() => (panel ? close() : openList())}>
      <b aria-hidden="true">!</b>
      {fresh.length > 0 && <span className="quest-bang-count">{fresh.length}</span>}
    </button>
    {panel && <div className="quest-help" role="dialog" aria-label={t('questBangTitle')}>
      <header className="quest-help-head">
        {letter && <button type="button" className="quest-help-back" onClick={() => setPanel({ fresh: panel.fresh })} aria-label={t('questBangBack')}>←</button>}
        <h2>{letter ? letter.task : t('questBangTitle')}</h2>
        <button type="button" className="quest-help-close" onClick={close} aria-label={t('close')}>✕</button>
      </header>
      {letter ? <article className="quest-help-letter">
        <div className="quest-help-from"><Face face={letter.face} size={40} /><b>{letter.sender}</b></div>
        <p>{letter.body}</p>
        {(letter.reward > 0 || letter.rewardMax > 0 || letter.action) && <div className="quest-help-actions">
          {letter.reward > 0
            ? <p className="quest-help-reward"><span className="coin" />{t('questBangReward', { amount: letter.reward.toLocaleString() })}</p>
            : letter.rewardMax > 0 && <p className="quest-help-reward"><span className="coin" />{t('questBangRewardRange', { min: letter.rewardMin.toLocaleString(), max: letter.rewardMax.toLocaleString() })}</p>}
          {letter.action && <button type="button" className="btn green quest-help-go" onClick={() => { close(); engine?.runLetterAction?.(letter.action); }}>{t('questBangGo')}</button>}
        </div>}
      </article>
        : items.length ? <ul className="quest-help-list">{items.map((it) => <li key={it.code}>
          <button type="button" className="quest-help-slot" onClick={() => setPanel({ fresh: panel.fresh, letter: it })}>
            <Face face={it.face} size={44} />
            <span className="quest-help-task">{it.task || it.title}</span>
            {panel.fresh.includes(it.code) && <em className="quest-help-new">NEW</em>}
          </button>
        </li>)}</ul>
          : <p className="quest-help-empty">{t('questBangEmpty')}</p>}
    </div>}
  </>;
}
