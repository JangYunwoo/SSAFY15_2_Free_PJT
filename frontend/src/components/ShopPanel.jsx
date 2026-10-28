import { useEffect, useMemo, useState } from 'react';
import { useUi } from '../game/ui.js';
import CATALOG, { ITEMS, itemsOf, shopItemsOf, isFree, SERVICES, HAIR_STYLES, ITEM_ICON as ICON } from '../data/catalog.js';
import { normalizeLook } from '../game/character.js';
import { MarketBuy, MyWorks, Earnings } from './MarketTabs.jsx';
import CreatorStudio from './CreatorStudio.jsx';
import CustomizationShop from './CustomizationShop.jsx';
import { CLINIC_PARTS, clinicItem, customItems } from '../data/customization.js';
import DrawingStudio from './DrawingStudio.jsx';
import FurniturePreview, { keepFurniturePanelSize } from './FurniturePreview.jsx';
import ServerMarket from './ServerMarket.jsx';
import Wardrobe from './Wardrobe.jsx';
import Portrait from './Portrait.jsx';
import { quickPick, verifySeed } from '../game/lottery.js';
import RealtyShop from './RealtyShop.jsx';
import FarmShop from './FarmShop.jsx';
import FishMarket from './FishMarket.jsx';
import MarketBooth from './MarketBooth.jsx';

// 물건 아이콘 (그림 대신 귀여운 이모지 + 색 동그라미)

const SLOTS = [['top', '윗옷'], ['bottom', '아래옷'], ['hat', '모자'], ['acc', '소품']];
const FREE_ITEMS = { top: { id: 'tee', name: '기본 티셔츠', style: 'tee' }, bottom: { id: 'pants', name: '기본 바지', style: 'pants' }, hat: { id: 'none', name: '안 쓰기', style: '' }, acc: { id: 'none', name: '안 하기', style: '' } };

