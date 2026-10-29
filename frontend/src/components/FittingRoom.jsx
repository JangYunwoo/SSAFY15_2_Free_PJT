import { useEffect, useMemo, useState } from 'react';
import { CUSTOM_ITEMS, slotItems, WEAR_SLOTS, fittingOutfit } from '../data/customization.js';
import ItemIcon from './ItemIcon.jsx';

// 👗 피팅룸 (성수 옷가게 · 회원): 여러 벌을 겹쳐 입어 보고 없는 것만 한 번에 사서 그대로 입기
//  들어오기 전 착장 위에 입어 본 것만 덮어 미리보기 · 같은 부위는 바꿔 입고 한벌옷 ↔ 상의/하의는 부위 규칙(wearPatch) 그대로
//  입어 본 순서를 기억해 하나를 벗으면 그 옷 때문에 벗겨졌던 부위도 되돌아옴 · 사지 않고 나가면 원래 착장 (미리보기만 지움)
const WEAR = WEAR_SLOTS.map(([slot]) => slot);
const TITLES = Object.fromEntries(WEAR_SLOTS);
const icons = { top: '👕', bottom: '👖', belt: '🎗️', onepiece: '👗', knit: '🧶', outer: '🧥', stocking: '🧦', socks: '🧦', shoes: '👞', bag: '👜', neckAcc: '📿', hat: '🧢', faceAcc: '👓', faceDeco: '🩹', backAcc: '🎒', handAcc: '🧸' };


export default function FittingRoom({ engine, player }) {
  const [slot, setSlot] = useState('top');
  const [tried, setTried] = useState([]);
  const [message, setMessage] = useState('');
  const busy = player.customBusy;
  const inv = player.inventory || {};
  const outfit = useMemo(() => fittingOutfit(tried, player.look), [tried, player.look]);
  // 지금 보이는 착장 = 원래 착장 + 입어 본 것 (부위마다 한 벌만 목록에 남음)
  const wearing = useMemo(() => WEAR.map((s) => outfit[s]).filter((id) => CUSTOM_ITEMS[id]), [outfit]);
  const missing = wearing.filter((id) => !inv[id]);
  const cost = missing.reduce((sum, id) => sum + CUSTOM_ITEMS[id].price, 0);
  const short = Math.max(0, cost - player.coins);
  useEffect(() => { engine.previewLook(outfit); }, [engine, outfit]);
  useEffect(() => () => engine.previewLook({}), [engine]); // 사지 않고 나가면 원래 착장으로
  // 천막 친 탈의실 배경 (가게 · 다른 주민 안 보임) · 상점 탭으로 돌아가거나 가게를 나가면 되돌림
  useEffect(() => { engine.fittingRoom?.(true); return () => engine.fittingRoom?.(false); }, [engine]);

  const tryOn = (id) => {
    setMessage('');
    // 같은 부위에서 지금 입어 보는 걸 또 누르면 벗음 · 아니면 목록 끝에 (같은 부위 옛 것은 빼서 순서를 짧게)
    const s = CUSTOM_ITEMS[id].slot;
    setTried((list) => (outfit[s] === id ? list.filter((x) => x !== id) : [...list.filter((x) => CUSTOM_ITEMS[x].slot !== s), id]));
  };
  const takeOff = (id) => { setMessage(''); setTried((list) => list.filter((x) => x !== id)); };
  const checkout = async () => {
    if (short) { setMessage(`${short.toLocaleString()}냥이 모자라요. (필요 ${cost.toLocaleString()}냥 · 가진 냥 ${player.coins.toLocaleString()}냥)`); return; }
    setMessage('');
    const r = await engine.checkout(outfit);
    if (r?.ok === false) { setMessage(r.message); return; }
    setTried([]); setMessage(cost ? `${cost.toLocaleString()}냥으로 ${missing.length}벌을 사서 입었어요.` : '입어 본 그대로 입었어요.');
  };

  return <div className="fitting">
    <p className="shop-desc">여러 벌을 겹쳐 입어 보고, 없는 옷만 한 번에 사서 그대로 입어요. 사지 않고 나가면 원래 옷으로 돌아가요.</p>
    <section className="fit-tried" aria-label="입어 본 옷">
      <div className="fit-tried-head"><b>입어 본 옷 {wearing.length ? `${wearing.length}벌` : ''}</b>
        <button type="button" className="btn" disabled={!tried.length || busy} onClick={() => { setTried([]); setMessage(''); }}>전체 벗기</button></div>
      {wearing.length ? <ul>{wearing.map((id) => {
        const it = CUSTOM_ITEMS[id], own = !!inv[id];
        return <li key={id} className={own ? 'own' : ''}>
          <ItemIcon id={id} fallback={icons[it.slot]} />
          <span><b>{it.name}</b><small>{TITLES[it.slot]} · {own ? '보유' : `${it.price}냥`}</small></span>
          <button type="button" className="btn" aria-label={`${it.name} 벗기`} disabled={busy} onClick={() => takeOff(id)}>벗기</button>
        </li>;
      })}</ul> : <p className="shop-hint">아래에서 옷을 눌러 입어 보세요. 다른 부위끼리는 겹쳐 입어요.</p>}
      <div className="fit-total">
        <span>미보유 {missing.length}벌 · 합계 <i className="coin" /><b>{cost.toLocaleString()}</b>냥{short ? <em> · {short.toLocaleString()}냥 모자람</em> : null}</span>
        <button type="button" className="btn big green" disabled={!tried.length || busy} onClick={checkout}>
          {cost ? `한 번에 구매 · ${cost.toLocaleString()}냥` : '이대로 입기'}
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
      <div className="shop-tabs">{WEAR.map((s) => <button key={s} type="button" className={`chip${slot === s ? ' on' : ''}`} onClick={() => setSlot(s)}>{TITLES[s]}</button>)}</div>
      <div className="item-grid">{slotItems(slot).filter((it) => !it.reward || inv[it.id]).map((it) => {
        const on = outfit[slot] === it.id, own = !!inv[it.id];
        return <button key={it.id} type="button" className={`item-card${on ? ' sel' : ''}`} aria-pressed={on} onClick={() => tryOn(it.id)}>
          <ItemIcon id={it.id} fallback={icons[slot]} /><b>{it.name}</b>
          <span>{own ? '보유' : `${it.price}냥`}</span><em>{on ? '입어 보는 중' : player.look[slot] === it.id ? '장착 중' : ''}</em>
        </button>;
      })}</div>
    </fieldset>
    <p aria-live="polite">{busy ? '서버에 저장하고 있어요…' : '구매·장착은 계정에 저장됩니다.'}</p>
  </div>;
}
