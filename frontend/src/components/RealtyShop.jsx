import { useEffect, useState, useSyncExternalStore } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { blockerText } from '../game/housing.js';
import { isBrowsableProperty, isFarmTowerLot, isOnMapProperty, PROPERTY_CATEGORIES } from '../game/propertyDashboard.js';
import { FARM_RULES } from '../data/catalog.js';
import { HOME_RULES, HOUSE_STYLES, ROOF_COLORS, WALL_COLORS, MAX_HOME_LEVEL, homeLevel, houseStyle, isCustomColor, roofHex, wallHex } from '../game/homeSites.js';
import { mainStory } from '../game/mainStory.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { englishContent, localizeItemName } from '../i18n/content.js';

// 🏘️ 동글서울 부동산 창 — 다른 가게와 같은 가게 창 (부동산 건물 안 복덕방 너구리에게 말 걸면 열림, ui.shop.kind 'realty')
//  매물(단독주택 사서 빈 땅에 짓기 · 아파트 · 오피스텔 사기 · 대출로 사기) · 내 부동산(들어가기 · 팔기 · 단독주택 자리 정하기 · 옮기기 · 넓히기) · 텃밭 분양(농장 빌딩)
//  단독주택 모양 · 색은 처음 지을 때(사기 · 자리 정하기) 여기서 고르고, 지은 뒤 바꾸기는 논현 홈데코(HomeDecorShop) 에서만
//  부동산은 사고팔기만 해요 — 가지고 있어도 수익은 쌓이지 않음 (V20261026012038). 서버가 순수익을 주면(옛 응답) 수익 받기를 보여 줌
//  가격 · 소유 · 수익 · 판매 조건은 모두 서버가 정함. 매물 건물 앞 · 주거 세대 문 앞에서는 parcelId 로 그 매물 구매 확인을 바로 연다
//  결과 안내(토스트) · 냥 잔액은 engine(homeResult) 이 맞춤

const ICONS = { HOME: '🏠', APARTMENT: '🏢', OFFICETEL: '🏬', FARM: '🌱' };
const BUY_BLOCKERS = { PROPERTY_LIMIT_REACHED: 'realtyBlockLimit', INSUFFICIENT_COIN: 'shopNotEnough', FARM_LIMIT_REACHED: 'realtyBlockFarm' };
const buyBlocker = (code) => (BUY_BLOCKERS[code] ? i18n.t(BUY_BLOCKERS[code]) : code);
// 부동산 종류 · 집 단계 이름 (propertyDashboard.js · home-sites.json 은 한국어) — 번역 키
const CLASS_KEYS = { HOME: 'realtyClassHome', APARTMENT: 'realtyClassApartment', OFFICETEL: 'realtyClassOfficetel', FARM: 'realtyClassFarm' };
const classLabel = (k) => (CLASS_KEYS[k] ? i18n.t(CLASS_KEYS[k]) : PROPERTY_CATEGORIES[k]);
const levelName = (level) => (level.level >= 1 && level.level <= 5 ? i18n.t(`realtyLevelName${level.level}`) : level.name);
// 판매 막힘 사유 (housing.js 는 한국어 문구) — 영어는 공통 문구
const sellBlocker = (b) => (i18n.get() === 'ko' ? blockerText(b) : i18n.t('realtySellBlocked'));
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
  const { language, t } = useI18n();
  return <div className="shop-tabs home-styles" role="radiogroup" aria-label={t('realtyStyle')}>
    <span className="home-colors-label">{t('realtyStyle')}</span>
    {HOUSE_STYLES.map((s) => <button key={s.id} type="button" role="radio" aria-checked={look.style === s.id} title={localizeItemName(s.name, s.id, language)}
      className={`chip${look.style === s.id ? ' on' : ''}`} disabled={disabled} onClick={() => { sfx.click(); onPick(s.id); }}>
      <HouseSwatch style={s.id} roof={look.roof} wall={look.wall} small />{localizeItemName(s.name, s.id, language)}</button>)}
  </div>;
}
// 직접 고르기 칩 동그라미: 무지개 테, 고른 색이 있으면 가운데에 그 색
const RAINBOW = 'conic-gradient(#ff6b6b, #ffd166, #8fd694, #6ec6ff, #b39ddb, #ff6b6b)';
export const customSwatch = (hex) => (hex ? `radial-gradient(circle, ${hex} 0 52%, #fff 53% 60%, transparent 61%), ${RAINBOW}` : RAINBOW);
export function ColorChips({ label, colors, value, onPick, disabled }) {
  const { language, t } = useI18n();
  const colorName = (c) => englishContent(c.name, { language, code: c.id, fallback: 'Color' });
  const custom = isCustomColor(value);
  return <div className="shop-tabs home-colors" role="radiogroup" aria-label={label}>
    <span className="home-colors-label">{label}</span>
    {colors.map((c) => <button key={c.id} type="button" role="radio" aria-checked={value === c.id} title={colorName(c)} aria-label={colorName(c)}
      className={`chip${value === c.id ? ' on' : ''}`} disabled={disabled} onClick={() => { sfx.click(); onPick(c.id); }}><i style={{ background: c.hex }} /></button>)}
    {/* 직접 고르기: 아무 색 (#rrggbb) — 무지개 테 · 고른 뒤에는 가운데가 그 색 */}
    <label className={`chip home-color-custom${custom ? ' on' : ''}${disabled ? ' off' : ''}`} title={t('shopCustomColorTitle')}>
      <i style={{ background: customSwatch(custom && value) }} />{t('shopAnyColor')}
      <input type="color" aria-label={t('shopCustomColorAria', { label })} value={custom ? value : (colors.find((c) => c.id === value) || colors[0]).hex} disabled={disabled}
        onChange={(e) => onPick(e.target.value.toLowerCase())} />
    </label>
  </div>;
}

