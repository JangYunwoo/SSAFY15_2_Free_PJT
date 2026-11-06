import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ui, useUi } from '../game/ui.js';
import { riderShown, toggleRider } from '../game/riderVisibility.js';
import { coffeeClock } from '../game/coffeeBuff.js';
import { onCasinoWalletChanged } from '../api/casinoWalletEvents.js';
import { casinoChipApi } from '../api/casinoChipApi.js';
import { casinoTutorialKey, hasSeenCasinoTutorial, markCasinoTutorialSeen } from '../game/casinoTutorial.js';
import { MARKET_TUTORIAL, marketTutorialKey, hasSeenMarketTutorial, markMarketTutorialSeen } from '../game/marketTutorial.js';
import CasinoTutorial from './CasinoTutorial.jsx';
import Dialog from './Dialog.jsx';
import HudMenu from './HudMenu.jsx';
import SubwayPanel from './SubwayPanel.jsx';
import ElevatorPanel from './ElevatorPanel.jsx';
import BagPanel from './BagPanel.jsx';
import QuestLog from './QuestLog.jsx';
import NpcNotebook from './NpcNotebook.jsx';
import NpcLookPicker from './NpcLookPicker.jsx';
import QuestTracker from './QuestTracker.jsx';
import ShopPanel from './ShopPanel.jsx';
import PropertyPanel from './PropertyPanel.jsx';
import GaragePanel from './GaragePanel.jsx';
import ResidentsPanel from './ResidentsPanel.jsx';
import MusicToggle from './MusicToggle.jsx';
import LanguageSelector from './LanguageSelector.jsx';
import MapSearch from './MapSearch.jsx';
import { OSM_ATTRIBUTION, OSM_LICENSE, OSM_COPYRIGHT_URL } from '../data/mapAttribution.js';
import CasinoPanel from './CasinoPanel.jsx';
import ExitConfirm from './ExitConfirm.jsx';
import ChatBox from './ChatBox.jsx';
import ReportDialog from './ReportDialog.jsx';
import { MARKET_CAMERAS } from '../game/marketCamera.js';
import Phone from './Phone.jsx';
import CoachMarks from './CoachMarks.jsx';
import CoopPanel from './CoopPanel.jsx';
import CarRidePanel from './CarRidePanel.jsx';
import { stickFrom } from '../game/joystick.js';
import TutorialCard from './TutorialCard.jsx';
import HomeInvitePanel from './HomeInvitePanel.jsx';
import GuestbookPanel from './GuestbookPanel.jsx';
import OnboardingCard from './OnboardingCard.jsx';
import { npcOnboarding } from '../game/npcOnboarding.js';
import { placeDiscovery } from '../game/placeDiscovery.js';
import { mainStory } from '../game/mainStory.js';
import MainStoryCard, { announceSideDone } from './MainStoryCard.jsx';
import QuestBang from './QuestBang.jsx';
import StoryReviewBar from './StoryReviewBar.jsx';
import { storyReview, reviewBarVisible } from '../game/storyReview.js';
import StoryReunion from './StoryReunion.jsx';
import StoryRemiConversation from './StoryRemiConversation.jsx';
import StoryRealtorConsultation from './StoryRealtorConsultation.jsx';
import LicenseTestHud from './LicenseTestHud.jsx';
import '../styles/world-battle-entry.css';
import { useI18n } from '../i18n.js';