function Card({ it, sel, onClick, badge, price, colors }) {
  return (
    <button type="button" className={`item-card${sel ? ' sel' : ''}`} onClick={onClick}>
      <span className="item-icon">{ICON[it.style] || '✨'}</span>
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

// 옷가게(사기·주민 작품·내 작품·판매 수익·갈아입기) · 옷장(입기)
function Clothes({ engine, player, wardrobe, openStudio, startTab }) {
  const account = useUi((s) => s.account);
  const [tab, setTab] = useState(wardrobe ? 'wear' : startTab || (account ? 'market' : 'buy'));
  const [slot, setSlot] = useState('top');
  const [sel, setSel] = useState(null);
  const look = normalizeLook(player.look), inv = player.inventory || {};
  const owned = (id) => isFree(id) || (inv[id] || 0) > 0;
  const list = useMemo(() => {
    if (tab === 'buy') return shopItemsOf(slot);
    const mine = itemsOf(slot).filter((it) => (inv[it.id] || 0) > 0);
    return tab === 'wear' ? [FREE_ITEMS[slot], ...(slot === 'hat' ? [ITEMS.straw] : []), ...mine.filter((it) => it.id !== 'straw')] : mine;
  }, [tab, slot, inv]);
  useEffect(() => { setSel(null); engine.previewLook({}); }, [tab, slot, engine]);
  const pick = (it) => { setSel(it); engine.previewLook({ [slot]: it.id }); };
  const it = sel;
  let action = null;
  if (it) {
    if (tab === 'buy') action = owned(it.id) && !isFree(it.id)
      ? <button type="button" className="btn big" onClick={() => engine.buy(it.id)}>하나 더 사기 · {it.price}냥</button>
      : <button type="button" className="btn big green" disabled={player.coins < it.price} onClick={() => engine.buy(it.id)}>{player.coins < it.price ? '냥이 모자라요' : `사기 · ${it.price}냥`}</button>;
    if (tab === 'wear' || (tab === 'buy' && owned(it.id))) {
      const wearing = look[slot] === it.id;
      action = <>{action}<button type="button" className="btn big green" disabled={wearing} onClick={() => engine.changeLook({ [slot]: it.id }, 'wear')}>{wearing ? '입고 있어요' : '입기'}</button></>;
    }
  }
  return (
    <>
      {!wardrobe && (
        <div className="shop-tabs">
          {[...(!account ? [['buy', '기본 상품']] : []), ...MARKET_TABS, ['wear', '갈아입기']].map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{t}</button>)}
        </div>
      )}
      {MARKET_TABS.some(([k]) => k === tab) ? <MarketTab tab={tab} engine={engine} player={player} kind="top" onNew={() => openStudio('top')} /> : <>
      <div className="shop-tabs small">
        {SLOTS.map(([k, t]) => <button key={k} type="button" className={`chip${slot === k ? ' on' : ''}`} onClick={() => setSlot(k)}>{t}</button>)}
      </div>
      <div className="item-grid">
        {list.length ? list.map((x) => (
          <Card key={x.id} it={x} sel={sel?.id === x.id} onClick={() => pick(x)}
            colors={x.id === 'tee' ? [look.shirt] : x.id === 'pants' ? [look.pants] : undefined}
            price={tab === 'buy' ? x.price : undefined}
            badge={look[slot] === x.id ? '입는 중' : (inv[x.id] || 0) > 0 && tab !== 'wear' ? `${inv[x.id]}벌` : null} />
        )) : <p className="shop-empty">아직 가진 옷이 없어요. 옷가게에서 사 보세요!</p>}
      </div>
      <div className="shop-foot">{it ? <><span className="shop-sel">{it.name}</span>{action}</> : <span className="shop-hint">{tab === 'buy' ? '옷을 누르면 입어 볼 수 있어요' : '갈아입을 옷을 골라요'}</span>}</div>
      </>}
    </>
  );
}

// 성형외과(손님): 성형외과에서만 파는 눈썹·눈·코·입·볼 · 부위마다 따로 값 (기본 눈썹·눈·입·볼은 옷장에서 무료)
function Clinic({ engine, player }) {
  const look = normalizeLook(player.look);
  const now = () => Object.fromEntries(CLINIC_PARTS.map(([, k]) => [k, look[k]]));
  const [draft, setDraft] = useState(now);
  const price = CLINIC_PARTS.reduce((sum, [, k]) => sum + (draft[k] !== look[k] ? clinicItem(k, draft[k])?.price || 0 : 0), 0);
  const changed = CLINIC_PARTS.some(([, k]) => draft[k] !== look[k]);
  const set = (k, v) => { const d = { ...draft, [k]: v }; setDraft(d); engine.previewLook(d); };
  return (
    <>
      <p className="shop-desc">거울을 보며 눈썹·눈·코·입·볼을 따로 골라요. 기본 눈썹·눈·입·볼은 옷장에서 무료로 바꿀 수 있어요.</p>
      {CLINIC_PARTS.map(([slot, k, label]) => (
        <div className="opt" key={slot}><span>{label}</span>
          <div className="chips">
            {k === 'nose' && <button type="button" className={`chip face-chip${draft.nose === 'base' ? ' on' : ''}`} onClick={() => set('nose', 'base')}><Portrait look={{ ...look, nose: 'base', hat: 'none' }} size={30} part="nose" />기본 코</button>}
            {customItems('face').filter((it) => it.slot === slot).map((it) => (
              <button key={it.id} type="button" className={`chip face-chip${draft[k] === it.patch[k] ? ' on' : ''}`} onClick={() => set(k, it.patch[k])}><Portrait look={{ ...look, [k]: it.patch[k], hat: 'none' }} size={30} part={k} />{it.name} · {it.price}냥</button>
            ))}
          </div>
        </div>
      ))}
      <div className="shop-foot">
        <button type="button" className="btn" onClick={() => { const d = now(); setDraft(d); engine.previewLook(d); }}>처음대로</button>
        <button type="button" className="btn big green" disabled={!changed || player.coins < price} onClick={() => engine.changeLook(draft, 'clinic')}>
          {!changed ? '바뀐 게 없어요' : player.coins < price ? '냥이 모자라요' : `이 얼굴로 결정 · ${price}냥`}
        </button>
      </div>
    </>
  );
}

// 미용실: 사람은 머리 모양·색, 동물은 털색
function Salon({ engine, player }) {
  const look = normalizeLook(player.look), human = look.type === 'human';
  const colorKey = human ? 'hair' : 'fur';
  const [draft, setDraft] = useState(human ? { hairStyle: look.hairStyle, hair: look.hair } : { fur: look.fur });
  let price = 0;
  if (human && draft.hairStyle !== look.hairStyle) price += SERVICES.hair.price;
  if (draft[colorKey] !== look[colorKey]) price += SERVICES.dye.price;
  const set = (k, v) => { const d = { ...draft, [k]: v }; setDraft(d); engine.previewLook(d); };
  return (
    <>
      <p className="shop-desc">{human ? `머리 모양 ${SERVICES.hair.price}냥 · 색 ${SERVICES.dye.price}냥` : `털색 바꾸기 ${SERVICES.dye.price}냥`}</p>
      {human && (
        <div className="opt"><span>모양</span>
          <div className="chips">{HAIR_STYLES.map((h) => <button key={h.id} type="button" className={`chip${draft.hairStyle === h.id ? ' on' : ''}`} onClick={() => set('hairStyle', h.id)}>{h.name}</button>)}</div>
        </div>
      )}
      <div className="opt"><span>{human ? '색' : '털색'}</span>
        <div className="chips">{(human ? CATALOG.hairColors : CATALOG.furColors).map((c) => <button key={c} type="button" className={`chip${draft[colorKey] === c ? ' on' : ''}`} onClick={() => set(colorKey, c)}><i style={{ background: c }} /></button>)}</div>
      </div>
      <div className="shop-foot">
        <button type="button" className="btn" onClick={() => { const d = human ? { hairStyle: look.hairStyle, hair: look.hair } : { fur: look.fur }; setDraft(d); engine.previewLook(d); }}>처음대로</button>
        <button type="button" className="btn big green" disabled={!price || player.coins < price} onClick={() => engine.changeLook(draft, 'salon')}>
          {!price ? '바뀐 게 없어요' : player.coins < price ? '냥이 모자라요' : `이 머리로 결정 · ${price}냥`}
        </button>
      </div>
    </>
  );
}

// 가구점: 사기 · 주민 작품 · 내 작품 · 판매 수익
function Furniture({ engine, player, openStudio, startTab }) {
  const account = useUi((s) => s.account);
  const [tab, setTab] = useState(startTab || (account ? 'market' : 'buy'));
  const [sel, setSel] = useState(null);
  const inv = player.inventory || {}, house = player.house || [];
  const placed = (id) => house.filter((h) => h.itemId === id).length;
  const list = shopItemsOf('furniture');
  return (
    <>
      <div className="shop-tabs">{[...(!account ? [['buy', '기본 상품']] : []), ...MARKET_TABS].map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} onClick={() => { setTab(k); setSel(null); }}>{t}</button>)}</div>
      {tab !== 'buy' ? <MarketTab tab={tab} engine={engine} player={player} kind="furniture" onNew={() => openStudio('furniture')} /> : <>
      <div className="item-grid">
        {list.length ? list.map((x) => (
          <Card key={x.id} it={x} sel={sel?.id === x.id} onClick={(event) => { keepFurniturePanelSize(event); setSel(x); }} price={x.price}
            badge={(inv[x.id] || 0) > 0 ? `${inv[x.id]}개${placed(x.id) ? ` · ${placed(x.id)}개 놓음` : ''}` : null} />
        )) : <p className="shop-empty">팔 수 있는 가구가 없어요</p>}
      </div>
      {sel && <FurniturePreview itemId={sel.id} />}
      <div className="shop-foot">
        {sel
          ? <><span className="shop-sel">{sel.name}</span><button type="button" className="btn big green" disabled={player.coins < sel.price} onClick={() => engine.buy(sel.id)}>{player.coins < sel.price ? '냥이 모자라요' : `사기 · ${sel.price}냥`}</button></>
          : <span className="shop-hint">산 가구는 종로 내 집에 놓을 수 있어요</span>}
      </div>
      </>}
    </>
  );
}

