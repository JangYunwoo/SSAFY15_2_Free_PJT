import { useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { CUSTOM_ITEMS, slotItems } from '../data/customization.js';
import { furnitureImage, inFurnitureCategory } from '../data/catalog.js';
import FurnitureCategoryTabs, { useFurnitureCategory } from './FurnitureCategoryTabs.jsx';
import { useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

// 🏠 가구점 '내 집에 놓아 보기' (옷가게 피팅룸처럼): 게임 화면이 내 집을 본뜬 방으로 바뀌고, 여기서 고른 가구를 놓아 봄
//  저장하지 않음 · 가구마다 살 개수를 골라 한 번에 사기 (기본 = 모자란 만큼) · 이대로 내 집에 놓기 (회원 집) · 탭을 닫거나 가게를 나가면 가게 화면으로
const icon = (it) => <span className="item-icon">{furnitureImage(it) ? <img src={furnitureImage(it)} alt="" draggable={false} /> : '🪑'}</span>;

export default function FurnitureTryRoom({ engine, player, startItem, onStarted }) {
  const { language, t } = useI18n();
  const st = useUi((s) => s.tryRoom);
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);
  const [category, setCategory] = useFurnitureCategory();
  useEffect(() => { void engine.tryRoomOpen(); return () => engine.tryRoomClose(); }, [engine]);
  // 상점에서 고른 가구: 방을 다 불러온 뒤 바로 띄움 (한 번)
  useEffect(() => { if (startItem && st && !st.loading && !st.error) { engine.tryRoomPlace(startItem); onStarted?.(); } }, [startItem, st?.loading, st?.error]);
  const busy = working || player.customBusy;
  const run = async (fn) => {
    setMessage(''); setWorking(true);
    try { const r = await fn(); if (r?.ok === false && r.message) setMessage(r.message); } finally { setWorking(false); }
  };
  if (!st || st.loading) return <p className="shop-desc">{t('furnitureTryLoading')}</p>;
  const pickHome = st.homes.length > 1 && <label className="try-home">{t('furnitureTryHome')}{' '}
    <select value={st.spaceId || ''} disabled={busy} onChange={(e) => void engine.tryRoomOpen(e.target.value)}>
      {st.homes.map((h) => <option key={h.spaceId} value={h.spaceId}>{h.name}</option>)}
    </select></label>;
  if (st.error) return <div>{pickHome}<p role="alert">{st.error}</p><button type="button" className="btn" onClick={() => engine.tryRoomOpen(st.spaceId)}>{t('shopReload')}</button></div>;
  const short = Math.max(0, st.cost - player.coins);
  const placed = Object.fromEntries(st.rows.map((r) => [r.id, r]));
  // 보상 · 다른 가게 물건(창문 = 논현 홈데코)은 가진 것만
  const items = slotItems('furniture').filter((it) => (!it.reward && !it.shop) || player.inventory[it.id]);
  const nameOf = (id, name) => localizeItemName(name, id, language);
  const placingItem = st.placing && items.find((it) => it.name === st.placing);
  const placingName = placingItem ? nameOf(placingItem.id, placingItem.name) : st.placing;

  return <div className="fitting">
    <p className="shop-desc">{t('furnitureTryDesc')}</p>
    {pickHome}
    <p className="shop-hint">{st.placing
      ? t('furnitureTryPlacing', { name: placingName, shelf: st.tabletop ? t('shopHomeShelfHint') : '' })
      : t('furnitureTryHint')}</p>
    <section className="fit-tried" aria-label={t('shopHomePlacedAria')}>
      <div className="fit-tried-head"><b>{st.name} · {t('shopHomePlacedCount', { count: st.rows.reduce((s, r) => s + r.count, 0) })}</b>
        <button type="button" className="btn" disabled={!st.changed || busy} onClick={() => { setMessage(''); engine.tryRoomReset(); }}>{t('shopHomeReset')}</button></div>
      {st.rows.length ? <ul>{st.rows.map((r) => <li key={r.id}>
        {icon(CUSTOM_ITEMS[r.id])}<span><b>{nameOf(r.id, r.name)}</b><small>{t('furnitureTryRow', { count: r.count, have: r.have, price: r.price.toLocaleString() })}</small></span>
        <div className="fit-qty" role="group" aria-label={t('furnitureTryQtyAria', { name: nameOf(r.id, r.name) })}>
          <button type="button" className="btn" aria-label={t('furnitureTryLess')} disabled={busy || r.buy <= r.need} onClick={() => engine.tryRoomChangeBuy(r.id, -1)}>−</button>
          <b aria-live="polite">{t('furnitureTryCount', { count: r.buy })}</b>
          <button type="button" className="btn" aria-label={t('furnitureTryMore')} disabled={busy || r.buy >= r.need + 99} onClick={() => engine.tryRoomChangeBuy(r.id, 1)}>+</button>
        </div>
      </li>)}</ul> : <p className="shop-hint">{t('furnitureTryEmpty')}</p>}
      <div className="fit-total">
        <span>{t('furnitureTryBuying', { count: st.buying })} <i className="coin" /><b>{st.cost.toLocaleString()}</b>{t('currency')}{short ? <em> · {t('wardrobeFitShortBy', { amount: short.toLocaleString() })}</em> : null}</span>
        <button type="button" className="btn green" disabled={!st.buying || !!short || busy} onClick={() => run(() => engine.tryRoomBuy())}>
          {t('furnitureTryBuy')}{st.cost ? ` · ${t('shopNyang', { amount: st.cost.toLocaleString() })}` : ''}</button>
        {st.spaceId && <button type="button" className="btn big green" disabled={!st.changed || !!short || busy} onClick={() => run(() => engine.tryRoomApply())}>
          {st.buying ? t('furnitureTryBuyApply', { amount: st.cost.toLocaleString() }) : t('furnitureTryApply')}</button>}
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
    <FurnitureCategoryTabs items={items} value={category} onChange={setCategory} />
    <div className="item-grid">{items.filter(inFurnitureCategory(category)).map((it) => {
      const r = placed[it.id];
      return <button key={it.id} type="button" className={`item-card${st.placing === it.name ? ' sel' : ''}`} disabled={busy} onClick={() => { setMessage(''); engine.tryRoomPlace(it.id); }}>
        {icon(it)}<b>{nameOf(it.id, it.name)}</b><span>{t('shopNyang', { amount: it.price })}</span><em>{r ? t('furnitureTryPlaced', { count: r.count }) : ''}</em>
      </button>;
    })}</div>
    <p aria-live="polite">{busy ? t('shopSaving') : t('furnitureTrySavedNote')}</p>
  </div>;
}
