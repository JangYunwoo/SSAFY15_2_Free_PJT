import { useUi } from '../game/ui.js';
import Dialog from './Dialog.jsx';
import CabPanel from './CabPanel.jsx';
import SubwayPanel from './SubwayPanel.jsx';
import RankingPanel from './RankingPanel.jsx';
import BagPanel from './BagPanel.jsx';
import QuestLog from './QuestLog.jsx';
import ShopPanel from './ShopPanel.jsx';
import PropertyPanel from './PropertyPanel.jsx';
import GaragePanel from './GaragePanel.jsx';
import ResidentsPanel from './ResidentsPanel.jsx';
import MapSearch from './MapSearch.jsx';
import RoomPanel from './RoomPanel.jsx';
import { MARKET_CAMERAS } from '../game/marketCamera.js';

const ARROWS = { KeyW: 'M6 15 L12 9 L18 15', KeyA: 'M15 6 L9 12 L15 18', KeyS: 'M6 9 L12 15 L18 9', KeyD: 'M9 6 L15 12 L9 18' };
const LABEL = { KeyW: '앞으로 걷기', KeyA: '왼쪽으로 걷기', KeyS: '뒤로 걷기', KeyD: '오른쪽으로 걷기', ShiftLeft: '초고속 달리기 또는 자동차 터보' };
const PAD_KEYS = ['', 'KeyW', '', 'KeyA', 'KeyS', 'KeyD', '', 'ShiftLeft', ''];