// 동글스울 부동산 (회원): 매물 / 내 부동산 — 가격·소유·판매는 모두 서버가 정함
const num = (n) => (Number(n) || 0).toLocaleString();

// 은행 대출 한도 (집값의 %) — 서버 LoanRules.LTV_PCT 와 같게. 서버가 다시 확인함
const LOAN_LTV = 70;

// 동글스울 은행 대출 탭: 내 대출 · 갚기 · 집 담보 현금 대출 — 이자·기한·압류는 서버가 정함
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
  const act = async (fn) => { if (busy) return; setBusy(true); try { if ((await fn())?.ok) await reload(); } finally { setBusy(false); } };
  const pick = collateral.find((c) => c.propertyId === house) || collateral[0];
  const limit = pick?.cashLimit || 0, want = Math.max(0, Math.floor(Number(amount) || 0));
  const active = loans.filter((l) => l.status === 'ACTIVE' || l.status === 'OVERDUE');
  return (
    <div className="loan">
      <p className="shop-desc">하루 이자 {rules.dailyRatePct}% (남은 원금에 붙어요) · {rules.termDays}일 안에 갚기 · 그 뒤 {rules.graceDays}일 안에도 못 갚으면 담보 집이 압류돼요. 한 집으로 집값의 {rules.ltvPct}%까지 빌릴 수 있어요.{rules.dayMinutes !== 1440 && ` (시험용: 하루 = ${rules.dayMinutes}분)`}</p>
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
        {!collateral.length ? <p className="shop-empty">담보로 쓸 집이 없어요. 성북구 동글스울 부동산에서 집을 사면 빌릴 수 있어요. 집을 살 때도 대출로 살 수 있어요.</p> : <>
          <div className="loan-actions">
            <select value={pick.propertyId} onChange={(e) => setHouse(e.target.value)}>
              {collateral.map((c) => <option key={c.propertyId} value={c.propertyId}>{c.name} (빚 {c.outstanding.toLocaleString()} · 한도 {c.cashLimit.toLocaleString()})</option>)}
            </select>
            <input type="number" min={rules.minCash} max={limit} value={amount} onChange={(e) => setAmount(e.target.value)} />
            <button type="button" className="btn green" disabled={busy || overdue || active.length >= rules.maxActive || want < rules.minCash || want > limit} onClick={() => act(() => engine.takeCashLoan(pick.propertyId, want))}>빌리기</button>
          </div>
          <small className="loan-hint">{rules.minCash}~{Math.min(rules.maxCash, limit).toLocaleString()}냥 · 하루 이자 약 {Math.ceil((want * rules.dailyRatePct) / 100)}냥 · 동시에 {rules.maxActive}건까지 ({active.length}건 빌리는 중)</small>
        </>}
      </div>
    </div>
  );
}

