import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { market } from '../game/market.js';
import { MARKET_KINDS, COMMISSION, PRICE, creatorGets } from '../data/market.js';
import ModelSlot from './ModelSlot.jsx';

// 옷가게·가구점·자동차 매장의 창작물 탭: 주민 작품(사기) · 내 작품(만든 것 · 산 것: 쓰기 · 판매로 올리기) · 판매 수익
const ago = (t) => {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`;
};

// 내 작품 상태: 내 소장 · 검수 중 → 판매 중 / 반려 · 판매 끝
const statusOf = (l) => {
  const r = market.review(l);
  if (r === 'kept') return '내 소장';
  if (r === 'pending') return l.active ? '검수 중' : '올리기 취소';
  if (r === 'rejected') return '반려';
  return l.active ? '판매 중' : '판매 끝';
};

function Thumb({ l }) {
  return <span className="work-thumb" style={{ background: l.kind === 'top' ? l.base : undefined }}><img src={l.art} alt="" /></span>;
}

function WorkCard({ l, sel, onClick, sub, badge }) {
  return (
    <button type="button" className={`item-card work-card${sel ? ' sel' : ''}`} onClick={onClick}>
      <Thumb l={l} />
      <b>{l.name}</b>
      {l.price > 0 && <span className="item-price"><i className="coin" />{l.price}</span>}
      <small>{sub}</small>
      {badge && <em>{badge}</em>}
    </button>
  );
}

// 다른 주민이 올린 작품 사기
export function MarketBuy({ engine, player, kind }) {
  useUi((s) => s.marketRev);
  const me = engine.me();
  const list = market.listings(kind);
  const [sel, setSel] = useState(null);
  const l = sel && market.get(sel);
  const why = l ? market.canBuy(me, l, player.coins) : null;
  return (
    <>
      <p className="shop-desc">다른 주민이 직접 그려서 올린 {MARKET_KINDS[kind].name}이에요. 사면 값에서 상점 수수료 {COMMISSION * 100}%를 뺀 만큼이 만든 주민에게 가요.</p>
      <div className="item-grid">
        {list.length ? list.map((x) => (
          <WorkCard key={x.id} l={x} sel={sel === x.id} onClick={() => setSel(x.id)} sub={`by ${x.creatorName}`}
            badge={x.creatorKey === me.key ? '내 작품' : market.owns(me, x.id) ? '샀어요' : null} />
        )) : <p className="shop-empty">{market.online() ? "아직 올라온 작품이 없어요. '내 작품'에서 첫 작품을 올려 보세요!" : '로그인하면 다른 주민이 올린 작품을 보고 살 수 있어요'}</p>}
      </div>
      {l && (
        <div className="work-detail">
          <ModelSlot item={l} size={130} />
          <div className="work-info">
            <b>{l.name}</b>
            <span>{l.creatorName}님 작품 · {ago(l.at)} 올림 · {market.soldCount(l.id)}번 팔림</span>
          </div>
        </div>
      )}
      <div className="shop-foot">
        {l ? <><span className="shop-sel">{l.name}</span>
          <button type="button" className="btn big green" disabled={!!why} onClick={() => engine.marketBuy(l.id)}>{why || `사기 · ${l.price}냥`}</button></>
          : <span className="shop-hint">작품을 누르면 자세히 볼 수 있어요</span>}
      </div>
    </>
  );
}

const USE = { top: ['입기', '입고 있어요'], car: ['이 차로 타기', '타는 차예요'] };

// 판매로 올리기: 가격만 정하면 됨 (검수 전이면 검수 후 판매)
function SellBox({ engine, l, onDone }) {
  const [price, setPrice] = useState(PRICE.default);
  const [busy, setBusy] = useState(false);
  const ok = Number.isFinite(price) && price >= PRICE.min && price <= PRICE.max;
  const go = async () => { setBusy(true); const r = await engine.marketSell(l.id, price); setBusy(false); if (r.ok) onDone(); };
  return (
    <span className="work-sell">
      <input type="number" min={PRICE.min} max={PRICE.max} step={PRICE.step} value={price} onChange={(e) => setPrice(Math.round(Number(e.target.value)))} aria-label="판매 가격 (냥)" />
      <span>냥 · 내 몫 {ok ? creatorGets(price) : '?'}</span>
      <button type="button" className="btn green" disabled={!ok || busy} onClick={go}>{busy ? '올리는 중…' : ok ? '판매로 올리기' : `${PRICE.min}~${PRICE.max}냥`}</button>
    </span>
  );
}

// 내가 만든 작품(소장 · 판매) · 내가 산 작품
export function MyWorks({ engine, player, kind, onNew }) {
  useUi((s) => s.marketRev);
  useUi((s) => s.player?.look);
  const me = engine.me();
  const mine = market.mine(me, kind), bought = market.bought(me, kind);
  const [sel, setSel] = useState(null);
  const [selling, setSelling] = useState(false);
  const [, setUsed] = useState(0);
  const l = sel && market.get(sel);
  const sold = l ? market.soldCount(l.id) : 0;
  const pick = (id) => { setSel(id); setSelling(false); };
  const use = async () => { await engine.marketUse(l.id); setUsed((n) => n + 1); };
  const inUse = engine.marketInUse(l);
  return (
    <>
      <div className="work-new">
        <button type="button" className="btn green" onClick={onNew}>✏️ 새 {MARKET_KINDS[kind].name} 그리기</button>
        <span className="shop-desc">그린 작품은 내가 가져도, 상점에 올려 팔아도 돼요 · 올리는 건 공짜 · 검수 후 판매 · 팔릴 때마다 수수료 {COMMISSION * 100}%</span>
      </div>
      <h3 className="work-h">내가 만든 작품</h3>
      <div className="item-grid">
        {mine.length ? mine.map((x) => (
          <WorkCard key={x.id} l={x} sel={sel === x.id} onClick={() => pick(x.id)} sub={market.review(x) === 'kept' ? '팔지 않는 작품' : `${market.soldCount(x.id)}번 팔림`} badge={statusOf(x)} />
        )) : <p className="shop-empty">아직 만든 작품이 없어요</p>}
      </div>
      {bought.length > 0 && <>
        <h3 className="work-h">내가 산 작품</h3>
        <div className="item-grid">
          {bought.map((x) => <WorkCard key={x.id} l={x} sel={sel === x.id} onClick={() => pick(x.id)} sub={`by ${x.creatorName}`} />)}
        </div>
      </>}
      {l && <div className="work-detail">
        <ModelSlot item={l} size={130} />
        <div className="work-info">
          <b>{l.name}</b>
          {l.creatorKey === me.key
            ? <span>{market.review(l) === 'kept' ? '내 소장 · 팔지 않는 작품이에요' : <>{statusOf(l)} · {sold}번 팔림{l.price ? ` · 가격 ${l.price}냥` : ''}</>}{market.review(l) === 'rejected' && l.reviewNote ? ` · 반려 이유: ${l.reviewNote}` : ''}</span>
            : <span>{l.creatorName}님 작품</span>}
          {!market.usable(l) && <small>집에 놓기는 3D 변환이 연결되면 열려요</small>}
        </div>
      </div>}
      <div className="shop-foot">
        {!l && <span className="shop-hint">작품을 누르면 자세히 볼 수 있어요</span>}
        {l && market.usable(l) && <button type="button" className="btn" disabled={inUse} onClick={use}>{USE[l.kind][inUse ? 1 : 0]}</button>}
        {l && l.mine && l.active && market.review(l) !== 'rejected'
          && <button type="button" className="btn" onClick={() => engine.marketStop(l.id)}>{market.review(l) === 'pending' ? '올리기 취소' : '판매 그만두기'}</button>}
        {l && market.canSell(l) && (selling
          ? <SellBox engine={engine} l={l} onDone={() => setSelling(false)} />
          : <button type="button" className="btn green" onClick={() => setSelling(true)}>{market.review(l) === 'rejected' ? '다시 검수 받아 팔기' : '판매로 올리기'}</button>)}
      </div>
    </>
  );
}

// 내 판매 수익
export function Earnings({ engine }) {
  useUi((s) => s.marketRev);
  const e = market.earnings(engine.me());
  return (
    <>
      <div className="earn-sum">
        <div><small>팔린 횟수</small><b>{e.count}번</b></div>
        <div><small>판매 금액</small><b><i className="coin" />{e.gross.toLocaleString()}</b></div>
        <div><small>상점 수수료</small><b>−{e.commission.toLocaleString()}</b></div>
        <div className="mine"><small>내 몫</small><b><i className="coin" />{e.net.toLocaleString()}</b></div>
      </div>
      <p className="shop-desc">내 몫은 팔릴 때마다 바로 냥으로 들어와요</p>
      <ul className="earn-list">
        {e.sales.length ? e.sales.map((s) => (
          <li key={s.id}>
            <span className="earn-kind">{MARKET_KINDS[s.kind]?.name}</span>
            <b>{s.name}</b>
            <span>{s.buyerName}님이 {s.price}냥에 샀어요 · {ago(s.at)}</span>
            <strong>+{s.net}</strong>
          </li>
        )) : <li className="earn-empty">아직 팔린 작품이 없어요</li>}
      </ul>
    </>
  );
}
