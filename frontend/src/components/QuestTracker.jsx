import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { FRUIT_QUEST } from '../api/questApi.js';
import { useI18n } from '../i18n.js';
import { englishContent } from '../i18n/content.js';

// 오른쪽 위 받은 퀘스트 요약 (최대 3개)
//  - 보상 대기(목표 달성)는 맨 위로 · 방금 목표를 채운 줄은 잠깐 반짝임 (just-ready)
//  - 방금 보상을 받은 퀘스트는 ✓ 완료 줄로 잠깐 남았다가 접힘 (ui.questDone · QuestComplete.jsx 와 같은 시간)
const READY_FLASH_MS = 2400;
export const questKindKey = (quest) => (quest.npc ? 'questKindRequest' : quest.repeatType === 'DAILY' ? 'questKindDaily' : quest.repeatType === 'UNLIMITED' ? 'questKindRepeat' : 'questKindNormal');
export const questReadyKey = (quest) => (quest.npc ? 'questReturn' : 'questClaimReward');

export default function QuestTracker({ engine }) {
  const { language, t } = useI18n();
  const fruit = useUi((s) => s.quest);
  const stories = useUi((s) => s.storyQuests || []);
  const requests = useUi((s) => s.npcRequests || []); // 받은 주민 부탁 (수락한 [부탁 있어?])
  const account = useUi((s) => s.account);
  const done = useUi((s) => s.questDone);
  const quests = [fruit && { ...fruit, code: FRUIT_QUEST, icon: '🍎', next: t(fruit.status === 'READY_TO_CLAIM' ? 'questFruitClaim' : 'questFruitCollect') },
    ...stories.map((quest) => ({ ...quest, title: englishContent(quest.title, { language, code: quest.code, fallback: 'Quest' }), next: englishContent(quest.next, { language, code: `${quest.code}_NEXT`, fallback: 'Continue the marked objective.', overrides: { [`${quest.code}_NEXT`]: 'Continue the marked objective.' } }), icon: '🧭' })),
    ...requests.map((quest) => ({ ...quest, title: englishContent(quest.title, { language, code: quest.code, fallback: 'Resident request' }), next: englishContent(quest.next, { language, code: `${quest.code}_NEXT`, fallback: 'Complete the resident’s request.', overrides: { [`${quest.code}_NEXT`]: 'Complete the resident’s request.' } }) }))].filter(Boolean)
    .sort((a, b) => Number(b.status === 'READY_TO_CLAIM') - Number(a.status === 'READY_TO_CLAIM'));

  // 진행 중 → 보상 대기로 바뀐 순간을 잡아 반짝임
  const seen = useRef(new Map());
  const [flash, setFlash] = useState(() => new Set());
  const statusKey = quests.map((q) => `${q.code}:${q.status}`).join('|');
  useEffect(() => {
    const fresh = [];
    for (const q of quests) {
      const before = seen.current.get(q.code);
      if (q.status === 'READY_TO_CLAIM' && before && before !== 'READY_TO_CLAIM') fresh.push(q.code);
      seen.current.set(q.code, q.status);
    }
    if (!fresh.length) return;
    setFlash((old) => new Set([...old, ...fresh]));
    const timer = setTimeout(() => setFlash((old) => new Set([...old].filter((c) => !fresh.includes(c)))), READY_FLASH_MS);
    return () => clearTimeout(timer);
  }, [statusKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const finished = done && done.code && !quests.some((q) => q.code === done.code) ? done : null;
  const shown = quests.slice(0, finished ? 2 : 3);
  return <aside className="quest-tracker" aria-label={t('questTrackerAria')}>
    <button type="button" className="quest-tracker-head" onClick={() => engine?.openQuestLog('active')}>
      <b>{t('questTrackerTitle')} <small>{quests.length}</small></b><span>{t('viewAll')}</span>
    </button>
    {quests.length || finished ? <ul>
      {finished && <li key={`done:${finished.id}`} className="quest-tracker-done" role="status">
        <span className="quest-tracker-item done">
          <span className="quest-tracker-title"><b title={englishContent(finished.title, { language, code: finished.code, fallback: 'Quest' })}><i className="quest-check" aria-hidden="true">✓</i>{englishContent(finished.title, { language, code: finished.code, fallback: 'Quest' })}</b><strong>{t('nyangReward', { amount: finished.coins.toLocaleString() })}</strong></span>
          <span className="quest-tracker-goal">{t('questComplete')}</span>
          <progress value={1} max={1} aria-label={t('questCompleteAria', { title: finished.title })} />
        </span>
      </li>}
      {shown.map((quest) => {
        const ready = quest.status === 'READY_TO_CLAIM';
        const target = Math.max(1, Number(quest.target) || 1), current = Math.max(0, Number(quest.current) || 0);
        return <li key={quest.code}>
          <button type="button" className={`quest-tracker-item${ready ? ' ready' : ''}${flash.has(quest.code) ? ' just-ready' : ''}`} onClick={() => engine?.openQuestLog('active', quest.code)}>
            <span className={`quest-kind ${(quest.repeatType || 'ONCE').toLowerCase()}`}>{t(questKindKey(quest))}</span>
            <span className="quest-tracker-title"><b title={quest.title}>{quest.icon} {quest.title}</b><strong>{ready ? t(questReadyKey(quest)) : `${current}/${target}`}</strong></span>
            <span className="quest-tracker-goal" title={quest.next}>{quest.next || t('questCompleteGoal')}</span>
            <progress value={Math.min(current, target)} max={target} aria-label={t('questProgressAria', { title: quest.title })} />
          </button>
        </li>;
      })}
    </ul> : <p>{t(account ? 'questEmptyMember' : 'questEmptyGuest')}</p>}
    {quests.length > shown.length && <button type="button" className="quest-tracker-more" onClick={() => engine?.openQuestLog('active')}>{t('questMore', { count: quests.length - shown.length })}</button>}
  </aside>;
}
