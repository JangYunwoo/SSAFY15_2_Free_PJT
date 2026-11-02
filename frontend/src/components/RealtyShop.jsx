import { useEffect, useState, useSyncExternalStore } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { blockerText } from '../game/housing.js';
import { isBrowsableProperty, isFarmTowerLot, isOnMapProperty, PROPERTY_CATEGORIES } from '../game/propertyDashboard.js';
import { FARM_RULES } from '../data/catalog.js';
import { HOME_RULES, HOUSE_STYLES, ROOF_COLORS, WALL_COLORS, MAX_HOME_LEVEL, homeLevel, houseStyle, isCustomColor, roofHex, wallHex } from '../game/homeSites.js';
import { mainStory } from '../game/mainStory.js';

// 🏘️ 동글서울 부동산 창 — 다른 가게와 같은 가게 창 (부동산 건물 안 복덕방 너구리에게 말 걸면 열림, ui.shop.kind 'realty')
//  매물(단독주택 사서 빈 땅에 짓기 · 아파트 · 오피스텔 사기 · 대출로 사기) · 내 부동산(들어가기 · 팔기 · 단독주택 자리 정하기 · 옮기기 · 넓히기) · 텃밭 분양(농장 빌딩)
//  단독주택 모양 · 색은 처음 지을 때(사기 · 자리 정하기) 여기서 고르고, 지은 뒤 바꾸기는 논현 홈데코(HomeDecorShop) 에서만
//  부동산은 사고팔기만 해요 — 가지고 있어도 수익은 쌓이지 않음 (V20261026012038). 서버가 순수익을 주면(옛 응답) 수익 받기를 보여 줌
//  가격 · 소유 · 수익 · 판매 조건은 모두 서버가 정함. 매물 건물 앞 · 주거 세대 문 앞에서는 parcelId 로 그 매물 구매 확인을 바로 연다
//  결과 안내(토스트) · 냥 잔액은 engine(homeResult) 이 맞춤

const ICONS = { HOME: '🏠', APARTMENT: '🏢', OFFICETEL: '🏬', FARM: '🌱' };
const BUY_BLOCKERS = { PROPERTY_LIMIT_REACHED: '부동산 5개 보유 중', INSUFFICIENT_COIN: '냥 부족', FARM_LIMIT_REACHED: '텃밭은 한 사람당 하나예요 · 농장 상점에서 칸을 넓혀 보세요' };
const LOAN_RATE = 0.7; // 대출 한도: 분양가의 70% (서버 LoanService 와 같은 기준 — 서버가 다시 확인)
const SALE_CATEGORIES = Object.entries(PROPERTY_CATEGORIES).filter(([k]) => k !== 'FARM');
const num = (n) => (Number(n) || 0).toLocaleString();

