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

// 물건 아이콘 (그림 대신 귀여운 이모지 + 색 동그라미)

function Card({ it, sel, onClick, badge, price, colors }) {
  return (
    <button type="button" className={`item-card${sel ? ' sel' : ''}`} onClick={onClick}>
      <span className="item-icon">{furnitureImage(it) ? <img src={furnitureImage(it)} alt="" draggable={false} /> : ICON[it.style] || '✨'}</span>
      <span className="item-swatches">{(colors || it.colors || []).slice(0, 3).map((c) => <i key={c} style={{ background: c }} />)}</span>
      <b>{it.name}</b>
      {price !== undefined && <span className="item-price"><i className="coin" />{price}</span>}
      {badge && <em>{badge}</em>}
    </button>
  );
}

function Header({ title, coins, onClose }) {
  return (
    <div className="shop-head">
      <h2>{title}</h2>
      <span className="pill shop-coins"><span className="coin" /><b>{coins.toLocaleString()}</b> 냥</span>
      <button type="button" className="btn shop-x" onClick={onClose}>닫기</button>
    </div>
  );
}

// 창작물 판매 탭 (옷가게·가구점 공통): 주민 작품 사기 · 내 작품 올리기 · 판매 수익
const MARKET_TABS = [['market', '주민 작품'], ['mine', '내 작품'], ['earn', '판매 수익']];
function MarketTab({ tab, ...p }) {
  const account = useUi((s) => s.account);
  if (account) return <ServerMarket key={`${p.player.id}:${tab}`} tab={tab} {...p} />;
  if (tab === 'market') return <MarketBuy {...p} />;
  if (tab === 'mine') return <MyWorks {...p} />;
  return <Earnings {...p} />;
}

function MemberMarket({ engine, player, kind, openStudio, startTab }) {
  const [tab, setTab] = useState(startTab || 'market');
  const itemKind = kind === 'boutique' ? 'top' : kind === 'furniture' ? 'furniture' : kind === 'salon' ? 'hair' : 'car';
  return <><div className="shop-tabs">{MARKET_TABS.map(([id, label]) => <button key={id} type="button" className={`chip${tab === id ? ' on' : ''}`} onClick={() => setTab(id)}>{label}</button>)}</div>
    <MarketTab tab={tab} engine={engine} player={player} kind={itemKind} onNew={() => openStudio(itemKind)} /></>;
}

