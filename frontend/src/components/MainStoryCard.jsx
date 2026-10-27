import { useSyncExternalStore } from 'react';
import { useUi } from '../game/ui.js';
import { mainStory } from '../game/mainStory.js';

const GUIDE_LABEL = {
  ARRIVE_GWANGHWAMUN: '김싸피와 이야기하기', TOUR_GWANGHWAMUN: '광화문 한 바퀴', RETURN_AFTER_TOUR: '김싸피에게 보고',
  OPEN_MAP: '큰 지도 열기', RETURN_AFTER_MAP: '김싸피에게 보고', TALK_TO_LOCAL: '주민에게 말 걸기', RETURN_AFTER_LOCAL: '김싸피에게 보고',
  LEARN_CONTROLS: '연습 시작', DISCOVER_FIRST_PLACE: '탐험 지도 열기', RETURN_WITH_DISCOVERY: '김싸피에게 보고',
  EARN_FIRST_BELL: '일거리 찾아보기', GET_DRIVING_LICENSE: '면허 발급', COMPLETE_FIRST_RACE: '레이싱 센터',
  BUY_FIRST_HOME: '부동산 찾아가기', PLACE_FIRST_FURNITURE: '가구 배치하기', INVITE_NPC_HOME: '집 초대하기',
  BUILD_NPC_AFFECTION: '주민 부탁 확인', CREATE_2D_DESIGN: '창작 시작', USE_CREATION: '내 창작품 보기',
  FULFILL_NPC_COMMISSION: '주민 의뢰 확인', COMBINE_CLUES: '단서 조합', EXPLORE_FINAL_LANDMARK: '명소 지도 열기',
};

export default function MainStoryCard({ engine }) {
  const snapshot = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const tutorial = useUi((s) => s.tutorial);
  const following = useUi((s) => s.mainStoryFollowing !== false);
  const covered = useUi((s) => !!s.dialog || !!s.garage || !!s.phone || !!s.shop || !!s.mapBig);
  if (!snapshot?.enabled || tutorial || covered) return null;
  if (!snapshot.enrolled) return null;
  const act = async () => {
    if (snapshot.currentStep === 'ARRIVE_GWANGHWAMUN') return engine?.startMainStory?.();
    if (['RETURN_AFTER_TOUR', 'RETURN_AFTER_MAP', 'RETURN_AFTER_LOCAL', 'RETURN_WITH_DISCOVERY'].includes(snapshot.currentStep)) return engine?.startMainStory?.();
    if (snapshot.currentStep === 'TOUR_GWANGHWAMUN') return engine?.toggleMap?.();
    if (snapshot.currentStep === 'OPEN_MAP') return engine?.toggleMap?.();
    if (snapshot.currentStep === 'TALK_TO_LOCAL') return engine?.openNpcNotebook?.();
    if (snapshot.currentStep === 'LEARN_CONTROLS') return engine?.tutorialRestart?.();
    if (snapshot.currentStep === 'GET_DRIVING_LICENSE') return mainStory.license();
    if (snapshot.currentStep === 'COMBINE_CLUES') return mainStory.combineClues();
    if (snapshot.currentStep === 'COMPLETE_FIRST_RACE') return engine?.openRacingCenter?.();
    if (['DISCOVER_FIRST_PLACE', 'EARN_FIRST_BELL', 'EXPLORE_FINAL_LANDMARK'].includes(snapshot.currentStep)) return engine?.toggleMap?.();
    if (snapshot.currentStep === 'BUY_FIRST_HOME') return engine?.openRealty?.();
    if (snapshot.currentStep === 'PLACE_FIRST_FURNITURE') return engine?.homeEdit?.();
    if (snapshot.currentStep === 'INVITE_NPC_HOME') return engine?.openHomeInvite?.('make');
    if (['BUILD_NPC_AFFECTION', 'FULFILL_NPC_COMMISSION'].includes(snapshot.currentStep)) return engine?.openNpcNotebook?.();
    if (snapshot.currentChapter === 5) return engine?.openGarage?.('create');
  };
  const actionable = !!GUIDE_LABEL[snapshot.currentStep];
  const canChooseCompanion = snapshot.status === 'ACTIVE' && snapshot.currentChapter === 1;
  return <aside className="tutorial-card main-story-card" aria-live="polite" aria-label="서울쥐 메인 스토리">
    <p className="tutorial-progress">서울쥐 메인 스토리 · 보물 {snapshot.status === 'COMPLETED' ? 6 : Math.min(snapshot.currentChapter - 1, 5)}/6</p>
    <ol className="main-story-phases">
      {snapshot.phases.map((phase) => <li key={phase.code} className={phase.status.toLowerCase()} aria-current={phase.status === 'ACTIVE' ? 'step' : undefined}>
        <span>{phase.status === 'COMPLETED' ? '✓' : phase.chapter}</span>{phase.title}
      </li>)}
    </ol>
    <p className="tutorial-text main-story-objective"><b>지금 할 일</b><br />{mainStory.objective()}</p>
    {snapshot.status === 'COMPLETED' && <div className="main-story-unlocks">
      <span>🔓 비밀 창작 작업실</span><span>🎤 데모데이 참가 가능</span>
      <button type="button" className="btn green" onClick={() => engine?.openGarage?.('create')}>작업실 열기</button>
    </div>}
    {(actionable || canChooseCompanion) && <div className="tutorial-actions">
      {actionable && <button type="button" className="btn green" onClick={() => void act()}>{GUIDE_LABEL[snapshot.currentStep]}</button>}
      {canChooseCompanion && <button type="button" className="btn" onClick={() => engine?.setKimssafyFollow?.(!following)}>
        {following ? '김싸피 동행 그만' : '김싸피 다시 불러오기'}
      </button>}
    </div>}
  </aside>;
}