// 동글스울 은행 (회원): 로또 사기 · 지난 추첨 결과 · 대출 — 회차·가격·당첨은 서버가 정함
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
    const v = await verifySeed(last.seed, rules.pick, rules.maxNumber);
    setCheck(v.hash === last.seedHash && v.numbers.join() === last.numbers.join() ? 'ok' : 'bad');
  };
  return (
    <>
      <div className="shop-tabs">{[['lotto', '🎱 로또'], ['result', '지난 추첨'], ['loan', '💰 대출']].map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{t}</button>)}</div>
      {tab === 'lotto' && <div className="lotto">
        <div className="lotto-info">
          <span><b>{cur.roundNo}회</b> · {drawTimeText(cur.drawAt)} 추첨</span>
          <span className="lotto-left">{clock(left)}</span>
          <span>1등 예상 <i className="coin" /><b>{cur.firstPrizePool.toLocaleString()}</b>냥{cur.carryover > 0 && <small> (이월 {cur.carryover.toLocaleString()})</small>} · 팔린 표 {cur.ticketCount}장</span>
        </div>
        <p className="shop-desc">1~{rules.maxNumber} 중 {rules.pick}개를 골라요. 2개 이상 맞히면 당첨! 판매금의 {rules.shares.bank}%는 은행 몫, 1등 {rules.shares.first}%(+이월) · 2등 {rules.shares.second}% · 3등 {rules.shares.third}%를 같은 등수끼리 나눠요.</p>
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
        <div className="lotto-tiers">{last.tiers.map((t) => <div key={t.rank}><b>{RANKS[t.rank]}</b><span>{t.match}개 맞힘</span><span>{t.winners}명</span><span>{t.winners ? <><i className="coin" />{t.each.toLocaleString()}</> : '이월'}</span></div>)}</div>
        <div className="lotto-tickets">
          {last.myTickets.length ? last.myTickets.map((t) => <div key={t.ticketId} className={`lotto-ticket${t.prize ? ' won' : ''}`}>
            {t.numbers.map((n) => <Ball key={n} n={n} small dim={!last.numbers.includes(n)} />)}
            <em>{t.rank ? `${RANKS[t.rank]} · ${t.prize.toLocaleString()}냥` : `${t.matchCount}개 · 꽝`}</em>
          </div>) : <p className="shop-empty">지난 회차에 산 표가 없어요</p>}
        </div>
        <p className="lotto-hash">판매 {last.sales.toLocaleString()} · 은행 {last.bankCut.toLocaleString()} · 다음 회차 이월 {last.leftover.toLocaleString()}냥
          <button type="button" className="btn small" onClick={verify}>번호 검증</button>
          {check === 'ok' && <b> ✓ 공개된 seed 로 계산한 번호와 같아요</b>}{check === 'bad' && <b> ✗ 다시 확인해 주세요</b>}</p>
      </div> : <p className="shop-empty">아직 추첨한 회차가 없어요. 첫 추첨을 기다려 주세요!</p>)}
      {tab === 'loan' && <LoanTab engine={engine} player={player} />}
    </>
  );
}