// 원래 서울섬 화면 배치: 왼쪽 위 구역·벨, 오른쪽 위 동그란 지도, 왼쪽 아래 시계, 오른쪽 아래 조작법
export default function WorldHud({ engine, mapRef, visible, inside }) {
  const hud = useUi((s) => s.hud);
  const coins = useUi((s) => s.player?.coins ?? 0);
  const server = useUi((s) => s.server);
  const account = useUi((s) => s.account);
  const hint = useUi((s) => s.hint);
  const prompt = useUi((s) => s.prompt);
  const dialog = useUi((s) => s.dialog);
  const mapBig = useUi((s) => s.mapBig);
  const touring = useUi((s) => s.touring);
  const show = visible && !touring;
  const place = useUi((s) => s.place);
  const placing = useUi((s) => s.placing);
  const marketCamera = useUi((s) => s.marketCamera);
  const propertyActive = useUi((s) => s.propertyActive);
  const propertyEditing = useUi((s) => s.propertyEditing);
  const shop = useUi((s) => s.shop);
  const ride = useUi((s) => s.ride);
  const navigation = useUi((s) => s.navigation);
  const quest = useUi((s) => s.quest);
  const storyQuest = useUi((s) => s.storyQuest);
  const driving = useUi((s) => s.driving);
  const speed = useUi((s) => s.speed);
  const express = useUi((s) => s.express);

  const pad = (code) => ({
    onPointerDown: (e) => { e.preventDefault(); engine?.padKey(code, true); },
    onPointerUp: () => engine?.padKey(code, false),
    onPointerLeave: () => engine?.padKey(code, false),
    onPointerCancel: () => engine?.padKey(code, false),
  });

  return (
    <section id="hud" className={`${show ? '' : 'hidden'}${inside ? ' inside' : ''}`}>
      <div className="hud-tl">
        <span className="pill" id="zoneP"><span id="area">{inside ? '실내' : hud.area}</span><span>{inside ? place : hud.zone}</span></span>
        <button type="button" className="pill btn-pill" id="bell" title="가방·벨 내역 (I)" onClick={() => engine?.openBag()}><span className="coin" /><b>{coins.toLocaleString()}</b> 벨
          {server === 'offline' && <em className="offline" title={account ? "다시 로그인하면 회원 기록을 불러와요. 회원 재화를 로컬에 지급하지 않아요." : "손님 체험은 이 브라우저에 저장돼요."}>{account ? "로그인 필요" : "손님 체험"}</em>}
          <small aria-hidden="true">🎒 I</small>
        </button>
        {quest && !inside && (
          <button type="button" className={`pill btn-pill quest-pill${quest.status === 'READY_TO_CLAIM' ? ' ready' : ''}`} id="questP" title="퀘스트 수첩 열기 (Q)" onClick={() => engine?.openQuestLog('active')}>
            <span aria-hidden="true">🍎</span>
            <span className="quest-text"><b>{quest.current}/{quest.target}</b> {quest.status === 'READY_TO_CLAIM' ? '보리에게 가져가기' : quest.title}</span>
            <i className="quest-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (quest.current / quest.target) * 100)}%` }} /></i>
          </button>
        )}
        {storyQuest && !inside && (
          <button type="button" className={`pill btn-pill quest-pill${storyQuest.status === 'READY_TO_CLAIM' ? ' ready' : ''}`} id="storyP" title="퀘스트 수첩 열기 (Q)" onClick={() => engine?.openQuestLog('active')}>
            <span aria-hidden="true">🧭</span>
            <span className="quest-text"><b>{storyQuest.current}/{storyQuest.target}</b> {storyQuest.next ? `${storyQuest.title} · ${storyQuest.next}` : storyQuest.title}</span>
            <i className="quest-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (storyQuest.current / storyQuest.target) * 100)}%` }} /></i>
          </button>
        )}
        <ResidentsPanel />
        {!inside && <button type="button" className="pill btn-pill" title="내 차 부르기 (V)" onClick={() => engine?.callCar()}>🚗 내 차 <small>V</small></button>}
        {!inside && <button type="button" className="pill btn-pill" title="자동차를 그려서 만들기 (G)" onClick={() => engine?.openGarage()}>🎨 차 만들기 <small>G</small></button>}
        {!inside && <button type="button" className="pill btn-pill" title="택시 부르기 (T)" onClick={() => engine?.openCab()}>🚕 택시 <small>T</small></button>}
        {!inside && <button type="button" className="pill btn-pill" title="미니게임 랭킹" onClick={() => engine?.openRanking('fruit')}>🏆 랭킹</button>}
        {!inside && account && <button type="button" className="pill btn-pill" title="여럿이 벌레 잡기 게임방" onClick={() => engine?.openRooms()}>🎮 게임방</button>}
        {!inside && <button type="button" className="pill btn-pill" title="퀘스트 수첩 (Q)" onClick={() => engine?.openQuestLog()}>📖 퀘스트 <small>Q</small></button>}
        {inside && account && !shop && ['car', 'furniture', 'top'].some((kind) => engine?.canTrade(kind)) && <button type="button" className="pill btn-pill" onClick={() => engine?.openMarket()}>🛍️ 이 상점의 주민 작품</button>}
        {inside && propertyActive && !placing && (!shop || ['homeEdit', 'homeFurniture'].includes(shop.kind)) && <>
          <button type="button" className="pill btn-pill" onClick={() => engine?.openHomeFurniture()}>🛒 가구 구매</button>
          {propertyEditing
            ? <><button type="button" className="pill btn-pill" onClick={() => engine?.showHomeFurnitureList()}>🛋️ 가구 목록</button><button type="button" className="pill btn-pill" onClick={() => engine?.finishHomeEdit()}>✅ 배치 완료</button></>
            : <button type="button" className="pill btn-pill" onClick={() => engine?.homeEdit()}>🛋️ 가구 배치</button>}
        </>}
        {inside && <button type="button" className="pill btn-pill" onClick={() => engine?.leaveShop()}>🚪 나가기</button>}
        {inside && marketCamera && <div className="market-camera" role="group" aria-label="수산시장 카메라">
          <span>시점</span>
          {MARKET_CAMERAS.map(({ id, label, description }) => <button type="button" key={id} aria-pressed={marketCamera === id}
            title={description} onClick={() => engine?.setMarketCamera(id)}>{label}</button>)}
        </div>}
      </div>
      <div className={`mapWrap${mapBig ? ' big' : ''}`}>
        {mapBig && <MapSearch engine={engine} />}
        <canvas ref={mapRef} title={mapBig ? '클릭: 목적지 고르기 · 드래그: 이동 · 휠: 확대/축소 · M·Esc: 닫기' : 'M·클릭: 큰 지도 열기 · 휠: 확대/축소'} />
      </div>
      <div id="clock"><small>{hud.date}</small><b><em>{hud.time}</em> <span>{hud.ampm}</span></b></div>
      {navigation && !inside && <div className="navigation-hud" aria-label="도보 길 안내">
        <span className="navigation-arrow" aria-hidden="true" style={{ transform: `rotate(${navigation.angle}deg)` }}>↑</span>
        <div><b>{navigation.automatic ? '자동 이동 · ' : '길 안내 · '}{navigation.name}</b><span>걸어서 약 {navigation.secs}초 · {navigation.automatic ? '이동 키 또는 Esc로 정지' : '하늘색 점선을 따라 이동하세요'}</span></div>
        <button type="button" className="btn" onClick={() => engine.stopNavigation()}>{navigation.automatic ? '자동 이동 정지' : '안내 종료'}</button>
      </div>}
      <div id="help">
        <span><b>WASD</b> 이동 <b>Shift</b> 초고속 달리기 <b>Space</b> 점프</span>
        <span><b>클릭</b> 그곳으로 걷기 <b>드래그</b> 시점 <b>휠</b> 확대</span>
        <span><b>E</b> 말 걸기 · 타기 <b>M</b> 지도 <b>T</b> 택시 <b>V</b> 내 차 <b>G</b> 차 만들기 <b>R</b> 시점</span>
        <span><b>Enter</b> 채팅</span>
      </div>
      <div id="pad">
        {PAD_KEYS.map((k, i) => (k ? (
          <button key={k} type="button" aria-label={LABEL[k]} {...pad(k)}>
            {k === 'ShiftLeft' ? <b aria-hidden="true">⚡</b> : <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d={ARROWS[k]} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>}
          </button>
        ) : <span key={i} />))}
      </div>
      {driving && !inside && <div id="speedo" className="pill" aria-live="off">🚗 <b>{speed || 0}</b> km/h {express && <em className="speedo-express">강변도로</em>} <small>E 내리기 · Shift/⚡ 터보</small></div>}
      {ride && <div id="ride" className="pill">🚃 초록 순환열차 <span>{ride.to}역 가는 중</span></div>}
      {hint && <div id="hint">WASD로 서울섬을 걸어 보세요<br />Shift/⚡를 누르면 초고속으로 달려요<br />땅을 클릭해도 그곳으로 걸어가요</div>}
      {prompt && !dialog && (
        <button type="button" id="prompt" onClick={() => engine?.interact()}><span className="k">E</span><span>{prompt}</span></button>
      )}
      {dialog && <Dialog engine={engine} dialog={dialog} />}
      <CabPanel engine={engine} />
      <SubwayPanel engine={engine} />
      <RankingPanel engine={engine} />
      <RoomPanel engine={engine} />
      <BagPanel engine={engine} />
      <QuestLog engine={engine} />
      <ShopPanel engine={engine} />
      <PropertyPanel engine={engine} inside={inside} />
      <GaragePanel engine={engine} />
      {placing && (
        <div id="placingBar" className="pill">
          <b>{placing.name}</b> 놓을 자리를 골라요
          <button type="button" className="btn" onClick={() => engine.rotatePlacing()}>R 돌리기</button>
          <button type="button" className="btn green" onClick={() => engine.placeHere()}>E 놓기</button>
          {placing.from && propertyActive && <button type="button" className="btn" onClick={() => engine.storePlacing()}>보관</button>}
          <button type="button" className="btn" onClick={() => engine.cancelPlacing()}>그만</button>
        </div>
      )}
    </section>
  );
}
