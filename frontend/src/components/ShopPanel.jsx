import { useEffect, useMemo, useState } from 'react';
import { useUi } from '../game/ui.js';
import { ITEMS, itemsOf, ITEM_ICON as ICON, furnitureImage, inFurnitureCategory } from '../data/catalog.js';
import FurnitureCategoryTabs, { useFurnitureCategory } from './FurnitureCategoryTabs.jsx';
import { MarketBuy, MyWorks, Earnings } from './MarketTabs.jsx';
import CreatorStudio from './CreatorStudio.jsx';
import CustomizationShop from './CustomizationShop.jsx';
import DrawingStudio from './DrawingStudio.jsx';
import ServerMarket from './ServerMarket.jsx';
import Wardrobe from './Wardrobe.jsx';
import { quickPick, verifySeed } from '../game/lottery.js';
import RealtyShop from './RealtyShop.jsx';
import FarmShop from './FarmShop.jsx';
import CityHallDesk from './CityHallDesk.jsx';
import FishMarket from './FishMarket.jsx';
import CasinoExchange from './CasinoExchange.jsx';
import MarketBooth from './MarketBooth.jsx';
import HomeDecorShop from './HomeDecorShop.jsx';
import { mainStory } from '../game/mainStory.js';
import { MarketSession } from '../api/marketApi.js';
import VehicleMarket from './VehicleMarket.jsx';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

// 물건 아이콘 (그림 대신 귀여운 이모지 + 색 동그라미)

function Card({ it, sel, onClick, badge, price, colors }) {
  const { language } = useI18n();
  return (
    <button type="button" className={`item-card${sel ? ' sel' : ''}`} onClick={onClick}>
      <span className="item-icon">{furnitureImage(it) ? <img src={furnitureImage(it)} alt="" draggable={false} /> : ICON[it.style] || '✨'}</span>
      <span className="item-swatches">{(colors || it.colors || []).slice(0, 3).map((c) => <i key={c} style={{ background: c }} />)}</span>
      <b>{localizeItemName(it.name, it.id, language)}</b>
      {price !== undefined && <span className="item-price"><i className="coin" />{price}</span>}
      {badge && <em>{badge}</em>}
    </button>
  );
}

function Header({ title, coins, onClose }) {
  const { t } = useI18n();
  return (
    <div className="shop-head">
      <h2>{title}</h2>
      <span className="pill shop-coins"><span className="coin" /><b>{coins.toLocaleString()}</b> {t('currency')}</span>
      <button type="button" className="btn shop-x" onClick={onClose}>{t('close')}</button>
    </div>
  );
}

// 창작물 판매 탭 (옷가게·가구점 공통): 주민 작품 사기 · 내 작품 올리기 · 판매 수익
const MARKET_TABS = [['market', 'shopTabMarket'], ['mine', 'shopTabMine'], ['earn', 'shopTabEarn']];
function MarketTab({ tab, ...p }) {
  const account = useUi((s) => s.account);
  if (account) return <ServerMarket key={`${p.player.id}:${tab}`} tab={tab} {...p} />;
  if (tab === 'market') return <MarketBuy {...p} />;
  if (tab === 'mine') return <MyWorks {...p} />;
  return <Earnings {...p} />;
}

function MemberMarket({ engine, player, kind, openStudio, startTab }) {
  const { t } = useI18n();
  const [tab, setTab] = useState(startTab || 'market');
  const itemKind = kind === 'boutique' ? 'top' : kind === 'furniture' ? 'furniture' : kind === 'salon' ? 'hair' : 'car';
  return <><div className="shop-tabs">{MARKET_TABS.map(([id, label]) => <button key={id} type="button" className={`chip${tab === id ? ' on' : ''}`} onClick={() => setTab(id)}>{t(label)}</button>)}</div>
    <MarketTab tab={tab} engine={engine} player={player} kind={itemKind} onNew={() => openStudio(itemKind)} /></>;
}

