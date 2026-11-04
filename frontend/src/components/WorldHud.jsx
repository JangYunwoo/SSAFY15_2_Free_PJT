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
import VoiceControls from './VoiceControls.jsx';
import MusicToggle from './MusicToggle.jsx';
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
import StoryReviewBar from './StoryReviewBar.jsx';
import { storyReview, reviewBarVisible } from '../game/storyReview.js';
import StoryReunion from './StoryReunion.jsx';
import StoryRemiConversation from './StoryRemiConversation.jsx';
import StoryRealtorConsultation from './StoryRealtorConsultation.jsx';
import LicenseTestHud from './LicenseTestHud.jsx';
import '../styles/world-battle-entry.css';

// 터치 화면 조작: 아날로그 조이스틱(걷기·차·수상택시 모두) + ⚡ 터보/배 가속
function Joystick({ engine }) {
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
    <div ref={base} className="joystick" role="application" aria-label="이동 조이스틱 (끌어서 걷기·운전)"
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
  const driving = useUi((s) => s.driving);
  const speed = useUi((s) => s.speed);
  useUi((s) => s.riderShown); // 사람 보이기 스위치가 바뀌면 다시 그림
  if (!driving) return null;
  const shown = riderShown();
  return (
    <div id="speedo" className="pill" aria-live="off">🚗 <b>{speed || 0}</b> km/h <small>E 내리기 · Shift/⚡ 터보</small>
      <button type="button" className="btn small speedo-rider" aria-pressed={!shown} onClick={toggleRider}>{shown ? '🙈 사람 숨기기' : '🙂 사람 보이기'}</button>
    </div>
  );
}

// 남산 카페 커피 각성 남은 시간 (1초마다 바뀜 → 따로 구독)
function CoffeeBadge() {
  const secs = useUi((s) => s.coffee);
  if (!secs) return null;
  return <div id="coffeeBuff" className="pill" aria-live="off">☕ 각성 <b>{coffeeClock(secs)}</b> <small>걷기 2배</small></div>;
}

