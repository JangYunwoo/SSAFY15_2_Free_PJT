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
import { i18n, useI18n } from '../i18n.js';
import { englishContent } from '../i18n/content.js';

const GUIDE_LABEL = {
  ARRIVE_GWANGHWAMUN: '김싸피와 이야기하기', REUNION_TALK: '김싸피와 옛날 이야기', TOUR_GWANGHWAMUN: '경복궁 한 바퀴 안내 보기',
  OPEN_MAP: '큰 지도 열기', WALK_TO_HONGDAE: '홍대로 걸어서 길 안내', TALK_TO_LOCAL: '레미에게 길 안내', SUBWAY_RIDE: '시청역에서 2호선 타기',
  RIDE_TO_BORI: '가까운 역으로 길 안내',
  CREATE_STARTER_VEHICLE: '차고에서 첫 자동차 만들기',
  LEARN_CONTROLS: '연습 시작', DISCOVER_FIRST_PLACE: '탐험 지도 열기',
  EARN_FIRST_BELL: '일거리 찾아보기', TRY_DELIVERY: '보리에게 길 안내', MEET_YUNA: '강남역으로 길 안내', TRY_MINIGAME: '미니게임 찾기',
  TRY_FISHING: '가까운 낚시터로 길 안내', TRY_FARMING: '농장섬 가는 길', FARM_HARVEST: '농장 빌딩 길 안내', SELL_AT_BOOTH: '농부의마켓 길 안내',
  WALKING_CHALLENGE: '다음 체크포인트 길 안내',
  GET_DRIVING_LICENSE: '면허 시험', COMPLETE_FIRST_RACE: '레이싱 센터 (일반전)', COMPLETE_ITEM_RACE: '레이싱 센터 (아이템전)', SAVE_FOR_FIRST_CAR: '일거리 찾아보기', RECEIVE_FIRST_VEHICLE: '차고에서 첫 차 그리기',
  SETTLE_UPKEEP: '이번 주 유지비 내기',
  CONSULT_REALTOR: '몽실 사장에게 가기', BUY_FIRST_HOME: '부동산 찾아가기', PLACE_FIRST_FURNITURE: '논현 가구점 길 안내', DECORATE_FIRST_HOME: '논현 가구점 길 안내',
  BUILD_NPC_AFFECTION: '주민 부탁 확인', TRY_TEAM_SPORT: '오리배 선착장 길 안내',
  FULFILL_NPC_COMMISSION: '주민 부탁 확인', CLUE_JAMSIL: '러버덕으로 길 안내', EXPLORE_FINAL_LANDMARK: '러버덕으로 길 안내',
  PLAY_HOMERUN_DERBY: '잠실야구장 길 안내', RETURN_HOME: '내 집으로 가기',
};

const FURNITURE_IDS = itemsOf('furniture').map((it) => it.id);

