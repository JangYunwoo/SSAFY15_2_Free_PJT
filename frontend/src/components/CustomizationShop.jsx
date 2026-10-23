import { useState } from 'react';
import { CUSTOM_ITEMS, customItems, EQUIPMENT } from '../data/customization.js';
import FurniturePreview, { keepFurniturePanelSize } from './FurniturePreview.jsx';

const TITLES = { top: '옷', hat: '머리', faceAcc: '얼굴 소품', backAcc: '등 소품', hairItem: '헤어', eyeItem: '눈', noseItem: '코', mouthItem: '입', furniture: '가구' };
const kinds = { top: 'top', hat: 'hat', faceAcc: 'acc', backAcc: 'acc', hairItem: 'hair', eyeItem: 'face', noseItem: 'face', mouthItem: 'face', furniture: 'furniture' };
const icons = { top: '👕', hat: '🧢', faceAcc: '👓', backAcc: '🎒', hairItem: '✂️', eyeItem: '👀', noseItem: '👃', mouthItem: '👄', furniture: '🪑' };
// 성형외과: 눈 · 코 · 입을 따로 사고 장착 (기본 눈 · 입은 옷장에서 무료)
const FACE_SLOTS = ['eyeItem', 'noseItem', 'mouthItem'];
const RESET_NAME = { eyeItem: '기본 눈', noseItem: '기본 코', mouthItem: '기본 입' };

export default function CustomizationShop({ engine, player, kind }) {
  const [slot, setSlot] = useState(kind === 'salon' ? 'hairItem' : kind === 'clinic' ? 'eyeItem' : kind === 'furniture' || kind === 'homeEdit' ? 'furniture' : 'top');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(null);
  const busy = player.customBusy;
  const choices = FACE_SLOTS.includes(slot) ? FACE_SLOTS : ['furniture', 'hairItem'].includes(slot) ? [slot] : ['top', 'hat', 'faceAcc', 'backAcc'];
  const list = customItems(kinds[slot]).filter((item) => item.slot === slot);
  const action = async (fn) => {
    setMessage('');
    try { const r = await fn(); if (r?.ok === false) setMessage(r.message); }
    catch (e) { setMessage(e.message); }
  };
  if (!player.customReady) return <div><p>꾸미기 정보를 불러와야 구매할 수 있어요.</p><button className="btn" onClick={() => action(() => engine.refreshCustomization())}>다시 불러오기</button><p role="alert">{message}</p></div>;
  const reset = slot === 'top' ? 'tee' : 'none';
  const ownedOnly = kind === 'wardrobe' || kind === 'homeEdit';
  return <>
    <p className="shop-desc">{slot === 'furniture' ? '같은 가구를 여러 개 살 수 있어요. 배치는 반 칸 이동 · 90도 회전으로 저장해요.'
      : FACE_SLOTS.includes(slot) ? '성형외과에서만 살 수 있는 눈·코·입이에요. 한 번 구매하면 계속 쓸 수 있고, 부위마다 따로 바꿀 수 있어요. 기본 눈·입은 옷장에서 무료로 골라요.'
      : '한 번 구매하면 계속 사용할 수 있어요. 같은 부위는 교체되고 머리·얼굴 소품·등 소품은 함께 착용할 수 있어요.'}</p>
    {slot === 'hairItem' && player.look.type !== 'human' ? <p>헤어 아이템은 사람 캐릭터 전용이에요. 동물도 옷과 액세서리를 착용할 수 있어요.</p> : <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
      <div className="shop-tabs">{choices.map((id) => <button key={id} className={`chip${slot === id ? ' on' : ''}`} onClick={() => { setSlot(id); setSelected(null); engine.previewLook({}); }}>{TITLES[id]}</button>)}</div>
      <div className="item-grid">{list.filter((it) => !ownedOnly || player.inventory[it.id]).map((item) => {
        const count = player.inventory[item.id] || 0, wearing = player.look[item.slot] === item.id;
        return <button key={item.id} className={`item-card${selected === item.id ? ' sel' : ''}`} onClick={(event) => {
          if (slot === 'furniture') keepFurniturePanelSize(event);
          setSelected(item.id); if (slot !== 'furniture') engine.previewLook({ [item.slot]: item.id, ...item.patch });
        }}><span className="item-icon">{icons[slot]}</span><b>{item.name}</b><span>{item.price}벨</span><em>{wearing ? '장착 중' : count ? `${count}개 보유` : '미보유'}</em></button>;
      })}</div>
      {ownedOnly && !list.some((it) => player.inventory[it.id]) && <p>가진 아이템이 없어요. 상점에서 먼저 구매해 주세요.</p>}
      {slot === 'furniture' && selected && <FurniturePreview itemId={selected} />}
      {selected && (() => {
        const item = CUSTOM_ITEMS[selected], count = player.inventory[selected] || 0;
        const placed = player.house.filter((h) => h.itemId === selected).length;
        return <div className="shop-foot"><b>{item.name}</b>
          {!ownedOnly && (slot === 'furniture' || !count) && <button className="btn green" disabled={player.coins < item.price} onClick={() => action(() => engine.buy(item.id))}>{player.coins < item.price ? '벨 부족' : count ? '하나 더 구매' : '구매'} · {item.price}벨</button>}
          {count > 0 && slot !== 'furniture' && <button className="btn green" disabled={player.look[slot] === item.id} onClick={() => action(() => engine.changeLook({ [slot]: item.id }, 'wear'))}>장착</button>}
          {kind === 'homeEdit' && <button className="btn green" disabled={count <= placed} onClick={() => engine.startPlacing(item.id)}>배치 · 남은 {count - placed}개</button>}
        </div>;
      })()}
      {slot !== 'furniture' && <button className="btn" onClick={() => action(() => engine.changeLook({ [slot]: reset }, 'wear'))}>장착 해제 · {RESET_NAME[slot] || '기본 모습'}</button>}
      {kind === 'homeEdit' && player.house.length > 0 && <div><p>배치된 가구 회수</p>{player.house.map((h, i) => <button className="btn" key={i} onClick={() => action(() => engine.recallFurniture(i))}>{CUSTOM_ITEMS[h.itemId]?.name || h.itemId} 회수</button>)}</div>}
    </fieldset>}
    <p aria-live="polite">{busy ? '서버에 저장하고 있어요…' : '구매·장착과 확정한 배치는 계정에 저장됩니다.'}</p>
    {message && <p role="alert">{message}</p>}
  </>;
}
