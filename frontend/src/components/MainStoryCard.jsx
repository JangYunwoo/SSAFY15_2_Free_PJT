import { useEffect, useState, useSyncExternalStore } from 'react';
import { useUi } from '../game/ui.js';
import { mainStory } from '../game/mainStory.js';

const GUIDE_LABEL = {
  ARRIVE_GWANGHWAMUN: '김싸피와 이야기하기', TOUR_GWANGHWAMUN: '광화문 한 바퀴', RETURN_AFTER_TOUR: '김싸피에게 보고',
  OPEN_MAP: '큰 지도 열기', RETURN_AFTER_MAP: '김싸피에게 보고', TALK_TO_LOCAL: '주민에게 말 걸기', RETURN_AFTER_LOCAL: '김싸피에게 보고',
  LEARN_CONTROLS: '연습 시작', DISCOVER_FIRST_PLACE: '탐험 지도 열기', RETURN_WITH_DISCOVERY: '김싸피에게 보고',
  EARN_FIRST_BELL: '일거리 찾아보기', TRY_DELIVERY: '보리에게 길 안내', TRY_MINIGAME: '미니게임 찾기',
  TRY_FISHING: '노량진으로 길 안내', TRY_FARMING: '농장섬 가는 길', CREATE_FIRST_VEHICLE: '자동차 그리기',
  EQUIP_FIRST_VEHICLE: '내 차 장착하기', GET_DRIVING_LICENSE: '면허 발급', COMPLETE_FIRST_RACE: '레이싱 센터',
  BUY_FIRST_HOME: '부동산 찾아가기', PLACE_FIRST_FURNITURE: '가구 배치하기', INVITE_NPC_HOME: '집 초대하기',
  BUILD_NPC_AFFECTION: '주민 부탁 확인', CREATE_2D_DESIGN: '창작 시작', USE_CREATION: '내 창작품 보기',
  FULFILL_NPC_COMMISSION: '주민 의뢰 확인', COMBINE_CLUES: '단서 조합', EXPLORE_FINAL_LANDMARK: '명소 지도 열기',
};

export default function MainStoryCard({ engine }) {
  const snapshot = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const tutorial = useUi((s) => s.tutorial);
  const following = useUi((s) => s.mainStoryFollowing !== false);
  const covered = useUi((s) => !!s.dialog || !!s.garage || !!s.phone || !!s.shop || !!s.mapBig);
  useEffect(() => {
    if (snapshot?.walletRefreshVersion) void engine?.refreshWallet?.().catch(() => {});
  }, [engine, snapshot?.walletRefreshVersion]);
  if (!snapshot?.enabled || tutorial) return null;
  if (!snapshot.enrolled) return null;
  const mission = mainStory.mission();
  const act = async () => {
    if (snapshot.currentStep === 'ARRIVE_GWANGHWAMUN') return engine?.startMainStory?.();
    if (['RETURN_AFTER_TOUR', 'RETURN_AFTER_MAP', 'RETURN_AFTER_LOCAL', 'RETURN_WITH_DISCOVERY'].includes(snapshot.currentStep)) return engine?.startMainStory?.();
    if (snapshot.currentStep === 'TOUR_GWANGHWAMUN') return engine?.toggleMap?.();
    if (snapshot.currentStep === 'OPEN_MAP') return engine?.toggleMap?.();
    if (snapshot.currentStep === 'TALK_TO_LOCAL') return engine?.openNpcNotebook?.();
    if (snapshot.currentStep === 'LEARN_CONTROLS') return engine?.tutorialRestart?.();
    const jobs = { TRY_DELIVERY: 'delivery', TRY_MINIGAME: 'minigame', TRY_FISHING: 'fishing', TRY_FARMING: 'farming' };
    if (jobs[snapshot.currentStep]) return engine?.guideMainStoryJob?.(jobs[snapshot.currentStep]);
    if (snapshot.currentStep === 'CREATE_FIRST_VEHICLE') return engine?.openGarage?.('create');
    if (snapshot.currentStep === 'EQUIP_FIRST_VEHICLE') return engine?.openGarage?.('mine');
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
  return <>
    {snapshot.celebration && <PhaseCelebration key={snapshot.celebration.chapter} celebration={snapshot.celebration} onClose={() => mainStory.acknowledgeCompletion()} />}
    {!covered && <aside className="tutorial-card main-story-card" aria-live="polite" aria-label="서울쥐 메인 스토리">
    <p className="tutorial-progress">서울쥐 메인 스토리 · 보물 {snapshot.status === 'COMPLETED' ? 6 : Math.min(snapshot.currentChapter - 1, 5)}/6</p>
    <ol className="main-story-phases">
      {snapshot.phases.map((phase) => <li key={phase.code} className={phase.status.toLowerCase()} aria-current={phase.status === 'ACTIVE' ? 'step' : undefined}>
        <span>{phase.status === 'COMPLETED' ? '✓' : phase.chapter}</span>{phase.title}
      </li>)}
    </ol>
    <section className="main-story-objective" aria-label="현재 메인 스토리 목표">
      <span>{mission.eyebrow}</span>
      <strong>{mission.title}</strong>
      <p>{mission.objective}</p>
      <small>{mission.reminder}</small>
    </section>
    {snapshot.currentChapter === 2 && <LivelihoodProgress snapshot={snapshot} />}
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
    </aside>}
  </>;
}

export function PhaseCelebration({ celebration, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { await onClose(); }
    catch { setError('확인 내용을 저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.'); setBusy(false); }
  };
  return <div className="main-story-celebration" role="dialog" aria-modal="true" aria-labelledby="story-complete-title">
    <div className="main-story-celebration-card">
      <span className="main-story-celebration-kicker">MISSION COMPLETE</span>
      <h2 id="story-complete-title">{celebration.title}</h2>
      <p>{celebration.message}</p>
      <div className="main-story-reward-list" aria-label="받은 보상">
        {celebration.rewards.length > 0
          ? celebration.rewards.map((reward) => <strong key={reward}>{reward}</strong>)
          : <strong>별도로 지급되는 아이템 보상은 없어요.</strong>}
      </div>
      <section>
        <span>다음 메인 미션</span>
        <h3>{celebration.next}</h3>
        <p>{celebration.nextDescription}</p>
      </section>
      {celebration.unlocks.length > 0 && <details>
        <summary>서울섬에서 앞으로 즐길 수 있는 콘텐츠</summary>
        <ul>{celebration.unlocks.map((item) => <li key={item}>{item}</li>)}</ul>
      </details>}
      {error && <p className="main-story-celebration-error" role="alert">{error}</p>}
      <button type="button" className="btn green" disabled={busy} onClick={() => void confirm()}>{busy ? '저장하는 중…' : '보상 받고 다음 단계 시작'}</button>
    </div>
  </div>;
}

const LIVELIHOODS = [['TRY_DELIVERY', '배달'], ['TRY_MINIGAME', '미니게임'], ['TRY_FISHING', '낚시'], ['TRY_FARMING', '농사']];
function LivelihoodProgress({ snapshot }) {
  const done = new Set(snapshot.completedSteps.map((step) => step.stepCode));
  return <ol className="main-story-jobs" aria-label="먹고살기 체험 진행">
    {LIVELIHOODS.map(([code, label], index) => <li key={code} className={done.has(code) ? 'done' : snapshot.currentStep === code ? 'active' : ''}>
      <span>{done.has(code) ? '✓' : index + 1}</span>{label}
    </li>)}
  </ol>;
}