// 터치 화면 조작: 아날로그 조이스틱(걷기·차·수상택시 모두) + ⚡ 터보/배 가속
function Joystick({ engine }) {
  const { t } = useI18n();
  const base = useRef(null), id = useRef(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const move = (e) => {
    const r = base.current.getBoundingClientRect(), R = r.width / 2;
    const dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R), len = Math.hypot(dx, dy), k = len > R ? R / len : 1;
    setKnob({ x: dx * k, y: dy * k });
    const s = stickFrom(dx, dy, R);
    engine?.padStick(s.x, s.y);
  };
  const end = (e) => {
    if (e.pointerId !== id.current) return;
    id.current = null; setKnob({ x: 0, y: 0 }); engine?.padStick(null);
  };
  return (
    <div ref={base} className="joystick" role="application" aria-label={t('hudJoystick')}
      onPointerDown={(e) => { e.preventDefault(); if (id.current != null) return; id.current = e.pointerId; e.currentTarget.setPointerCapture?.(e.pointerId); move(e); }}
      onPointerMove={(e) => { if (e.pointerId === id.current) move(e); }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <span className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

// 자주 바뀌는 값(속도 매 프레임 · 길 안내 0.2초 · 대화 글자마다)은 작은 컴포넌트가 따로 구독:
//  WorldHud 가 구독하면 그때마다 HUD 전체(가방·폰·상점 패널…)가 다시 그려짐
function Speedo() {
  const { t } = useI18n();
  const driving = useUi((s) => s.driving);
  const speed = useUi((s) => s.speed);
  useUi((s) => s.riderShown); // 사람 보이기 스위치가 바뀌면 다시 그림
  if (!driving) return null;
  const shown = riderShown();
  return (
    <div id="speedo" className="pill" aria-live="off">🚗 <b>{speed || 0}</b> km/h <small>{t('hudDrivingControls')}</small>
      <button type="button" className="btn small speedo-rider" aria-pressed={!shown} onClick={toggleRider}>{t(shown ? 'hudHideRider' : 'hudShowRider')}</button>
    </div>
  );
}

// 남산 카페 커피 각성 남은 시간 (1초마다 바뀜 → 따로 구독)
function CoffeeBadge() {
  const { t } = useI18n();
  const secs = useUi((s) => s.coffee);
  if (!secs) return null;
  return <div id="coffeeBuff" className="pill" aria-live="off">{t('hudCoffee')} <b>{coffeeClock(secs)}</b> <small>{t('hudDoubleWalk')}</small></div>;
}

export function navigationCopy(navigation, t) {
  const car = navigation.mode === 'car';
  const boat = navigation.mode === 'boat';
  const prefix = t(navigation.automatic ? (car ? 'hudAutoDrive' : boat ? 'hudAutoSail' : 'hudAutoMove') : boat ? 'hudBoatGuide' : 'hudRouteGuide');
  const details = boat
    ? (navigation.arrived ? t('hudPierArrived') : t('hudBoatDistance', {
      distance: navigation.steps, seconds: navigation.secs, control: t(navigation.automatic ? 'hudTakeControl' : 'hudSteerArrow'),
    }))
    : t('hudTravelTime', {
      mode: t(car ? 'hudByCar' : 'hudOnFoot'), seconds: navigation.secs,
      control: t(navigation.automatic ? (car ? 'hudTakeControl' : 'hudStopMovement') : 'hudFollowArrows'),
    });
  return {
    car, boat, prefix, details,
    aria: t(car ? 'hudCarNavigation' : boat ? 'hudBoatNavigation' : 'hudWalkNavigation'),
    stop: t(navigation.automatic ? 'hudStopAutoMove' : 'hudEndGuide'),
  };
}

function NavigationHud({ engine }) {
  const { t } = useI18n();
  const navigation = useUi((s) => s.navigation);
  if (!navigation) return null;
  const { car, boat, prefix, details, aria, stop } = navigationCopy(navigation, t);
  return (
    <div className="navigation-hud" aria-label={aria}>
      <span className="navigation-arrow" data-mode={car ? 'car' : boat ? 'boat' : 'walk'} aria-hidden="true" style={{ transform: `rotate(${navigation.angle}deg)` }}>↑</span>
      <div><b>{prefix}{navigation.name}</b><span>{details}</span></div>
      <button type="button" className="btn" onClick={() => engine.stopNavigation()}>{stop}</button>
    </div>
  );
}

function PromptOrDialog({ engine }) {
  const prompt = useUi((s) => s.prompt);
  const dialog = useUi((s) => s.dialog);
  const driving = useUi((s) => s.driving);
  if (dialog) return <Dialog engine={engine} dialog={dialog} />;
  if (!prompt) return null;
  return <button type="button" id="prompt" className={driving ? 'driving' : undefined} onClick={() => engine?.interact()}><span className="k">E</span><span>{prompt}</span></button>;
}

// 원래 동글서울 화면 배치: 왼쪽 위 구역·냥, 오른쪽 위 동그란 지도, 왼쪽 아래 시계, 오른쪽 아래 조작법
// 장소 핀 (동글서울 그림체: 주민 아이콘처럼 납작한 채움 + 진한 테두리 · 가운데 하얀 구멍 · 바닥에 작은 그림자)
function ZonePin() {
  return (
    <svg className="zone-pin" viewBox="0 0 24 20" width="22" height="18" aria-hidden="true">
      <ellipse className="shadow" cx="12" cy="18.4" rx="4.2" ry="1.3" />
      <path className="body" d="M12 18c-.6 0-5.6-6.1-5.6-10.1a5.6 5.6 0 0 1 11.2 0C17.6 11.9 12.6 18 12 18z" />
      <circle className="hole" cx="12" cy="7.9" r="2.2" />
    </svg>
  );
}

export default function WorldHud({ engine, mapRef, canvasRef, visible, inside }) {
  const { t } = useI18n();
  const hud = useUi((s) => s.hud);
  const hudScale = useUi((s) => s.hudScale);
  const coins = useUi((s) => s.player?.coins ?? 0);
  const player = useUi((s) => s.player);
  const server = useUi((s) => s.server);
  const account = useUi((s) => s.account);
  const mapBig = useUi((s) => s.mapBig);
  const touring = useUi((s) => s.touring);
  const firstTutorial = useUi((s) => !!s.firstTutorial);
  const photo = useUi((s) => s.photo);
  const phone = useUi((s) => s.phone);
  const news = useUi((s) => (s.social?.unread || 0) + (s.social?.requests || 0) + (s.social?.mail || 0));
  const show = visible && !touring && !photo;
  const place = useUi((s) => s.place);
  const [residentsOpen, setResidentsOpen] = useState(false); // 주민 목록 시트가 날짜 카드 밑에 붙어 열림 → 카드 아래 모서리를 폄
  const placing = useUi((s) => s.placing);
  const marketCamera = useUi((s) => s.marketCamera);
  const roomView = useUi((s) => s.roomView);
  const firstPerson = useUi((s) => s.firstPerson);
  const propertyActive = useUi((s) => s.propertyActive);
  const home = useUi((s) => s.home);
  const propertyEditing = useUi((s) => s.propertyEditing);
  const shop = useUi((s) => s.shop);
  const ride = useUi((s) => s.ride);
  const casino = useUi((s) => s.casino);
  const passportOpen = useUi((s) => !!s.passportOpen);
  // 스토리 검토 모드: 관리자도 메인 미션 카드를 보고, 검토 줄이 보이면 버그 신고 버튼을 지도 열 안(검토 줄 아래)으로 옮긴다
  const review = useSyncExternalStore((fn) => storyReview.subscribe(fn), storyReview.get);
  const storySnapshot = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  // 🎰 숨은 미션 완료 잭팟 카드: 카지노 창이 열려 있어 미션 카드가 숨어 있어도 바로 뜨게 여기서 띄운다
  useEffect(() => { announceSideDone(storySnapshot?.sideDone); }, [storySnapshot?.sideDone]);
  const canOpenPassport = !inside && !casino && !firstTutorial && storySnapshot?.enabled && storySnapshot.enrolled;
  const reviewBar = reviewBarVisible(review, storySnapshot, { inside, mapBig, firstTutorial });
  const bugButton = <button type="button" className="beta-feedback-button" onClick={() => engine?.openPhone('feedback')}
    title={t('hudBugReportTitle')}>{t('hudBugReport')}</button>;
  const casinoChips = useUi((s) => s.casinoChips);
  const gameChipBalance = useUi((s) => s.casino?.chipBalance);
  const inCasino = inside && place === '크림슨 카지노';
  const walletRequest = useRef(0);
  const promptedTutorials = useRef(new Set());
  const worldMenu = useRef(null);
  const [tutorial, setTutorial] = useState({ owner: null, open: false, game: 'slot' });
  const [marketTutorial, setMarketTutorial] = useState({ owner: null, open: false });
  const casinoGame = !casino || casino.loading || casino.kind === 'lounge' || casino.kind === 'poker' || casino.kind === 'blackjack' ? null : casino.floor ? 'roulette-floor' : casino.kind === 'roulette' ? 'roulette' : 'slot';
  const tutorialOwner = player?.nickname ? casinoTutorialKey(player, tutorial.game) : null;
  const tutorialOpen = tutorial.open && tutorial.owner === tutorialOwner;
  const marketOwner = player?.nickname ? marketTutorialKey(player) : null;
  const marketTutorialOpen = !!marketCamera && marketTutorial.open && marketTutorial.owner === marketOwner;

  useEffect(() => {
    walletRequest.current++;
    ui.set({ casinoChips: null });
    if (!inCasino || !account?.authenticated) return undefined;
    let active = true, timer, attempts = 0;
    const refresh = () => {
      const request = ++walletRequest.current;
      casinoChipApi.balance().then(({ chipBalance }) => {
        if (active && request === walletRequest.current) ui.set({ casinoChips: chipBalance });
      }).catch(() => {
        // 입장 직후에는 서버의 카지노 재실 등록이 잔액 요청보다 늦을 수 있다.
        if (active && ui.get().casinoChips == null && ++attempts < 12) timer = setTimeout(refresh, 750);
      });
    };
    const unsubscribe = onCasinoWalletChanged(refresh);
    refresh();
    return () => { active = false; walletRequest.current++; clearTimeout(timer); unsubscribe(); };
  }, [inCasino, account?.id, account?.authenticated]);

  useEffect(() => {
    if (inCasino && Number.isInteger(gameChipBalance)) {
      walletRequest.current++;
      ui.set({ casinoChips: gameChipBalance });
    }
  }, [inCasino, gameChipBalance]);

  useEffect(() => {
    npcOnboarding.setOwner(account?.id || null);
    placeDiscovery.setOwner(account?.id || null);
    mainStory.setOwner(account?.id || null);
    storyReview.setOwner(account?.id || null);
    if (!visible || !account?.id) return;
    // Optional island data must neither poll during a game nor reject outside an error handler.
    void npcOnboarding.refresh().catch(() => {});
    void placeDiscovery.refresh().catch(() => {});
    void mainStory.refresh().catch(() => {});
    void storyReview.refresh().catch(() => {});
    const storyTimer = setInterval(() => void mainStory.refresh().catch(() => {}), 8000);
    return () => clearInterval(storyTimer);
  }, [account?.id, visible]);

  useEffect(() => {
    if (!visible || !player?.nickname || !casinoGame) return;
    const owner = casinoTutorialKey(player, casinoGame);
    if (promptedTutorials.current.has(owner)) return;
    promptedTutorials.current.add(owner);
    if (!hasSeenCasinoTutorial(player, casinoGame)) setTutorial({ owner, open: true, game: casinoGame });
  }, [visible, player?.nickname, player?.id, player?.member, casinoGame]);

  useEffect(() => {
    engine?.setTutorialDialogOpen((tutorialOpen || marketTutorialOpen) && show);
    return () => engine?.setTutorialDialogOpen(false);
  }, [engine, tutorialOpen, marketTutorialOpen, show]);

  useEffect(() => {
    if (!visible || !player?.nickname || !marketCamera) return;
    const owner = marketTutorialKey(player);
    if (promptedTutorials.current.has(owner)) return;
    promptedTutorials.current.add(owner);
    if (!hasSeenMarketTutorial(player)) setMarketTutorial({ owner, open: true });
  }, [visible, player?.nickname, player?.id, player?.member, marketCamera]);

  const closeTutorial = () => {
    markCasinoTutorialSeen(player, tutorial.game);
    setTutorial({ owner: tutorialOwner, open: false, game: tutorial.game });
  };
  const openTutorial = (game) => setTutorial({ owner: casinoTutorialKey(player, game), open: true, game });
  const closeMarketTutorial = () => {
    markMarketTutorialSeen(player);
    setMarketTutorial({ owner: marketOwner, open: false });
  };

  // Fixed-position dropdowns escape the bounded sidebar and respect the saved HUD scale.
  const fitWorldMenu = () => {
    const menu = worldMenu.current;
    const hudRoot = document.getElementById('hud');
    const origin = hudRoot.getBoundingClientRect();
    const menuToggle = menu?.querySelector('summary');
    if (menuToggle) hudRoot.style.setProperty('--world-map-top', ((menuToggle.getBoundingClientRect().bottom - origin.top) / hudScale + 12) + 'px');
    if (!menu?.open) return;
    const rect = menu.querySelector('summary').getBoundingClientRect();
    menu.style.setProperty('--world-menu-top', ((rect.bottom - origin.top) / hudScale + 8) + 'px');
    menu.style.setProperty('--world-menu-left', ((rect.left - origin.left) / hudScale) + 'px');
    menu.style.setProperty('--world-menu-room', Math.max(48, (innerHeight - rect.bottom) / hudScale - 20) + 'px');
  };
  useLayoutEffect(() => {
    fitWorldMenu();
    const boundsObserver = new ResizeObserver(fitWorldMenu);
    document.querySelectorAll('#hud .hud-menu-toggle, #hud #clock, #hud .hud-status-row').forEach(node => boundsObserver.observe(node));
    addEventListener('resize', fitWorldMenu);
    return () => { boundsObserver.disconnect(); removeEventListener('resize', fitWorldMenu); };
  }, [hudScale, show]);
  // 메인 스토리 카드는 왼쪽 아래 채팅 줄 위에서 끝나게: 카드 위쪽 ~ 채팅 줄 위쪽까지를 --main-story-room 으로 (시계는 왼쪽 위 카드 안)
  useLayoutEffect(() => {
    const hudRoot = document.getElementById('hud');
    const fit = () => {
      const card = hudRoot.querySelector('.main-story-card');
      const floors = [...hudRoot.querySelectorAll('#chatBox > :last-child')].map((node) => node.getBoundingClientRect().top).filter((top) => top > 0);
      if (!card || !floors.length) { hudRoot.style.removeProperty('--main-story-room'); return; }
      hudRoot.style.setProperty('--main-story-room', Math.max(120, (Math.min(...floors) - card.getBoundingClientRect().top) / hudScale - 12) + 'px');
    };
    fit();
    const observer = new ResizeObserver(fit);
    const watch = () => hudRoot.querySelectorAll('.hud-tl, #chatBox').forEach((node) => observer.observe(node));
    watch();
    const mounts = new MutationObserver(() => { watch(); fit(); }); // 채팅창은 접속 뒤에 붙음
    mounts.observe(hudRoot, { childList: true });
    addEventListener('resize', fit);
    return () => { observer.disconnect(); mounts.disconnect(); removeEventListener('resize', fit); };
  }, [hudScale, show]);
  // DOM 배율이 적용된 다음 캔버스의 실제 픽셀 수도 맞춘다.
  useLayoutEffect(() => { engine?.resizeHud(); }, [engine, hudScale]);

  const pad = (code) => ({
    onPointerDown: (e) => { e.preventDefault(); engine?.padKey(code, true); },
    onPointerUp: () => engine?.padKey(code, false),
    onPointerLeave: () => engine?.padKey(code, false),
    onPointerCancel: () => engine?.padKey(code, false),
  });

  return (
    <section id="hud" style={{ '--hud-scale': hudScale }} className={`${show ? '' : 'hidden'}${inside ? ' inside' : ''}`}>
      <div className="hud-tl">
        {/* 왼쪽 위 열: 시간·날짜와 현재 위치 · 같은 섬 주민 수 한 카드 → 냥 → 메뉴 (음악 · 언어는 메뉴 안) (위치 카드에 장소가 있어 날짜 끝의 '· 동글서울'은 뺌)
            주민 수를 누르면 목록 시트가 카드 밑에 이어 붙음 (ResidentsPanel) */}
        <div id="clock" className={`hud-where${residentsOpen ? ' residents-open' : ''}`} aria-label={t('hudTimePlace')}>
          <div className="hud-when"><b><em>{hud.time}</em><span>{hud.ampm}</span></b><small>{hud.date?.replace(/ · 동글서울$/, '')}</small></div>
          <span id="zoneP"><ZonePin /><span className="zone-name">{inside ? place : hud.zone}</span><ResidentsPanel onOpenChange={setResidentsOpen} /></span>
        </div>
        <div className="hud-status-row" aria-label={t('hudStatusAria')}>
          <button type="button" className="pill btn-pill" id="bell" title={t('hudOpenWallet')} onClick={() => engine?.openBag('coins')}><span className="coin" /><b>{coins.toLocaleString()}</b> {t('currency')}
            {server === 'offline' && <em className="offline" title={t(account ? 'hudOfflineMemberTitle' : 'hudOfflineGuestTitle')}>{t(account ? 'loginRequired' : 'hudGuestPlay')}</em>}
          </button>
        </div>
        <HudMenu menuRef={worldMenu} onToggle={fitWorldMenu}>
          <summary className="pill btn-pill hud-menu-toggle"><span className="hud-ico" aria-hidden="true">☰</span>{t('hudMenu')}
            <span className="hud-menu-chevron" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M3 4.6 6 7.6 9 4.6" /></svg></span></summary>
          <nav className="hud-menu-items" aria-label={t('hudIslandMenu')} onClick={(event) => { const button = event.target.closest('button'); if (button && !button.hasAttribute('aria-expanded') && !button.hasAttribute('data-keep-menu')) worldMenu.current.open = false; }}>
            <button type="button" className="pill btn-pill" title={t('hudOpenInventory')} onClick={() => engine?.openBag('items')}>{t('hudInventory')} <small>I</small></button>
            {!account?.authenticated && <button type="button" className="pill btn-pill" onClick={() => engine?.openAuth()}>{t('hudAuth')}</button>}
            {!inside && !firstTutorial && <button type="button" className="pill btn-pill" onClick={() => engine?.replayFirstTutorial()}>{t('hudReplayTutorial')}</button>}
            {canOpenPassport && <button type="button" className="pill btn-pill" onClick={() => ui.set({ passportOpen: Date.now() })}>{t('hudContentPassport')}</button>}
            {inside && account && !shop && ['car', 'furniture', 'top', 'hair'].some((kind) => engine?.canTrade(kind)) && <button type="button" className="pill btn-pill" onClick={() => engine?.openMarket()}>{t('hudResidentWorks')}</button>}
            {inside && <button type="button" className="pill btn-pill" onClick={() => engine?.leaveShop()}>{t('hudLeave')}</button>}
            {inside && marketCamera && <div className="market-camera" role="group" aria-label={t('hudMarketCamera')}>
              <span>{t('hudView')}</span>
              {MARKET_CAMERAS.map(({ id }) => <button type="button" key={id} aria-pressed={marketCamera === id}
                title={t(id === 'close' ? 'hudMarketCameraCloseTitle' : 'hudMarketCameraWideTitle')} onClick={() => engine?.setMarketCamera(id)}>{t(id === 'close' ? 'hudMarketCameraClose' : 'hudMarketCameraWide')}</button>)}
            </div>}
            {/* 설정: 음악 켜기 · 끄기는 메뉴를 열어 둔 채 바뀐 상태를 보여 주고, 언어는 고르면 메뉴가 닫힘 */}
            <MusicToggle engine={engine} />
            {!firstTutorial && <LanguageSelector mode={inside ? 'interior' : 'world'} canvasRef={canvasRef} inHud />}
          </nav>
        </HudMenu>
        {/* 내 집에 들어오면 메뉴 밖에 바로 보이는 가구 배치 단추 (가구는 논현 가구점에서 사요) */}
        {inside && propertyActive && home?.canEdit !== false && !placing && (!shop || shop.kind === 'homeEdit') && <div className="hud-home-edit" role="group" aria-label={t('hudFurniturePlacement')}>
          {propertyEditing
            ? <><button type="button" className="pill btn-pill" onClick={() => engine?.showHomeFurnitureList()}>{t('hudFurnitureList')}</button>
              {home?.floors > 1 && <button type="button" className="pill btn-pill" onClick={() => engine?.homeFloor(home.floor ? 0 : 1)}>{t(home.floor ? 'hudDecorateFirstFloor' : 'hudDecorateSecondFloor')}</button>}
              <button type="button" className="pill btn-pill" onClick={() => engine?.finishHomeEdit()}>{t('hudFinishPlacement')}</button></>
            : <button type="button" className="pill btn-pill" onClick={() => engine?.homeEdit()}>{t('hudPlaceFurniture')}</button>}
        </div>}
        {!firstTutorial && <TutorialCard engine={engine} />}
        {/* 새 퀘스트 1차 (S15P31B206-449): 옛 메인 미션 카드는 없앰 · 편지 · 전단지는 오른쪽 ❗ (QuestBang)
            콘텐츠 스탬프 창은 그대로 MainStoryCard 가 띄움 (미션은 숨김) */}
        {!casino && canOpenPassport && passportOpen && <MainStoryCard engine={engine} hideMission />}
        {!firstTutorial && <StoryReunion engine={engine} />}
        {!firstTutorial && <StoryRemiConversation engine={engine} />}
        {!firstTutorial && <StoryRealtorConsultation engine={engine} />}
        {!firstTutorial && <OnboardingCard engine={engine} />}
      </div>
      <div className={`hud-map-column${mapBig ? ' expanded' : ''}`}>
      {inCasino && <div className="casino-chip-hud" role="status" aria-label={t('hudCasinoChipsAria', { amount: casinoChips == null ? t('hudChecking') : casinoChips.toLocaleString() })}>
        <img src={`${import.meta.env.BASE_URL || '/'}assets/casino-chip-red-45deg.png`} alt="" />
        <span>{casinoChips == null ? '—' : casinoChips.toLocaleString()} <small>{t('hudChips')}</small></span>
      </div>}
      <div className={`mapWrap${mapBig ? ' big' : ''}`} data-coach="minimap">
        {mapBig && <MapSearch engine={engine} />}
        <canvas ref={mapRef} title={t(mapBig ? 'hudMapBigHelp' : 'hudMapSmallHelp')} />
        {mapBig && <a className="map-attrib" href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">{t('hudRoads')} {OSM_ATTRIBUTION} · {OSM_LICENSE}</a>}
      </div>
      {!inside && !mapBig && !firstTutorial && <QuestTracker engine={engine} />}
      <StoryReviewBar inside={inside} mapBig={mapBig} firstTutorial={firstTutorial} />
      {reviewBar && bugButton}
      </div>
      {!reviewBar && bugButton}
      {/* ❗ 새 퀘스트 1차: 오른쪽 가운데 · 버그 신고 단추 아래 (겹치지 않게) */}
      {!mapBig && !firstTutorial && !casino && <QuestBang engine={engine} />}
      {!inside && <NavigationHud engine={engine} />}
      <div id="pad">
        <Joystick engine={engine} />
        <button type="button" className="pad-boost" aria-label={t('hudBoost')} {...pad('ShiftLeft')}><b aria-hidden="true">⚡</b></button>
        {/* 건물 안 시점 (키보드 F · C 대신) — 꾸미기·가구 놓기·가게 창이 열려 있을 땐 숨김 */}
        {inside && roomView && !placing && !propertyEditing && !shop && <div className="pad-view" role="group" aria-label={t('hudIndoorView')}>
          <button type="button" aria-pressed={!!firstPerson && !roomView.overview} aria-label={t('hudToggleFirstPerson')} onClick={() => engine?.toggleFirstPerson()}><b aria-hidden="true">👁️</b><small>{t('hudFirstPerson')}</small></button>
          <button type="button" aria-pressed={roomView.overview} aria-label={t('hudToggleOverview')} onClick={() => engine?.toggleRoomView()}><b aria-hidden="true">🏠</b><small>{t('hudOverview')}</small></button>
        </div>}
      </div>
      {!inside && <Speedo />}
      {!inside && <CoffeeBadge />}
      {!inside && <LicenseTestHud engine={engine} />}
      {!inside && <CarRidePanel engine={engine} />}
      {ride && <div id="ride" className="pill">{t('hudLoopTrain')} <span>{ride.wait !== undefined ? t('hudTrainWaiting', { station: ride.to, arrival: ride.wait ? t('hudTrainArrival', { seconds: ride.wait }) : t('hudBoardSoon') }) : t('hudTrainRiding', { station: ride.to })}</span></div>}
      <PromptOrDialog engine={engine} />
      {!inside && <CoopPanel engine={engine} />}
      <SubwayPanel engine={engine} />
      <ElevatorPanel engine={engine} />
      <CasinoPanel engine={engine} onTutorial={openTutorial} />
      <BagPanel engine={engine} />
      <HomeInvitePanel engine={engine} />
      <GuestbookPanel engine={engine} />
      <QuestLog engine={engine} />
      <NpcNotebook engine={engine} />
      <NpcLookPicker engine={engine} />
      <ShopPanel engine={engine} />
      <PropertyPanel engine={engine} inside={inside} />
      <GaragePanel engine={engine} />
      <Phone engine={engine} inside={inside} />
      {/* 📱 오른쪽 아래 휴대폰 버튼 (P) — 열려 있으면 닫기 */}
      <button type="button" id="phoneBtn" className={phone ? 'on' : ''} title={t(phone ? 'hudClosePhoneKey' : 'hudOpenPhoneKey')} aria-label={phone ? t('hudClosePhone') : t('hudOpenPhone', { news: news ? t('hudNewItems', { count: news }) : '' })}
        onClick={() => (phone ? engine?.closePhone() : engine?.openPhone())}>
        <span className="phone-mini" aria-hidden="true">
          <i className="phone-mini-notch" />
          {phone ? <b className="phone-mini-x">✕</b> : <span className="phone-mini-apps"><i /><i /><i /><i /></span>}
          {!phone && news > 0 && <em className="phone-badge">{news > 99 ? '99+' : news}</em>}
        </span>
        <span className="phone-mini-label">{t(phone ? 'close' : 'hudPhone')}</span>
      </button>
      <ExitConfirm engine={engine} />
      {show && !inside && <CoachMarks engine={engine} />}
      {show && tutorialOpen && <CasinoTutorial initialGame={tutorial.game} onClose={closeTutorial} />}
      {show && marketTutorialOpen && <CasinoTutorial content={MARKET_TUTORIAL} onClose={closeMarketTutorial} />}
      <ReportDialog />
      {visible && engine && <ChatBox engine={engine} />}
      {placing?.kind === 'home' && (
        <div id="placingBar" className={`pill home-placing${placing.ok ? ' ok' : ''}`} role="group" aria-label={placing.name}>
          <span className="home-placing-text" role="status"><b>{placing.name}</b> {placing.preparing ? t('hudPreparingMap') : placing.ok ? t('hudCanBuildHere', { fee: placing.fee ? t('hudMovingFee', { amount: placing.fee.toLocaleString() }) : t('hudFree') }) : placing.reason}</span>
          <button type="button" className="btn" disabled={placing.preparing || placing.saving} onClick={() => engine.rotateHomePlacement()}>{t('hudRotate')}</button>
          <button type="button" className="btn green" disabled={placing.saving || !placing.ok} onClick={() => engine.confirmHomePlacement()}>{t(placing.saving ? 'hudBuilding' : 'hudBuildHere')}</button>
          <button type="button" className="btn" disabled={placing.saving} onClick={() => engine.cancelHomePlacement()}>{t('cancel')}</button>
        </div>
      )}
      {/* 회원 집 가구 배치 판이 열린 동안은 판 안의 단추로 (막대가 판을 가리지 않게) */}
      {placing && placing.kind !== 'home' && !(shop?.kind === 'homeEdit' && propertyEditing) && (
        <div id="placingBar" className="pill">
          <b>{placing.name}</b> {t('hudChoosePlacement')}{propertyActive && <small>{t('hudPlacementControls')}</small>}
          <button type="button" className="btn" onClick={() => engine.rotatePlacing()}>{t('hudRotate')}</button>
          {placing.tabletop && <button type="button" className="btn" onClick={() => engine.shelfPlacing()}>{t('hudShelfLevel')}</button>}
          <button type="button" className="btn green" onClick={() => engine.placeHere()}>{t('hudPlaceHere')}</button>
          {placing.from && propertyActive && <button type="button" className="btn" onClick={() => engine.storePlacing()}>{t('hudStore')}</button>}
          <button type="button" className="btn" onClick={() => engine.cancelPlacing()}>{t('cancel')}</button>
        </div>
      )}
    </section>
  );
}