function DealershipMarket({ engine, player, startTab, onClose }) {
  const { t } = useI18n();
  const [tab, setTab] = useState(startTab || 'market');
  const client = useMemo(() => new MarketSession(player.id, () => engine.canTrade('car')), [engine, player.id]);
  const title = t('shopDealerTitle');
  return (
    <div id="shopPanel" className="panel shop-cardealer" role="dialog" aria-label={title}
      onKeyDownCapture={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <Header title={title} coins={player.coins} onClose={onClose} />
      <nav className="shop-tabs" aria-label={t('shopDealerMenu')}>
        {MARKET_TABS.slice(0, 2).map(([id, label]) => <button key={id} type="button" className={`chip${tab === id ? ' on' : ''}`} aria-pressed={tab === id} onClick={() => setTab(id)}>{t(label)}</button>)}
      </nav>
      <VehicleMarket key={tab} client={client} tab={tab} player={player} onWallet={(coins) => engine.marketWallet(coins, player.id)} />
    </div>
  );
}

// 동글서울 부동산 (회원): 매물 / 내 부동산 — 가격·소유·판매는 모두 서버가 정함
const num = (n) => (Number(n) || 0).toLocaleString();

// 은행 대출 한도 (집값의 %) — 서버 LoanRules.LTV_PCT 와 같게. 서버가 다시 확인함
const LOAN_LTV = 70;

// 동글서울 은행 대출 탭: 내 대출 · 갚기 · 집 담보 현금 대출 — 이자·기한·압류는 서버가 정함
const LOAN_KIND = { MORTGAGE: 'shopLoanKindMortgage', CASH: 'shopLoanKindCash' };
const LOAN_STATUS = { ACTIVE: 'shopLoanStatusActive', OVERDUE: 'shopLoanStatusOverdue', PAID: 'shopLoanStatusPaid', FORECLOSED: 'shopLoanStatusForeclosed' };
function dday(iso, now) {
  const d = (new Date(iso).getTime() - now) / 86400000;
  return d >= 0 ? `D-${Math.ceil(d)}` : `D+${Math.ceil(-d)}`;
}
function dayLeft(iso, now, dayMinutes) {
  const ms = new Date(iso).getTime() - now;
  if (dayMinutes === 1440) return dday(iso, now);
  const m = Math.round(ms / 60000); // 테스트용 짧은 하루: 분으로
  return m >= 0 ? i18n.t('shopLoanMinutesLeft', { minutes: m }) : i18n.t('shopLoanMinutesPast', { minutes: -m });
}
function LoanTab({ engine, player }) {
  const { t } = useI18n();
  const [state, setState] = useState({ loading: true, data: null, error: null, skew: 0 });
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState({});        // loanId → 갚을 금액 입력
  const [house, setHouse] = useState(null);  // 현금 대출 담보 집
  const [amount, setAmount] = useState(100);
  const reload = async () => {
    try { const data = await engine.loadLoans(); setState({ loading: false, data, error: null, skew: new Date(data.serverTime).getTime() - Date.now() }); }
    catch (e) { setState((s) => ({ ...s, loading: false, error: localizedErrorMessage(e, i18n.t, 'shopLoanLoadFailed') })); }
  };
  useEffect(() => { reload(); }, []);
  if (state.loading) return <p className="shop-empty">{t('shopLoanLoading')}</p>;
  if (!state.data) return <p className="shop-empty">{state.error} <button type="button" className="btn" onClick={reload}>{t('shopReload')}</button></p>;
  const { rules, loans, collateral, overdue } = state.data, now = Date.now() + state.skew;
  const storyStep = mainStory.snapshot?.status === 'ACTIVE' && mainStory.snapshot?.currentChapter === 4 ? mainStory.snapshot.currentStep : null;
  const act = async (fn) => { if (busy) return; setBusy(true); try { if ((await fn())?.ok) await reload(); } finally { setBusy(false); } };
  const pick = collateral.find((c) => c.propertyId === house) || collateral[0];
  const limit = pick?.cashLimit || 0, want = Math.max(0, Math.floor(Number(amount) || 0));
  const active = loans.filter((l) => l.status === 'ACTIVE' || l.status === 'OVERDUE');
  return (
    <div className="loan">
      <p className="shop-desc">{t('shopLoanRules', { rate: rules.dailyRatePct, term: rules.termDays, grace: rules.graceDays, ltv: rules.ltvPct })}{rules.dayMinutes !== 1440 && t('shopLoanTestDay', { minutes: rules.dayMinutes })}</p>
      {storyStep === 'BUY_FIRST_HOME' && <p className="loan-warn">{t('shopLoanStoryBorrow')}</p>}
      {storyStep === 'REPAY_STORY_LOAN' && <p className="loan-warn">{t('shopLoanStoryRepay')}</p>}
      {overdue && <p className="loan-warn">{t('shopLoanOverdueWarn')}</p>}
      <div className="loan-list">
        {loans.length ? loans.map((l) => {
          const open = l.status === 'ACTIVE' || l.status === 'OVERDUE', value = pay[l.loanId] ?? '';
          return (
            <div key={l.loanId} className={`loan-row ${l.status.toLowerCase()}`}>
              <div className="loan-head">
                <b>{LOAN_KIND[l.kind] ? t(LOAN_KIND[l.kind]) : l.kind} · {l.propertyName}</b>
                <span className={`loan-chip ${l.status.toLowerCase()}`}>{LOAN_STATUS[l.status] ? t(LOAN_STATUS[l.status]) : l.status}</span>
              </div>
              <div className="loan-nums">
                <span>{t('shopLoanBorrowed')} <b>{l.principal.toLocaleString()}</b></span>
                {open && <><span>{t('shopLoanPrincipalLeft')} <b>{l.principalLeft.toLocaleString()}</b></span><span>{t('shopLoanInterest')} <b>{l.interestLeft.toLocaleString()}</b></span><span>{t('shopLoanOwed')} <b className="owe"><i className="coin" />{l.owed.toLocaleString()}</b></span></>}
                {!open && <span>{t('shopLoanInterestPaid')} <b>{l.interestPaid.toLocaleString()}</b></span>}
              </div>
              {open && <div className="loan-due">{l.status === 'OVERDUE' ? t('shopLoanOverdueDue', { left: dayLeft(l.forecloseAt, now, rules.dayMinutes) }) : t('shopLoanDue', { left: dayLeft(l.dueAt, now, rules.dayMinutes) })}</div>}
              {open && <div className="loan-actions">
                <input type="number" min="1" max={l.owed} placeholder={t('shopLoanRepayAmount')} value={value} onChange={(e) => setPay((p) => ({ ...p, [l.loanId]: e.target.value }))} />
                <button type="button" className="btn" disabled={busy || !(Number(value) >= 1)} onClick={() => act(() => engine.repayLoan(l.loanId, Math.floor(Number(value))))}>{t('shopLoanRepay')}</button>
                <button type="button" className="btn green" disabled={busy || player.coins < l.owed} onClick={() => act(() => engine.repayLoan(l.loanId, l.owed))}><i className="coin" />{l.owed.toLocaleString()} · {t('shopLoanRepayAll')}</button>
              </div>}
            </div>
          );
        }) : <p className="shop-empty">{t('shopLoanNone')}</p>}
      </div>
      <div className="loan-new">
        <b>{t('shopLoanCashTitle')}</b>
        {!collateral.length ? <p className="shop-empty">{t('shopLoanNoCollateral')}</p> : <>
          <div className="loan-actions">
            <select value={pick.propertyId} onChange={(e) => setHouse(e.target.value)}>
              {collateral.map((c) => <option key={c.propertyId} value={c.propertyId}>{t('shopLoanCollateralOption', { name: c.name, debt: c.outstanding.toLocaleString(), limit: c.cashLimit.toLocaleString() })}</option>)}
            </select>
            <input type="number" min={storyStep === 'BUY_FIRST_HOME' ? 100 : rules.minCash} max={limit} value={amount} onChange={(e) => setAmount(e.target.value)} />
            <button type="button" className="btn green" disabled={busy || overdue || active.length >= rules.maxActive || want < (storyStep === 'BUY_FIRST_HOME' ? 100 : rules.minCash) || want > limit} onClick={() => act(() => engine.takeCashLoan(pick.propertyId, want))}>{t('shopLoanBorrow')}</button>
          </div>
          <small className="loan-hint">{t('shopLoanHint', { min: rules.minCash, max: Math.min(rules.maxCash, limit).toLocaleString(), interest: Math.ceil((want * rules.dailyRatePct) / 100), maxActive: rules.maxActive, active: active.length })}</small>
        </>}
      </div>
    </div>
  );
}

// 동글서울 은행 (회원): 로또 사기 · 당첨금 받기 · 지난 추첨 결과 · 대출 — 회차·가격·당첨은 서버가 정함
const BALL_COLORS = ['#FFD166', '#7BC8F6', '#FF8FA3', '#7FCB98']; // 1~5 · 6~10 · 11~15 · 16~20
const Ball = ({ n, on, dim, small, onClick }) => {
  const style = { '--ball': BALL_COLORS[Math.min(3, Math.floor((n - 1) / 5))] };
  const cls = `lotto-ball${on ? ' on' : ''}${dim ? ' dim' : ''}${small ? ' small' : ''}`;
  return onClick ? <button type="button" className={cls} style={style} onClick={onClick} aria-pressed={!!on}>{n}</button> : <span className={cls} style={style}>{n}</span>;
};
const RANKS = { 1: 'shopLottoRank1', 2: 'shopLottoRank2', 3: 'shopLottoRank3' };
const rankText = (rank) => (RANKS[rank] ? i18n.t(RANKS[rank]) : String(rank));
const clock = (ms) => {
  if (ms <= 0) return i18n.t('shopLottoSoon');
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? i18n.t('shopLottoLeftHours', { hours: h, minutes: m, seconds: s % 60 }) : i18n.t('shopLottoLeft', { minutes: m, seconds: s % 60 });
};
const drawTimeText = (iso) => i18n.formatDate(new Date(iso), { month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' });

function Bank({ engine, player }) {
  const { t } = useI18n();
  const account = useUi((s) => s.account);
  const drawn = useUi((s) => s.lottoDrawn);
  const [tab, setTab] = useState('lotto');
  const [state, setState] = useState({ loading: true, data: null, error: null, skew: 0 });
  const [picks, setPicks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [check, setCheck] = useState(null);
  const reload = async () => {
    try {
      const data = await engine.loadLottery();
      setState({ loading: false, data, error: null, skew: new Date(data.serverTime).getTime() - Date.now() });
    } catch (e) { setState((s) => ({ ...s, loading: false, error: localizedErrorMessage(e, i18n.t, 'shopLottoLoadFailed') })); }
  };
  useEffect(() => { if (account) reload(); }, [account, drawn]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const cur = state.data?.current, last = state.data?.last, rules = state.data?.rules;
  const left = cur ? new Date(cur.drawAt).getTime() - (now + state.skew) : 0;
  // 추첨 시각이 지나면 결과가 나올 때까지 몇 초마다 다시 물어봄 (섬 알림을 놓쳐도 갱신)
  useEffect(() => { if (cur && left < -3000 && !busy) { const id = setTimeout(reload, 5000); return () => clearTimeout(id); } }, [cur?.roundNo, left < -3000]);
  if (!account) return <p className="shop-empty">{t('shopLottoLogin')}</p>;
  if (state.loading) return <p className="shop-empty">{t('shopBankLoading')}</p>;
  if (!state.data) return <p className="shop-empty">{state.error} <button type="button" className="btn" onClick={reload}>{t('shopReload')}</button></p>;

  const toggle = (n) => setPicks((p) => p.includes(n) ? p.filter((x) => x !== n) : p.length >= rules.pick ? p : [...p, n].sort((a, b) => a - b));
  const mine = cur.myTickets.length, full = mine >= rules.maxTicketsPerRound, poor = player.coins < cur.ticketPrice;
  const buy = async () => {
    if (busy || picks.length !== rules.pick) return;
    setBusy(true);
    try { const r = await engine.buyLottery(cur.roundNo, picks); if (r.ok || r.code === 'ROUND_CLOSED') { setPicks([]); await reload(); } }
    finally { setBusy(false); }
  };
  const verify = async () => {
    const v = await verifySeed(last.seed, rules.pick, rules.maxNumber, last.ticketCount);
    const same = last.ticketCount > 0 ? v.pickedIndex === last.pickedIndex : v.numbers.join() === last.numbers.join();
    setCheck(v.hash === last.seedHash && same ? 'ok' : 'bad');
  };
  const unclaimed = state.data.unclaimed;
  const claim = async () => {
    if (busy) return;
    setBusy(true);
    try { await engine.claimLottery(); await reload(); }
    finally { setBusy(false); }
  };
  return (
    <>
      <div className="shop-tabs">{[['lotto', 'shopBankTabLotto'], ['result', 'shopBankTabResult'], ['loan', 'shopBankTabLoan']].map(([k, label]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{t(label)}</button>)}</div>
      {unclaimed?.total > 0 && <div className="lotto-claim">
        <span>{t('shopLottoPrize')} <i className="coin" /><b>{unclaimed.total.toLocaleString()}</b>{t('shopLottoWaiting')} <small>({[...new Set(unclaimed.tickets.map((ticket) => t('shopLottoRound', { round: ticket.roundNo })))].join(' · ')})</small></span>
        <button type="button" className="btn green" disabled={busy} onClick={claim}>{t('shopLottoClaim')}</button>
      </div>}
      {tab === 'lotto' && <div className="lotto">
        <div className="lotto-info">
          <span><b>{t('shopLottoRound', { round: cur.roundNo })}</b> · {t('shopLottoDrawAt', { time: drawTimeText(cur.drawAt) })}</span>
          <span className="lotto-left">{clock(left)}</span>
          <span>{t('shopLottoFirst')} <i className="coin" /><b>{cur.firstPrize.toLocaleString()}</b>{t('shopLottoSoldAfter', { count: cur.ticketCount })}</span>
        </div>
        <p className="shop-desc">{t('shopLottoRules', { max: rules.maxNumber, pick: rules.pick, first: rules.firstPrize.toLocaleString(), second: rules.shares.second, third: rules.shares.third })}</p>
        <div className="lotto-grid">{Array.from({ length: rules.maxNumber }, (_, i) => i + 1).map((n) => <Ball key={n} n={n} on={picks.includes(n)} dim={picks.length >= rules.pick && !picks.includes(n)} onClick={() => toggle(n)} />)}</div>
        <div className="lotto-actions">
          <button type="button" className="btn" onClick={() => setPicks(quickPick(rules.pick, rules.maxNumber))}>{t('shopLottoAuto')}</button>
          <button type="button" className="btn" disabled={!picks.length} onClick={() => setPicks([])}>{t('shopLottoClear')}</button>
          <button type="button" className="btn green" disabled={busy || picks.length !== rules.pick || full || poor || left <= 0} onClick={buy}>
            <i className="coin" />{cur.ticketPrice} · {full ? t('shopLottoMaxed') : poor ? t('shopNotEnough') : left <= 0 ? t('shopLottoClosed') : t('shopLottoBuy', { mine, max: rules.maxTicketsPerRound })}
          </button>
        </div>
        <div className="lotto-tickets">
          {mine ? cur.myTickets.map((ticket, i) => <div key={ticket.ticketId} className="lotto-ticket"><small>{t('shopLottoTicket', { number: i + 1 })}</small>{ticket.numbers.map((n) => <Ball key={n} n={n} small />)}</div>)
            : <p className="shop-empty">{t('shopLottoNoTickets')}</p>}
        </div>
        <p className="lotto-hash" title={t('shopLottoHashTitle')}>{t('shopLottoHash', { hash: cur.seedHash.slice(0, 16) })}</p>
      </div>}
      {tab === 'result' && (last ? <div className="lotto">
        <div className="lotto-info"><span><b>{t('shopLottoRound', { round: last.roundNo })}</b> {t('shopLottoWinning')}</span><span className="lotto-win">{last.numbers.map((n) => <Ball key={n} n={n} />)}</span></div>
        <div className="lotto-tiers">{last.tiers.map((tier) => <div key={tier.rank}><b>{rankText(tier.rank)}</b><span>{t('shopLottoMatched', { count: tier.match })}</span><span>{t('shopLottoWinners', { count: tier.winners })}</span><span>{tier.winners ? <><i className="coin" />{tier.each.toLocaleString()}</> : '-'}</span></div>)}</div>
        <div className="lotto-tickets">
          {last.myTickets.length ? last.myTickets.map((ticket) => <div key={ticket.ticketId} className={`lotto-ticket${ticket.prize ? ' won' : ''}`}>
            {ticket.numbers.map((n) => <Ball key={n} n={n} small dim={!last.numbers.includes(n)} />)}
            <em>{ticket.rank ? `${rankText(ticket.rank)} · ${t('shopNyang', { amount: ticket.prize.toLocaleString() })} · ${ticket.claimed ? t('shopLottoClaimed') : t('shopLottoClaimAtBank')}` : t('shopLottoLost', { count: ticket.matchCount })}</em>
          </div>) : <p className="shop-empty">{t('shopLottoNoLastTickets')}</p>}
        </div>
        <p className="lotto-hash">{t('shopLottoSales', { sales: last.sales.toLocaleString(), cut: last.bankCut.toLocaleString() })}{last.ticketCount > 0 && t('shopLottoPicked', { count: last.ticketCount, index: last.pickedIndex + 1 })}
          <button type="button" className="btn small" onClick={verify}>{t('shopLottoVerify')}</button>
          {check === 'ok' && <b> {t('shopLottoVerifyOk')}</b>}{check === 'bad' && <b> {t('shopLottoVerifyBad')}</b>}</p>
      </div> : <p className="shop-empty">{t('shopLottoNoRounds')}</p>)}
      {tab === 'loan' && <LoanTab engine={engine} player={player} />}
    </>
  );
}

// 내 집: 가진 가구 놓기 (회원 집은 그 집의 기본 가구 개수만큼) · 고르면 바로 놓기 시작 (따로 '배치하기' 단추 없음)
//  회원 집: 가구점 '내 집에 놓아 보기'처럼 판은 왼쪽 · 방은 판 옆 남은 곳 · 판을 연 채로 여러 가구를 놓고 배치 확정으로 한 번에 저장 (E 없이)
//   놓인 가구 빼기 = 클릭해서 집고 Delete (따로 회수 목록 없음)
function HomeEdit({ engine, player }) {
  const { language, t } = useI18n();
  const [category, setCategory] = useFurnitureCategory();
  const [busy, setBusy] = useState(false);
  const home = useUi((s) => s.home);
  const placing = useUi((s) => s.placing);
  const draft = !!home && !!engine.homeEditDraft?.();
  // 판이 가린 왼쪽을 빼고 남은 곳에 방 (창 크기가 바뀌면 다시)
  useEffect(() => {
    if (!draft) return undefined;
    const aim = () => engine.homeEditPanel(true);
    aim(); const frame = requestAnimationFrame(aim); addEventListener('resize', aim);
    return () => { cancelAnimationFrame(frame); removeEventListener('resize', aim); engine.homeEditPanel(false); };
  }, [engine, draft]);
  const inv = home ? home.allowance : player.inventory || {}, house = home ? engine.homeLayout() : player.house || [];
  const placed = (id) => house.filter((h) => h.itemId === id).length + (draft && placing?.itemId === id ? 1 : 0);
  // 회원 집: 다 놓은 가구도 목록에 (놓는 중인 마지막 하나가 사라지지 않게) · 그 밖: 더 놓을 수 있는 가구만
  const mine = itemsOf('furniture').filter((it) => (draft ? (inv[it.id] || 0) > 0 : (inv[it.id] || 0) - placed(it.id) > 0));
  const act = async (fn) => { setBusy(true); try { await fn(); } finally { setBusy(false); } }; // 끝나면 다시 그려 놓인 개수를 새로
  const placingName = placing && localizeItemName(placing.name, placing.itemId, language);
  const cards = <>
    {mine.length > 0 && <FurnitureCategoryTabs items={mine} value={category} onChange={setCategory} />}
    <div className="item-grid">
      {mine.length ? mine.filter(inFurnitureCategory(category)).map((x) => {
        const left = (inv[x.id] || 0) - placed(x.id);
        return <Card key={x.id} it={x} sel={draft && placing?.itemId === x.id} badge={left > 0 ? t('shopHomeLeft', { count: left }) : t('shopHomeAllPlaced')}
          onClick={() => (draft ? act(() => engine.homeEditPlace(x.id)) : engine.startPlacing(x.id))} />;
      }) : <p className="shop-empty">{t('shopHomeNoFurniture')}</p>}
    </div>
  </>;
  if (!draft) return (
    <>
      <p className="shop-desc">{home ? t('shopHomeHintRoom') : t('shopHomeHintOutside')}</p>
      {cards}
      {house.length > 0 && <div><p>{t('shopHomeRecallTitle')}</p>{house.map((item, index) => <button className="btn" key={item.id || index} onClick={() => engine.recallFurniture(index)}>{t('shopHomeRecall', { name: ITEMS[item.itemId] ? localizeItemName(ITEMS[item.itemId].name, item.itemId, language) : item.itemId })}</button>)}</div>}
    </>
  );
  return (
    <>
      <p className="shop-desc">{t('shopHomeDraftDesc')}</p>
      <p className="shop-hint">{placing
        ? t('shopHomePlacing', { name: placingName, shelf: placing.tabletop ? t('shopHomeShelfHint') : '' })
        : t('shopHomeDraftHint')}</p>
      {placing && <div className="home-edit-tools" role="group" aria-label={t('shopHomePlaceAria', { name: placingName })}>
        <button type="button" className="btn" onClick={() => engine.rotatePlacing()}>{t('shopHomeRotate')}</button>
        {placing.tabletop && <button type="button" className="btn" onClick={() => engine.shelfPlacing()}>{t('shopHomeShelf')}</button>}
        <button type="button" className="btn" onClick={() => engine.homeEditRemove()}>{t('shopHomeRemove')}</button>
        <button type="button" className="btn" onClick={() => engine.cancelPlacing()}>{t('shopHomeStop')}</button>
      </div>}
      <section className="fit-tried" aria-label={t('shopHomePlacedAria')}>
        <div className="fit-tried-head"><b>{home.name} · {t('shopHomePlacedCount', { count: house.length + (placing ? 1 : 0) })}</b>
          <button type="button" className="btn" disabled={busy} onClick={() => act(() => engine.homeEditReset())}>{t('shopHomeReset')}</button></div>
        <div className="fit-total">
          <span>{t('shopHomeUnsaved')}</span>
          <button type="button" className="btn big green" disabled={busy} onClick={() => act(() => engine.homeEditCommit())}>{t('shopHomeCommit')}</button>
        </div>
      </section>
      {cards}
    </>
  );
}

const TITLES = { boutique: 'shopTitleBoutique', wardrobe: 'shopTitleWardrobe', clinic: 'shopTitleClinic', salon: 'shopTitleSalon', furniture: 'shopTitleFurniture', homedecor: 'shopTitleHomeDecor', homeEdit: 'shopTitleHomeEdit', realty: 'shopTitleRealty', bank: 'shopTitleBank', fishmarket: 'shopTitleFishMarket', casinochips: 'shopTitleCasinoChips', cityhall: 'shopTitleCityHall' };

export default function ShopPanel({ engine, onMarketTutorial }) {
  const { t } = useI18n();
  const shop = useUi((s) => s.shop);
  const player = useUi((s) => s.player);
  const account = useUi((s) => s.account);
  const [studio, setStudio] = useState(null); // 작업실에서 만드는 종류 (top | furniture) · 헤어는 미용실 그리기(DrawingStudio)로
  const [again, setAgain] = useState(0);       // 올린 뒤 '내 작품' 탭으로 새로 엶
  const [drawing, setDrawing] = useState(null);
  const [section, setSection] = useState(shop?.market ? 'market' : 'custom');
  useEffect(() => { setSection(shop?.market ? 'market' : 'custom'); }, [shop?.kind, shop?.market, player?.id]);
  useEffect(() => { if (!shop) { setStudio(null); setAgain(0); } }, [shop]);
  useEffect(() => { setDrawing(null); }, [shop?.kind, player?.id, player?.nickname]);
  if (!shop || !player || !engine) return null;
  if (shop.kind === 'cardealer') return shop.market && account?.authenticated
    ? <DealershipMarket key={player.id} engine={engine} player={player} startTab={shop.tab} onClose={() => engine.closeShop()} />
    : null;
  if (shop.kind === 'wardrobe') return <Wardrobe engine={engine} player={player} />;
  const close = () => engine.closeShop();
  const title = TITLES[shop.kind] ? t(TITLES[shop.kind]) : undefined;
  const P = { homeEdit: HomeEdit, bank: Bank, fishmarket: FishMarket, casinochips: CasinoExchange, homedecor: HomeDecorShop }[shop.kind];
  if (shop.kind === 'farmshop' || shop.kind === 'farmseed') return <FarmShop engine={engine} player={player} kind={shop.kind} pick={shop.pick} onClose={close} />; // 농장섬 농장 상점 · 칸 앞 씨앗 고르기
  if (shop.kind === 'booth') return ( // 🧺 농부의마켓 부스 사기 · 팔기
    <div id="shopPanel" className="panel shop-booth" role="dialog" aria-label={t('shopBoothAria', { merchant: shop.merchant })} onKeyDownCapture={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <Header title={`🧺 ${shop.merchant}`} coins={player.coins} onClose={close} />
      <MarketBooth key={`${player.id}:${shop.booth}`} engine={engine} player={player} booth={shop.booth} merchant={shop.merchant} />
    </div>
  );
  if (shop.kind === 'cityhall') return ( // 🏛️ 서울시청 민원실: 쌓인 지원금을 종류별 슬롯으로 하나씩 받기
    <div id="shopPanel" className="panel shop-cityhall" role="dialog" aria-label={title} onKeyDownCapture={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <Header title={title} coins={player.coins} onClose={close} />
      <CityHallDesk key={player.id} engine={engine} items={shop.items} />
    </div>
  );
  if (shop.kind === 'realty') return <RealtyShop key={`${player.id || player.nickname}:${shop.parcelId || ''}`} engine={engine} player={player} parcelId={shop.parcelId} startTab={shop.tab} remote={!!shop.remote} onClose={close} />; // 부동산 건물 안 · 매물 앞에서 여는 가게 창
  return (
    <>
      <div id="shopPanel" className={`panel shop-${shop.kind}${shop.kind === 'casinochips' ? ' casino-enamel-ui' : ''}`} role="dialog" aria-label={title} style={drawing || studio ? { display: 'none' } : undefined} onKeyDownCapture={(e) => { if (e.key === 'Escape' && !e.target.closest('dialog[open]')) { e.preventDefault(); e.stopPropagation(); close(); } }}>
        <Header title={title} coins={player.coins} onClose={close} />
        {account && ['boutique', 'furniture', 'salon'].includes(shop.kind) && <nav className="shop-tabs" aria-label={t('shopKindsAria')}><button className={`chip${section === 'custom' ? ' on' : ''}`} onClick={() => setSection('custom')}>{t('shopBasicItems')}</button><button className={`chip${section === 'market' ? ' on' : ''}`} onClick={() => setSection('market')}>{t('shopResidentMarket')}</button></nav>}
        {['boutique', 'salon', 'furniture', 'homeEdit'].includes(shop.kind) && <button className="btn" onClick={() => setDrawing(shop.kind === 'boutique' ? 'top' : shop.kind === 'salon' ? 'hair' : 'furniture')}>{t('shopDrawOwn')}</button>}
        {player.member && section === 'market' && ['boutique', 'furniture', 'salon'].includes(shop.kind) ? <MemberMarket key={`${player.id}:${shop.kind}:${again}`} engine={engine} player={player} kind={shop.kind} openStudio={(kind) => (kind === 'hair' ? setDrawing('hair') : setStudio(kind))} startTab={again ? 'mine' : undefined} /> : ['boutique', 'clinic', 'salon', 'furniture'].includes(shop.kind) ? <CustomizationShop key={shop.kind} engine={engine} player={player} kind={shop.kind} /> : P ? <P key={`${player.id}:${shop.kind}`} engine={engine} player={player} onTutorial={shop.kind === 'fishmarket' ? onMarketTutorial : undefined} /> : null}
      </div>
      {studio && <CreatorStudio kind={studio} player={player} engine={engine} onClose={() => setStudio(null)} onDone={() => { setStudio(null); setAgain((n) => n + 1); }} />}
      {drawing && <DrawingStudio key={`${player.id || player.nickname}:${drawing}`} kind={drawing} player={player} engine={engine} onClose={() => setDrawing(null)} />}
    </>
  );
}
