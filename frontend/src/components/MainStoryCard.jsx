import { useEffect, useState, useSyncExternalStore } from 'react';
import { ui, useUi, toast, questCompleted } from '../game/ui.js';
import { mainStory, farmingGuide, stepProgressView, doneRangeText } from '../game/mainStory.js';
import { itemsOf } from '../data/catalog.js';
import { ContentPassportPanel, usePassport } from './ContentPassport.jsx';
import BusinessPanel from './BusinessPanel.jsx';
import { useFinale } from './FinalePanel.jsx';
import { PostStoryMission, conditionDetail, postStoryView } from './PostStoryMission.jsx';
import { finaleEnding } from '../game/finaleEnding.js';
import { playsFinaleAfter } from '../game/finaleReel.js';
import { sfx } from '../game/sfx.js';
import { requestMarkNames } from '../game/requestMarks.js';

const GUIDE_LABEL = {
  ARRIVE_GWANGHWAMUN: '김싸피와 이야기하기', REUNION_TALK: '김싸피와 옛날 이야기', TOUR_GWANGHWAMUN: '경복궁 한 바퀴 안내 보기',
  OPEN_MAP: '큰 지도 열기', WALK_TO_HONGDAE: '홍대로 걸어서 길 안내', EXPLORE_HONGDAE: '다음 홍대 명소 길 안내', TALK_TO_LOCAL: '주민에게 말 걸기', SUBWAY_RIDE: '시청역에서 2호선 타기',
  RIDE_TO_BORI: '가까운 역으로 길 안내',
  CREATE_STARTER_VEHICLE: '차고에서 첫 자동차 만들기',
  LEARN_CONTROLS: '연습 시작', DISCOVER_FIRST_PLACE: '탐험 지도 열기',
  EARN_FIRST_BELL: '일거리 찾아보기', TRY_DELIVERY: '보리에게 길 안내', MEET_YUNA: '강남역으로 길 안내', TRY_MINIGAME: '미니게임 찾기',
  TRY_FISHING: '가까운 낚시터로 길 안내', TRY_FARMING: '농장섬 가는 길', FARM_HARVEST: '농장 빌딩 길 안내', SELL_AT_BOOTH: '농부의마켓 길 안내',
  WALKING_CHALLENGE: '다음 체크포인트 길 안내',
  GET_DRIVING_LICENSE: '면허 시험', COMPLETE_FIRST_RACE: '레이싱 센터 (일반전)', COMPLETE_ITEM_RACE: '레이싱 센터 (아이템전)', SAVE_FOR_FIRST_CAR: '일거리 찾아보기', RECEIVE_FIRST_VEHICLE: '차고에서 첫 차 그리기',
  SETTLE_UPKEEP: '이번 주 유지비 내기',
  CONSULT_REALTOR: '몽실 사장에게 가기', BUY_FIRST_HOME: '부동산 찾아가기', PLACE_FIRST_FURNITURE: '논현 가구점 길 안내',
  BUILD_NPC_AFFECTION: '주민 부탁 확인', TRY_TEAM_SPORT: '오리배 선착장 길 안내',
  FULFILL_NPC_COMMISSION: '주민 부탁 확인', COMBINE_CLUES: '단서 조합', CLUE_JAMSIL: '러버덕으로 길 안내', EXPLORE_FINAL_LANDMARK: '러버덕으로 길 안내',
};

const FURNITURE_IDS = itemsOf('furniture').map((it) => it.id);

