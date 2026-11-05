import { useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { CUSTOM_ITEMS, slotItems } from '../data/customization.js';
import { furnitureImage, inFurnitureCategory } from '../data/catalog.js';
import FurnitureCategoryTabs, { useFurnitureCategory } from './FurnitureCategoryTabs.jsx';

// 🏠 가구점 '내 집에 놓아 보기' (옷가게 피팅룸처럼): 게임 화면이 내 집을 본뜬 방으로 바뀌고, 여기서 고른 가구를 놓아 봄
//  저장하지 않음 · 가구마다 살 개수를 골라 한 번에 사기 (기본 = 모자란 만큼) · 이대로 내 집에 놓기 (회원 집) · 탭을 닫거나 가게를 나가면 가게 화면으로
const icon = (it) => <span className="item-icon">{furnitureImage(it) ? <img src={furnitureImage(it)} alt="" draggable={false} /> : '🪑'}</span>;

export default function FurnitureTryRoom({ engine, player, startItem, onStarted }) {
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
  if (!st || st.loading) return <p className="shop-desc">내 집을 불러오는 중…</p>;
  const pickHome = st.homes.length > 1 && <label className="try-home">놓아 볼 집{' '}
    <select value={st.spaceId || ''} disabled={busy} onChange={(e) => void engine.tryRoomOpen(e.target.value)}>
      {st.homes.map((h) => <option key={h.spaceId} value={h.spaceId}>{h.name}</option>)}
    </select></label>;
  if (st.error) return <div>{pickHome}<p role="alert">{st.error}</p><button type="button" className="btn" onClick={() => engine.tryRoomOpen(st.spaceId)}>다시 불러오기</button></div>;
  const short = Math.max(0, st.cost - player.coins);
  const placed = Object.fromEntries(st.rows.map((r) => [r.id, r]));
  // 보상 · 다른 가게 물건(창문 = 논현 홈데코)은 가진 것만
  const items = slotItems('furniture').filter((it) => (!it.reward && !it.shop) || player.inventory[it.id]);

  return <div className="fitting">
    <p className="shop-desc">내 집에 가구를 놓아 보고, 필요한 만큼 한 번에 살 수 있어요. 놓아 본 배치는 저장되지 않아요.</p>
    {pickHome}
    <p className="shop-hint">{st.placing
      ? `${st.placing} 놓는 중 · WASD 또는 바닥 클릭으로 옮기기 · R 돌리기${st.tabletop ? ' · T 선반 단' : ''} · E 놓기 · Esc 그만 · Delete 빼기`
      : '아래에서 가구를 누르면 방에 나타나요. 놓인 가구를 클릭하면 다시 옮길 수 있어요. WASD 로 방을 둘러봐요.'}</p>
    <section className="fit-tried" aria-label="방에 놓인 가구">
      <div className="fit-tried-head"><b>{st.name} · 놓인 가구 {st.rows.reduce((s, r) => s + r.count, 0)}개</b>
        <button type="button" className="btn" disabled={!st.changed || busy} onClick={() => { setMessage(''); engine.tryRoomReset(); }}>처음으로</button></div>
      {st.rows.length ? <ul>{st.rows.map((r) => <li key={r.id}>
        {icon(CUSTOM_ITEMS[r.id])}<span><b>{r.name}</b><small>놓은 {r.count}개 · 가진 {r.have}개 · 개당 {r.price.toLocaleString()}냥</small></span>
        <div className="fit-qty" role="group" aria-label={`${r.name} 살 개수`}>
          <button type="button" className="btn" aria-label="하나 덜 사기" disabled={busy || r.buy <= r.need} onClick={() => engine.tryRoomChangeBuy(r.id, -1)}>−</button>
          <b aria-live="polite">{r.buy}개</b>
          <button type="button" className="btn" aria-label="하나 더 사기" disabled={busy || r.buy >= r.need + 99} onClick={() => engine.tryRoomChangeBuy(r.id, 1)}>+</button>
        </div>
      </li>)}</ul> : <p className="shop-hint">아직 놓인 가구가 없어요.</p>}
      <div className="fit-total">
        <span>살 가구 {st.buying}개 · 합계 <i className="coin" /><b>{st.cost.toLocaleString()}</b>냥{short ? <em> · {short.toLocaleString()}냥 모자람</em> : null}</span>
        <button type="button" className="btn green" disabled={!st.buying || !!short || busy} onClick={() => run(() => engine.tryRoomBuy())}>
          가구 사기{st.cost ? ` · ${st.cost.toLocaleString()}냥` : ''}</button>
        {st.spaceId && <button type="button" className="btn big green" disabled={!st.changed || !!short || busy} onClick={() => run(() => engine.tryRoomApply())}>
          {st.buying ? `사서 내 집에 그대로 놓기 · ${st.cost.toLocaleString()}냥` : '내 집에 그대로 놓기'}</button>}
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
    <FurnitureCategoryTabs items={items} value={category} onChange={setCategory} />
    <div className="item-grid">{items.filter(inFurnitureCategory(category)).map((it) => {
      const r = placed[it.id];
      return <button key={it.id} type="button" className={`item-card${st.placing === it.name ? ' sel' : ''}`} disabled={busy} onClick={() => { setMessage(''); engine.tryRoomPlace(it.id); }}>
        {icon(it)}<b>{it.name}</b><span>{it.price}냥</span><em>{r ? `놓인 ${r.count}개` : ''}</em>
      </button>;
    })}</div>
    <p aria-live="polite">{busy ? '서버에 저장하고 있어요…' : '구매 · 내 집에 놓기는 계정에 저장됩니다.'}</p>
  </div>;
}