// 단독주택 미리보기 (모양 · 지붕 · 벽 색) — 섬 위 집 모양은 placedHomes.js
const SWATCH_LINE = { stroke: '#7a6550', strokeWidth: 1.5, strokeLinejoin: 'round' };
export function HouseSwatch({ style, roof, wall, small }) {
  const R = roofHex(roof), Wc = wallHex(wall), shape = houseStyle(style);
  return <svg className={small ? 'home-swatch small' : 'home-swatch'} viewBox="0 0 64 56" aria-hidden="true">
    {shape === 'gable' && <>
      <rect x="9" y="6" width="7" height="12" fill="#6e6a66" />
      <rect x="10" y="26" width="44" height="24" fill={Wc} {...SWATCH_LINE} />
      <rect x="10" y="43" width="44" height="7" fill="#b3a895" />
      <path d="M3 29 L18 13 L46 13 L61 29 Z" fill={R} {...SWATCH_LINE} />
      <path d="M25 29 L38 15 L51 29 Z" fill={Wc} />
      <path d="M22 30 L38 12 L54 30" fill="none" stroke={R} strokeWidth="3.5" strokeLinejoin="round" />
      <rect x="31" y="32" width="14" height="18" fill="#f1e8d6" />
      <rect x="33" y="34" width="10" height="16" fill={R} />
      <path d="M14 42 V36 a4 4 0 0 1 8 0 V42 Z" fill="#bfe3f2" stroke="#f1e8d6" strokeWidth="1.5" />
    </>}
    {shape === 'round' && <>
      <rect x="46" y="6" width="5" height="14" fill="#2c2c30" />
      <rect x="9" y="27" width="46" height="23" rx="11" fill={Wc} {...SWATCH_LINE} />
      <path d="M3 31 L12 23 L19 20 L26 12 L38 12 L45 20 L52 23 L61 31 Z" fill={R} {...SWATCH_LINE} />
      <path d="M12 23 L52 23 M19 20 L45 20" stroke="#7a6550" strokeWidth="1" opacity=".5" />
      <path d="M30 50 V39 a6 6 0 0 1 12 0 V50 Z" fill="#c98a2e" />
      <rect x="15" y="35" width="8" height="8" rx="2" fill="#bfe3f2" />
    </>}
    {shape === 'scallop' && <>
      <rect x="46" y="7" width="6" height="9" fill="#9a9c9f" />
      <rect x="10" y="27" width="44" height="21" fill={Wc} {...SWATCH_LINE} />
      <rect x="8" y="46" width="48" height="5" fill="#8e4a3d" />
      <path d="M3 30 L16 12 L48 12 L61 30 Z" fill={R} {...SWATCH_LINE} />
      {[[15, 16], [21, 16], [27, 16], [33, 16], [39, 16], [45, 16], [11, 22], [17, 22], [47, 22], [53, 22], [8, 28], [14, 28], [50, 28], [56, 28]].map(([x, y]) =>
        <path key={`${x}-${y}`} d={`M${x - 3} ${y} a3 3 0 0 0 6 0`} fill="none" stroke="#7a6550" strokeWidth="1" opacity=".45" />)}
      <path d="M21 36 V31 a11 11 0 0 1 22 0 V36 Z" fill={Wc} stroke="#9a6a43" strokeWidth="2.5" />
      <rect x="18" y="31" width="3.5" height="16" fill="#b26f3a" />
      <rect x="42.5" y="31" width="3.5" height="16" fill="#b26f3a" />
      <path d="M28 47 V39 a4 4 0 0 1 8 0 V47 Z" fill="#c98a2e" />
      <rect x="12" y="34" width="5" height="6" fill="#bfe3f2" stroke="#9a6a43" strokeWidth="1" />
    </>}
  </svg>;
}
export function StyleChips({ look, onPick, disabled }) {
  return <div className="shop-tabs home-styles" role="radiogroup" aria-label="모양">
    <span className="home-colors-label">모양</span>
    {HOUSE_STYLES.map((s) => <button key={s.id} type="button" role="radio" aria-checked={look.style === s.id} title={s.name}
      className={`chip${look.style === s.id ? ' on' : ''}`} disabled={disabled} onClick={() => { sfx.click(); onPick(s.id); }}>
      <HouseSwatch style={s.id} roof={look.roof} wall={look.wall} small />{s.name}</button>)}
  </div>;
}
// 직접 고르기 칩 동그라미: 무지개 테, 고른 색이 있으면 가운데에 그 색
const RAINBOW = 'conic-gradient(#ff6b6b, #ffd166, #8fd694, #6ec6ff, #b39ddb, #ff6b6b)';
export const customSwatch = (hex) => (hex ? `radial-gradient(circle, ${hex} 0 52%, #fff 53% 60%, transparent 61%), ${RAINBOW}` : RAINBOW);
export function ColorChips({ label, colors, value, onPick, disabled }) {
  const custom = isCustomColor(value);
  return <div className="shop-tabs home-colors" role="radiogroup" aria-label={label}>
    <span className="home-colors-label">{label}</span>
    {colors.map((c) => <button key={c.id} type="button" role="radio" aria-checked={value === c.id} title={c.name} aria-label={c.name}
      className={`chip${value === c.id ? ' on' : ''}`} disabled={disabled} onClick={() => { sfx.click(); onPick(c.id); }}><i style={{ background: c.hex }} /></button>)}
    {/* 직접 고르기: 아무 색 (#rrggbb) — 무지개 테 · 고른 뒤에는 가운데가 그 색 */}
    <label className={`chip home-color-custom${custom ? ' on' : ''}${disabled ? ' off' : ''}`} title="원하는 색 직접 고르기">
      <i style={{ background: customSwatch(custom && value) }} />아무 색
      <input type="color" aria-label={`${label} 색 직접 고르기`} value={custom ? value : (colors.find((c) => c.id === value) || colors[0]).hex} disabled={disabled}
        onChange={(e) => onPick(e.target.value.toLowerCase())} />
    </label>
  </div>;
}