export default function MainStoryCard({ engine }) {
  const [sideExpanded, setSideExpanded] = useState(false);
  // 여권은 메뉴에서 연다 (카드 머리 버튼은 번잡해서 뺌) — 열리면 카드를 펼친다
  const passportOpen = useUi((s) => s.passportOpen);
  const setPassportOpen = (open) => ui.set({ passportOpen: open ? Date.now() : 0 });
  const [textOpen, setTextOpen] = useState(false); // 설명은 3줄까지 · 눌러서 전체
  const [selected, setSelected] = useState(null); // 6장 이후: 고른 최종 조건 칩
  const snapshot = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const collapsed = !snapshot?.cardExpanded;
  const setCollapsed = (value) => mainStory.setCardExpanded(!value);
  const storyLoaded = !!snapshot;
  useEffect(() => { if (passportOpen && storyLoaded) mainStory.setCardExpanded(true); }, [passportOpen, storyLoaded]);
  const storyDone = snapshot?.status === 'COMPLETED';
  const progressKey = `${snapshot?.status}:${snapshot?.currentStep}:${snapshot?.completedSteps?.length || 0}:${snapshot?.coinBalance}`;
  const { passport, error: passportError } = usePassport(!!passportOpen, progressKey);
  const finale = useFinale(!!snapshot?.enabled && !!snapshot?.enrolled && storyDone, `${snapshot?.status}:${snapshot?.coinBalance}`);
  const tutorial = useUi((s) => s.tutorial);
  const requestMarks = useUi((s) => s.requestMarks); // 부탁 미션 중 할 일 있는 주민 (engine refreshRequestMarks, 1103)
  // 폰 · 폰에서 여는 창(주민 수첩 · 퀘스트 수첩 · 가방 · 부동산 · 방명록 …)이 열려 있으면 미션 카드를 숨겨 그 창이 맨 위에 보이게
  const covered = useUi((s) => !!s.dialog || !!s.garage || !!s.phone || !!s.shop || !!s.mapBig
    || !!s.npcBook || !!s.questLog || !!s.bag || !!s.propertyPanel || !!s.homeInvite || !!s.guestbook || !!s.photo || !!s.npcLook);
  const atHome = useUi((s) => !!s.home);
  const hasFurniture = useUi((s) => FURNITURE_IDS.some((id) => (s.player?.inventory?.[id] || 0) > 0)); // 가구점에서 산 가구가 있으면 집으로 안내
  useEffect(() => {
    if (snapshot?.walletRefreshVersion) void engine?.refreshWallet?.().catch(() => {});
  }, [engine, snapshot?.walletRefreshVersion]);
  useEffect(() => { setSideExpanded(false); }, [snapshot?.currentStep, snapshot?.sideMissions?.[0]?.code]);
  useEffect(() => { setTextOpen(false); setSelected(null); }, [snapshot?.currentStep, finale.data?.qualification?.act]);
  useEffect(() => { announceStepDone(snapshot?.stepDone); }, [snapshot?.stepDone]);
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
    if (snapshot.currentStep === 'WALK_TO_HONGDAE') return engine?.guideMainStoryJob?.('hongdae');
    if (snapshot.currentStep === 'EXPLORE_HONGDAE') return engine?.guideMainStoryJob?.('hongdae_spot');
    if (snapshot.currentStep === 'RIDE_TO_BORI') return engine?.guideMainStoryJob?.('subway_bori');
    if (snapshot.currentStep === 'CREATE_STARTER_VEHICLE') return engine?.guideMainStoryJob?.('garage_draw');
    if (snapshot.currentStep === 'LEARN_CONTROLS') return engine?.tutorialRestart?.();
    const jobs = { TRY_DELIVERY: 'delivery', MEET_YUNA: 'gangnam', TRY_MINIGAME: 'minigame', TRY_FISHING: mainStory.fishCaught ? 'fishing' : 'fishing_spot', TRY_FARMING: 'farming', FARM_HARVEST: 'farm_harvest', SELL_AT_BOOTH: 'market_booth', TRY_TEAM_SPORT: 'duckboat' };
    if (jobs[snapshot.currentStep]) return engine?.guideMainStoryJob?.(jobs[snapshot.currentStep]);
    if (snapshot.currentStep === 'WALKING_CHALLENGE') return engine?.mainStoryWalkingChallenge?.();
    if (snapshot.currentStep === 'RECEIVE_FIRST_VEHICLE') return engine?.guideMainStoryJob?.('garage_draw');
    if (snapshot.currentStep === 'GET_DRIVING_LICENSE') return engine?.licenseTest?.();
    if (snapshot.currentStep === 'COMBINE_CLUES') return mainStory.combineClues().catch((e) => toast(e?.message || '단서를 조합하지 못했어요. 잠시 뒤 다시 해 주세요.'));
    if (['CLUE_JAMSIL', 'EXPLORE_FINAL_LANDMARK'].includes(snapshot.currentStep)) return engine?.guideMainStoryJob?.('rubber_duck');
    if (['COMPLETE_FIRST_RACE', 'COMPLETE_ITEM_RACE'].includes(snapshot.currentStep)) return engine?.openRacingCenter?.();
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
  // 6장을 끝내면 완료된 장 · 완료 카드 대신 7막(서울의 부자가 되다)을 같은 모양으로 보여 준다 (서버 막 코드는 그대로)
  const post = storyDone ? postStoryView(finale.data) : null;
  const guide = (kind) => { setCollapsed(true); void engine?.guideMainStoryJob?.(kind); };
  const postAction = !post ? null : selected ? conditionDetail(finale.data, selected)?.action : post.stage === 2 ? null : post.action;
  const runPostAction = (action) => {
    if (action.kind === 'guide') return guide(action.guide);
    if (action.kind === 'panel' && action.panel === 'passport') return setPassportOpen(true);
    if (action.kind === 'panel') return setSelected('BUSINESS');
    if (action.kind === 'complete') return void finale.complete();
    if (action.kind === 'replay') return finale.replay();
  };
  const showBusiness = post && (post.stage === 2 || selected === 'BUSINESS');
  const sideSection = !paused && mission.sideMission && <section className={`main-story-side ${mission.sideMission.status.toLowerCase()}${sideExpanded ? ' expanded' : ''}`} aria-label="숨은 메인 미션">
      <button type="button" className="main-story-side-toggle" aria-expanded={sideExpanded} onClick={() => setSideExpanded((value) => !value)}>
        <span>✨ 숨은 미션</span><strong>{sideExpanded ? mission.sideMission.title : '클릭해서 단서 확인'}</strong><i aria-hidden="true">{sideExpanded ? '▲' : '▼'}</i>
      </button>
      {sideExpanded && <div className="main-story-side-detail"><p>{mission.sideMission.objective}</p>
        {mission.sideMission.status === 'COMPLETED'
          ? <small>완료 · 보너스 {mission.sideMission.rewardCoins.toLocaleString()}냥</small>
          : <button type="button" className="btn" onClick={() => { setCollapsed(true); void engine?.guideMainStoryJob?.('casino'); }}>단서 따라가기</button>}
      </div>}
    </section>;
  return <>
    {snapshot.celebration && <PhaseCelebration key={snapshot.celebration.chapter} celebration={snapshot.celebration} onClose={() => acknowledgeAndMaybeFinale(snapshot.celebration.chapter)} />}
    {!covered && <aside className={`tutorial-card main-story-card${collapsed ? ' collapsed' : ''}`} aria-live="polite" aria-label="서울쥐 메인 스토리">
    <div className="main-story-card-head">
      <div className="main-story-card-summary">
        {/* 지금 하고 있는 단계 번호 (아래 'N단계' · 진행 막대 주황 칸과 같은 수, 1102: 예전엔 끝낸 수라 1씩 어긋나 보였다) */}
        <span>메인 미션 · {post ? post.act : `${Math.min(Math.max(snapshot.currentChapter || 1, 1), 6)}/6`}</span>
        <strong>{post ? post.title : mission.title}</strong>
      </div>
      <div className="main-story-card-tools">
        <button type="button" className="main-story-card-toggle" aria-expanded={!collapsed} aria-controls="main-story-card-content" onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? '자세히' : '닫기'}
        </button>
      </div>
    </div>
    {!collapsed && <div id="main-story-card-content">
    {passportOpen ? <div className="content-passport-wrap">
      <ContentPassportPanel passport={passport} error={passportError} onGuide={guide} storyCompleted={storyDone} />
      <button type="button" className="main-story-detail-back" onClick={() => setPassportOpen(false)}>← 메인 미션으로</button>
    </div> : post ? <>
      <PostStoryMission view={post} data={finale.data} selected={selected} onSelect={setSelected} textOpen={textOpen} onText={() => setTextOpen((open) => !open)} />
      {showBusiness && <BusinessPanel refreshKey={`${snapshot.status}:${snapshot.coinBalance}`} onGuide={guide} />}
      {finale.message && <p role="status">{finale.message}</p>}
      {mission.sideMission?.status !== 'COMPLETED' && sideSection}
      <details className="main-story-past">
        <summary>지난 스토리 보기 · 1~6단계 완료</summary>
        <ul>{snapshot.phases.map((phase) => <li key={phase.code}>✓ {phase.chapter}단계 · {phase.title}</li>)}</ul>
        {mission.sideMission?.status === 'COMPLETED' && sideSection}
        <div className="main-story-unlocks">
          <span>🔓 비밀 창작 작업실</span><span>🎤 데모데이 참가 가능</span>
          <button type="button" className="btn green" onClick={() => engine?.openGarage?.('create')}>작업실 열기</button>
          <button type="button" className="btn" onClick={() => { setCollapsed(true); void finaleEnding.replay(); }}>🎬 피날레 다시 보기</button>
        </div>
      </details>
    </> : <>
    <PhaseBar phases={snapshot.phases} />
    <section className="main-story-objective" aria-label="현재 메인 스토리 목표"
      title={snapshot.currentStep === 'CONSULT_REALTOR' ? '더블클릭하면 몽실 사장에게 길 안내' : undefined}
      onDoubleClick={snapshot.currentStep === 'CONSULT_REALTOR' ? () => void act() : undefined}>
      <span>{paused ? `⏸ 잠시 멈춤 · ${mission.eyebrow}` : mission.eyebrow}</span>
      <strong>{mission.title}</strong>
      <p className={`main-story-objective-text${textOpen ? ' open' : ''}`} title={textOpen ? undefined : mission.objective} onClick={() => setTextOpen((open) => !open)}>{mission.objective}</p>
      <small>{mission.reminder}</small>
      {progress && <div className="main-story-progress" role="group" aria-label={progress.label}>
        <span>{progress.label} <b>{progress.current} / {progress.target}{progress.unit || '냥'}</b></span>
        <progress max={1} value={progress.ratio} aria-valuetext={`${progress.current} / ${progress.target}${progress.unit || '냥'}`} />
        {progress.note && <small>{progress.note}</small>}
      </div>}
      {!paused && REQUEST_STEPS.has(snapshot.currentStep) && <RequestHowTo marks={requestMarks} />}
    </section>
    {paused && <div className="tutorial-actions">
      <button type="button" className="btn green" onClick={() => void mainStory.resume().catch(() => {})}>이어서 진행하기</button>
    </div>}
    {!paused && mission.farming.length > 0 && <StoryChecklist mission={mission} items={mission.farming} label="농사 순서" showDone />}
    {!paused && mission.walking.length > 0 && <StoryChecklist mission={mission} items={mission.walking} label="두 발 레이스 경로" unit="번 지점" />}
    {!paused && mission.checklist.length > 0 && <StoryChecklist mission={mission} label="메인 단계" />}
    {sideSection}
    </>}
    {!passportOpen && !post && actionable && <div className="tutorial-actions">
      {actionable && <button type="button" className="btn green" onClick={() => void act()}>{farm?.label || label}</button>}
    </div>}
    {!passportOpen && postAction && <div className="tutorial-actions">
      <button type="button" className="btn green" disabled={finale.busy} onClick={() => runPostAction(postAction)}>{postAction.label}</button>
    </div>}
    </div>}
    </aside>}
  </>;
}