export default function MainStoryCard({ engine, hideMission = false }) {
  const { language, t } = useI18n();
  const [collapsed, setCollapsed] = useState(true);
  const [sideExpanded, setSideExpanded] = useState(false);
  // 여권은 메뉴에서 연다 (카드 머리 버튼은 번잡해서 뺌) — 열리면 카드를 펼친다
  const passportOpen = useUi((s) => s.passportOpen);
  const setPassportOpen = (open) => ui.set({ passportOpen: open ? Date.now() : 0 });
  useEffect(() => { if (passportOpen) setCollapsed(false); }, [passportOpen]);
  const [selected, setSelected] = useState(null); // 6장 이후: 고른 최종 조건 칩
  const snapshot = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const storyDone = snapshot?.status === 'COMPLETED';
  const progressKey = `${snapshot?.status}:${snapshot?.currentStep}:${snapshot?.completedSteps?.length || 0}:${snapshot?.coinBalance}`;
  const { passport, error: passportError } = usePassport(!!passportOpen, progressKey);
  const finale = useFinale(!hideMission && !!snapshot?.enabled && !!snapshot?.enrolled && storyDone, `${snapshot?.status}:${snapshot?.coinBalance}`);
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
  useEffect(() => { setSelected(null); }, [snapshot?.currentStep, finale.data?.qualification?.act]);
  useEffect(() => { announceStepDone(snapshot?.stepDone); }, [snapshot?.stepDone, language]);
  if (!snapshot?.enabled || !snapshot.enrolled || (!passportOpen && (tutorial || hideMission))) return null;
  const passportOnly = hideMission || !!tutorial;
  const mission = mainStory.mission();
  const storyText = (value, suffix, fallback) => englishContent(value, { language, code: `${snapshot.currentStep}_${suffix}`, fallback, overrides: { [`${snapshot.currentStep}_${suffix}`]: fallback } });
  const missionTitle = storyText(mission.title, 'TITLE', 'Main story objective');
  const missionObjective = storyText(mission.objective, 'OBJECTIVE', 'Follow the highlighted guidance and complete the current objective.');
  const missionEyebrow = storyText(mission.eyebrow, 'EYEBROW', `Chapter ${Math.min(Math.max(snapshot.currentChapter || 1, 1), 6)}`);
  const farm = farmingGuide(snapshot); // 4/4 농사: 지금 세부 단계 자리로 안내 (우편함 → 부동산 → 농장 상점 → 농장 빌딩)
  const act = async () => {
    if (farm) return engine?.guideMainStoryJob?.(farm.kind);
    if (snapshot.currentStep === 'ARRIVE_GWANGHWAMUN') return engine?.startMainStory?.();
    if (snapshot.currentStep === 'REUNION_TALK') return engine?.openReunion?.('story');
    if (snapshot.currentStep === 'TOUR_GWANGHWAMUN') return engine?.showGyeongbokLapGuide?.();
    if (snapshot.currentStep === 'OPEN_MAP') return engine?.toggleMap?.();
    if (snapshot.currentStep === 'TALK_TO_LOCAL') return engine?.guideMainStoryJob?.('remi');
    if (snapshot.currentStep === 'SUBWAY_RIDE') return engine?.guideMainStoryJob?.('subway');
    if (snapshot.currentStep === 'WALK_TO_HONGDAE') return engine?.guideMainStoryJob?.('hongdae');
    if (snapshot.currentStep === 'RIDE_TO_BORI') return engine?.guideMainStoryJob?.('subway_bori');
    if (snapshot.currentStep === 'CREATE_STARTER_VEHICLE') return engine?.guideMainStoryJob?.('garage_draw');
    if (snapshot.currentStep === 'LEARN_CONTROLS') return engine?.tutorialRestart?.();
    const jobs = { TRY_DELIVERY: 'delivery', MEET_YUNA: 'gangnam', TRY_MINIGAME: 'minigame', TRY_FISHING: mainStory.fishCaught ? 'fishing' : 'fishing_spot', TRY_FARMING: 'farming', FARM_HARVEST: 'farm_harvest', SELL_AT_BOOTH: 'market_booth', TRY_TEAM_SPORT: 'duckboat', DECORATE_FIRST_HOME: 'furniture_shop' };
    if (jobs[snapshot.currentStep]) return engine?.guideMainStoryJob?.(jobs[snapshot.currentStep]);
    if (snapshot.currentStep === 'WALKING_CHALLENGE') return engine?.mainStoryWalkingChallenge?.();
    if (snapshot.currentStep === 'RECEIVE_FIRST_VEHICLE') return engine?.guideMainStoryJob?.('garage_draw');
    if (snapshot.currentStep === 'GET_DRIVING_LICENSE') return engine?.licenseTest?.();
    if (['CLUE_JAMSIL', 'EXPLORE_FINAL_LANDMARK'].includes(snapshot.currentStep)) return engine?.guideMainStoryJob?.('rubber_duck');
    if (snapshot.currentStep === 'PLAY_HOMERUN_DERBY') return engine?.guideMainStoryJob?.('game:homerun');
    if (snapshot.currentStep === 'RETURN_HOME') return engine?.openHome?.();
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
      toast(t('storyUpkeepPaid', { amount: Number(paid?.total || 0).toLocaleString() }));
    } catch (e) { toast(language === 'en' ? t('storyUpkeepFailed') : e?.message || t('storyUpkeepFailed')); }
  };
  const progress = stepProgressView(snapshot);
  const paused = snapshot.status === 'PAUSED';
  const actionable = !paused && !!GUIDE_LABEL[snapshot.currentStep] && !(snapshot.currentStep === 'SETTLE_UPKEEP' && snapshot.stepProgress?.settled);
  const rawLabel = snapshot.currentStep === 'TRY_FISHING' && mainStory.fishCaught ? '노량진으로 길 안내'
    : snapshot.currentStep === 'PLACE_FIRST_FURNITURE' ? (atHome ? '가구 배치하기' : hasFurniture ? '우리 집 가기' : GUIDE_LABEL.PLACE_FIRST_FURNITURE) : GUIDE_LABEL[snapshot.currentStep];
  const label = storyText(rawLabel, 'ACTION', t('storyGuideAction'));
  // 6장을 끝내면 완료된 장 · 완료 카드 대신 7막(서울의 부자가 되다)을 같은 모양으로 보여 준다 (서버 막 코드는 그대로)
  const post = storyDone ? postStoryView(finale.data) : null;
  const guide = (kind) => { if (passportOpen) setPassportOpen(false); setCollapsed(true); void engine?.guideMainStoryJob?.(kind); };
  const postAction = !post ? null : selected ? conditionDetail(finale.data, selected)?.action : post.stage === 2 ? null : post.action;
  const runPostAction = (action) => {
    if (action.kind === 'guide') return guide(action.guide);
    if (action.kind === 'panel' && action.panel === 'passport') return setPassportOpen(true);
    if (action.kind === 'panel') return setSelected('BUSINESS');
    if (action.kind === 'complete') return void finale.complete();
    if (action.kind === 'replay') return finale.replay();
  };
  const showBusiness = post && (post.stage === 2 || selected === 'BUSINESS');
  const sideSection = !paused && mission.sideMission && <section className={`main-story-side ${mission.sideMission.status.toLowerCase()}${sideExpanded ? ' expanded' : ''}`} aria-label={t('storyHiddenMission')}>
      <button type="button" className="main-story-side-toggle" aria-expanded={sideExpanded} onClick={() => setSideExpanded((value) => !value)}>
        <span>✨ {t('storyHiddenMission')}</span><strong>{sideExpanded ? storyText(mission.sideMission.title, 'SIDE_TITLE', t('storyHiddenMission')) : t('storyRevealClue')}</strong><i aria-hidden="true">{sideExpanded ? '▲' : '▼'}</i>
      </button>
      {sideExpanded && <div className="main-story-side-detail"><p>{storyText(mission.sideMission.objective, 'SIDE_OBJECTIVE', t('storyHiddenObjective'))}</p>
        {mission.sideMission.status === 'COMPLETED'
          ? <small>{t('storyHiddenComplete', { amount: mission.sideMission.rewardCoins.toLocaleString() })}</small>
          : <button type="button" className="btn" onClick={() => { setCollapsed(true); void engine?.guideMainStoryJob?.('casino'); }}>{t('storyFollowClue')}</button>}
      </div>}
    </section>;
  return <>
    {!passportOnly && snapshot.celebration && <PhaseCelebration key={snapshot.celebration.chapter} celebration={snapshot.celebration} onClose={() => acknowledgeAndMaybeFinale(snapshot.celebration.chapter)} />}
    {!covered && <aside data-coach="mission" className={`tutorial-card main-story-card${collapsed ? ' collapsed' : ''}`} aria-live="polite" aria-label={t('storyAria')}>
    <div className="main-story-card-head">
      <div className="main-story-card-summary">
        {/* 지금 하고 있는 단계 번호 (아래 'N단계' · 진행 막대 주황 칸과 같은 수, 1102: 예전엔 끝낸 수라 1씩 어긋나 보였다) */}
        {!passportOpen && <span>{t('storyMainMission')} · {post ? post.act : `${Math.min(Math.max(snapshot.currentChapter || 1, 1), 6)}/6`}</span>}
        <strong>{passportOpen ? t('passportAria') : post ? storyText(post.title, 'POST_TITLE', t('storyPostTitle')) : missionTitle}</strong>
      </div>
      <div className="main-story-card-tools">
        <button type="button" className="main-story-card-toggle" aria-expanded={!collapsed} aria-controls="main-story-card-content" onClick={() => { if (passportOpen) setPassportOpen(false); setCollapsed(passportOpen ? true : !collapsed); }}>
          {passportOpen ? t('close') : t(collapsed ? 'storyDetails' : 'storyCollapse')}
        </button>
      </div>
    </div>
    {!collapsed && <div id="main-story-card-content">
    {passportOpen ? <div className="content-passport-wrap">
      <ContentPassportPanel passport={passport} error={passportError} onGuide={guide} storyCompleted={storyDone} />
      {!passportOnly && <button type="button" className="main-story-detail-back" onClick={() => setPassportOpen(false)}>← {t('storyBack')}</button>}
    </div> : post ? <>
      <PostStoryMission view={post} data={finale.data} selected={selected} onSelect={setSelected} />
      {showBusiness && <BusinessPanel refreshKey={`${snapshot.status}:${snapshot.coinBalance}`} onGuide={guide} />}
      {finale.message && <p role="status">{finale.message}</p>}
      {mission.sideMission?.status !== 'COMPLETED' && sideSection}
      <details className="main-story-past">
        <summary>지난 스토리 보기 · 1~6단계 완료</summary>
        <ul>{snapshot.phases.map((phase) => <li key={phase.code}>✓ {phase.chapter}단계 · {phase.title}</li>)}</ul>
        {mission.sideMission?.status === 'COMPLETED' && sideSection}
        <div className="main-story-unlocks">
          <button type="button" className="btn green" onClick={() => engine?.openGarage?.('create')}>차고에서 만들기</button>
          <button type="button" className="btn" onClick={() => { setCollapsed(true); void finaleEnding.replay(); }}>🎬 피날레 다시 보기</button>
        </div>
      </details>
    </> : <>
    <PhaseBar phases={snapshot.phases} />
    <section className="main-story-objective" aria-label={t('storyCurrentObjective')}
      title={snapshot.currentStep === 'CONSULT_REALTOR' ? t('storyDoubleClickGuide') : undefined}
      onDoubleClick={snapshot.currentStep === 'CONSULT_REALTOR' ? () => void act() : undefined}>
      <span>{paused ? `⏸ ${t('storyPaused')} · ${missionEyebrow}` : missionEyebrow}</span>
      <strong>{missionTitle}</strong>
      <p className="main-story-objective-text">{missionObjective}</p>
      {mission.reminder && <small>{storyText(mission.reminder, 'REMINDER', t('storyReminder'))}</small>}
      {progress && <div className="main-story-progress" role="group" aria-label={storyText(progress.label, 'PROGRESS', t('storyProgress'))}>
        <span>{storyText(progress.label, 'PROGRESS', t('storyProgress'))} <b>{progress.current} / {progress.target}{language === 'en' && progress.unit === '냥' ? ` ${t('currencyNyang')}` : progress.unit || t('currencyNyang')}</b></span>
        <progress max={1} value={progress.ratio} aria-valuetext={`${progress.current} / ${progress.target}`} />
        {progress.note && <small>{storyText(progress.note, 'PROGRESS_NOTE', t('storyProgressNote'))}</small>}
      </div>}
      {!paused && REQUEST_STEPS.has(snapshot.currentStep) && <RequestHowTo marks={requestMarks} />}
    </section>
    {paused && <div className="tutorial-actions">
      <button type="button" className="btn green" onClick={() => void mainStory.resume().catch(() => {})}>{t('storyResume')}</button>
    </div>}
    {!paused && mission.farming.length > 0 && <StoryChecklist mission={mission} items={mission.farming} label={t('storyFarmingSteps')} showDone />}
    {!paused && mission.walking.length > 0 && <StoryChecklist mission={mission} items={mission.walking} label={t('storyWalkingRoute')} unit={t('storyCheckpointUnit')} />}
    {!paused && mission.checklist.length > 0 && <StoryChecklist mission={mission} label={t('storyMainSteps')} />}
    {/* 숨은 미션은 다 깨면 진행 중 카드에서 숨김 (메인 완료 뒤 '지난 스토리 보기'에는 기록으로 남음) */}
    {mission.sideMission?.status !== 'COMPLETED' && sideSection}
    </>}
    {!passportOpen && !post && actionable && <div className="tutorial-actions">
      {actionable && <button type="button" className="btn green" onClick={() => { setCollapsed(true); void act(); }}>{farm ? storyText(farm.label, `FARM_${farm.code}_ACTION`, t('storyGuideAction')) : label}</button>}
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
  const language = i18n.get();
  show({ code: `main-story:${done.key}`, title: englishContent(done.title, { language, code: done.key, fallback: i18n.t('storyCompletedObjective') }), coins: done.coins || 0, icon: done.sub ? '🌱' : '🗺️',
    heading: i18n.t(done.sub ? 'storyStepComplete' : 'storyMissionComplete'), kicker: 'MAIN MISSION', next: englishContent(done.next, { language, fallback: i18n.t('storyNextObjective') }) || null });
  return true;
}

/** 숨은 미션을 끝냈을 때: 같은 완료 카드를 보라색 잭팟 모양으로 (🎰 · 777 · +N냥 · 냥이 HUD 로 날아감). 카지노 창 위에도 뜨게 WorldHud 가 부른다 */
const shownSideDone = new Set();
export function announceSideDone(done, show = questCompleted, play = () => sfx.end?.()) {
  if (!done || shownSideDone.has(done.key)) return false;
  shownSideDone.add(done.key);
  play();
  const language = i18n.get();
  show({ code: `side-mission:${done.code}:${done.key}`, title: englishContent(String(done.title || '').replace(/^숨은 미션\s*·\s*/, ''), { language, code: done.code, fallback: i18n.t('storyHiddenMission') }), coins: done.coins || 0,
    icon: '🎰', heading: i18n.t('storyHiddenJackpot'), kicker: '777 · HIDDEN MISSION', theme: 'jackpot' });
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
  const { language, t } = useI18n();
  return <ol className="main-story-phase-bar" aria-label={t('storyPhaseProgress')}>
    {phases.map((phase) => <li key={phase.code} className={phase.status.toLowerCase()} aria-current={phase.status === 'ACTIVE' ? 'step' : undefined}
      title={t('storyPhaseTitle', { chapter: phase.chapter, title: englishContent(phase.title, { language, code: phase.code, fallback: `Chapter ${phase.chapter}` }) })}
      aria-label={t('storyPhaseAria', { chapter: phase.chapter, title: englishContent(phase.title, { language, code: phase.code, fallback: `Chapter ${phase.chapter}` }), status: t(`storyPhase${phase.status === 'COMPLETED' ? 'Completed' : phase.status === 'ACTIVE' ? 'Active' : 'Locked'}`) })} />)}
  </ol>;
}

export function PhaseCelebration({ celebration, onClose }) {
  const { language, t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState('');
  const confirm = async () => {
    if (busy) return;
    setBusy(true); setDismissed(true); setError('');
    try { await onClose(); }
    catch {
      setDismissed(false); setError(t('storyCelebrationSaveFailed')); setBusy(false);
    }
  };
  if (dismissed) return null;
  // 장 끝 폰 보고: 김싸피가 폰으로 보낸 메시지 모양 (보상 · 확인 흐름. 다음 단계 미리보기 · 콘텐츠 토글은 2026-11-04 에 뺌)
  return <div className="main-story-celebration" role="dialog" aria-modal="true" aria-labelledby="story-complete-title">
    <div className="main-story-celebration-card main-story-phone">
      <header className="main-story-phone-head">
        <span className="main-story-phone-avatar" aria-hidden="true">📱</span>
        <span><strong>{language === 'en' ? 'Kim SSAFY' : '김싸피'}</strong><small>{t('storyNewMessage')}</small></span>
      </header>
      <h2 id="story-complete-title">{englishContent(celebration.title, { language, fallback: t('storyChapterComplete') })}</h2>
      <ul className="main-story-phone-chat" aria-label={t('storyKimMessage')}>
        {(celebration.phone || []).map((line, index) => <li key={line}>{englishContent(line, { language, fallback: t('storyCelebrationMessage', { number: index + 1 }) })}</li>)}
      </ul>
      <div className="main-story-reward-list" aria-label={t('storyRewards')}>
        {celebration.rewards.length > 0
          ? celebration.rewards.map((reward) => <strong key={reward}>{englishContent(reward, { language, fallback: t('storyReward') })}</strong>)
          : <strong>{englishContent(celebration.emptyReward, { language, fallback: t('storyNoItemReward') }) || t('storyNoItemReward')}</strong>}
      </div>
      {error && <p className="main-story-celebration-error" role="alert">{error}</p>}
      <button type="button" className="btn green" disabled={busy} onClick={() => void confirm()}>{t(busy ? 'storySaving' : 'storyClaimAndContinue')}</button>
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
// marks: 할 일 있는 주민 [{ code, name, state: new | ready }] — 머리 위 🙋 · ✅ 와 같은 목록 (1103)
export function RequestHowTo({ marks = [] }) {
  const { t } = useI18n();
  const askChip = <b className="request-howto-chip">{t('storyRequestChip')}</b>;
  const fresh = requestMarkNames(marks, 'new'), ready = requestMarkNames(marks, 'ready');
  return <div className="request-howto" role="group" aria-label={t('storyRequestHowAria')}>
    <strong>{t('storyRequestHow')}</strong>
    {(fresh || ready) && <div className="request-howto-who" aria-label={t('storyRequestResidents')}>
      {ready && <p>{t('storyRequestReturn')}: <b>{ready}</b></p>}
      {fresh && <p>{t('storyRequestAvailable')}: <b>{fresh}</b></p>}
    </div>}
    <ol>
      <li><span>1</span><p>{t('storyRequestStep1')}</p></li>
      <li><span>2</span><p>{t('storyRequestStep2')} {askChip}</p></li>
      <li><span>3</span><p>{t('storyRequestStep3')}</p></li>
      <li><span>4</span><p>{t('storyRequestStep4')} {askChip}</p></li>
    </ol>
    <small className="request-howto-note">{t('storyRequestNote')}</small>
  </div>;
}

export function StoryChecklist({ mission, items = mission.checklist, label = '메인 단계', unit = null, showDone = false }) {
  const { language } = useI18n();
  const resolvedUnit = unit || (language === 'en' ? ' step' : '단계');
  const walking = items.some((item) => String(item.code).includes('WALK'));
  const done = items.filter((item) => item.done);
  const chip = showDone ? '' : doneChipText(items, resolvedUnit);
  const shown = showDone ? items : items.filter((item) => !item.done);
  return <div className="main-story-checklist">
    <h4 className="main-story-checklist-title">{label}</h4>
    <ol className={`main-story-jobs${walking ? ' main-story-walking' : ''}`} aria-label={`${mission.eyebrow} ${label}`}>
      {chip && <li className="done summary" title={done.map((item) => item.label).join(' · ')}>{chip}</li>}
      {shown.map(({ code, label, number, done: finished, active }) => {
        const current = active && !finished;
        return <li key={code} className={finished ? 'done' : current ? 'active' : ''} aria-current={current ? 'step' : undefined}>
          <span>{finished ? '✓' : number}</span>{englishContent(label, { language, code, fallback: `Step ${number || ''}`.trim() })}
        </li>;
      })}
    </ol>
  </div>;
}