export default function RealtyShop({ engine, player, parcelId, startTab, remote, onClose }) {
  const { t } = useI18n();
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
    catch (e) { if (active()) setState((s) => ({ ...s, loading: false, error: localizedErrorMessage(e, i18n.t, 'realtyLoadFailed') })); }
  };
  useEffect(() => {
    if (!account) return undefined;
    let active = true;
    (async () => {
      await load(() => active);
      if (!active || !parcelId) return;
      try { setConfirm(await engine.homeDetail(parcelId)); }
      catch (e) { if (active) setState((s) => ({ ...s, error: localizedErrorMessage(e, i18n.t, 'realtyDetailFailed') })); }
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
    catch (e) { setState((s) => ({ ...s, error: localizedErrorMessage(e, i18n.t, 'realtyDetailFailed') })); }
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
    sfx.click();
    const shape = moving && housePlacement ? { style: houseStyle(housePlacement.style), roof: housePlacement.roof, wall: housePlacement.wall } : look;
    engine.startHomePlacement(house.propertyId, { ...shape, level: houseLevel }, moving);
  };
  const roomText = (l) => t('realtyRoomText', { x: num(l.halfX * 2), z: num(l.halfZ * 2), floors: l.floors > 1 ? t('realtyTwoFloors') : '', furniture: l.maxFurniture });
  // 폰 · 내 집 문(remote)에서는 가진 것만: 매물 · 단독주택 사기 · 텃밭 분양은 동글서울 부동산 건물에서만 (가진 단독주택 자리 정하기 · 옮기기는 내 부동산 탭에서)
  const tabs = [['list', t('realtyTabList')], ['mine', `${t('realtyTabMine')}${mine.length ? ` (${mine.length})` : ''}`], ['farm', t('realtyTabFarm')]]
    .filter(([k]) => !remote || k === 'mine');

  // 단독주택 칸: 매물(전체 · 단독주택)에서는 사기, 내 부동산에서는 자리 정하기 · 옮기기 — 모양 · 색은 처음 지을 때만 고름 (지은 뒤엔 논현 홈데코)
  const houseCard = (
    <div className="realty-row realty-confirm home-build">
      <HouseSwatch style={look.style} roof={look.roof} wall={look.wall} />
      <span className="realty-info">
        <b>{house ? house.name : t('realtyBuildHouse')}{house && !housePlacement ? ` · ${t('realtyNotPlaced')}` : ''}</b>
        {!housePlacement && <>
          <StyleChips look={look} disabled={busy} onPick={(style) => setLook((l) => ({ ...l, style }))} />
          <ColorChips label={t('realtyRoof')} colors={ROOF_COLORS} value={look.roof} disabled={busy} onPick={(roof) => setLook((l) => ({ ...l, roof }))} />
          <ColorChips label={t('realtyWall')} colors={WALL_COLORS} value={look.wall} disabled={busy} onPick={(wall) => setLook((l) => ({ ...l, wall }))} />
        </>}
        {!house && <small>{t('realtyHouseRules', { move: num(HOME_RULES.moveFee), recolor: num(HOME_RULES.recolorFee) })}</small>}
        {housePlacement && <small>{t('realtyRecolorHint')}</small>}
        {!house && <small>{t('realtyPrice')} <i className="coin" />{num(HOME_RULES.price)} · {t('realtyHousePriceAfter', { coins: num(player.coins) })}</small>}
        {!house && atLimit && <small className="realty-blocker">{buyBlocker('PROPERTY_LIMIT_REACHED')}</small>}
        {storyBuy && !house && <small><b>{t('realtyStoryLoan')}</b></small>}
        {loanFor === 'house' && <small>{t('realtyHouseLoanInfo', { coins: num(player.coins), loan: num(houseLoanAmount) })}</small>}
        {house?.status === 'SUSPENDED' && <small className="realty-blocker">{t('realtySuspendedHouse')}</small>}
        {house && <small>{t('realtyLevel', { level: houseLevel, name: levelName(homeLevel(houseLevel)), room: roomText(homeLevel(houseLevel)) })}{nextLevel
          ? <>{t('realtyNextLevel', { level: nextLevel.level, name: levelName(nextLevel), room: roomText(nextLevel) })}{nextLevel.floors > 1 && homeLevel(houseLevel).floors < 2 ? t('realtyStairsNote') : ''}</>
          : t('realtyBiggest')}</small>}
        {house && expanding && nextLevel && <small>{t('realtyExpandCost')} <i className="coin" />{num(nextLevel.price)} · {t('realtyExpandNote')}</small>}
      </span>
      <span className="realty-actions">
        {!house && (houseLoan || storyBuy) && (loanFor === 'house'
          ? <>
            <button type="button" className="btn" disabled={busy} onClick={() => setLoanFor(null)}>{t('shopCancel')}</button>
            <input type="number" aria-label={t('realtyHouseLoanAria')} min={storyBuy ? 100 : 1} max={Math.floor(HOME_RULES.price * LOAN_RATE)} value={houseLoanAmount}
              onChange={(e) => setLoanAmounts((all) => ({ ...all, house: e.target.value }))} />
            <button type="button" className="btn green" disabled={busy || !houseLoan}
              onClick={() => act(async () => { const r = await engine.buyHomeSiteWithLoan(look, houseLoanAmount); setLoanFor(null); if (r?.ok) onClose(); return r?.ok ? null : r; })}>{t('realtyBorrowBuy', { amount: num(houseLoanAmount) })}</button>
          </>
          : <button type="button" className="btn" disabled={busy} onClick={() => setLoanFor('house')}><i className="coin" />{num(HOME_RULES.price)} · {t('realtyBuyWithLoan')}</button>)}
        {!house && !houseLoan && !storyBuy && <button type="button" className="btn green" disabled={busy || atLimit || player.coins < HOME_RULES.price}
          onClick={() => act(async () => { const r = await engine.buyHomeSite(look); if (r?.ok) onClose(); return r?.ok ? null : r; })}>
          <i className="coin" />{num(HOME_RULES.price)} · {player.coins < HOME_RULES.price ? t('shopNotEnough') : atLimit ? t('realtyLimit') : t('shopBuy')}</button>}
        {house && !housePlacement && <button type="button" className="btn green" disabled={busy || house.status !== 'ACTIVE'} onClick={() => placeHouse(false)}>{t('realtyPlace')}</button>}
        {house && housePlacement && <>
          <button type="button" className="btn" disabled={busy || house.status !== 'ACTIVE' || player.coins < HOME_RULES.moveFee} onClick={() => placeHouse(true)}>{t('realtyMove', { fee: num(HOME_RULES.moveFee) })}</button>
          {house.spaceId && <button type="button" className="btn green" disabled={busy || house.status !== 'ACTIVE'} onClick={() => act(() => engine.enterHome(house.spaceId))}>{t('realtyEnter')}</button>}
        </>}
        {house && nextLevel && (expanding
          ? <>
            <button type="button" className="btn" disabled={busy} onClick={() => setExpanding(false)}>{t('shopCancel')}</button>
            <button type="button" className="btn green" disabled={busy || house.status !== 'ACTIVE' || player.coins < nextLevel.price}
              onClick={() => act(async () => { const r = await engine.expandHome(house.propertyId, nextLevel.level); setExpanding(false); return r; })}>
              {t('realtyExpandTo', { name: levelName(nextLevel), price: num(nextLevel.price) })}</button>
          </>
          : <button type="button" className="btn" disabled={busy || house.status !== 'ACTIVE' || player.coins < nextLevel.price} onClick={() => setExpanding(true)}>
            {t('realtyExpand', { price: num(nextLevel.price) })}{player.coins < nextLevel.price ? ` · ${t('shopNotEnough')}` : ''}</button>)}
      </span>
    </div>
  );

  let body;
  if (!account) body = <p className="shop-empty">{t('realtyLogin')}</p>;
  else if (state.loading) body = <p className="shop-empty">{t('realtyLoading')}</p>;
  else body = (
    <>
      <div className="shop-tabs">{tabs.map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} disabled={busy}
        onClick={() => { sfx.click(); setTab(k); setConfirm(null); setSelling(null); setLoanFor(null); }}>{t}</button>)}</div>
      {remote && <p className="shop-desc">{t('realtyRemoteDesc')}</p>}
      {state.error && <p className="shop-empty">{state.error} <button type="button" className="btn" disabled={busy} onClick={() => act(async () => { await load(); return null; })}>{t('shopReload')}</button></p>}

      {tab === 'list' && <>
        <p className="shop-desc">{t('realtyListDesc', { max: owned.maxProperties ?? 5 })}</p>
        <div className="shop-tabs">{[['ALL'], ...SALE_CATEGORIES].map(([k]) => <button key={k} type="button" className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{k === 'ALL' ? t('realtyClassAll') : classLabel(k)}</button>)}</div>
        {confirm && (
          <div className="realty-row realty-confirm">
            <span className="item-icon">{ICONS[confirm.propertyClass] || '🏠'}</span>
            <span className="realty-info"><b>{t('realtyConfirmTitle', { name: confirm.name })}</b>
              <small>{t('realtySalePrice')} <i className="coin" />{num(confirm.price)} · {t('realtyMyCoins', { coins: num(player.coins) })}</small>
              {confirm.status !== 'AVAILABLE' && <small className="realty-blocker">{confirm.status === 'MINE' ? t('realtyAlreadyOwned') : t('realtyUnavailable')}</small>}
              {(confirm.requirements?.blockers || []).map((b) => <small key={b} className="realty-blocker">{buyBlocker(b)}</small>)}
            </span>
            <button type="button" className="btn" disabled={busy} onClick={() => setConfirm(null)}>{t('shopCancel')}</button>
            <button type="button" className="btn green" disabled={busy || storyBuy || confirm.status !== 'AVAILABLE' || (confirm.requirements?.blockers || []).length > 0}
              onClick={() => act(async () => { const r = await engine.buyHome(confirm.parcelId); if (r?.ok) setConfirm(null); return r; })}>{t('shopBuy')}</button>
          </div>
        )}
        <div className="realty-list">
          {(filter === 'ALL' || filter === 'HOME') && houseCard}
          {!listings.length && filter !== 'ALL' && filter !== 'HOME' && <p className="shop-empty">{t('realtyNoListings')}</p>}
          {listings.map((x) => {
            const blockers = x.requirements?.blockers || [], limit = blockers.includes('PROPERTY_LIMIT_REACHED');
            const short = x.price - player.coins;
            const loanAmount = Math.floor(Number(loanAmounts[x.parcelId]) || Math.max(storyBuy ? 100 : 1, short));
            const canLoan = x.status === 'AVAILABLE' && !limit && (storyBuy || short > 0) && loanAmount >= (storyBuy ? 100 : 1)
              && player.coins + loanAmount >= x.price && loanAmount <= Math.floor(x.price * LOAN_RATE);
            if (loanFor === x.parcelId && (canLoan || storyBuy)) return (
              <div key={x.parcelId} className="realty-row loan-confirm">
                <span className="item-icon">🏦</span>
                <span className="realty-info"><b>{t('realtyLoanTitle', { name: x.name })}</b>
                  {storyBuy && <small><b>{t('realtyStoryLoan')}</b></small>}
                  <small>{t('realtyLoanInfo', { coins: num(player.coins), loan: num(loanAmount) })}</small></span>
                <input type="number" aria-label={t('realtyLoanAria', { name: x.name })} min={storyBuy ? 100 : 1} max={Math.floor(x.price * LOAN_RATE)} value={loanAmount}
                  onChange={(e) => setLoanAmounts((all) => ({ ...all, [x.parcelId]: e.target.value }))} />
                <button type="button" className="btn" disabled={busy} onClick={() => setLoanFor(null)}>{t('shopCancel')}</button>
                <button type="button" className="btn green" disabled={busy || !canLoan} onClick={() => act(async () => { const r = await engine.buyHomeWithLoan(x.parcelId, loanAmount); setLoanFor(null); return r; })}>{t('realtyBorrowBuyShort')}</button>
              </div>
            );
            const mineRow = mine.find((m) => m.parcelId === x.parcelId);
            return (
              <div key={x.parcelId} className={`realty-row${x.status === 'MINE' ? ' mine' : ''}`}>
                <span className="item-icon">{x.status === 'MINE' ? '🏡' : x.status === 'SOLD' ? '🔒' : ICONS[x.propertyClass] || '🏠'}</span>
                <span className="realty-info"><b>{x.name}</b>
                  <small>{x.district} · {classLabel(x.propertyClass) || x.classDisplayName}{x.unitLabel ? ` · ${x.unitLabel}` : ''}{x.status === 'SOLD' ? ` · ${t('realtyOwnedBy', { name: x.ownerName })}` : ''}</small>
                  {x.status === 'AVAILABLE' && limit && <small className="realty-blocker">{buyBlocker('PROPERTY_LIMIT_REACHED')}</small>}
                </span>
                {x.status === 'MINE' ? (mineRow?.spaceId
                  ? <button type="button" className="btn green" disabled={busy || mineRow.status !== 'ACTIVE'} onClick={() => act(() => engine.enterHome(mineRow.spaceId))}>{t('realtyEnter')}</button>
                  : <span className="realty-sold">{t('realtyMineTag')}</span>)
                  : x.status === 'AVAILABLE'
                    ? (canLoan || storyBuy)
                      ? <button type="button" className="btn" disabled={busy} onClick={() => setLoanFor(x.parcelId)}><i className="coin" />{num(x.price)} · {t('realtyBuyWithLoan')}</button>
                      : <button type="button" className="btn green" disabled={busy || limit || player.coins < x.price} onClick={() => openConfirm(x.parcelId)}><i className="coin" />{num(x.price)} · {limit ? t('realtyLimit') : player.coins < x.price ? t('shopNotEnough') : t('shopBuy')}</button>
                    : <span className="realty-sold">{x.status === 'SOLD' ? t('realtySoldTag') : t('realtyStoppedTag')}</span>}
              </div>
            );
          })}
        </div>
      </>}

      {tab === 'mine' && <>
        <p className="shop-desc">{t('realtyMineDesc', { held: owned.heldProperties ?? mine.length, max: owned.maxProperties ?? 5 })}</p>
        {sold && <p className="realty-sold-banner">{t('realtySoldBanner', { name: sold.name, payout: num(sold.payout), settled: sold.settledIncome > 0 ? t('realtySettled', { amount: num(sold.settledIncome) }) : '' })}</p>}
        {!mine.length && <p className="shop-empty">{t('realtyNoneOwned')} {remote ? t('realtyBuyAtBuilding') : t('realtyBuyAtList')}</p>}
        <div className="realty-list">
          {house && houseCard}
          {mine.map((m) => {
            const q = m.sellQuote || {}, blockers = m.sellBlockers || [], confirming = selling === m.propertyId, farm = m.propertyClass === 'FARM';
            return (
              <div key={m.propertyId} className="realty-row mine realty-owned">
                <span className="item-icon">{ICONS[m.propertyClass] || '🏡'}</span>
                <span className="realty-info"><b>{m.name}{m.status === 'SUSPENDED' ? ` · ${t('realtySuspended')}` : ''}</b>
                  <small>{classLabel(m.propertyClass) || m.classDisplayName} · {t('realtyPurchased', { price: num(m.purchasePrice) })}</small>
                  <small className="realty-stats">{m.netIncomePerMinute > 0 && <>{t('realtyClaimable')} <i className="coin" />{num(m.claimableIncome)} · </>}{t('realtySellPrice', { payout: num(q.payout), fee: num(q.fee) })}</small>
                  {confirming && <small>{t('realtySellConfirm', { gross: num(q.gross), fee: num(q.fee) })} <b>{t('shopNyang', { amount: num(q.payout) })}</b>{m.claimableIncome > 0 ? t('realtyPlusIncome', { amount: num(m.claimableIncome) }) : ''}{farm ? t('realtyFarmSellNote') : ''}</small>}
                  {blockers.map((b) => <small key={b.code} className="realty-blocker">{sellBlocker(b)}</small>)}
                </span>
                <span className="realty-actions">
                  {farm
                    ? <button type="button" className="btn" disabled={busy} onClick={() => { onClose(); engine.openPhone?.('farm'); }}>{t('realtyViewFarm')}</button>
                    : m.homeSite && !m.placement
                      ? <button type="button" className="btn green" disabled={busy || m.status !== 'ACTIVE'} onClick={() => placeHouse(false)}>{t('realtyPlace')}</button>
                      : m.spaceId && <button type="button" className="btn" disabled={busy || m.status !== 'ACTIVE'} onClick={() => act(() => engine.enterHome(m.spaceId))}>{t('realtyEnter')}</button>}
                  {m.netIncomePerMinute > 0 && <button type="button" className="btn" disabled={busy || m.status !== 'ACTIVE' || !(m.claimableIncome > 0)} onClick={() => act(() => engine.claimHomeIncome(m.propertyId))}>{t('realtyClaimIncome')}</button>}
                  {confirming
                    ? <>
                      <button type="button" className="btn" disabled={busy} onClick={() => setSelling(null)}>{t('shopCancel')}</button>
                      <button type="button" className="btn green" disabled={busy || !m.canSell} onClick={() => act(async () => {
                        const r = await engine.sellHome(m.propertyId);
                        if (r?.ok) { setSelling(null); setSold({ name: m.name, payout: r.payout, settledIncome: r.settledIncome }); }
                        return r;
                      })}>{t('realtyConfirmSell')}</button>
                    </>
                    : <button type="button" className="btn" disabled={busy || !m.canSell} onClick={() => { setSold(null); setSelling(m.propertyId); }}>{t('realtySell')}</button>}
                </span>
              </div>
            );
          })}
        </div>
      </>}

      {tab === 'farm' && <>
        <p className="shop-desc">{t('realtyFarmDesc', { price: num(FARM_RULES.lotPrice), base: FARM_RULES.basePlots, max: FARM_RULES.maxPlots })}</p>
        <div className="realty-list">
          {myLots.map((m) => (
            <div key={m.propertyId} className="realty-row mine">
              <span className="item-icon">🌱</span>
              <span className="realty-info"><b>{m.name}</b><small>{t('realtyFarmLotInfo', { price: num(m.purchasePrice) })}</small></span>
              <button type="button" className="btn" disabled={busy} onClick={() => { onClose(); engine.openPhone?.('farm'); }}>{t('realtyViewFarm')}</button>
            </div>
          ))}
          {!hasFarm && <div className="realty-row realty-confirm">
            <span className="item-icon">🏢</span>
            <span className="realty-info"><b>{t('realtyFarmClaimTitle')}</b>
              <small>{t('realtySalePrice')} <i className="coin" />{num(FARM_RULES.lotPrice)} · {t('realtyFarmClaimAfter', { coins: num(player.coins) })}</small>
            </span>
            <button type="button" className="btn green" disabled={busy || player.coins < FARM_RULES.lotPrice}
              onClick={() => act(async () => { const r = await engine.claimFarmLot(); if (!r?.ok) setState((s) => ({ ...s, error: r?.message })); return r; })}>
              <i className="coin" />{num(FARM_RULES.lotPrice)} · {player.coins < FARM_RULES.lotPrice ? t('shopNotEnough') : t('realtyClaim')}
            </button>
          </div>}
          {hasFarm && <p className="shop-empty">{buyBlocker('FARM_LIMIT_REACHED')}</p>}
        </div>
      </>}
    </>
  );
  return (
    <div id="shopPanel" className="panel shop-realty" role="dialog" aria-label={t('realtyAria')}
      onKeyDownCapture={(e) => { if (e.key === 'Escape' && !e.target.closest('dialog[open]')) { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <div className="shop-head">
        <h2>{t('shopTitleRealty')}</h2>
        <span className="pill shop-coins"><span className="coin" /><b>{(player.coins || 0).toLocaleString()}</b> {t('currency')}</span>
        <button type="button" className="btn shop-x" onClick={onClose}>{t('close')}</button>
      </div>
      {body}
    </div>
  );
}
