import { useEffect, useState, useSyncExternalStore } from 'react';
import { useUi, toast } from '../game/ui.js';
import { mainStory, farmingGuide, stepProgressView } from '../game/mainStory.js';
import { itemsOf } from '../data/catalog.js';
import ContentPassport from './ContentPassport.jsx';
import BusinessPanel from './BusinessPanel.jsx';
import FinalePanel from './FinalePanel.jsx';
import { finaleEnding } from '../game/finaleEnding.js';
import { playsFinaleAfter } from '../game/finaleReel.js';

const GUIDE_LABEL = {
  ARRIVE_GWANGHWAMUN: '김싸피와 이야기하기', REUNION_TALK: '김싸피와 옛날 이야기', TOUR_GWANGHWAMUN: '경복궁 한 바퀴 안내 보기',
  OPEN_MAP: '큰 지도 열기', TALK_TO_LOCAL: '주민에게 말 걸기', SUBWAY_RIDE: '시청역에서 2호선 타기',
  LEARN_CONTROLS: '연습 시작', DISCOVER_FIRST_PLACE: '탐험 지도 열기',
  EARN_FIRST_BELL: '일거리 찾아보기', TRY_DELIVERY: '보리에게 길 안내', MEET_YUNA: '강남역으로 길 안내', TRY_MINIGAME: '미니게임 찾기',
  TRY_FISHING: '가까운 낚시터로 길 안내', TRY_FARMING: '농장섬 가는 길', FARM_HARVEST: '농장 빌딩 길 안내', SELL_AT_BOOTH: '농부의마켓 길 안내',
  WALKING_CHALLENGE: '다음 체크포인트 길 안내',
  GET_DRIVING_LICENSE: '면허 시험', COMPLETE_FIRST_RACE: '레이싱 센터', SAVE_FOR_FIRST_CAR: '일거리 찾아보기', RECEIVE_FIRST_VEHICLE: '자동차 매장 길 안내',
  SETTLE_UPKEEP: '이번 주 유지비 내기',
  CONSULT_REALTOR: '몽실 사장에게 가기', BUY_FIRST_HOME: '부동산 찾아가기', PLACE_FIRST_FURNITURE: '논현 가구점 길 안내',
  BUILD_NPC_AFFECTION: '주민 부탁 확인', TRY_TEAM_SPORT: '오리배 선착장 길 안내',
  FULFILL_NPC_COMMISSION: '주민 의뢰 확인', COMBINE_CLUES: '단서 조합', CLUE_JAMSIL: '러버덕으로 길 안내', EXPLORE_FINAL_LANDMARK: '러버덕으로 길 안내',
};

const FURNITURE_IDS = itemsOf('furniture').map((it) => it.id);

