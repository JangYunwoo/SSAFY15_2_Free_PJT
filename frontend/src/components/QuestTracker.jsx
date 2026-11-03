import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { FRUIT_QUEST } from '../api/questApi.js';

// 오른쪽 위 받은 퀘스트 요약 (최대 3개)
//  - 보상 대기(목표 달성)는 맨 위로 · 방금 목표를 채운 줄은 잠깐 반짝임 (just-ready)
//  - 방금 보상을 받은 퀘스트는 ✓ 완료 줄로 잠깐 남았다가 접힘 (ui.questDone · QuestComplete.jsx 와 같은 시간)
const READY_FLASH_MS = 2400;

export default function QuestTracker({ engine }) {
  const fruit = useUi((s) => s.quest);
  const stories = useUi((s) => s.storyQuests || []);
  const requests = useUi((s) => s.npcRequests || []); // 받은 주민 부탁 (수락한 [부탁 있어?])
  const account = useUi((s) => s.account);
  const done = useUi((s) => s.questDone);
  const quests = [fruit && { ...fruit, code: FRUIT_QUEST, icon: '🍎', next: fruit.status === 'READY_TO_CLAIM' ? '보리에게 돌아가 보상 받기' : '과일을 모아 보리에게 가져가기' },
    ...stories.map((quest) => ({ ...quest, icon: '🧭' })), ...requests].filter(Boolean)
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
  return <aside className="quest-tracker" aria-label="받은 퀘스트 요약">
    <button type="button" className="quest-tracker-head" onClick={() => engine?.openQuestLog('active')}>
      <b>📖 받은 퀘스트 <small>{quests.length}</small></b><span>전체 보기 ›</span>
    </button>
    {quests.length || finished ? <ul>
      {finished && <li key={`done:${finished.id}`} className="quest-tracker-done" role="status">
        <span className="quest-tracker-item done">
          <span className="quest-tracker-title"><b title={finished.title}><i className="quest-check" aria-hidden="true">✓</i>{finished.title}</b><strong>+{finished.coins.toLocaleString()}냥</strong></span>
          <span className="quest-tracker-goal">퀘스트 완료!</span>
          <progress value={1} max={1} aria-label={`${finished.title} 완료`} />
        </span>
      </li>}
      {shown.map((quest) => {
        const ready = quest.status === 'READY_TO_CLAIM';
        const target = Math.max(1, Number(quest.target) || 1), current = Math.max(0, Number(quest.current) || 0);
        return <li key={quest.code}>
          <button type="button" className={`quest-tracker-item${ready ? ' ready' : ''}${flash.has(quest.code) ? ' just-ready' : ''}`} onClick={() => engine?.openQuestLog('active', quest.code)}>
            <span className={`quest-kind ${(quest.repeatType || 'ONCE').toLowerCase()}`}>{quest.npc ? '부탁' : quest.repeatType === 'DAILY' ? '일일' : quest.repeatType === 'UNLIMITED' ? '반복' : '일반'}</span>
            <span className="quest-tracker-title"><b title={quest.title}>{quest.icon} {quest.title}</b><strong>{ready ? (quest.npc ? '✅ 알려 주기' : '🎁 보상 받기') : `${current}/${target}`}</strong></span>
            <span className="quest-tracker-goal" title={quest.next}>{quest.next || '목표를 완료해 주세요'}</span>
            <progress value={Math.min(current, target)} max={target} aria-label={`${quest.title} 진행도`} />
          </button>
        </li>;
      })}
    </ul> : <p>{account ? '아직 받은 퀘스트가 없어요. 주민에게 말을 걸어보세요.' : '로그인하고 주민에게 퀘스트를 받아보세요.'}</p>}
    {quests.length > shown.length && <button type="button" className="quest-tracker-more" onClick={() => engine?.openQuestLog('active')}>외 {quests.length - shown.length}개 퀘스트 보기</button>}
  </aside>;
}
