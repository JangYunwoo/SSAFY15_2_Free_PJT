import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { market } from '../game/market.js';
import { MARKET_KINDS, COMMISSION } from '../data/market.js';
import ModelSlot from './ModelSlot.jsx';

// 편집샵·가구점의 창작물 판매 탭: 주민 작품(사기) · 내 작품(올리기) · 판매 수익
const ago = (t) => {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`;
};

// 내 작품 상태: 검수 중 → 판매 중 / 반려 · 판매 끝
const statusOf = (l) => {
  const r = market.review(l);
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
      <span className="item-price"><i className="coin" />{l.price}</span>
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
          <button type="button" className="btn big green" disabled={!!why} onClick={() => engine.marketBuy(l.id)}>{why || `사기 · ${l.price}벨`}</button></>
          : <span className="shop-hint">작품을 누르면 자세히 볼 수 있어요</span>}
      </div>
    </>
  );
}

// 내가 올린 작품 · 내가 산 작품
export function MyWorks({ engine, player, kind, onNew }) {
  useUi((s) => s.marketRev);
  const me = engine.me();
  const mine = market.mine(me, kind), bought = market.bought(me, kind);
  const [sel, setSel] = useState(null);
  const l = sel && market.get(sel);
  const sold = l ? market.soldCount(l.id) : 0;
  return (
    <>
      <div className="work-new">
        <button type="button" className="btn green" onClick={onNew}>✏️ 새 {MARKET_KINDS[kind].name} 그리기</button>
        <span className="shop-desc">올리는 건 공짜 · 검수 후 판매 · 팔릴 때마다 수수료 {COMMISSION * 100}%</span>
      </div>
      <h3 className="work-h">내가 올린 작품</h3>
      <div className="item-grid">
        {mine.length ? mine.map((x) => (
          <WorkCard key={x.id} l={x} sel={sel === x.id} onClick={() => setSel(x.id)} sub={`${market.soldCount(x.id)}번 팔림`} badge={statusOf(x)} />
        )) : <p className="shop-empty">아직 올린 작품이 없어요</p>}
      </div>
      {bought.length > 0 && <>
        <h3 className="work-h">내가 산 작품</h3>
        <div className="item-grid">
          {bought.map((x) => <WorkCard key={x.id} l={x} sel={sel === x.id} onClick={() => setSel(x.id)} sub={`by ${x.creatorName}`} />)}
        </div>
      </>}
      {l && <div className="work-detail">
        <ModelSlot item={l} size={130} />
        <div className="work-info">
          <b>{l.name}</b>
          {l.creatorKey === me.key
            ? <span>{statusOf(l)} · {sold}번 팔림 · 가격 {l.price}벨{market.review(l) === 'rejected' && l.reviewNote ? ` · 반려 이유: ${l.reviewNote}` : ''}</span>
            : <span>{l.creatorName}님 작품 · 입기·집에 놓기는 3D 변환과 서버가 연결되면 열려요</span>}
        </div>
      </div>}
      <div className="shop-foot">
        {l && l.creatorKey === me.key && l.active && market.review(l) !== 'rejected'
          ? <button type="button" className="btn" onClick={() => engine.marketStop(l.id)}>{market.review(l) === 'pending' ? '올리기 취소' : '판매 그만두기'}</button>
          : <span className="shop-hint">작품을 누르면 자세히 볼 수 있어요</span>}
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
      <p className="shop-desc">내 몫은 팔릴 때마다 바로 벨로 들어와요</p>
      <ul className="earn-list">
        {e.sales.length ? e.sales.map((s) => (
          <li key={s.id}>
            <span className="earn-kind">{MARKET_KINDS[s.kind]?.name}</span>
            <b>{s.name}</b>
            <span>{s.buyerName}님이 {s.price}벨에 샀어요 · {ago(s.at)}</span>
            <strong>+{s.net}</strong>
          </li>
        )) : <li className="earn-empty">아직 팔린 작품이 없어요</li>}
      </ul>
    </>
  );
}
