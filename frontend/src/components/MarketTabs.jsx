import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { market } from '../game/market.js';
import { MARKET_KINDS, COMMISSION, PRICE, creatorGets } from '../data/market.js';
import ModelSlot from './ModelSlot.jsx';
import { i18n, useI18n } from '../i18n.js';

// 옷가게·가구점·자동차 매장의 창작물 탭: 주민 작품(사기) · 내 작품(만든 것 · 산 것: 쓰기 · 판매로 올리기) · 판매 수익
const ago = (at) => {
  const m = Math.floor((Date.now() - at) / 60000);
  return m < 1 ? i18n.t('marketAgoNow') : m < 60 ? i18n.t('marketAgoMinutes', { count: m }) : m < 1440 ? i18n.t('marketAgoHours', { count: Math.floor(m / 60) }) : i18n.t('marketAgoDays', { count: Math.floor(m / 1440) });
};
// 작품 종류 이름 (data/market.js MARKET_KINDS · 영어는 번역 키)
const KIND_KEYS = { top: 'marketKindTop', furniture: 'marketKindFurniture', hair: 'marketKindHair', car: 'marketKindCar' };
const kindName = (kind) => (KIND_KEYS[kind] ? i18n.t(KIND_KEYS[kind]) : MARKET_KINDS[kind]?.name);

// 내 작품 상태: 내 소장 · 검수 중 → 판매 중 / 반려 · 판매 끝
const statusOf = (l) => {
  const r = market.review(l);
  if (r === 'kept') return i18n.t('marketStatusKept');
  if (r === 'pending') return l.active ? i18n.t('marketStatusPending') : i18n.t('marketStatusWithdrawn');
  if (r === 'rejected') return i18n.t('marketStatusRejected');
  return l.active ? i18n.t('marketStatusSelling') : i18n.t('marketStatusEnded');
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
  const { t } = useI18n();
  useUi((s) => s.marketRev);
  const me = engine.me();
  const list = market.listings(kind);
  const [sel, setSel] = useState(null);
  const l = sel && market.get(sel);
  const why = l ? market.canBuy(me, l, player.coins) : null;
  return (
    <>
      <p className="shop-desc">{t('marketBuyDesc', { kind: kindName(kind), pct: COMMISSION * 100 })}</p>
      <div className="item-grid">
        {list.length ? list.map((x) => (
          <WorkCard key={x.id} l={x} sel={sel === x.id} onClick={() => setSel(x.id)} sub={`by ${x.creatorName}`}
            badge={x.creatorKey === me.key ? t('shopTabMine') : market.owns(me, x.id) ? t('marketBought') : null} />
        )) : <p className="shop-empty">{market.online() ? t('marketBuyEmpty') : t('marketBuyLogin')}</p>}
      </div>
      {l && (
        <div className="work-detail">
          <ModelSlot item={l} size={130} />
          <div className="work-info">
            <b>{l.name}</b>
            <span>{t('marketWorkInfo', { name: l.creatorName, ago: ago(l.at), count: market.soldCount(l.id) })}</span>
          </div>
        </div>
      )}
      <div className="shop-foot">
        {l ? <><span className="shop-sel">{l.name}</span>
          <button type="button" className="btn big green" disabled={!!why} onClick={() => engine.marketBuy(l.id)}>{why || t('marketBuyFor', { price: l.price })}</button></>
          : <span className="shop-hint">{t('marketTapForDetail')}</span>}
      </div>
    </>
  );
}

const USE = { top: ['marketUseTop', 'marketUsingTop'], car: ['marketUseCar', 'marketUsingCar'] };

// 판매로 올리기: 가격만 정하면 됨 (검수 전이면 검수 후 판매)
function SellBox({ engine, l, onDone }) {
  const { t } = useI18n();
  const [price, setPrice] = useState(PRICE.default);
  const [busy, setBusy] = useState(false);
  const ok = Number.isFinite(price) && price >= PRICE.min && price <= PRICE.max;
  const go = async () => { setBusy(true); const r = await engine.marketSell(l.id, price); setBusy(false); if (r.ok) onDone(); };
  return (
    <span className="work-sell">
      <input type="number" min={PRICE.min} max={PRICE.max} step={PRICE.step} value={price} onChange={(e) => setPrice(Math.round(Number(e.target.value)))} aria-label={t('marketPriceAria')} />
      <span>{t('marketMyShare', { amount: ok ? creatorGets(price) : '?' })}</span>
      <button type="button" className="btn green" disabled={!ok || busy} onClick={go}>{busy ? t('marketUploading') : ok ? t('marketListForSale') : t('marketPriceRange', { min: PRICE.min, max: PRICE.max })}</button>
    </span>
  );
}

