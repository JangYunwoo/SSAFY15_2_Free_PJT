import { useUi } from '../game/ui.js';
import { FRUIT_QUEST } from '../api/questApi.js';

export default function QuestTracker({ engine }) {
  const fruit = useUi((s) => s.quest);
  const stories = useUi((s) => s.storyQuests || []);
  const account = useUi((s) => s.account);
  const quests = [fruit && { ...fruit, code: FRUIT_QUEST, icon: '🍎', next: fruit.status === 'READY_TO_CLAIM' ? '보리에게 돌아가 보상 받기' : '과일을 모아 보리에게 가져가기' },
    ...stories.map((quest) => ({ ...quest, icon: '🧭' }))].filter(Boolean)
    .sort((a, b) => Number(a.status === 'READY_TO_CLAIM') - Number(b.status === 'READY_TO_CLAIM'));
  return <aside className="quest-tracker" aria-label="받은 퀘스트 요약">
    <button type="button" className="quest-tracker-head" onClick={() => engine?.openQuestLog('active')}>
      <b>📖 받은 퀘스트 <small>{quests.length}</small></b><span>전체 보기 ›</span>
    </button>
    {quests.length ? <ul>{quests.slice(0, 3).map((quest) => {
      const ready = quest.status === 'READY_TO_CLAIM';
      const target = Math.max(1, Number(quest.target) || 1), current = Math.max(0, Number(quest.current) || 0);
      return <li key={quest.code}>
        <button type="button" className={`quest-tracker-item${ready ? ' ready' : ''}`} onClick={() => engine?.openQuestLog('active', quest.code)}>
          <span className={`quest-kind ${(quest.repeatType || 'ONCE').toLowerCase()}`}>{quest.repeatType === 'DAILY' ? '일일' : quest.repeatType === 'UNLIMITED' ? '반복' : '일반'}</span>
          <span className="quest-tracker-title"><b title={quest.title}>{quest.icon} {quest.title}</b><strong>{ready ? '보상 받기' : `${current}/${target}`}</strong></span>
          <span className="quest-tracker-goal" title={quest.next}>{quest.next || '목표를 완료해 주세요'}</span>
          <progress value={Math.min(current, target)} max={target} aria-label={`${quest.title} 진행도`} />
        </button>
      </li>;
    })}</ul> : <p>{account ? '아직 받은 퀘스트가 없어요. 주민에게 말을 걸어보세요.' : '로그인하고 주민에게 퀘스트를 받아보세요.'}</p>}
    {quests.length > 3 && <button type="button" className="quest-tracker-more" onClick={() => engine?.openQuestLog('active')}>외 {quests.length - 3}개 퀘스트 보기</button>}
  </aside>;
}