function DealershipMarket({ engine, player, startTab, onClose }) {
  const [tab, setTab] = useState(startTab || 'market');
  const client = useMemo(() => new MarketSession(player.id, () => engine.canTrade('car')), [engine, player.id]);
  const title = '🚗 자동차 거래소';
  return (
    <div id="shopPanel" className="panel shop-cardealer" role="dialog" aria-label={title}
      onKeyDownCapture={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <Header title={title} coins={player.coins} onClose={onClose} />
      <nav className="shop-tabs" aria-label="자동차 거래소 메뉴">
        {MARKET_TABS.slice(0, 2).map(([id, label]) => <button key={id} type="button" className={`chip${tab === id ? ' on' : ''}`} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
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
const LOAN_KIND = { MORTGAGE: '🏠 주택담보', CASH: '💵 현금' };
const LOAN_STATUS = { ACTIVE: '갚는 중', OVERDUE: '연체', PAID: '다 갚음', FORECLOSED: '압류됨' };
function dday(iso, now) {
  const d = (new Date(iso).getTime() - now) / 86400000;
  return d >= 0 ? `D-${Math.ceil(d)}` : `D+${Math.ceil(-d)}`;
}
function dayLeft(iso, now, dayMinutes) {
  const ms = new Date(iso).getTime() - now;
  if (dayMinutes === 1440) return dday(iso, now);
  const m = Math.round(ms / 60000); // 테스트용 짧은 하루: 분으로
  return m >= 0 ? `${m}분 남음` : `${-m}분 지남`;
}
function LoanTab({ engine, player }) {
  const [state, setState] = useState({ loading: true, data: null, error: null, skew: 0 });
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState({});        // loanId → 갚을 금액 입력
  const [house, setHouse] = useState(null);  // 현금 대출 담보 집
  const [amount, setAmount] = useState(100);
  const reload = async () => {
    try { const data = await engine.loadLoans(); setState({ loading: false, data, error: null, skew: new Date(data.serverTime).getTime() - Date.now() }); }
    catch (e) { setState((s) => ({ ...s, loading: false, error: e.message || '대출 정보를 불러오지 못했어요' })); }
  };
  useEffect(() => { reload(); }, []);
  if (state.loading) return <p className="shop-empty">대출 창구를 여는 중이에요…</p>;
  if (!state.data) return <p className="shop-empty">{state.error} <button type="button" className="btn" onClick={reload}>다시 불러오기</button></p>;
  const { rules, loans, collateral, overdue } = state.data, now = Date.now() + state.skew;
  const storyStep = mainStory.snapshot?.status === 'ACTIVE' && mainStory.snapshot?.currentChapter === 4 ? mainStory.snapshot.currentStep : null;
  const act = async (fn) => { if (busy) return; setBusy(true); try { if ((await fn())?.ok) await reload(); } finally { setBusy(false); } };
  const pick = collateral.find((c) => c.propertyId === house) || collateral[0];
  const limit = pick?.cashLimit || 0, want = Math.max(0, Math.floor(Number(amount) || 0));
  const active = loans.filter((l) => l.status === 'ACTIVE' || l.status === 'OVERDUE');
  return (
    <div className="loan">
      <p className="shop-desc">하루 이자 {rules.dailyRatePct}% (남은 원금에 붙어요) · {rules.termDays}일 안에 갚기 · 그 뒤 {rules.graceDays}일 안에도 못 갚으면 담보 집이 압류돼요. 한 집으로 집값의 {rules.ltvPct}%까지 빌릴 수 있어요.{rules.dayMinutes !== 1440 && ` (시험용: 하루 = ${rules.dayMinutes}분)`}</p>
      {storyStep === 'BUY_FIRST_HOME' && <p className="loan-warn">이미 마련한 집을 담보로 100냥 이상 빌린 뒤 한 번 갚으면 4장 집 대출 연습을 이어갈 수 있어요.</p>}
      {storyStep === 'REPAY_STORY_LOAN' && <p className="loan-warn">스토리에서 받은 집 대출을 원하는 만큼 한 번 갚아 주세요. 전부 갚지 않아도 완료돼요.</p>}
      {overdue && <p className="loan-warn">⚠️ 연체 중인 대출이 있어요. 압류되기 전에 갚아 주세요. 연체 중에는 새로 빌릴 수 없어요.</p>}
      <div className="loan-list">
        {loans.length ? loans.map((l) => {
          const open = l.status === 'ACTIVE' || l.status === 'OVERDUE', value = pay[l.loanId] ?? '';
          return (
            <div key={l.loanId} className={`loan-row ${l.status.toLowerCase()}`}>
              <div className="loan-head">
                <b>{LOAN_KIND[l.kind]} · {l.propertyName}</b>
                <span className={`loan-chip ${l.status.toLowerCase()}`}>{LOAN_STATUS[l.status]}</span>
              </div>
              <div className="loan-nums">
                <span>빌린 돈 <b>{l.principal.toLocaleString()}</b></span>
                {open && <><span>남은 원금 <b>{l.principalLeft.toLocaleString()}</b></span><span>이자 <b>{l.interestLeft.toLocaleString()}</b></span><span>갚을 돈 <b className="owe"><i className="coin" />{l.owed.toLocaleString()}</b></span></>}
                {!open && <span>낸 이자 <b>{l.interestPaid.toLocaleString()}</b></span>}
              </div>
              {open && <div className="loan-due">{l.status === 'OVERDUE' ? `기한 지남 · 압류까지 ${dayLeft(l.forecloseAt, now, rules.dayMinutes)}` : `기한 ${dayLeft(l.dueAt, now, rules.dayMinutes)}`}</div>}
              {open && <div className="loan-actions">
                <input type="number" min="1" max={l.owed} placeholder="갚을 금액" value={value} onChange={(e) => setPay((p) => ({ ...p, [l.loanId]: e.target.value }))} />
                <button type="button" className="btn" disabled={busy || !(Number(value) >= 1)} onClick={() => act(() => engine.repayLoan(l.loanId, Math.floor(Number(value))))}>갚기</button>
                <button type="button" className="btn green" disabled={busy || player.coins < l.owed} onClick={() => act(() => engine.repayLoan(l.loanId, l.owed))}><i className="coin" />{l.owed.toLocaleString()} · 전부 갚기</button>
              </div>}
            </div>
          );
        }) : <p className="shop-empty">빌린 돈이 없어요.</p>}
      </div>
      <div className="loan-new">
        <b>💵 집 담보로 현금 빌리기</b>
        {!collateral.length ? <p className="shop-empty">담보로 쓸 집이 없어요. 성북구 동글서울 부동산에서 집을 사면 빌릴 수 있어요. 집을 살 때도 대출로 살 수 있어요.</p> : <>
          <div className="loan-actions">
            <select value={pick.propertyId} onChange={(e) => setHouse(e.target.value)}>
              {collateral.map((c) => <option key={c.propertyId} value={c.propertyId}>{c.name} (빚 {c.outstanding.toLocaleString()} · 한도 {c.cashLimit.toLocaleString()})</option>)}
            </select>
            <input type="number" min={storyStep === 'BUY_FIRST_HOME' ? 100 : rules.minCash} max={limit} value={amount} onChange={(e) => setAmount(e.target.value)} />
            <button type="button" className="btn green" disabled={busy || overdue || active.length >= rules.maxActive || want < (storyStep === 'BUY_FIRST_HOME' ? 100 : rules.minCash) || want > limit} onClick={() => act(() => engine.takeCashLoan(pick.propertyId, want))}>빌리기</button>
          </div>
          <small className="loan-hint">{rules.minCash}~{Math.min(rules.maxCash, limit).toLocaleString()}냥 · 하루 이자 약 {Math.ceil((want * rules.dailyRatePct) / 100)}냥 · 동시에 {rules.maxActive}건까지 ({active.length}건 빌리는 중)</small>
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
const RANKS = { 1: '1등', 2: '2등', 3: '3등' };
const clock = (ms) => {
  if (ms <= 0) return '곧 추첨해요';
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}시간 ` : ''}${m}분 ${s % 60}초 남음`;
};
const drawTimeText = (iso) => new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' });

function Bank({ engine, player }) {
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
    } catch (e) { setState((s) => ({ ...s, loading: false, error: e.message || '로또 정보를 불러오지 못했어요' })); }
  };
  useEffect(() => { if (account) reload(); }, [account, drawn]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const cur = state.data?.current, last = state.data?.last, rules = state.data?.rules;
  const left = cur ? new Date(cur.drawAt).getTime() - (now + state.skew) : 0;
  // 추첨 시각이 지나면 결과가 나올 때까지 몇 초마다 다시 물어봄 (섬 알림을 놓쳐도 갱신)
  useEffect(() => { if (cur && left < -3000 && !busy) { const id = setTimeout(reload, 5000); return () => clearTimeout(id); } }, [cur?.roundNo, left < -3000]);
  if (!account) return <p className="shop-empty">로그인한 주민만 로또를 살 수 있어요. 시작 화면에서 로그인해 주세요.</p>;
  if (state.loading) return <p className="shop-empty">은행 창구를 여는 중이에요…</p>;
  if (!state.data) return <p className="shop-empty">{state.error} <button type="button" className="btn" onClick={reload}>다시 불러오기</button></p>;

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
      <div className="shop-tabs">{[['lotto', '🎱 로또'], ['result', '지난 추첨'], ['loan', '💰 대출']].map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{t}</button>)}</div>
      {unclaimed?.total > 0 && <div className="lotto-claim">
        <span>🎉 로또 당첨금 <i className="coin" /><b>{unclaimed.total.toLocaleString()}</b>냥이 기다려요 <small>({[...new Set(unclaimed.tickets.map((t) => `${t.roundNo}회`))].join(' · ')})</small></span>
        <button type="button" className="btn green" disabled={busy} onClick={claim}>당첨금 받기</button>
      </div>}
      {tab === 'lotto' && <div className="lotto">
        <div className="lotto-info">
          <span><b>{cur.roundNo}회</b> · {drawTimeText(cur.drawAt)} 추첨</span>
          <span className="lotto-left">{clock(left)}</span>
          <span>1등 <i className="coin" /><b>{cur.firstPrize.toLocaleString()}</b>냥 · 팔린 표 {cur.ticketCount}장</span>
        </div>
        <p className="shop-desc">1~{rules.maxNumber} 중 {rules.pick}개를 골라요. 표를 산 사람이 있으면 매일 1등이 꼭 나와요 — 팔린 표 중 한 장의 번호가 당첨 번호! 1등은 표마다 {rules.firstPrize.toLocaleString()}냥, 2등은 판매금의 {rules.shares.second}% · 3등은 {rules.shares.third}%를 같은 등수끼리 나눠요. 당첨금은 은행 창구에서 받아요.</p>
        <div className="lotto-grid">{Array.from({ length: rules.maxNumber }, (_, i) => i + 1).map((n) => <Ball key={n} n={n} on={picks.includes(n)} dim={picks.length >= rules.pick && !picks.includes(n)} onClick={() => toggle(n)} />)}</div>
        <div className="lotto-actions">
          <button type="button" className="btn" onClick={() => setPicks(quickPick(rules.pick, rules.maxNumber))}>🎲 자동</button>
          <button type="button" className="btn" disabled={!picks.length} onClick={() => setPicks([])}>지우기</button>
          <button type="button" className="btn green" disabled={busy || picks.length !== rules.pick || full || poor || left <= 0} onClick={buy}>
            <i className="coin" />{cur.ticketPrice}{full ? ' · 다 샀어요' : poor ? ' · 냥 부족' : left <= 0 ? ' · 마감' : ` · 사기 (${mine}/${rules.maxTicketsPerRound})`}
          </button>
        </div>
        <div className="lotto-tickets">
          {mine ? cur.myTickets.map((t, i) => <div key={t.ticketId} className="lotto-ticket"><small>{i + 1}번 표</small>{t.numbers.map((n) => <Ball key={n} n={n} small />)}</div>)
            : <p className="shop-empty">이번 회차에 산 표가 없어요</p>}
        </div>
        <p className="lotto-hash" title="추첨 뒤 공개되는 seed 의 SHA-256. 추첨 전에 번호를 정해 두었다는 증거예요">공정성 확인값 {cur.seedHash.slice(0, 16)}…</p>
      </div>}
      {tab === 'result' && (last ? <div className="lotto">
        <div className="lotto-info"><span><b>{last.roundNo}회</b> 당첨 번호</span><span className="lotto-win">{last.numbers.map((n) => <Ball key={n} n={n} />)}</span></div>
        <div className="lotto-tiers">{last.tiers.map((t) => <div key={t.rank}><b>{RANKS[t.rank]}</b><span>{t.match}개 맞힘</span><span>{t.winners}명</span><span>{t.winners ? <><i className="coin" />{t.each.toLocaleString()}</> : '-'}</span></div>)}</div>
        <div className="lotto-tickets">
          {last.myTickets.length ? last.myTickets.map((t) => <div key={t.ticketId} className={`lotto-ticket${t.prize ? ' won' : ''}`}>
            {t.numbers.map((n) => <Ball key={n} n={n} small dim={!last.numbers.includes(n)} />)}
            <em>{t.rank ? `${RANKS[t.rank]} · ${t.prize.toLocaleString()}냥${t.claimed ? ' · 받음' : ' · 은행에서 받기'}` : `${t.matchCount}개 · 꽝`}</em>
          </div>) : <p className="shop-empty">지난 회차에 산 표가 없어요</p>}
        </div>
        <p className="lotto-hash">판매 {last.sales.toLocaleString()} · 은행 몫 {last.bankCut.toLocaleString()}냥{last.ticketCount > 0 && ` · 팔린 표 ${last.ticketCount}장 중 ${last.pickedIndex + 1}번째 표가 1등`}
          <button type="button" className="btn small" onClick={verify}>번호 검증</button>
          {check === 'ok' && <b> ✓ 공개된 seed 로 계산한 결과와 같아요</b>}{check === 'bad' && <b> ✗ 다시 확인해 주세요</b>}</p>
      </div> : <p className="shop-empty">아직 추첨한 회차가 없어요. 첫 추첨을 기다려 주세요!</p>)}
      {tab === 'loan' && <LoanTab engine={engine} player={player} />}
    </>
  );
}

// 내 집: 가진 가구 놓기 (회원 집은 그 집의 기본 가구 개수만큼) · 고르면 바로 놓기 시작 (따로 '배치하기' 단추 없음)
//  회원 집: 가구점 '내 집에 놓아 보기'처럼 판은 왼쪽 · 방은 판 옆 남은 곳 · 판을 연 채로 여러 가구를 놓고 배치 확정으로 한 번에 저장 (E 없이)
//   놓인 가구 빼기 = 클릭해서 집고 Delete (따로 회수 목록 없음)
function HomeEdit({ engine, player }) {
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
  const cards = <>
    {mine.length > 0 && <FurnitureCategoryTabs items={mine} value={category} onChange={setCategory} />}
    <div className="item-grid">
      {mine.length ? mine.filter(inFurnitureCategory(category)).map((x) => {
        const left = (inv[x.id] || 0) - placed(x.id);
        return <Card key={x.id} it={x} sel={draft && placing?.itemId === x.id} badge={left > 0 ? `${left}개 놓을 수 있어요` : '다 놓았어요'}
          onClick={() => (draft ? act(() => engine.homeEditPlace(x.id)) : engine.startPlacing(x.id))} />;
      }) : <p className="shop-empty">가진 가구가 없어요. 논현동 가구점에서 사 오세요!</p>}
    </div>
  </>;
  if (!draft) return (
    <>
      <p className="shop-desc">{home
        ? '가구를 고르면 방에 나타나요. WASD로 움직이고 E로 놓거나 R로 돌리세요. 놓인 가구는 클릭해서 옮길 수 있어요.'
        : '놓을 가구를 고르면 내 앞에 나타나요. E 놓기 · R 돌리기 · 놓인 가구 앞에서 E로 옮기기'}</p>
      {cards}
      {house.length > 0 && <div><p>배치된 가구 회수</p>{house.map((item, index) => <button className="btn" key={item.id || index} onClick={() => engine.recallFurniture(index)}>{ITEMS[item.itemId]?.name || item.itemId} 회수</button>)}</div>}
    </>
  );
  return (
    <>
      <p className="shop-desc">가구를 누르면 방에 바로 나타나요. 여러 가구를 놓아 두고 배치 확정을 누르면 한 번에 저장돼요.</p>
      <p className="shop-hint">{placing
        ? `${placing.name} 놓는 중 · 바닥 클릭 또는 WASD로 옮기기 · R 돌리기${placing.tabletop ? ' · T 선반 단' : ''} · 다른 가구를 고르면 그 자리에 놓여요 · Delete 빼기 · Esc 그만`
        : '아래에서 가구를 누르면 방에 나타나요. 놓인 가구를 클릭해 옮기고, Delete를 누르면 빠져요. WASD로 방을 둘러봐요.'}</p>
      {placing && <div className="home-edit-tools" role="group" aria-label={`${placing.name} 놓기`}>
        <button type="button" className="btn" onClick={() => engine.rotatePlacing()}>R 돌리기</button>
        {placing.tabletop && <button type="button" className="btn" onClick={() => engine.shelfPlacing()}>T 선반 단</button>}
        <button type="button" className="btn" onClick={() => engine.homeEditRemove()}>Delete 빼기</button>
        <button type="button" className="btn" onClick={() => engine.cancelPlacing()}>그만</button>
      </div>}
      <section className="fit-tried" aria-label="방에 놓인 가구">
        <div className="fit-tried-head"><b>{home.name} · 놓인 가구 {house.length + (placing ? 1 : 0)}개</b>
          <button type="button" className="btn" disabled={busy} onClick={() => act(() => engine.homeEditReset())}>처음으로</button></div>
        <div className="fit-total">
          <span>확정하기 전에는 저장되지 않아요</span>
          <button type="button" className="btn big green" disabled={busy} onClick={() => act(() => engine.homeEditCommit())}>배치 확정</button>
        </div>
      </section>
      {cards}
    </>
  );
}

const TITLES = { boutique: '👕 성수 옷가게', wardrobe: '🚪 옷장', clinic: '💗 뷰티 성형외과', salon: '✂️ 홍대 미용실', furniture: '🛋️ 논현 가구점', homedecor: '🎨 논현 홈데코', homeEdit: '🛋️ 가구 배치', realty: '🏘️ 동글서울 부동산', bank: '🏦 동글서울 은행', fishmarket: '🐟 오늘의 조과 · 생선 매입', casinochips: '🎰 카지노 칩 환전', cityhall: '🏛️ 서울시청 민원실' };

export default function ShopPanel({ engine, onMarketTutorial }) {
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
  const P = { homeEdit: HomeEdit, bank: Bank, fishmarket: FishMarket, casinochips: CasinoExchange, homedecor: HomeDecorShop }[shop.kind];
  if (shop.kind === 'farmshop' || shop.kind === 'farmseed') return <FarmShop engine={engine} player={player} kind={shop.kind} pick={shop.pick} onClose={close} />; // 농장섬 농장 상점 · 칸 앞 씨앗 고르기
  if (shop.kind === 'booth') return ( // 🧺 농부의마켓 부스 사기 · 팔기
    <div id="shopPanel" className="panel shop-booth" role="dialog" aria-label={`${shop.merchant} 부스`} onKeyDownCapture={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <Header title={`🧺 ${shop.merchant}`} coins={player.coins} onClose={close} />
      <MarketBooth key={`${player.id}:${shop.booth}`} engine={engine} player={player} booth={shop.booth} merchant={shop.merchant} />
    </div>
  );
  if (shop.kind === 'cityhall') return ( // 🏛️ 서울시청 민원실: 쌓인 지원금을 종류별 슬롯으로 하나씩 받기
    <div id="shopPanel" className="panel shop-cityhall" role="dialog" aria-label={TITLES.cityhall} onKeyDownCapture={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <Header title={TITLES.cityhall} coins={player.coins} onClose={close} />
      <CityHallDesk key={player.id} engine={engine} items={shop.items} />
    </div>
  );
  if (shop.kind === 'realty') return <RealtyShop key={`${player.id || player.nickname}:${shop.parcelId || ''}`} engine={engine} player={player} parcelId={shop.parcelId} startTab={shop.tab} remote={!!shop.remote} onClose={close} />; // 부동산 건물 안 · 매물 앞에서 여는 가게 창
  return (
    <>
      <div id="shopPanel" className={`panel shop-${shop.kind}${shop.kind === 'casinochips' ? ' casino-enamel-ui' : ''}`} role="dialog" aria-label={shop.title || TITLES[shop.kind]} style={drawing || studio ? { display: 'none' } : undefined} onKeyDownCapture={(e) => { if (e.key === 'Escape' && !e.target.closest('dialog[open]')) { e.preventDefault(); e.stopPropagation(); close(); } }}>
        <Header title={shop.title || TITLES[shop.kind]} coins={player.coins} onClose={close} />
        {account && ['boutique', 'furniture', 'salon'].includes(shop.kind) && <nav className="shop-tabs" aria-label="상점 종류"><button className={`chip${section === 'custom' ? ' on' : ''}`} onClick={() => setSection('custom')}>기본 아이템</button><button className={`chip${section === 'market' ? ' on' : ''}`} onClick={() => setSection('market')}>주민 작품 거래소</button></nav>}
        {['boutique', 'salon', 'furniture', 'homeEdit'].includes(shop.kind) && <button className="btn" onClick={() => setDrawing(shop.kind === 'boutique' ? 'top' : shop.kind === 'salon' ? 'hair' : 'furniture')}>🎨 직접 그려서 만들기</button>}
        {player.member && section === 'market' && ['boutique', 'furniture', 'salon'].includes(shop.kind) ? <MemberMarket key={`${player.id}:${shop.kind}:${again}`} engine={engine} player={player} kind={shop.kind} openStudio={(kind) => (kind === 'hair' ? setDrawing('hair') : setStudio(kind))} startTab={again ? 'mine' : undefined} /> : ['boutique', 'clinic', 'salon', 'furniture'].includes(shop.kind) ? <CustomizationShop key={shop.kind} engine={engine} player={player} kind={shop.kind} /> : P ? <P key={`${player.id}:${shop.kind}`} engine={engine} player={player} onTutorial={shop.kind === 'fishmarket' ? onMarketTutorial : undefined} /> : null}
      </div>
      {studio && <CreatorStudio kind={studio} player={player} engine={engine} onClose={() => setStudio(null)} onDone={() => { setStudio(null); setAgain((n) => n + 1); }} />}
      {drawing && <DrawingStudio key={`${player.id || player.nickname}:${drawing}`} kind={drawing} player={player} engine={engine} onClose={() => setDrawing(null)} />}
    </>
  );
}