// 내 집: 가진 가구 놓기 (회원 집은 그 집의 기본 가구 개수만큼)
function HomeEdit({ engine, player }) {
  const [selected, setSelected] = useState(null);
  const home = useUi((s) => s.home);
  const inv = home ? home.allowance : player.inventory || {}, house = home ? engine.homeLayout() : player.house || [];
  const mine = itemsOf('furniture').filter((it) => (inv[it.id] || 0) - house.filter((h) => h.itemId === it.id).length > 0);
  return (
    <>
      <p className="shop-desc">{home
        ? '가구를 선택한 뒤 WASD로 움직이고 E로 놓거나 R로 돌리세요. 놓인 가구는 클릭해서 옮길 수 있어요.'
        : '놓을 가구를 고르면 내 앞에 나타나요. E 놓기 · R 돌리기 · 놓인 가구 앞에서 E로 옮기기'}</p>
      <div className="item-grid">
        {mine.length ? mine.map((x) => {
          const left = (inv[x.id] || 0) - house.filter((h) => h.itemId === x.id).length;
          return <Card key={x.id} it={x} sel={selected === x.id} onClick={(event) => { keepFurniturePanelSize(event); setSelected(x.id); }} badge={left > 0 ? `${left}개 놓을 수 있어요` : '다 놓았어요'} />;
        }) : <p className="shop-empty">가진 가구가 없어요. 논현동 가구점에서 사 오세요!</p>}
      </div>
      {selected && <><FurniturePreview itemId={selected} /><button className="btn green" disabled={(inv[selected] || 0) <= house.filter((h) => h.itemId === selected).length} onClick={() => engine.startPlacing(selected)}>이 가구 배치하기</button></>}
      {house.length > 0 && <div><p>배치된 가구 회수</p>{house.map((item, index) => <button className="btn" key={item.id || index} onClick={() => engine.recallFurniture(index)}>{ITEMS[item.itemId]?.name || item.itemId} 회수</button>)}</div>}
    </>
  );
}

function HomeFurniture({ engine, player }) {
  const home = useUi((s) => s.home);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const allowance = home?.allowance || {};
  const placed = engine.homeLayout();
  const buy = async () => {
    if (!selected || busy) return;
    setBusy(true);
    try { await engine.buyHomeFurniture(selected.id); }
    finally { setBusy(false); }
  };
  return <>
    <p className="shop-desc">가구를 사면 내 집들에서 공유해 사용할 수 있어요. 가격과 보유 수량은 서버에 저장됩니다.</p>
    <div className="item-grid">{shopItemsOf('furniture').map((item) => {
      const available = (allowance[item.id] || 0) - placed.filter((entry) => entry.itemId === item.id).length;
      return <Card key={item.id} it={item} sel={selected?.id === item.id} onClick={() => setSelected(item)}
        price={item.price} badge={`${Math.max(0, available)}개 배치 가능`} />;
    })}</div>
    <div className="shop-foot">{selected
      ? <><span className="shop-sel">{selected.name}</span><button type="button" className="btn big green" disabled={busy || player.coins < selected.price}
          onClick={buy}>{busy ? '구매 중…' : player.coins < selected.price ? '냥이 모자라요' : `사기 · ${selected.price}냥`}</button></>
      : <span className="shop-hint">가구를 골라 구매해 주세요</span>}</div>
  </>;
}

