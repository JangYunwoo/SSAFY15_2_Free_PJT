import { useSyncExternalStore } from 'react';
import { useUi } from '../game/ui.js';
import { mainStory } from '../game/mainStory.js';

export default function MainStoryCard({ engine }) {
  const snapshot = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const tutorial = useUi((s) => s.tutorial);
  const covered = useUi((s) => !!s.dialog || !!s.garage || !!s.phone || !!s.shop || !!s.mapBig);
  if (!snapshot?.enabled || !snapshot.enrolled || tutorial || covered) return null;
  const act = async () => {
    if (snapshot.currentStep === 'LEARN_CONTROLS') return engine?.tutorialRestart?.();
    if (snapshot.currentStep === 'GET_DRIVING_LICENSE') return mainStory.license();
    if (snapshot.currentStep === 'COMBINE_CLUES') return mainStory.combineClues();
    if (snapshot.currentStep === 'COMPLETE_FIRST_RACE') return engine?.openRacingCenter?.();
    if (snapshot.currentChapter === 5) return engine?.openGarage?.('create');
  };
  const actionable = ['LEARN_CONTROLS', 'GET_DRIVING_LICENSE', 'COMBINE_CLUES', 'COMPLETE_FIRST_RACE'].includes(snapshot.currentStep) || snapshot.currentChapter === 5;
  return <aside className="tutorial-card main-story-card" aria-live="polite" aria-label="서울쥐 메인 스토리">
    <p className="tutorial-progress">서울쥐 메인 스토리 · 보물 {snapshot.status === 'COMPLETED' ? 6 : Math.min(snapshot.currentChapter - 1, 5)}/6</p>
    <ol className="main-story-phases">
      {snapshot.phases.map((phase) => <li key={phase.code} className={phase.status.toLowerCase()} aria-current={phase.status === 'ACTIVE' ? 'step' : undefined}>
        <span>{phase.status === 'COMPLETED' ? '✓' : phase.chapter}</span>{phase.title}
      </li>)}
    </ol>
    <p className="tutorial-text"><b>지금 할 일</b><br />{mainStory.objective()}</p>
    {snapshot.status === 'COMPLETED' && <div className="main-story-unlocks">
      <span>🔓 비밀 창작 작업실</span><span>🎤 데모데이 참가 가능</span>
      <button type="button" className="btn green" onClick={() => engine?.openGarage?.('create')}>작업실 열기</button>
    </div>}
    {actionable && <div className="tutorial-actions"><button type="button" className="btn green" onClick={() => void act()}>
      {snapshot.currentStep === 'COMBINE_CLUES' ? '단서 조합' : snapshot.currentStep === 'GET_DRIVING_LICENSE' ? '면허 발급' : snapshot.currentStep === 'COMPLETE_FIRST_RACE' ? '레이싱 센터' : snapshot.currentChapter === 5 ? '창작 시작' : '연습 시작'}
    </button></div>}
  </aside>;
}