// 내가 만든 작품(소장 · 판매) · 내가 산 작품
export function MyWorks({ engine, player, kind, onNew }) {
  const { t } = useI18n();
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
        {onNew && <button type="button" className="btn green" onClick={onNew}>{t('marketDrawNew', { kind: kindName(kind) })}</button>}
        <span className="shop-desc">{t('marketMyWorksDesc', { pct: COMMISSION * 100 })}</span>
      </div>
      <h3 className="work-h">{t('marketMadeTitle')}</h3>
      <div className="item-grid">
        {mine.length ? mine.map((x) => (
          <WorkCard key={x.id} l={x} sel={sel === x.id} onClick={() => pick(x.id)} sub={market.review(x) === 'kept' ? t('marketNotForSale') : t('marketSoldCount', { count: market.soldCount(x.id) })} badge={statusOf(x)} />
        )) : <p className="shop-empty">{t('marketNoneMade')}</p>}
      </div>
      {bought.length > 0 && <>
        <h3 className="work-h">{t('marketBoughtTitle')}</h3>
        <div className="item-grid">
          {bought.map((x) => <WorkCard key={x.id} l={x} sel={sel === x.id} onClick={() => pick(x.id)} sub={`by ${x.creatorName}`} />)}
        </div>
      </>}
      {l && <div className="work-detail">
        <ModelSlot item={l} size={130} />
        <div className="work-info">
          <b>{l.name}</b>
          {l.creatorKey === me.key
            ? <span>{market.review(l) === 'kept' ? t('marketKeptInfo') : <>{statusOf(l)} · {t('marketSoldCount', { count: sold })}{l.price ? ` · ${t('marketPriceIs', { price: l.price })}` : ''}</>}{market.review(l) === 'rejected' && l.reviewNote ? ` · ${t('marketRejectReason', { reason: l.reviewNote })}` : ''}</span>
            : <span>{t('marketCreatorWork', { name: l.creatorName })}</span>}
          {!market.usable(l) && <small>{t('marketNo3d')}</small>}
        </div>
      </div>}
      <div className="shop-foot">
        {!l && <span className="shop-hint">{t('marketTapForDetail')}</span>}
        {l && market.usable(l) && <button type="button" className="btn" disabled={inUse} onClick={use}>{t(USE[l.kind][inUse ? 1 : 0])}</button>}
        {l && l.mine && l.active && market.review(l) !== 'rejected'
          && <button type="button" className="btn" onClick={() => engine.marketStop(l.id)}>{market.review(l) === 'pending' ? t('marketStatusWithdrawn') : t('marketStopSelling')}</button>}
        {l && market.canSell(l) && (selling
          ? <SellBox engine={engine} l={l} onDone={() => setSelling(false)} />
          : <button type="button" className="btn green" onClick={() => setSelling(true)}>{market.review(l) === 'rejected' ? t('marketResubmit') : t('marketListForSale')}</button>)}
      </div>
    </>
  );
}

// 내 판매 수익
export function Earnings({ engine }) {
  const { t } = useI18n();
  useUi((s) => s.marketRev);
  const e = market.earnings(engine.me());
  return (
    <>
      <div className="earn-sum">
        <div><small>{t('marketSalesCount')}</small><b>{t('marketTimes', { count: e.count })}</b></div>
        <div><small>{t('marketGross')}</small><b><i className="coin" />{e.gross.toLocaleString()}</b></div>
        <div><small>{t('marketShopFee')}</small><b>−{e.commission.toLocaleString()}</b></div>
        <div className="mine"><small>{t('marketMyCut')}</small><b><i className="coin" />{e.net.toLocaleString()}</b></div>
      </div>
      <p className="shop-desc">{t('marketEarnNote')}</p>
      <ul className="earn-list">
        {e.sales.length ? e.sales.map((s) => (
          <li key={s.id}>
            <span className="earn-kind">{kindName(s.kind)}</span>
            <b>{s.name}</b>
            <span>{t('marketBoughtBy', { name: s.buyerName, price: s.price, ago: ago(s.at) })}</span>
            <strong>+{s.net}</strong>
          </li>
        )) : <li className="earn-empty">{t('marketNoSales')}</li>}
      </ul>
    </>
  );
}