/** 미션 하나를 끝냈을 때: 퀘스트 완료와 같은 큰 카드 (반짝이 · +N냥 · 냥이 HUD 로 날아감 · 다음 미션). 같은 완료는 한 번만 */
const shownStepDone = new Set();
export function announceStepDone(done, show = questCompleted, play = () => sfx.gold?.()) {
  if (!done || shownStepDone.has(done.key)) return false;
  shownStepDone.add(done.key);
  play();
  show({ code: `main-story:${done.key}`, title: done.title, coins: done.coins || 0, icon: done.sub ? '🌱' : '🗺️',
    heading: done.sub ? '한 걸음 완료!' : '미션 완료!', kicker: 'MAIN MISSION', next: done.next || null });
  return true;
}

/** 숨은 미션을 끝냈을 때: 같은 완료 카드를 보라색 잭팟 모양으로 (🎰 · 777 · +N냥 · 냥이 HUD 로 날아감). 카지노 창 위에도 뜨게 WorldHud 가 부른다 */
const shownSideDone = new Set();
export function announceSideDone(done, show = questCompleted, play = () => sfx.end?.()) {
  if (!done || shownSideDone.has(done.key)) return false;
  shownSideDone.add(done.key);
  play();
  show({ code: `side-mission:${done.code}:${done.key}`, title: String(done.title || '').replace(/^숨은 미션\s*·\s*/, ''), coins: done.coins || 0,
    icon: '🎰', heading: '숨은 미션 잭팟!', kicker: '777 · HIDDEN MISSION', theme: 'jackpot' });
  return true;
}