function NavigationHud({ engine }) {
  const navigation = useUi((s) => s.navigation);
  if (!navigation) return null;
  const car = navigation.mode === 'car'; // 차를 타고 가는 안내 (차도를 따라감)
  const boat = navigation.mode === 'boat'; // 수상택시 위 안내 (도착 선착장 방향 · 남은 거리)
  return (
    <div className="navigation-hud" aria-label={car ? '차 길 안내' : boat ? '수상택시 길 안내' : '도보 길 안내'}>
      <span className="navigation-arrow" data-mode={car ? 'car' : boat ? 'boat' : 'walk'} aria-hidden="true" style={{ transform: `rotate(${navigation.angle}deg)` }}>↑</span>
      <div><b>{navigation.automatic ? (car ? '자동 운전 · ' : boat ? '⛴ 자동 운항 · ' : '자동 이동 · ') : boat ? '⛴ 뱃길 안내 · ' : '길 안내 · '}{navigation.name}</b><span>{boat ? (navigation.arrived ? '선착장 앞이에요 · E로 내려요' : `남은 거리 ${navigation.steps}m · 배로 약 ${navigation.secs}초 · ${navigation.automatic ? '운전 키를 누르면 직접 운전 · Esc로 정지' : '화살표 쪽으로 운전하세요'}`) : `${car ? '차로' : '걸어서'} 약 ${navigation.secs}초 · ${navigation.automatic ? (car ? '운전 키를 누르면 직접 운전 · Esc로 정지' : '이동 키 또는 Esc로 정지') : '바닥의 반짝이는 화살표를 따라 가세요'}`}</span></div>
      <button type="button" className="btn" onClick={() => engine.stopNavigation()}>{navigation.automatic ? '자동 이동 정지' : '안내 종료'}</button>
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
export default function WorldHud({ engine, mapRef, visible, inside }) {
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
  // 스토리 검토 모드: 관리자도 메인 미션 카드를 보고, 검토 줄이 보이면 버그 신고 버튼을 지도 열 안(검토 줄 아래)으로 옮긴다
  const review = useSyncExternalStore((fn) => storyReview.subscribe(fn), storyReview.get);
  const storySnapshot = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  // 🎰 숨은 미션 완료 잭팟 카드: 카지노 창이 열려 있어 미션 카드가 숨어 있어도 바로 뜨게 여기서 띄운다
  useEffect(() => { announceSideDone(storySnapshot?.sideDone); }, [storySnapshot?.sideDone]);
  const reviewOn = !!review?.enabled;
  const reviewBar = reviewBarVisible(review, storySnapshot, { inside, mapBig, firstTutorial });
  const bugButton = <button type="button" className="beta-feedback-button" onClick={() => engine?.openPhone('feedback')}
    title="현재 화면과 오류 정보를 함께 보내요">🐞 버그 신고</button>;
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
  const openMarketTutorial = () => setMarketTutorial({ owner: marketTutorialKey(player), open: true });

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
        {/* 왼쪽 위 열: 시간·날짜와 현재 위치 한 카드 → 냥 → 메뉴 → 보이스 (위치 카드에 장소가 있어 날짜 끝의 '· 동글서울'은 뺌) */}
        <div id="clock" className="hud-where" aria-label="시간과 현재 위치">
          <div className="hud-when"><b><em>{hud.time}</em><span>{hud.ampm}</span></b><small>{hud.date?.replace(/ · 동글서울$/, '')}</small></div>
          <span id="zoneP"><span id="area">{inside ? '실내' : hud.area}</span><span>{inside ? place : hud.zone}</span></span>
        </div>
        <div className="hud-status-row" aria-label="재화와 주민">
          <button type="button" className="pill btn-pill" id="bell" title="냥 내역 보기" onClick={() => engine?.openBag('coins')}><span className="coin" /><b>{coins.toLocaleString()}</b> 냥
            {server === 'offline' && <em className="offline" title={account ? "다시 로그인하면 회원 기록을 불러와요. 회원 재화를 로컬에 지급하지 않아요." : "손님 체험은 이 브라우저에 저장돼요."}>{account ? "로그인 필요" : "손님 체험"}</em>}
          </button>
          <ResidentsPanel engine={engine} />
        </div>
        <HudMenu menuRef={worldMenu} onToggle={fitWorldMenu}>
          <summary className="pill btn-pill hud-menu-toggle"><span className="hud-ico" aria-hidden="true">☰</span>메뉴
            <span className="hud-menu-chevron" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M3 4.6 6 7.6 9 4.6" /></svg></span></summary>
          <nav className="hud-menu-items" aria-label="섬 메뉴" onClick={(event) => { const button = event.target.closest('button'); if (button && !button.hasAttribute('aria-expanded')) worldMenu.current.open = false; }}>
            <button type="button" className="pill btn-pill" title="인벤토리 열기 (I)" onClick={() => engine?.openBag('items')}>🎒 인벤토리 <small>I</small></button>
            {!account?.authenticated && <button type="button" className="pill btn-pill" onClick={() => engine?.openAuth()}>🔑 로그인·회원가입</button>}
            {!inside && !firstTutorial && <button type="button" className="pill btn-pill" onClick={() => engine?.replayFirstTutorial()}>🎬 튜토리얼 다시 보기</button>}
            {!inside && !firstTutorial && storySnapshot?.enrolled && <button type="button" className="pill btn-pill" onClick={() => ui.set({ passportOpen: Date.now() })}>📘 콘텐츠 스탬프</button>}
            {inside && account && !shop && ['car', 'furniture', 'top', 'hair'].some((kind) => engine?.canTrade(kind)) && <button type="button" className="pill btn-pill" onClick={() => engine?.openMarket()}>🛍️ 이 상점의 주민 작품</button>}
            {inside && <button type="button" className="pill btn-pill" onClick={() => engine?.leaveShop()}>🚪 나가기</button>}
            {inside && marketCamera && <div className="market-camera" role="group" aria-label="수산시장 카메라">
              <span>시점</span>
              {MARKET_CAMERAS.map(({ id, label, description }) => <button type="button" key={id} aria-pressed={marketCamera === id}
                title={description} onClick={() => engine?.setMarketCamera(id)}>{label}</button>)}
            </div>}
          </nav>
        </HudMenu>
        {/* 내 집에 들어오면 메뉴 밖에 바로 보이는 가구 배치 단추 (가구는 논현 가구점에서 사요) */}
        {inside && propertyActive && home?.canEdit !== false && !placing && (!shop || shop.kind === 'homeEdit') && <div className="hud-home-edit" role="group" aria-label="가구 배치">
          {propertyEditing
            ? <><button type="button" className="pill btn-pill" onClick={() => engine?.showHomeFurnitureList()}>🛋️ 가구 목록</button>
              {home?.floors > 1 && <button type="button" className="pill btn-pill" onClick={() => engine?.homeFloor(home.floor ? 0 : 1)}>{home.floor ? '⬇ 1층 꾸미기' : '⬆ 2층 꾸미기'}</button>}
              <button type="button" className="pill btn-pill" onClick={() => engine?.finishHomeEdit()}>✅ 배치 완료</button></>
            : <button type="button" className="pill btn-pill" onClick={() => engine?.homeEdit()}>🛋️ 가구 배치</button>}
        </div>}
        <VoiceControls engine={engine} />
        <MusicToggle engine={engine} />
        {!firstTutorial && <TutorialCard engine={engine} />}
        {!casino && !firstTutorial && (account?.role !== 'ADMIN' || reviewOn) && <MainStoryCard engine={engine} />}
        {!firstTutorial && <StoryReunion engine={engine} />}
        {!firstTutorial && <StoryRemiConversation engine={engine} />}
        {!firstTutorial && <StoryRealtorConsultation engine={engine} />}
        {!firstTutorial && <OnboardingCard engine={engine} />}
      </div>
      <div className={`hud-map-column${mapBig ? ' expanded' : ''}`}>
      {inCasino && <div className="casino-chip-hud" role="status" aria-label={`보유 카지노 칩 ${casinoChips == null ? '확인 중' : casinoChips.toLocaleString() + '개'}`}>
        <img src={`${import.meta.env.BASE_URL || '/'}assets/casino-chip-red-45deg.png`} alt="" />
        <span>{casinoChips == null ? '—' : casinoChips.toLocaleString()} <small>칩</small></span>
      </div>}
      <div className={`mapWrap${mapBig ? ' big' : ''}`} data-coach="minimap">
        {mapBig && <MapSearch engine={engine} />}
        <canvas ref={mapRef} title={mapBig ? '클릭: 목적지 고르기 · 드래그: 이동 · 휠: 확대/축소 · M·Esc: 닫기' : 'M·클릭: 큰 지도 열기 · 휠: 확대/축소'} />
        {mapBig && <a className="map-attrib" href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">도로 {OSM_ATTRIBUTION} · {OSM_LICENSE}</a>}
      </div>
      {!inside && !mapBig && !firstTutorial && <QuestTracker engine={engine} />}
      <StoryReviewBar inside={inside} mapBig={mapBig} firstTutorial={firstTutorial} />
      {reviewBar && bugButton}
      </div>
      {!reviewBar && bugButton}
      {!inside && <NavigationHud engine={engine} />}
      <div id="pad">
        <Joystick engine={engine} />
        <button type="button" className="pad-boost" aria-label="달리기 · 자동차 터보 · 배 가속" {...pad('ShiftLeft')}><b aria-hidden="true">⚡</b></button>
        {/* 건물 안 시점 (키보드 F · C 대신) — 꾸미기·가구 놓기·가게 창이 열려 있을 땐 숨김 */}
        {inside && roomView && !placing && !propertyEditing && !shop && <div className="pad-view" role="group" aria-label="건물 안 시점">
          <button type="button" aria-pressed={!!firstPerson && !roomView.overview} aria-label="1인칭 시점 켜고 끄기" onClick={() => engine?.toggleFirstPerson()}><b aria-hidden="true">👁️</b><small>1인칭</small></button>
          <button type="button" aria-pressed={roomView.overview} aria-label="방 전체 보기와 따라가기 바꾸기" onClick={() => engine?.toggleRoomView()}><b aria-hidden="true">🏠</b><small>전체</small></button>
        </div>}
      </div>
      {!inside && <Speedo />}
      {!inside && <CoffeeBadge />}
      {!inside && <LicenseTestHud engine={engine} />}
      {!inside && <CarRidePanel engine={engine} />}
      {ride && <div id="ride" className="pill">🚃 초록 순환열차 <span>{ride.wait !== undefined ? `${ride.to}역 가는 열차 기다리는 중 · ${ride.wait ? `약 ${ride.wait}초 뒤 도착` : '곧 탑승'} · Esc 그만두기` : `${ride.to}역 가는 중`}</span></div>}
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
      <ShopPanel engine={engine} onMarketTutorial={openMarketTutorial} />
      <PropertyPanel engine={engine} inside={inside} />
      <GaragePanel engine={engine} />
      <Phone engine={engine} inside={inside} />
      {/* 📱 오른쪽 아래 휴대폰 버튼 (P) — 열려 있으면 닫기 */}
      <button type="button" id="phoneBtn" className={phone ? 'on' : ''} title={phone ? '폰 닫기 (P)' : '휴대폰 열기 (P)'} aria-label={phone ? '폰 닫기' : `휴대폰 열기${news ? ` · 새 소식 ${news}개` : ''}`}
        onClick={() => (phone ? engine?.closePhone() : engine?.openPhone())}>
        <span className="phone-mini" aria-hidden="true">
          <i className="phone-mini-notch" />
          {phone ? <b className="phone-mini-x">✕</b> : <span className="phone-mini-apps"><i /><i /><i /><i /></span>}
          {!phone && news > 0 && <em className="phone-badge">{news > 99 ? '99+' : news}</em>}
        </span>
        <span className="phone-mini-label">{phone ? '닫기' : '휴대폰'}</span>
      </button>
      <ExitConfirm engine={engine} />
      {show && !inside && <CoachMarks engine={engine} />}
      {show && tutorialOpen && <CasinoTutorial initialGame={tutorial.game} onClose={closeTutorial} />}
      {show && marketTutorialOpen && <CasinoTutorial content={MARKET_TUTORIAL} onClose={closeMarketTutorial} />}
      <ReportDialog />
      {visible && engine && <ChatBox engine={engine} />}
      {placing?.kind === 'home' && (
        <div id="placingBar" className={`pill home-placing${placing.ok ? ' ok' : ''}`} role="group" aria-label={placing.name}>
          <span className="home-placing-text" role="status"><b>{placing.name}</b> {placing.preparing ? '주변 맵을 준비하고 있어요…' : placing.ok ? `여기 지을 수 있어요${placing.fee ? ` · 이사비 ${placing.fee.toLocaleString()}냥` : ' · 무료'}` : placing.reason}</span>
          <button type="button" className="btn" disabled={placing.preparing || placing.saving} onClick={() => engine.rotateHomePlacement()}>R 돌리기</button>
          <button type="button" className="btn green" disabled={placing.saving || !placing.ok} onClick={() => engine.confirmHomePlacement()}>{placing.saving ? '짓는 중…' : 'E 여기 짓기'}</button>
          <button type="button" className="btn" disabled={placing.saving} onClick={() => engine.cancelHomePlacement()}>그만</button>
        </div>
      )}
      {placing && placing.kind !== 'home' && (
        <div id="placingBar" className="pill">
          <b>{placing.name}</b> 놓을 자리를 골라요{propertyActive && <small> · 바닥 클릭 · WASD</small>}
          <button type="button" className="btn" onClick={() => engine.rotatePlacing()}>R 돌리기</button>
          {placing.tabletop && <button type="button" className="btn" onClick={() => engine.shelfPlacing()}>T 선반 단</button>}
          <button type="button" className="btn green" onClick={() => engine.placeHere()}>E 놓기</button>
          {placing.from && propertyActive && <button type="button" className="btn" onClick={() => engine.storePlacing()}>보관</button>}
          <button type="button" className="btn" onClick={() => engine.cancelPlacing()}>그만</button>
        </div>
      )}
    </section>
  );
}