export default function MainStoryCard({ engine }) {
  const [collapsed, setCollapsed] = useState(true);
  const [sideExpanded, setSideExpanded] = useState(false);
  const snapshot = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const tutorial = useUi((s) => s.tutorial);
  const covered = useUi((s) => !!s.dialog || !!s.garage || !!s.phone || !!s.shop || !!s.mapBig);
  const atHome = useUi((s) => !!s.home);
  const hasFurniture = useUi((s) => FURNITURE_IDS.some((id) => (s.player?.inventory?.[id] || 0) > 0)); // 가구점에서 산 가구가 있으면 집으로 안내
  useEffect(() => {
    if (snapshot?.walletRefreshVersion) void engine?.refreshWallet?.().catch(() => {});
  }, [engine, snapshot?.walletRefreshVersion]);
  useEffect(() => { setSideExpanded(false); }, [snapshot?.currentStep, snapshot?.sideMissions?.[0]?.code]);
  if (!snapshot?.enabled || tutorial) return null;
  if (!snapshot.enrolled) return null;
  const mission = mainStory.mission();
  const farm = farmingGuide(snapshot); // 4/4 농사: 지금 세부 단계 자리로 안내 (우편함 → 부동산 → 농장 상점 → 농장 빌딩)
  const act = async () => {
    if (farm) return engine?.guideMainStoryJob?.(farm.kind);
    if (snapshot.currentStep === 'ARRIVE_GWANGHWAMUN') return engine?.startMainStory?.();
    if (snapshot.currentStep === 'REUNION_TALK') return engine?.openReunion?.('story');
    if (snapshot.currentStep === 'TOUR_GWANGHWAMUN') return engine?.showGyeongbokLapGuide?.();
    if (snapshot.currentStep === 'OPEN_MAP') return engine?.toggleMap?.();
    if (snapshot.currentStep === 'TALK_TO_LOCAL') return engine?.openStoryRemiGuide?.();
    if (snapshot.currentStep === 'SUBWAY_RIDE') return engine?.guideMainStoryJob?.('subway');
    if (snapshot.currentStep === 'LEARN_CONTROLS') return engine?.tutorialRestart?.();
    const jobs = { TRY_DELIVERY: 'delivery', MEET_YUNA: 'gangnam', TRY_MINIGAME: 'minigame', TRY_FISHING: mainStory.fishCaught ? 'fishing' : 'fishing_spot', TRY_FARMING: 'farming', FARM_HARVEST: 'farm_harvest', SELL_AT_BOOTH: 'market_booth', TRY_TEAM_SPORT: 'duckboat' };
    if (jobs[snapshot.currentStep]) return engine?.guideMainStoryJob?.(jobs[snapshot.currentStep]);
    if (snapshot.currentStep === 'WALKING_CHALLENGE') return engine?.mainStoryWalkingChallenge?.();
    if (snapshot.currentStep === 'RECEIVE_FIRST_VEHICLE') return engine?.guideMainStoryJob?.('car_dealer');
    if (snapshot.currentStep === 'GET_DRIVING_LICENSE') return engine?.licenseTest?.();
    if (snapshot.currentStep === 'COMBINE_CLUES') return mainStory.combineClues().catch((e) => toast(e?.message || '단서를 조합하지 못했어요. 잠시 뒤 다시 해 주세요.'));
    if (['CLUE_JAMSIL', 'EXPLORE_FINAL_LANDMARK'].includes(snapshot.currentStep)) return engine?.guideMainStoryJob?.('rubber_duck');
    if (snapshot.currentStep === 'COMPLETE_FIRST_RACE') return engine?.openRacingCenter?.();
    if (['DISCOVER_FIRST_PLACE', 'EARN_FIRST_BELL', 'SAVE_FOR_FIRST_CAR'].includes(snapshot.currentStep)) return engine?.toggleMap?.();
    if (snapshot.currentStep === 'SETTLE_UPKEEP') return payUpkeep();
    if (snapshot.currentStep === 'BUY_FIRST_HOME') return engine?.openRealty?.();
    if (snapshot.currentStep === 'CONSULT_REALTOR') return engine?.guideMainStoryJob?.('realtor');
    if (snapshot.currentStep === 'PLACE_FIRST_FURNITURE') return atHome ? engine?.homeEdit?.() : hasFurniture ? engine?.openHome?.() : engine?.guideMainStoryJob?.('furniture_shop');
    if (['BUILD_NPC_AFFECTION', 'FULFILL_NPC_COMMISSION'].includes(snapshot.currentStep)) return engine?.openNpcNotebook?.();
  };
  // 유지비는 이번 주에 한 번: 이미 냈으면 버튼 대신 진행률 안내만 (잔액이 모자라면 일거리로 더 벌고 다음 주에)
  const payUpkeep = async () => {
    try {
      const paid = await mainStory.settleUpkeep();
      void engine?.refreshWallet?.().catch(() => {});
      toast(`이번 주 유지비 ${Number(paid?.total || 0).toLocaleString()}냥을 냈어요.`);
    } catch (e) { toast(e?.message || '유지비를 내지 못했어요. 잠시 뒤 다시 해 주세요.'); }
  };
  const progress = stepProgressView(snapshot);
  const paused = snapshot.status === 'PAUSED';
  const actionable = !paused && !!GUIDE_LABEL[snapshot.currentStep] && !(snapshot.currentStep === 'SETTLE_UPKEEP' && snapshot.stepProgress?.settled);
  const label = snapshot.currentStep === 'TRY_FISHING' && mainStory.fishCaught ? '노량진으로 길 안내'
    : snapshot.currentStep === 'PLACE_FIRST_FURNITURE' ? (atHome ? '가구 배치하기' : hasFurniture ? '우리 집 가기' : GUIDE_LABEL.PLACE_FIRST_FURNITURE) : GUIDE_LABEL[snapshot.currentStep];
  return <>
    {snapshot.celebration && <PhaseCelebration key={snapshot.celebration.chapter} celebration={snapshot.celebration} onClose={() => acknowledgeAndMaybeFinale(snapshot.celebration.chapter)} />}
    {!covered && <aside className={`tutorial-card main-story-card${collapsed ? ' collapsed' : ''}`} aria-live="polite" aria-label="서울쥐 메인 스토리">
    <div className="main-story-card-head">
      <div className="main-story-card-summary">
        <span>메인 미션 · {snapshot.status === 'COMPLETED' ? 6 : Math.min(snapshot.currentChapter - 1, 5)}/6</span>
        <strong>{mission.title}</strong>
      </div>
      <button type="button" className="main-story-card-toggle" aria-expanded={!collapsed} aria-controls="main-story-card-content" onClick={() => setCollapsed((value) => !value)}>
        {collapsed ? '자세히' : '접기'}
      </button>
    </div>
    {!collapsed && <div id="main-story-card-content">
    <ol className="main-story-phases">
      {snapshot.phases.map((phase) => <li key={phase.code} className={phase.status.toLowerCase()} aria-current={phase.status === 'ACTIVE' ? 'step' : undefined}>
        <span>{phase.status === 'COMPLETED' ? '✓' : phase.chapter}</span>{phase.title}
      </li>)}
    </ol>
    <section className="main-story-objective" aria-label="현재 메인 스토리 목표"
      title={snapshot.currentStep === 'CONSULT_REALTOR' ? '더블클릭하면 몽실 사장에게 길 안내' : undefined}
      onDoubleClick={snapshot.currentStep === 'CONSULT_REALTOR' ? () => void act() : undefined}>
      <span>{paused ? `⏸ 잠시 멈춤 · ${mission.eyebrow}` : mission.eyebrow}</span>
      <strong>{mission.title}</strong>
      <p>{mission.objective}</p>
      <small>{mission.reminder}</small>
      {progress && <div className="main-story-progress" role="group" aria-label={progress.label}>
        <span>{progress.label} <b>{progress.current} / {progress.target}냥</b></span>
        <progress max={1} value={progress.ratio} aria-valuetext={`${progress.current} / ${progress.target}냥`} />
        {progress.note && <small>{progress.note}</small>}
      </div>}
    </section>
    {paused && <div className="tutorial-actions">
      <button type="button" className="btn green" onClick={() => void mainStory.resume().catch(() => {})}>이어서 진행하기</button>
    </div>}
    {!paused && mission.farming.length > 0 && <StoryChecklist mission={mission} items={mission.farming} label="농사 순서" />}
    {!paused && mission.walking.length > 0 && <StoryChecklist mission={mission} items={mission.walking} label="두 발 레이스 경로" />}
    {!paused && mission.checklist.length > 0 && <StoryChecklist mission={mission} />}
    {!paused && mission.sideMission && <section className={`main-story-side ${mission.sideMission.status.toLowerCase()}${sideExpanded ? ' expanded' : ''}`} aria-label="숨은 메인 미션">
      <button type="button" className="main-story-side-toggle" aria-expanded={sideExpanded} onClick={() => setSideExpanded((value) => !value)}>
        <span>✨ 숨은 미션</span><strong>{sideExpanded ? mission.sideMission.title : '클릭해서 단서 확인'}</strong><i aria-hidden="true">{sideExpanded ? '▲' : '▼'}</i>
      </button>
      {sideExpanded && <div className="main-story-side-detail"><p>{mission.sideMission.objective}</p>
        {mission.sideMission.status === 'COMPLETED'
          ? <small>완료 · 보너스 {mission.sideMission.rewardCoins.toLocaleString()}냥</small>
          : <button type="button" className="btn" onClick={() => { setCollapsed(true); void engine?.guideMainStoryJob?.('casino'); }}>단서 따라가기</button>}
      </div>}
    </section>}
    {snapshot.status === 'COMPLETED' && <div className="main-story-unlocks">
      <span>🔓 비밀 창작 작업실</span><span>🎤 데모데이 참가 가능</span>
      <button type="button" className="btn green" onClick={() => engine?.openGarage?.('create')}>작업실 열기</button>
      <button type="button" className="btn" onClick={() => { setCollapsed(true); void finaleEnding.replay(); }}>🎬 피날레 다시 보기</button>
    </div>}
    <ContentPassport refreshKey={`${snapshot.status}:${snapshot.currentStep}:${snapshot.completedSteps?.length || 0}:${snapshot.coinBalance}`}
      onGuide={(kind) => { setCollapsed(true); void engine?.guideMainStoryJob?.(kind); }} />
    {snapshot.status === 'COMPLETED' && <BusinessPanel refreshKey={`${snapshot.status}:${snapshot.coinBalance}`} />}
    {snapshot.status === 'COMPLETED' && <FinalePanel refreshKey={`${snapshot.status}:${snapshot.coinBalance}`} />}
    {actionable && <div className="tutorial-actions">
      {actionable && <button type="button" className="btn green" onClick={() => { setCollapsed(true); void act(); }}>{farm?.label || label}</button>}
    </div>}
    </div>}
    </aside>}
  </>;
}