export default function RealtyShop({ engine, player, parcelId, startTab, remote, onClose }) {
  const account = useUi((s) => s.account);
  const story = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const storyBuy = story?.status === 'ACTIVE' && story.currentChapter === 4 && story.currentStep === 'BUY_FIRST_HOME'
    && !story.completedSteps?.some((step) => step.stepCode === 'BUY_FIRST_HOME');
  const [tab, setTab] = useState(startTab || 'list'); // 내 집 문 · 내 집 앱은 '내 부동산'부터
  const [filter, setFilter] = useState('ALL');
  const [state, setState] = useState({ loading: true, parcels: [], mine: [], owned: null, error: null });
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null); // 구매 확인: 서버에서 다시 받은 매물
  const [loanFor, setLoanFor] = useState(null); // 대출로 사려고 고른 매물 parcelId
  const [selling, setSelling] = useState(null); // 판매 확인 중인 propertyId
  const [sold, setSold] = useState(null);       // 방금 판 결과
  const [expanding, setExpanding] = useState(false); // 집 넓히기 확인 중
  const [look, setLook] = useState({ style: HOUSE_STYLES[0].id, roof: ROOF_COLORS[0].id, wall: WALL_COLORS[0].id }); // 내 집 짓기: 고른 모양 · 색
  const [loanAmounts, setLoanAmounts] = useState({});

  const apply = (fresh) => setState({ loading: false, parcels: fresh.parcels, mine: fresh.mine, owned: fresh.owned, error: null });
  const load = async (active = () => true) => {
    try { const r = await engine.loadHomes(); if (active()) apply(r); }
    catch (e) { if (active()) setState((s) => ({ ...s, loading: false, error: e.message || '부동산을 불러오지 못했어요' })); }
  };
  useEffect(() => {
    if (!account) return undefined;
    let active = true;
    (async () => {
      await load(() => active);
      if (!active || !parcelId) return;
      try { setConfirm(await engine.homeDetail(parcelId)); }
      catch (e) { if (active) setState((s) => ({ ...s, error: e.message || '매물 정보를 불러오지 못했어요' })); }
    })();
    return () => { active = false; };
  }, [account, parcelId]); // eslint-disable-line react-hooks/exhaustive-deps

  // 요청 중에는 모든 버튼을 잠금. 결과에 새 목록이 실려 오면 그대로, 아니면 다시 받음
  const act = async (fn) => {
    if (busy) return null;
    setBusy(true);
    try { const r = await fn(); if (r?.fresh) apply(r.fresh); else if (r) await load(); return r; }
    finally { setBusy(false); }
  };
  const openConfirm = (id) => act(async () => {
    try { setConfirm(await engine.homeDetail(id)); }
    catch (e) { setState((s) => ({ ...s, error: e.message || '매물 정보를 불러오지 못했어요' })); }
    return null;
  });

  // 매물은 지도에 건물이 있는 것만 (송파 주거 단지 세대)
  const listings = state.parcels.filter((p) => isBrowsableProperty(p) && isOnMapProperty(p) && p.propertyClass !== 'FARM' && (filter === 'ALL' || p.propertyClass === filter));
  const mine = state.mine.filter((m) => m.propertyClass !== 'SHOP');
  const myLots = mine.filter(isFarmTowerLot);
  const hasFarm = mine.some((m) => m.propertyClass === 'FARM'); // 텃밭은 한 사람당 하나 (서버 FARM_LIMIT_REACHED · 옛 농장섬 포함)
  const owned = state.owned || {};
  const house = mine.find((m) => m.homeSite); // 배치형 단독주택 (한 사람당 하나)
  const housePlacement = house?.placement || null;
  useEffect(() => { if (housePlacement) setLook({ style: houseStyle(housePlacement.style), roof: housePlacement.roof, wall: housePlacement.wall }); }, [house?.propertyId, housePlacement?.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  const atLimit = (owned.heldProperties ?? mine.length) >= (owned.maxProperties ?? 5);
  const houseShort = HOME_RULES.price - player.coins;
  const houseLoanAmount = Math.floor(Number(loanAmounts.house) || Math.max(storyBuy ? 100 : 1, houseShort));
  const houseLoan = !house && !atLimit && (storyBuy || houseShort > 0) && houseLoanAmount >= (storyBuy ? 100 : 1)
    && player.coins + houseLoanAmount >= HOME_RULES.price && houseLoanAmount <= Math.floor(HOME_RULES.price * LOAN_RATE);
  const houseLevel = house?.homeLevel || 1, nextLevel = houseLevel < MAX_HOME_LEVEL ? homeLevel(houseLevel + 1) : null;
  // 옮기기는 지금 모양 · 색 그대로 (외관 바꾸기는 논현 홈데코)
  const placeHouse = (moving) => {
    sfx.click(); onClose();
    const shape = moving && housePlacement ? { style: houseStyle(housePlacement.style), roof: housePlacement.roof, wall: housePlacement.wall } : look;
    engine.startHomePlacement(house.propertyId, { ...shape, level: houseLevel }, moving);
  };
  const roomText = (l) => `방 ${num(l.halfX * 2)} × ${num(l.halfZ * 2)}m${l.floors > 1 ? ' · 2층' : ''} · 가구 ${l.maxFurniture}개`;
  // 폰 · 내 집 문(remote)에서는 가진 것만: 매물 · 단독주택 사기 · 텃밭 분양은 동글서울 부동산 건물에서만 (가진 단독주택 자리 정하기 · 옮기기는 내 부동산 탭에서)
  const tabs = [['list', '매물'], ['mine', `내 부동산${mine.length ? ` (${mine.length})` : ''}`], ['farm', '🌱 텃밭 분양']]
    .filter(([k]) => !remote || k === 'mine');

  // 단독주택 칸: 매물(전체 · 단독주택)에서는 사기, 내 부동산에서는 자리 정하기 · 옮기기 — 모양 · 색은 처음 지을 때만 고름 (지은 뒤엔 논현 홈데코)
  const houseCard = (
    <div className="realty-row realty-confirm home-build">
      <HouseSwatch style={look.style} roof={look.roof} wall={look.wall} />
      <span className="realty-info">
        <b>{house ? house.name : '🏡 단독주택 짓기'}{house && !housePlacement ? ' · 아직 자리를 안 정했어요' : ''}</b>
        {!housePlacement && <>
          <StyleChips look={look} disabled={busy} onPick={(style) => setLook((l) => ({ ...l, style }))} />
          <ColorChips label="지붕" colors={ROOF_COLORS} value={look.roof} disabled={busy} onPick={(roof) => setLook((l) => ({ ...l, roof }))} />
          <ColorChips label="벽" colors={WALL_COLORS} value={look.wall} disabled={busy} onPick={(wall) => setLook((l) => ({ ...l, wall }))} />
        </>}
        {!house && <small>섬의 빈 땅 아무 데나 지어요 · 한 사람당 한 채 · 처음 짓기 무료, 옮기기 {num(HOME_RULES.moveFee)}냥 · 지은 뒤 모양 · 색 바꾸기는 논현 홈데코에서 {num(HOME_RULES.recolorFee)}냥</small>}
        {housePlacement && <small>🎨 모양 · 지붕 · 벽 색 바꾸기는 논현 홈데코(논현 가구점 서쪽 길 건너)에서 해요</small>}
        {!house && <small>가격 <i className="coin" />{num(HOME_RULES.price)} · 내 냥 {num(player.coins)} · 사면 섬으로 나가 자리를 골라요</small>}
        {!house && atLimit && <small className="realty-blocker">{BUY_BLOCKERS.PROPERTY_LIMIT_REACHED}</small>}
        {storyBuy && !house && <small><b>첫 집은 대출을 100냥 이상 끼고 사요. 몽실 사장님 권유예요.</b></small>}
        {loanFor === 'house' && <small>내 냥 {num(player.coins)} + 대출 {num(houseLoanAmount)}. 하루 이자 1% · 14일 안에 동글서울 은행에서 갚기 · 못 갚으면 7일 뒤 압류돼 섬에서 집이 내려가요</small>}
        {house?.status === 'SUSPENDED' && <small className="realty-blocker">운영 중지된 집이에요</small>}
        {house && <small>🏗️ {houseLevel}단계 · {homeLevel(houseLevel).name} ({roomText(homeLevel(houseLevel))}){nextLevel
          ? <> · 다음 {nextLevel.level}단계 {nextLevel.name}: {roomText(nextLevel)}{nextLevel.floors > 1 && homeLevel(houseLevel).floors < 2 ? ' — 계단으로 오르는 2층이 생겨요' : ''}</>
          : ' · 가장 큰 집이에요'}</small>}
        {house && expanding && nextLevel && <small>넓히는 데 <i className="coin" />{num(nextLevel.price)} · 낸 돈은 집값에 더해져 팔 때 · 대출 받을 때 반영돼요 · 가구는 그대로예요</small>}
      </span>
      <span className="realty-actions">
        {!house && (houseLoan || storyBuy) && (loanFor === 'house'
          ? <>
            <button type="button" className="btn" disabled={busy} onClick={() => setLoanFor(null)}>취소</button>
            <input type="number" aria-label="단독주택 대출 금액" min={storyBuy ? 100 : 1} max={Math.floor(HOME_RULES.price * LOAN_RATE)} value={houseLoanAmount}
              onChange={(e) => setLoanAmounts((all) => ({ ...all, house: e.target.value }))} />
            <button type="button" className="btn green" disabled={busy || !houseLoan}
              onClick={() => act(async () => { const r = await engine.buyHomeSiteWithLoan(look, houseLoanAmount); setLoanFor(null); if (r?.ok) onClose(); return r?.ok ? null : r; })}>{num(houseLoanAmount)}냥 빌려서 사기</button>
          </>
          : <button type="button" className="btn" disabled={busy} onClick={() => setLoanFor('house')}><i className="coin" />{num(HOME_RULES.price)} · 대출로 사기</button>)}
        {!house && !houseLoan && !storyBuy && <button type="button" className="btn green" disabled={busy || atLimit || player.coins < HOME_RULES.price}
          onClick={() => act(async () => { const r = await engine.buyHomeSite(look); if (r?.ok) onClose(); return r?.ok ? null : r; })}>
          <i className="coin" />{num(HOME_RULES.price)}{player.coins < HOME_RULES.price ? ' · 냥 부족' : atLimit ? ' · 한도' : ' · 사기'}</button>}
        {house && !housePlacement && <button type="button" className="btn green" disabled={busy || house.status !== 'ACTIVE'} onClick={() => placeHouse(false)}>자리 정하기</button>}
        {house && housePlacement && <>
          <button type="button" className="btn" disabled={busy || house.status !== 'ACTIVE' || player.coins < HOME_RULES.moveFee} onClick={() => placeHouse(true)}>옮기기 · {num(HOME_RULES.moveFee)}냥</button>
          {house.spaceId && <button type="button" className="btn green" disabled={busy || house.status !== 'ACTIVE'} onClick={() => act(() => engine.enterHome(house.spaceId))}>들어가기</button>}
        </>}
        {house && nextLevel && (expanding
          ? <>
            <button type="button" className="btn" disabled={busy} onClick={() => setExpanding(false)}>취소</button>
            <button type="button" className="btn green" disabled={busy || house.status !== 'ACTIVE' || player.coins < nextLevel.price}
              onClick={() => act(async () => { const r = await engine.expandHome(house.propertyId, nextLevel.level); setExpanding(false); return r; })}>
              {nextLevel.name}으로 넓히기 · {num(nextLevel.price)}냥</button>
          </>
          : <button type="button" className="btn" disabled={busy || house.status !== 'ACTIVE' || player.coins < nextLevel.price} onClick={() => setExpanding(true)}>
            🏗️ 집 넓히기 · {num(nextLevel.price)}냥{player.coins < nextLevel.price ? ' · 냥 부족' : ''}</button>)}
      </span>
    </div>
  );

  let body;
  if (!account) body = <p className="shop-empty">부동산은 로그인한 주민만 사고팔 수 있어요. 시작 화면에서 로그인해 주세요.</p>;
  else if (state.loading) body = <p className="shop-empty">분양 목록을 불러오는 중이에요…</p>;
  else body = (
    <>
      <div className="shop-tabs">{tabs.map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} disabled={busy}
        onClick={() => { sfx.click(); setTab(k); setConfirm(null); setSelling(null); setLoanFor(null); }}>{t}</button>)}</div>
      {remote && <p className="shop-desc">매물 보기 · 사기 · 텃밭 분양은 동글서울 부동산 건물에서 할 수 있어요.</p>}
      {state.error && <p className="shop-empty">{state.error} <button type="button" className="btn" disabled={busy} onClick={() => act(async () => { await load(); return null; })}>다시 불러오기</button></p>}

      {tab === 'list' && <>
        <p className="shop-desc">단독주택 · 아파트 · 오피스텔을 사고팔 수 있어요 (가지고 있어도 수익은 생기지 않아요 · 단독주택은 사서 빈 땅에 직접 지어요). 냥이 모자라면 분양가의 70%까지 빌려서 살 수 있어요 · 부동산은 {owned.maxProperties ?? 5}개까지.</p>
        <div className="shop-tabs">{[['ALL', '전체'], ...SALE_CATEGORIES].map(([k, t]) => <button key={k} type="button" className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{t}</button>)}</div>
        {confirm && (
          <div className="realty-row realty-confirm">
            <span className="item-icon">{ICONS[confirm.propertyClass] || '🏠'}</span>
            <span className="realty-info"><b>{confirm.name} 구매 확인</b>
              <small>분양가 <i className="coin" />{num(confirm.price)} · 내 냥 {num(player.coins)}</small>
              {confirm.status !== 'AVAILABLE' && <small className="realty-blocker">{confirm.status === 'MINE' ? '이미 가진 부동산이에요' : '지금은 살 수 없어요'}</small>}
              {(confirm.requirements?.blockers || []).map((b) => <small key={b} className="realty-blocker">{BUY_BLOCKERS[b] || b}</small>)}
            </span>
            <button type="button" className="btn" disabled={busy} onClick={() => setConfirm(null)}>취소</button>
            <button type="button" className="btn green" disabled={busy || storyBuy || confirm.status !== 'AVAILABLE' || (confirm.requirements?.blockers || []).length > 0}
              onClick={() => act(async () => { const r = await engine.buyHome(confirm.parcelId); if (r?.ok) setConfirm(null); return r; })}>사기</button>
          </div>
        )}
        <div className="realty-list">
          {(filter === 'ALL' || filter === 'HOME') && houseCard}
          {!listings.length && filter !== 'ALL' && filter !== 'HOME' && <p className="shop-empty">이 종류의 매물이 없어요.</p>}
          {listings.map((x) => {
            const blockers = x.requirements?.blockers || [], limit = blockers.includes('PROPERTY_LIMIT_REACHED');
            const short = x.price - player.coins;
            const loanAmount = Math.floor(Number(loanAmounts[x.parcelId]) || Math.max(storyBuy ? 100 : 1, short));
            const canLoan = x.status === 'AVAILABLE' && !limit && (storyBuy || short > 0) && loanAmount >= (storyBuy ? 100 : 1)
              && player.coins + loanAmount >= x.price && loanAmount <= Math.floor(x.price * LOAN_RATE);
            if (loanFor === x.parcelId && (canLoan || storyBuy)) return (
              <div key={x.parcelId} className="realty-row loan-confirm">
                <span className="item-icon">🏦</span>
                <span className="realty-info"><b>{x.name} · 대출 끼고 사기</b>
                  {storyBuy && <small><b>첫 집은 대출을 100냥 이상 끼고 사요. 몽실 사장님 권유예요.</b></small>}
                  <small>내 냥 {num(player.coins)} + 대출 {num(loanAmount)}. 하루 이자 1% · 14일 안에 동글서울 은행에서 갚기 · 못 갚으면 7일 뒤 압류돼요</small></span>
                <input type="number" aria-label={`${x.name} 대출 금액`} min={storyBuy ? 100 : 1} max={Math.floor(x.price * LOAN_RATE)} value={loanAmount}
                  onChange={(e) => setLoanAmounts((all) => ({ ...all, [x.parcelId]: e.target.value }))} />
                <button type="button" className="btn" disabled={busy} onClick={() => setLoanFor(null)}>취소</button>
                <button type="button" className="btn green" disabled={busy || !canLoan} onClick={() => act(async () => { const r = await engine.buyHomeWithLoan(x.parcelId, loanAmount); setLoanFor(null); return r; })}>빌려서 사기</button>
              </div>
            );
            const mineRow = mine.find((m) => m.parcelId === x.parcelId);
            return (
              <div key={x.parcelId} className={`realty-row${x.status === 'MINE' ? ' mine' : ''}`}>
                <span className="item-icon">{x.status === 'MINE' ? '🏡' : x.status === 'SOLD' ? '🔒' : ICONS[x.propertyClass] || '🏠'}</span>
                <span className="realty-info"><b>{x.name}</b>
                  <small>{x.district} · {PROPERTY_CATEGORIES[x.propertyClass] || x.classDisplayName}{x.unitLabel ? ` · ${x.unitLabel}` : ''}{x.status === 'SOLD' ? ` · ${x.ownerName} 소유` : ''}</small>
                  {x.status === 'AVAILABLE' && limit && <small className="realty-blocker">{BUY_BLOCKERS.PROPERTY_LIMIT_REACHED}</small>}
                </span>
                {x.status === 'MINE' ? (mineRow?.spaceId
                  ? <button type="button" className="btn green" disabled={busy || mineRow.status !== 'ACTIVE'} onClick={() => act(() => engine.enterHome(mineRow.spaceId))}>들어가기</button>
                  : <span className="realty-sold">내 소유</span>)
                  : x.status === 'AVAILABLE'
                    ? (canLoan || storyBuy)
                      ? <button type="button" className="btn" disabled={busy} onClick={() => setLoanFor(x.parcelId)}><i className="coin" />{num(x.price)} · 대출로 사기</button>
                      : <button type="button" className="btn green" disabled={busy || limit || player.coins < x.price} onClick={() => openConfirm(x.parcelId)}><i className="coin" />{num(x.price)}{limit ? ' · 한도' : player.coins < x.price ? ' · 냥 부족' : ' · 사기'}</button>
                    : <span className="realty-sold">{x.status === 'SOLD' ? '팔림' : '분양 중지'}</span>}
              </div>
            );
          })}
        </div>
      </>}

      {tab === 'mine' && <>
        <p className="shop-desc">부동산 {owned.heldProperties ?? mine.length} / {owned.maxProperties ?? 5}개 · 팔면 매입 기준가에서 수수료를 뺀 만큼 받아요.</p>
        {sold && <p className="realty-sold-banner">✅ {sold.name}을(를) {num(sold.payout)}냥에 팔았어요{sold.settledIncome > 0 ? ` · 남은 수익 ${num(sold.settledIncome)}냥 정산` : ''}</p>}
        {!mine.length && <p className="shop-empty">가진 부동산이 없어요. {remote ? '동글서울 부동산 건물에서 사 보세요.' : '매물 탭에서 사 보세요.'}</p>}
        <div className="realty-list">
          {house && houseCard}
          {mine.map((m) => {
            const q = m.sellQuote || {}, blockers = m.sellBlockers || [], confirming = selling === m.propertyId, farm = m.propertyClass === 'FARM';
            return (
              <div key={m.propertyId} className="realty-row mine realty-owned">
                <span className="item-icon">{ICONS[m.propertyClass] || '🏡'}</span>
                <span className="realty-info"><b>{m.name}{m.status === 'SUSPENDED' ? ' · 운영 중지' : ''}</b>
                  <small>{PROPERTY_CATEGORIES[m.propertyClass] || m.classDisplayName} · 매입 {num(m.purchasePrice)}냥</small>
                  <small className="realty-stats">{m.netIncomePerMinute > 0 && <>받을 수익 <i className="coin" />{num(m.claimableIncome)} · </>}판매가 {num(q.payout)} (수수료 {num(q.fee)})</small>
                  {confirming && <small>판매 확인: {num(q.gross)} − 수수료 {num(q.fee)} = <b>{num(q.payout)}냥</b>{m.claimableIncome > 0 ? ` + 남은 수익 ${num(m.claimableIncome)}냥` : ''}{farm ? ' · 심은 작물과 넓힌 칸은 함께 끝나요 (수확 후 팔아 주세요)' : ''}</small>}
                  {blockers.map((b) => <small key={b.code} className="realty-blocker">{blockerText(b)}</small>)}
                </span>
                <span className="realty-actions">
                  {farm
                    ? <button type="button" className="btn" disabled={busy} onClick={() => { onClose(); engine.openPhone?.('farm'); }}>텃밭 보기</button>
                    : m.homeSite && !m.placement
                      ? <button type="button" className="btn green" disabled={busy || m.status !== 'ACTIVE'} onClick={() => placeHouse(false)}>자리 정하기</button>
                      : m.spaceId && <button type="button" className="btn" disabled={busy || m.status !== 'ACTIVE'} onClick={() => act(() => engine.enterHome(m.spaceId))}>들어가기</button>}
                  {m.netIncomePerMinute > 0 && <button type="button" className="btn" disabled={busy || m.status !== 'ACTIVE' || !(m.claimableIncome > 0)} onClick={() => act(() => engine.claimHomeIncome(m.propertyId))}>수익 받기</button>}
                  {confirming
                    ? <>
                      <button type="button" className="btn" disabled={busy} onClick={() => setSelling(null)}>취소</button>
                      <button type="button" className="btn green" disabled={busy || !m.canSell} onClick={() => act(async () => {
                        const r = await engine.sellHome(m.propertyId);
                        if (r?.ok) { setSelling(null); setSold({ name: m.name, payout: r.payout, settledIncome: r.settledIncome }); }
                        return r;
                      })}>팔기 확정</button>
                    </>
                    : <button type="button" className="btn" disabled={busy || !m.canSell} onClick={() => { setSold(null); setSelling(m.propertyId); }}>팔기</button>}
                </span>
              </div>
            );
          })}
        </div>
      </>}

      {tab === 'farm' && <>
        <p className="shop-desc">농장섬 농장 빌딩의 텃밭 한 칸을 {num(FARM_RULES.lotPrice)}냥에 분양해요. 빈 자리 중 가장 아래층부터 드리고, 다 차면 위층이 새로 생겨요.
          받으면 바로 밭 {FARM_RULES.basePlots}칸이 생기고 {FARM_RULES.maxPlots}칸까지 넓힐 수 있어요 (넓히기 · 씨앗 · 작물 팔기는 농장섬 농장 상점). 텃밭은 한 사람당 하나예요.</p>
        <div className="realty-list">
          {myLots.map((m) => (
            <div key={m.propertyId} className="realty-row mine">
              <span className="item-icon">🌱</span>
              <span className="realty-info"><b>{m.name}</b><small>매입 {num(m.purchasePrice)}냥 · 팔 때는 내 부동산 탭에서</small></span>
              <button type="button" className="btn" disabled={busy} onClick={() => { onClose(); engine.openPhone?.('farm'); }}>텃밭 보기</button>
            </div>
          ))}
          {!hasFarm && <div className="realty-row realty-confirm">
            <span className="item-icon">🏢</span>
            <span className="realty-info"><b>농장 빌딩 텃밭 분양받기</b>
              <small>분양가 <i className="coin" />{num(FARM_RULES.lotPrice)} · 내 냥 {num(player.coins)} · 운영 수익 없음 (작물을 팔아 벌어요)</small>
            </span>
            <button type="button" className="btn green" disabled={busy || player.coins < FARM_RULES.lotPrice}
              onClick={() => act(async () => { const r = await engine.claimFarmLot(); if (!r?.ok) setState((s) => ({ ...s, error: r?.message })); return r; })}>
              <i className="coin" />{num(FARM_RULES.lotPrice)}{player.coins < FARM_RULES.lotPrice ? ' · 냥 부족' : ' · 분양받기'}
            </button>
          </div>}
          {hasFarm && <p className="shop-empty">{BUY_BLOCKERS.FARM_LIMIT_REACHED}</p>}
        </div>
      </>}
    </>
  );
  return (
    <div id="shopPanel" className="panel shop-realty" role="dialog" aria-label="동글서울 부동산"
      onKeyDownCapture={(e) => { if (e.key === 'Escape' && !e.target.closest('dialog[open]')) { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <div className="shop-head">
        <h2>🏘️ 동글서울 부동산</h2>
        <span className="pill shop-coins"><span className="coin" /><b>{(player.coins || 0).toLocaleString()}</b> 냥</span>
        <button type="button" className="btn shop-x" onClick={onClose}>닫기</button>
      </div>
      {body}
    </div>
  );
}
