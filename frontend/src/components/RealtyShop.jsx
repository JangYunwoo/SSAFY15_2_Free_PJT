import { useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { blockerText } from '../game/housing.js';
import { isBrowsableProperty, isFarmTowerLot, isOnMapProperty, PROPERTY_CATEGORIES } from '../game/propertyDashboard.js';
import { FARM_RULES } from '../data/catalog.js';

// 🏘️ 서울섬 부동산 창 — 다른 가게와 같은 가게 창 (부동산 건물 안 복덕방 너구리에게 말 걸면 열림, ui.shop.kind 'realty')
//  매물(집 · 아파트 · 오피스텔 사기 · 대출로 사기) · 내 부동산(수익 받기 · 들어가기 · 팔기) · 텃밭 분양(농장 빌딩)
//  가격 · 소유 · 수익 · 판매 조건은 모두 서버가 정함. 매물 건물 앞 · 주거 세대 문 앞에서는 parcelId 로 그 매물 구매 확인을 바로 연다
//  결과 안내(토스트) · 벨 잔액은 engine(homeResult) 이 맞춤

const ICONS = { HOME: '🏠', APARTMENT: '🏢', OFFICETEL: '🏬', FARM: '🌱' };
const BUY_BLOCKERS = { PROPERTY_LIMIT_REACHED: '부동산 5개 보유 중', INSUFFICIENT_COIN: '벨 부족' };
const LOAN_RATE = 0.7; // 대출 한도: 분양가의 70% (서버 LoanService 와 같은 기준 — 서버가 다시 확인)
const SALE_CATEGORIES = Object.entries(PROPERTY_CATEGORIES).filter(([k]) => k !== 'FARM');
const num = (n) => (Number(n) || 0).toLocaleString();

export default function RealtyShop({ engine, player, parcelId, startTab, onClose }) {
  const account = useUi((s) => s.account);
  const [tab, setTab] = useState(startTab || 'list'); // 내 집 문 · 내 집 앱은 '내 부동산'부터
  const [filter, setFilter] = useState('ALL');
  const [state, setState] = useState({ loading: true, parcels: [], mine: [], owned: null, error: null });
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null); // 구매 확인: 서버에서 다시 받은 매물
  const [loanFor, setLoanFor] = useState(null); // 대출로 사려고 고른 매물 parcelId
  const [selling, setSelling] = useState(null); // 판매 확인 중인 propertyId
  const [sold, setSold] = useState(null);       // 방금 판 결과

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

  // 매물은 지도에 건물이 있는 것만 (송파 주거 단지 세대 · 종로 하늘아파트 301호 …)
  const listings = state.parcels.filter((p) => isBrowsableProperty(p) && isOnMapProperty(p) && p.propertyClass !== 'FARM' && (filter === 'ALL' || p.propertyClass === filter));
  const mine = state.mine.filter((m) => m.propertyClass !== 'SHOP');
  const myLots = mine.filter(isFarmTowerLot);
  const owned = state.owned || {};
  const tabs = [['list', '매물'], ['mine', `내 부동산${mine.length ? ` (${mine.length})` : ''}`], ['farm', '🌱 텃밭 분양']];

  let body;
  if (!account) body = <p className="shop-empty">부동산은 로그인한 주민만 사고팔 수 있어요. 시작 화면에서 로그인해 주세요.</p>;
  else if (state.loading) body = <p className="shop-empty">분양 목록을 불러오는 중이에요…</p>;
  else body = (
    <>
      <div className="shop-tabs">{tabs.map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} disabled={busy}
        onClick={() => { sfx.click(); setTab(k); setConfirm(null); setSelling(null); setLoanFor(null); }}>{t}</button>)}</div>
      {state.error && <p className="shop-empty">{state.error} <button type="button" className="btn" disabled={busy} onClick={() => act(async () => { await load(); return null; })}>다시 불러오기</button></p>}

      {tab === 'list' && <>
        <p className="shop-desc">집 · 아파트 · 오피스텔을 사면 1분마다 순수익이 쌓여요 (최대 24분). 벨이 모자라면 분양가의 70%까지 빌려서 살 수 있어요 · 부동산은 {owned.maxProperties ?? 5}개까지.</p>
        <div className="shop-tabs">{[['ALL', '전체'], ...SALE_CATEGORIES].map(([k, t]) => <button key={k} type="button" className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{t}</button>)}</div>
        {confirm && (
          <div className="realty-row realty-confirm">
            <span className="item-icon">{ICONS[confirm.propertyClass] || '🏠'}</span>
            <span className="realty-info"><b>{confirm.name} 구매 확인</b>
              <small>분양가 <i className="coin" />{num(confirm.price)} · 내 벨 {num(player.coins)} · 분당 순수익 {num(confirm.netIncomePerMinute)}벨{confirm.garageSlots ? ` · 차고 ${confirm.garageSlots}칸` : ''}</small>
              {confirm.status !== 'AVAILABLE' && <small className="realty-blocker">{confirm.status === 'MINE' ? '이미 가진 부동산이에요' : '지금은 살 수 없어요'}</small>}
              {(confirm.requirements?.blockers || []).map((b) => <small key={b} className="realty-blocker">{BUY_BLOCKERS[b] || b}</small>)}
            </span>
            <button type="button" className="btn" disabled={busy} onClick={() => setConfirm(null)}>취소</button>
            <button type="button" className="btn green" disabled={busy || confirm.status !== 'AVAILABLE' || (confirm.requirements?.blockers || []).length > 0}
              onClick={() => act(async () => { const r = await engine.buyHome(confirm.parcelId); if (r?.ok) setConfirm(null); return r; })}>사기</button>
          </div>
        )}
        <div className="realty-list">
          {!listings.length && <p className="shop-empty">이 종류의 매물이 없어요.</p>}
          {listings.map((x) => {
            const blockers = x.requirements?.blockers || [], limit = blockers.includes('PROPERTY_LIMIT_REACHED');
            const short = x.price - player.coins;
            const canLoan = x.status === 'AVAILABLE' && !limit && short > 0 && short <= Math.floor(x.price * LOAN_RATE);
            if (loanFor === x.parcelId && canLoan) return (
              <div key={x.parcelId} className="realty-row loan-confirm">
                <span className="item-icon">🏦</span>
                <span className="realty-info"><b>{x.name} · {num(short)}벨 빌려서 사기</b>
                  <small>내 벨 {num(player.coins)} + 대출 {num(short)}. 하루 이자 1% · 14일 안에 서울섬 은행에서 갚기 · 못 갚으면 7일 뒤 압류돼요</small></span>
                <button type="button" className="btn" disabled={busy} onClick={() => setLoanFor(null)}>취소</button>
                <button type="button" className="btn green" disabled={busy} onClick={() => act(async () => { const r = await engine.buyHomeWithLoan(x.parcelId, short); setLoanFor(null); return r; })}>빌려서 사기</button>
              </div>
            );
            const mineRow = mine.find((m) => m.parcelId === x.parcelId);
            return (
              <div key={x.parcelId} className={`realty-row${x.status === 'MINE' ? ' mine' : ''}`}>
                <span className="item-icon">{x.status === 'MINE' ? '🏡' : x.status === 'SOLD' ? '🔒' : ICONS[x.propertyClass] || '🏠'}</span>
                <span className="realty-info"><b>{x.name}</b>
                  <small>{x.district} · {PROPERTY_CATEGORIES[x.propertyClass] || x.classDisplayName}{x.unitLabel ? ` · ${x.unitLabel}` : ''}{x.status === 'SOLD' ? ` · ${x.ownerName} 소유` : ''}</small>
                  <small className="realty-stats">분당 순수익 {num(x.netIncomePerMinute)}벨 · {x.paybackMinutes ? `회수 ${num(x.paybackMinutes)}분` : '수익 없음'}{x.garageSlots ? ` · 차고 ${x.garageSlots}칸` : ''}</small>
                  {x.status === 'AVAILABLE' && limit && <small className="realty-blocker">{BUY_BLOCKERS.PROPERTY_LIMIT_REACHED}</small>}
                </span>
                {x.status === 'MINE' ? (mineRow?.spaceId
                  ? <button type="button" className="btn green" disabled={busy || mineRow.status !== 'ACTIVE'} onClick={() => act(() => engine.enterHome(mineRow.spaceId))}>들어가기</button>
                  : <span className="realty-sold">내 소유</span>)
                  : x.status === 'AVAILABLE'
                    ? canLoan
                      ? <button type="button" className="btn" disabled={busy} onClick={() => setLoanFor(x.parcelId)}><i className="coin" />{num(x.price)} · 대출로 사기</button>
                      : <button type="button" className="btn green" disabled={busy || limit || player.coins < x.price} onClick={() => openConfirm(x.parcelId)}><i className="coin" />{num(x.price)}{limit ? ' · 한도' : player.coins < x.price ? ' · 벨 부족' : ' · 사기'}</button>
                    : <span className="realty-sold">{x.status === 'SOLD' ? '팔림' : '분양 중지'}</span>}
              </div>
            );
          })}
        </div>
      </>}

      {tab === 'mine' && <>
        <p className="shop-desc">부동산 {owned.heldProperties ?? mine.length} / {owned.maxProperties ?? 5}개 · 수익은 1분마다 쌓이고 최대 24분까지 모여요.</p>
        {sold && <p className="realty-sold-banner">✅ {sold.name}을(를) {num(sold.payout)}벨에 팔았어요{sold.settledIncome > 0 ? ` · 남은 수익 ${num(sold.settledIncome)}벨 정산` : ''}</p>}
        {!mine.length && <p className="shop-empty">가진 부동산이 없어요. 매물 탭에서 사 보세요.</p>}
        <div className="realty-list">
          {mine.map((m) => {
            const q = m.sellQuote || {}, blockers = m.sellBlockers || [], confirming = selling === m.propertyId, farm = m.propertyClass === 'FARM';
            return (
              <div key={m.propertyId} className="realty-row mine realty-owned">
                <span className="item-icon">{ICONS[m.propertyClass] || '🏡'}</span>
                <span className="realty-info"><b>{m.name}{m.status === 'SUSPENDED' ? ' · 운영 중지' : ''}</b>
                  <small>{PROPERTY_CATEGORIES[m.propertyClass] || m.classDisplayName} · 분당 순수익 {num(m.netIncomePerMinute)}벨 · 매입 {num(m.purchasePrice)}벨</small>
                  <small className="realty-stats">{m.netIncomePerMinute > 0 && <>받을 수익 <i className="coin" />{num(m.claimableIncome)} · </>}판매가 {num(q.payout)} (수수료 {num(q.fee)})</small>
                  {confirming && <small>판매 확인: {num(q.gross)} − 수수료 {num(q.fee)} = <b>{num(q.payout)}벨</b>{m.claimableIncome > 0 ? ` + 남은 수익 ${num(m.claimableIncome)}벨` : ''}{farm ? ' · 심은 작물과 넓힌 칸은 함께 끝나요 (수확 후 팔아 주세요)' : ''}</small>}
                  {blockers.map((b) => <small key={b.code} className="realty-blocker">{blockerText(b)}</small>)}
                </span>
                <span className="realty-actions">
                  {farm
                    ? <button type="button" className="btn" disabled={busy} onClick={() => { onClose(); engine.openPhone?.('farm'); }}>텃밭 보기</button>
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
        <p className="shop-desc">농장섬 농장 빌딩의 텃밭 한 칸을 {num(FARM_RULES.lotPrice)}벨에 분양해요. 빈 자리 중 가장 아래층부터 드리고, 다 차면 위층이 새로 생겨요.
          받으면 바로 밭 {FARM_RULES.basePlots}칸이 생기고 {FARM_RULES.maxPlots}칸까지 넓힐 수 있어요 (넓히기 · 씨앗 · 작물 팔기는 농장섬 농장 상점).</p>
        <div className="realty-list">
          {myLots.map((m) => (
            <div key={m.propertyId} className="realty-row mine">
              <span className="item-icon">🌱</span>
              <span className="realty-info"><b>{m.name}</b><small>매입 {num(m.purchasePrice)}벨 · 팔 때는 내 부동산 탭에서</small></span>
              <button type="button" className="btn" disabled={busy} onClick={() => { onClose(); engine.openPhone?.('farm'); }}>텃밭 보기</button>
            </div>
          ))}
          <div className="realty-row realty-confirm">
            <span className="item-icon">🏢</span>
            <span className="realty-info"><b>{myLots.length ? '농장 빌딩 텃밭 하나 더 분양받기' : '농장 빌딩 텃밭 분양받기'}</b>
              <small>분양가 <i className="coin" />{num(FARM_RULES.lotPrice)} · 내 벨 {num(player.coins)} · 운영 수익 없음 (작물을 팔아 벌어요)</small>
              {(owned.heldProperties ?? mine.length) >= (owned.maxProperties ?? 5) && <small className="realty-blocker">{BUY_BLOCKERS.PROPERTY_LIMIT_REACHED}</small>}
            </span>
            <button type="button" className="btn green" disabled={busy || player.coins < FARM_RULES.lotPrice}
              onClick={() => act(async () => { const r = await engine.claimFarmLot(); if (!r?.ok) setState((s) => ({ ...s, error: r?.message })); return r; })}>
              <i className="coin" />{num(FARM_RULES.lotPrice)}{player.coins < FARM_RULES.lotPrice ? ' · 벨 부족' : ' · 분양받기'}
            </button>
          </div>
        </div>
      </>}
    </>
  );
  return (
    <div id="shopPanel" className="panel shop-realty" role="dialog" aria-label="서울섬 부동산"
      onKeyDownCapture={(e) => { if (e.key === 'Escape' && !e.target.closest('dialog[open]')) { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <div className="shop-head">
        <h2>🏘️ 서울섬 부동산</h2>
        <span className="pill shop-coins"><span className="coin" /><b>{(player.coins || 0).toLocaleString()}</b> 벨</span>
        <button type="button" className="btn shop-x" onClick={onClose}>닫기</button>
      </div>
      {body}
    </div>
  );
}