/** 장 끝 폰 보고 확인. 마지막 장(6장)을 확인하면 피날레 5초 애니메이션을 튼다 (1101 #22) */
export async function acknowledgeAndMaybeFinale(chapter, story = mainStory, finale = finaleEnding) {
  const result = await story.acknowledgeCompletion();
  if (playsFinaleAfter(chapter)) void finale.playStory();
  return result;
}

export function PhaseCelebration({ celebration, onClose }) {
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState('');
  const [showUnlocks, setShowUnlocks] = useState(false);
  const confirm = async () => {
    if (busy) return;
    setBusy(true); setDismissed(true); setError('');
    try { await onClose(); }
    catch {
      setDismissed(false); setError('확인 내용을 저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.'); setBusy(false);
    }
  };
  if (dismissed) return null;
  // 장 끝 폰 보고: 김싸피가 폰으로 보낸 메시지 모양 (보상 · 다음 미션 · 확인 흐름은 그대로)
  return <div className="main-story-celebration" role="dialog" aria-modal="true" aria-labelledby="story-complete-title">
    <div className="main-story-celebration-card main-story-phone">
      <header className="main-story-phone-head">
        <span className="main-story-phone-avatar" aria-hidden="true">📱</span>
        <span><strong>김싸피</strong><small>방금 · 새 메시지</small></span>
      </header>
      <h2 id="story-complete-title">{celebration.title}</h2>
      <ul className="main-story-phone-chat" aria-label="김싸피 메시지">
        {(celebration.phone || []).map((line) => <li key={line}>{line}</li>)}
      </ul>
      <div className="main-story-reward-list" aria-label="받은 보상">
        {celebration.rewards.length > 0
          ? celebration.rewards.map((reward) => <strong key={reward}>{reward}</strong>)
          : <strong>별도로 지급되는 아이템 보상은 없어요.</strong>}
      </div>
      {celebration.treasure && <p className="main-story-treasure-note">🗝️ {celebration.treasure.name} — {celebration.treasure.description}</p>}
      <section>
        <span>다음 메인 미션</span>
        <h3>{celebration.next}</h3>
        <p>{celebration.nextDescription}</p>
      </section>
      {celebration.unlocks.length > 0 && <div className="main-story-unlock-preview">
        <button type="button" className="main-story-unlock-toggle" aria-expanded={showUnlocks} aria-controls={`story-unlocks-${celebration.chapter}`} onClick={() => setShowUnlocks((open) => !open)}>
          <span aria-hidden="true">{showUnlocks ? '▾' : '▸'}</span> 동글스울에서 앞으로 즐길 수 있는 콘텐츠
        </button>
        {showUnlocks && <ul id={`story-unlocks-${celebration.chapter}`} aria-label="앞으로 즐길 수 있는 큰 카테고리">
          {celebration.unlocks.map((item) => <li key={item}>{item}</li>)}
        </ul>}
      </div>}
      {error && <p className="main-story-celebration-error" role="alert">{error}</p>}
      <button type="button" className="btn green" disabled={busy} onClick={() => void confirm()}>{busy ? '저장하는 중…' : '보상 받고 다음 단계 시작'}</button>
    </div>
  </div>;
}

function StoryChecklist({ mission, items = mission.checklist, label = '진행 체크리스트' }) {
  const walking = label === '두 발 레이스 경로';
  return <ol className={`main-story-jobs${walking ? ' main-story-walking' : ''}`} aria-label={`${mission.eyebrow} ${label}`}>
    {items.map(({ code, label, number, done, active }) => <li key={code} className={done ? 'done' : active ? 'active' : ''} aria-current={active ? 'step' : undefined}>
      <span>{done ? '✓' : number}</span>{label}
    </li>)}
  </ol>;
}
