import { useState } from 'react';
import { CUSTOM_ITEMS, slotItems, EQUIPMENT, WEAR_SLOTS, BARE, CLINIC_PARTS, SLOT_ICON as icons, wearPatch } from '../data/customization.js';
import FurniturePreview, { keepFurniturePanelSize } from './FurniturePreview.jsx';
import FittingRoom, { ROOMS, ItemArt } from './FittingRoom.jsx';

const TITLES = { ...Object.fromEntries(EQUIPMENT), furniture: '가구' };
const WEAR = WEAR_SLOTS.map(([slot]) => slot);
// 성형외과: 눈썹 · 눈 · 코 · 입 · 볼을 따로 사고 장착 (기본 눈썹 · 눈 · 입 · 볼은 옷장에서 무료)
const FACE_SLOTS = CLINIC_PARTS.map(([slot]) => slot);
const RESET_NAME = { browItem: '기본 눈썹', eyeItem: '기본 눈', noseItem: '기본 코', mouthItem: '기본 입', cheekItem: '기본 볼' };
// 거울 앞 가게에서 돌려 볼 때 보이는 곳
const SPIN_HINT = { boutique: '뒷모습', salon: '뒷머리', clinic: '옆얼굴' };

// 성수 옷가게 · 홍대 미용실 · 뷰티 성형외과 (회원): 파는 아이템만 다르고 방식은 같음
//  상점(하나씩 해 보고 사기) · 피팅룸(여러 개 겹쳐 해 보고 한 번에 사기) · 화면을 끌어 캐릭터 돌려 보기
export default function CustomizationShop({ engine, player, kind }) {
  const [room, setRoom] = useState(false);
  if (ROOMS[kind] && player.customReady) return <>
    <div className="shop-tabs fit-mode">
      <button type="button" className={`chip${room ? '' : ' on'}`} onClick={() => setRoom(false)}>상점</button>
      <button type="button" className={`chip${room ? ' on' : ''}`} onClick={() => setRoom(true)}>{ROOMS[kind].icon} 피팅룸</button>
      <button type="button" className="btn fit-front" title="화면을 끌면 캐릭터를 돌려 볼 수 있어요" onClick={() => engine.faceFront()}>↺ 정면</button>
    </div>
    <p className="shop-hint">게임 화면을 마우스로 끌거나 손가락으로 쓸면 캐릭터를 돌려 {SPIN_HINT[kind]}도 볼 수 있어요.</p>
    {room ? <FittingRoom engine={engine} player={player} kind={kind} /> : <ItemShop engine={engine} player={player} kind={kind} />}
  </>;
  return <ItemShop engine={engine} player={player} kind={kind} />;
}

function ItemShop({ engine, player, kind }) {
  const [slot, setSlot] = useState(kind === 'salon' ? 'hairItem' : kind === 'clinic' ? FACE_SLOTS[0] : kind === 'furniture' || kind === 'homeEdit' ? 'furniture' : 'top');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(null);
  const busy = player.customBusy;
  const choices = FACE_SLOTS.includes(slot) ? FACE_SLOTS : ['furniture', 'hairItem'].includes(slot) ? [slot] : WEAR;
  const list = slotItems(slot);
  const action = async (fn) => {
    setMessage('');
    try { const r = await fn(); if (r?.ok === false) setMessage(r.message); }
    catch (e) { setMessage(e.message); }
  };
  if (!player.customReady) return <div><p>꾸미기 정보를 불러와야 구매할 수 있어요.</p><button className="btn" onClick={() => action(() => engine.refreshCustomization())}>다시 불러오기</button><p role="alert">{message}</p></div>;
  const reset = BARE[slot] || 'none';
  const ownedOnly = kind === 'wardrobe' || kind === 'homeEdit';
  return <>
    <p className="shop-desc">{slot === 'furniture' ? '같은 가구를 여러 개 살 수 있어요. 배치는 반 칸 이동 · 90도 회전으로 저장해요.'
      : slot === 'hairItem' ? '한 번 구매하면 계속 사용할 수 있어요. 헤어는 하나만 쓸 수 있고, 새로 고르면 지금 머리와 바꿔요. 주민 작품 거래소에서는 다른 주민이 그린 헤어를 살 수 있어요.'
      : FACE_SLOTS.includes(slot) ? '성형외과에서만 살 수 있는 눈썹·눈·코·입·볼이에요. 여러 부위를 같이 해 보고 한 번에 사려면 피팅룸에서 골라요. 기본 눈썹·눈·입·볼은 옷장에서 무료로 골라요.'
      : '한 번 구매하면 계속 사용할 수 있어요. 다른 부위끼리는 겹쳐 입고 같은 부위는 바꿔 입어요. 한벌옷을 입으면 상의·하의를 벗어요.'}</p>
    {slot === 'hairItem' && player.look.type !== 'human' ? <p>헤어 아이템은 사람 캐릭터 전용이에요. 동물도 옷과 액세서리를 착용할 수 있어요.</p> : <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
      <div className="shop-tabs">{choices.map((id) => <button key={id} className={`chip${slot === id ? ' on' : ''}`} onClick={() => { setSlot(id); setSelected(null); engine.previewLook({}); }}>{TITLES[id]}</button>)}</div>
      <div className="item-grid">{list.filter((it) => !ownedOnly || player.inventory[it.id]).map((item) => {
        const count = player.inventory[item.id] || 0, wearing = player.look[item.slot] === item.id;
        return <button key={item.id} className={`item-card${selected === item.id ? ' sel' : ''}`} onClick={(event) => {
          if (slot === 'furniture') keepFurniturePanelSize(event);
          setSelected(item.id);
          if (slot !== 'furniture') engine.previewLook(wearPatch(item.slot, item.id, player.look));
        }}>{slot === 'furniture' ? <span className="item-icon">{icons[slot]}</span> : <ItemArt item={item} look={player.look} />}<b>{item.name}</b><span>{item.price}냥</span><em>{wearing ? '장착 중' : count ? `${count}개 보유` : '미보유'}</em></button>;
      })}</div>
      {ownedOnly && !list.some((it) => player.inventory[it.id]) && <p>가진 아이템이 없어요. 상점에서 먼저 구매해 주세요.</p>}
      {slot === 'furniture' && selected && <FurniturePreview itemId={selected} />}
      {selected && (() => {
        const item = CUSTOM_ITEMS[selected], count = player.inventory[selected] || 0;
        const placed = player.house.filter((h) => h.itemId === selected).length;
        return <div className="shop-foot"><b>{item.name}</b>
          {!ownedOnly && (slot === 'furniture' || !count) && <button className="btn green" disabled={player.coins < item.price} onClick={() => action(() => engine.buy(item.id))}>{player.coins < item.price ? '냥 부족' : count ? '하나 더 구매' : '구매'} · {item.price}냥</button>}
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