const TITLES = { boutique: '👕 성수 옷가게', wardrobe: '🚪 옷장', clinic: '💗 뷰티 성형외과', salon: '✂️ 홍대 미용실', furniture: '🛋️ 논현 가구점', homeFurniture: '🛒 가구 구매', homeEdit: '🛋️ 가구 배치', realty: '🏘️ 동글스울 부동산', bank: '🏦 동글스울 은행', fishmarket: '🐟 오늘의 조과 · 생선 매입' };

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
  if (shop.kind === 'cardealer') return null; // 자동차 매장은 직원 대화 뒤 차고 화면을 직접 연다.
  if (shop.kind === 'wardrobe') return <Wardrobe engine={engine} player={player} />;
  const close = () => engine.closeShop();
  const P = { boutique: Clothes, clinic: Clinic, salon: Salon, furniture: Furniture, homeFurniture: HomeFurniture, homeEdit: HomeEdit, bank: Bank, fishmarket: FishMarket }[shop.kind];
  if (shop.kind === 'farmshop' || shop.kind === 'farmseed') return <FarmShop engine={engine} player={player} kind={shop.kind} pick={shop.pick} onClose={close} />; // 농장섬 농장 상점 · 칸 앞 씨앗 고르기
  if (shop.kind === 'booth') return ( // 🧺 농부의마켓 부스 사기 · 팔기
    <div id="shopPanel" className="panel shop-booth" role="dialog" aria-label={`${shop.merchant} 부스`} onKeyDownCapture={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <Header title={`🧺 ${shop.merchant}`} coins={player.coins} onClose={close} />
      <MarketBooth key={`${player.id}:${shop.booth}`} engine={engine} player={player} booth={shop.booth} merchant={shop.merchant} />
    </div>
  );
  if (shop.kind === 'realty') return <RealtyShop key={`${player.id || player.nickname}:${shop.parcelId || ''}`} engine={engine} player={player} parcelId={shop.parcelId} startTab={shop.tab} remote={!!shop.remote} onClose={close} />; // 부동산 건물 안 · 매물 앞에서 여는 가게 창
  return (
    <>
      <div id="shopPanel" className={`panel shop-${shop.kind}`} role="dialog" aria-label={TITLES[shop.kind]} style={drawing || studio ? { display: 'none' } : undefined} onKeyDownCapture={(e) => { if (e.key === 'Escape' && !e.target.closest('dialog[open]')) { e.preventDefault(); e.stopPropagation(); close(); } }}>
        <Header title={TITLES[shop.kind]} coins={player.coins} onClose={close} />
        {account && ['boutique', 'furniture', 'salon'].includes(shop.kind) && <nav className="shop-tabs" aria-label="상점 종류"><button className={`chip${section === 'custom' ? ' on' : ''}`} onClick={() => setSection('custom')}>기본 아이템</button><button className={`chip${section === 'market' ? ' on' : ''}`} onClick={() => setSection('market')}>주민 작품 거래소</button></nav>}
        {['boutique', 'salon', 'furniture', 'homeEdit'].includes(shop.kind) && <button className="btn" onClick={() => setDrawing(shop.kind === 'boutique' ? 'top' : shop.kind === 'salon' ? 'hair' : 'furniture')}>🎨 직접 그려서 만들기</button>}
        {player.member && section === 'market' && ['boutique', 'furniture', 'salon'].includes(shop.kind) ? <MemberMarket key={`${player.id}:${shop.kind}:${again}`} engine={engine} player={player} kind={shop.kind} openStudio={(kind) => (kind === 'hair' ? setDrawing('hair') : setStudio(kind))} startTab={again ? 'mine' : undefined} /> : player.member && ['boutique', 'clinic', 'salon', 'furniture'].includes(shop.kind) ? <CustomizationShop key={shop.kind} engine={engine} player={player} kind={shop.kind} /> : <P key={`${player.id}:${shop.kind}:${shop.parcelId || ''}:${again}`} engine={engine} player={player} parcelId={shop.parcelId} wardrobe={shop.kind === 'wardrobe'} openStudio={setStudio} startTab={again ? 'mine' : shop.market ? 'market' : undefined} onTutorial={shop.kind === 'fishmarket' ? onMarketTutorial : undefined} />}
      </div>
      {studio && <CreatorStudio kind={studio} player={player} engine={engine} onClose={() => setStudio(null)} onDone={() => { setStudio(null); setAgain((n) => n + 1); }} />}
      {drawing && <DrawingStudio key={`${player.id || player.nickname}:${drawing}`} kind={drawing} player={player} engine={engine} onClose={() => setDrawing(null)} />}
    </>
  );
}