/** 장 끝 폰 보고 확인. 마지막 장(6장)을 확인하면 피날레 5초 애니메이션을 튼다 (1101 #22) */
export async function acknowledgeAndMaybeFinale(chapter, story = mainStory, finale = finaleEnding) {
  const result = await story.acknowledgeCompletion();
  if (playsFinaleAfter(chapter)) void finale.playStory();
  return result;
}

/** 6단계를 한 줄 진행 바로 (칸마다 단계 이름은 툴팁 · 스크린리더) */
export function PhaseBar({ phases = [] }) {
  return <ol className="main-story-phase-bar" aria-label="메인 스토리 진행">
    {phases.map((phase) => <li key={phase.code} className={phase.status.toLowerCase()} aria-current={phase.status === 'ACTIVE' ? 'step' : undefined}
      title={`${phase.chapter}단계 · ${phase.title}`} aria-label={`${phase.chapter}단계 ${phase.title} ${phase.status === 'COMPLETED' ? '완료' : phase.status === 'ACTIVE' ? '진행 중' : '잠김'}`} />)}
  </ol>;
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
          : <strong>{celebration.emptyReward || '별도로 지급되는 아이템 보상은 없어요.'}</strong>}
      </div>
      {celebration.treasure && <p className="main-story-treasure-note">🗝️ {celebration.treasure.name} — {celebration.treasure.description}</p>}
      <section>
        <span>다음 메인 미션</span>
        <h3>{celebration.next}</h3>
        <p>{celebration.nextDescription}</p>
      </section>
      {celebration.unlocks.length > 0 && <div className="main-story-unlock-preview">
        <button type="button" className="main-story-unlock-toggle" aria-expanded={showUnlocks} aria-controls={`story-unlocks-${celebration.chapter}`} onClick={() => setShowUnlocks((open) => !open)}>
          <span aria-hidden="true">{showUnlocks ? '▾' : '▸'}</span> 동글서울에서 앞으로 즐길 수 있는 콘텐츠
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

/** 끝낸 칸 칩 문구: "✓ 1~5단계" (끝낸 칸이 없으면 '') */
export function doneChipText(items, unit = '단계') {
  const range = doneRangeText(items);
  return range ? `✓ ${range}${unit}` : '';
}

/**
 * 진행 체크리스트 한 줄 (작은 제목 + 칸).
 * showDone: 끝낸 칸도 ✓ 로 흐리게 모두 보여 준다 (농사 순서). 아니면 끝낸 칸은 "✓ 1~5단계" 칩 하나로 줄인다.
 * 끝낸 칸은 절대 진행 중(active)으로 칠하지 않는다.
 */
// 주민 부탁 미션: 게임만 하고 끝난 줄 아는 일이 없게, 대화창 [🙋 부탁 있어?] 단추로 받고 · 하고 · 다시 눌러 알리는 순서를 카드에 (1102)
const REQUEST_STEPS = new Set(['BUILD_NPC_AFFECTION', 'FULFILL_NPC_COMMISSION']);
const ASK_CHIP = <b className="request-howto-chip">🙋 부탁 있어?</b>;
// marks: 할 일 있는 주민 [{ code, name, state: new | ready }] — 머리 위 🙋 · ✅ 와 같은 목록 (1103)
export function RequestHowTo({ marks = [] }) {
  const fresh = requestMarkNames(marks, 'new'), ready = requestMarkNames(marks, 'ready');
  return <div className="request-howto" role="group" aria-label="주민 부탁 받는 법">
    <strong>이렇게 하면 돼요</strong>
    {(fresh || ready) && <div className="request-howto-who" aria-label="부탁 받을 수 있는 주민">
      {ready && <p>✅ 알리러 가면 끝: <b>{ready}</b></p>}
      {fresh && <p>🙋 부탁 받을 수 있는 주민: <b>{fresh}</b></p>}
    </div>}
    <ol>
      <li><span>1</span><p>머리 위 🙋 주민에게 <b>말 걸기</b> <small>(미니게임 입구에서도 돼요)</small></p></li>
      <li><span>2</span><p>대화창 아래 {ASK_CHIP} 누르고 <b>👍 수락하기</b></p></li>
      <li><span>3</span><p>부탁 들어주기 <small>(말 전하기 · 작물 가져다주기 · 같이 가기)</small></p></li>
      <li><span>4</span><p>그 주민에게 돌아가 {ASK_CHIP} <b>한 번 더</b> → 완료!</p></li>
    </ol>
    <small className="request-howto-note">부탁을 받지 않고 게임만 하면 미션이 끝나지 않아요.</small>
  </div>;
}

export function StoryChecklist({ mission, items = mission.checklist, label = '메인 단계', unit = '단계', showDone = false }) {
  const walking = label === '두 발 레이스 경로';
  const done = items.filter((item) => item.done);
  const chip = showDone ? '' : doneChipText(items, unit);
  const shown = showDone ? items : items.filter((item) => !item.done);
  return <div className="main-story-checklist">
    <h4 className="main-story-checklist-title">{label}</h4>
    <ol className={`main-story-jobs${walking ? ' main-story-walking' : ''}`} aria-label={`${mission.eyebrow} ${label}`}>
      {chip && <li className="done summary" title={done.map((item) => item.label).join(' · ')}>{chip}</li>}
      {shown.map(({ code, label, number, done: finished, active }) => {
        const current = active && !finished;
        return <li key={code} className={finished ? 'done' : current ? 'active' : ''} aria-current={current ? 'step' : undefined}>
          <span>{finished ? '✓' : number}</span>{label}
        </li>;
      })}
    </ol>
  </div>;
}
