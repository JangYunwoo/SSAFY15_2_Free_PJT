import { useEffect, useState } from 'react';
import { CUSTOM_ITEMS, slotItems, EQUIPMENT, WEAR_SLOTS, BARE, CLINIC_PARTS, SLOT_ICON as icons, wearPatch } from '../data/customization.js';
import FurniturePreview, { keepFurniturePanelSize } from './FurniturePreview.jsx';
import ItemIcon from './ItemIcon.jsx';
import { furnitureImage, inFurnitureCategory } from '../data/catalog.js';
import FurnitureCategoryTabs, { useFurnitureCategory } from './FurnitureCategoryTabs.jsx';
import Portrait from './Portrait.jsx';
import { normalizeLook, baseHair } from '../game/character.js';
import FittingRoom from './FittingRoom.jsx';
import FurnitureTryRoom from './FurnitureTryRoom.jsx';

const TITLES = { ...Object.fromEntries(EQUIPMENT), furniture: '가구' };
const WEAR = WEAR_SLOTS.map(([slot]) => slot);
// 성형외과: 눈썹 · 눈 · 코 · 입 · 볼을 따로 사고 장착 (기본 눈썹 · 콩알 눈 · 작은 입 · 발그레 볼은 옷장에서 무료)
const FACE_SLOTS = CLINIC_PARTS.map(([slot]) => slot);
const FACE_PART = Object.fromEntries(CLINIC_PARTS.map(([slot, part]) => [slot, part])); // 카드 그림: 내 얼굴에 그 부위만 (민머리 · 크게)
const RESET_NAME = { browItem: '기본 눈썹', eyeItem: '기본 눈', noseItem: '기본 코', mouthItem: '기본 입', cheekItem: '기본 볼' };
// 입어 보는 중인 얼굴 { 부위: 아이템 id } → 미리보기 patch (탭을 바꿔도 같이 보임)
const trialPatch = (trial) => Object.assign({}, ...Object.values(trial).map((id) => ({ [CUSTOM_ITEMS[id].slot]: id, ...CUSTOM_ITEMS[id].patch })));

// 성수 옷가게 (회원): 상점(하나씩 입어 보고 사기) · 피팅룸(여러 벌 겹쳐 입어 보고 한 번에 사기) · 화면을 끌어 캐릭터 돌려 보기
export default function CustomizationShop({ engine, player, kind }) {
  const [room, setRoom] = useState(false);
  const [privateRoom, setPrivateRoom] = useState(true);
  const [tryItem, setTryItem] = useState(null); // 상점에서 '내 집에 놓아 보기' 를 누른 가구 → 놓아 보기 탭에서 바로 띄움
  if (kind === 'boutique' && player.customReady) return <>
    <div className="shop-tabs fit-mode">
      <button type="button" className={`chip${room ? '' : ' on'}`} onClick={() => setRoom(false)}>상점</button>
      <button type="button" className={`chip${room ? ' on' : ''}`} onClick={() => setRoom(true)}>👗 피팅룸</button>
      <button type="button" className="btn fit-front" title="화면을 끌면 캐릭터를 돌려 볼 수 있어요" onClick={() => engine.faceFront()}>↺ 정면</button>
    </div>
    <p className="shop-hint">게임 화면을 마우스로 끌거나 손가락으로 쓸면 캐릭터를 돌려 뒷모습도 볼 수 있어요.</p>
    {room ? <FittingRoom engine={engine} player={player} /> : <ItemShop engine={engine} player={player} kind={kind} />}
  </>;
  // 논현 가구점: 상점 · 내 집에 놓아 보기 (피팅룸처럼 게임 화면이 내 집으로 바뀜)
  if (kind === 'furniture' && player.customReady) return <>
    <div className="shop-tabs fit-mode">
      <button type="button" className={`chip${room ? '' : ' on'}`} onClick={() => setRoom(false)}>상점</button>
      <button type="button" className={`chip${room ? ' on' : ''}`} onClick={() => setRoom(true)}>🏠 내 집에 놓아 보기</button>
    </div>
    {room ? <FurnitureTryRoom engine={engine} player={player} startItem={tryItem} onStarted={() => setTryItem(null)} />
      : <ItemShop engine={engine} player={player} kind={kind} onTry={(id) => { setTryItem(id); setRoom(true); }} />}
  </>;
  // 미용실 · 성형외과: 옷가게 피팅룸처럼 따로 된 방(프라이빗 룸 · 상담실)에서 다른 주민에 가리지 않고 거울 보며 고르기 (처음부터 방 · 상점 탭은 가게 그대로)
  //  고르는 목록은 같은 ItemShop 이라 탭을 바꿔도 입어 보던 얼굴 · 머리가 그대로
  if (PRIVATE[kind] && player.customReady) return <>
    <div className="shop-tabs fit-mode">
      <button type="button" className={`chip${privateRoom ? '' : ' on'}`} onClick={() => setPrivateRoom(false)}>상점</button>
      <button type="button" className={`chip${privateRoom ? ' on' : ''}`} onClick={() => setPrivateRoom(true)}>{PRIVATE[kind]}</button>
      <button type="button" className="btn fit-front" title="화면을 끌면 캐릭터를 돌려 볼 수 있어요" onClick={() => engine.faceFront()}>↺ 정면</button>
    </div>
    <p className="shop-hint">게임 화면을 마우스로 끌거나 손가락으로 쓸면 캐릭터를 돌려 {kind === 'salon' ? '뒷머리' : '옆얼굴'}도 볼 수 있어요.</p>
    {privateRoom && <BoothScene engine={engine} />}
    <ItemShop engine={engine} player={player} kind={kind} />
  </>;
  return <ItemShop engine={engine} player={player} kind={kind} />;
}

const PRIVATE = { salon: '💇 프라이빗 룸', clinic: '💬 상담실' };
// 켜져 있는 동안 게임 화면을 따로 된 방으로 (가게 · 다른 주민 숨김 · interior.setFitting) · 상점 탭이나 가게를 나가면 되돌림
function BoothScene({ engine }) {
  useEffect(() => { engine.fittingRoom?.(true); return () => engine.fittingRoom?.(false); }, [engine]);
  return null;
}

function ItemShop({ engine, player, kind, onTry }) {
  const [slot, setSlot] = useState(kind === 'salon' ? 'hairItem' : kind === 'clinic' ? FACE_SLOTS[0] : kind === 'furniture' || kind === 'homeEdit' ? 'furniture' : 'top');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(null);
  const [trial, setTrial] = useState({});
  const [category, setCategory] = useFurnitureCategory(); // 가구: 소파·의자 · 조명 … 카테고리 탭
  const busy = player.customBusy;
  const face = FACE_SLOTS.includes(slot);
  const choices = FACE_SLOTS.includes(slot) ? FACE_SLOTS : ['furniture', 'hairItem'].includes(slot) ? [slot] : WEAR;
  // 미용실: 자기 성별 기본 머리는 옷장에서 무료라 팔지 않음
  // 가구점: 다른 가게에서 파는 가구(창문 = 논현 홈데코)는 빼고 · 내 가구 배치(homeEdit)에는 산 것 모두
  const list = slotItems(slot).filter((it) => (slot !== 'hairItem' || it.patch?.hairStyle !== baseHair(player.look?.gender)) && (kind !== 'furniture' || !it.shop));
  // 장착하면 엔진이 미리보기를 지우므로 입어 보던 얼굴을 다시 씌움
  const action = async (fn, keep = trial) => {
    setMessage('');
    try { const r = await fn(); if (r?.ok === false) setMessage(r.message); }
    catch (e) { setMessage(e.message); }
    if (face && Object.keys(keep).length) engine.previewLook(trialPatch(keep));
  };
  const tryOn = (t) => { setTrial(t); engine.previewLook(trialPatch(t)); };
  // 고른 얼굴 부위를 한 번에: 없는 건 사고, 안 낀 건 낌
  const trying = Object.values(trial).map((id) => CUSTOM_ITEMS[id]);
  const trialCost = trying.filter((it) => !player.inventory[it.id]).reduce((sum, it) => sum + it.price, 0);
  const trialDone = trying.every((it) => player.look[it.slot] === it.id);
  const applyAll = () => action(async () => {
    for (const it of trying) {
      if (!player.inventory[it.id]) { const r = await engine.buy(it.id); if (r?.ok === false) return r; }
      if (player.look[it.slot] !== it.id) { const r = await engine.changeLook({ [it.slot]: it.id }, 'wear'); if (r?.ok === false) return r; }
    }
    return { ok: true };
  });
  if (!player.customReady) return <div><p>꾸미기 정보를 불러와야 구매할 수 있어요.</p><button className="btn" onClick={() => action(() => engine.refreshCustomization())}>다시 불러오기</button><p role="alert">{message}</p></div>;
  const reset = BARE[slot] || 'none';
  const ownedOnly = kind === 'wardrobe' || kind === 'homeEdit';
  // 받기만 하는 보상 (레이싱 트로피 · 헬멧 …) 은 팔지 않음: 가진 것만 보여 줌 (옷은 장착용)
  const shown = list.filter((it) => player.inventory[it.id] || (!ownedOnly && !it.reward));
  return <>
    <p className="shop-desc">{slot === 'furniture' ? (onTry ? '같은 가구를 여러 개 살 수 있어요. 내 집에 놓아 보고 사면 그 자리에 바로 놓을 수 있어요.' : '같은 가구를 여러 개 살 수 있어요. 배치는 반 칸 이동 · 90도 회전으로 저장해요.')
      : slot === 'hairItem' ? '한 번 구매하면 계속 사용할 수 있어요. 헤어는 하나만 쓸 수 있고, 새로 고르면 지금 머리와 바꿔요. 주민 작품 거래소에서는 다른 주민이 그린 헤어를 살 수 있어요.'
      : FACE_SLOTS.includes(slot) ? '성형외과에서만 살 수 있는 눈썹·눈·코·입·볼이에요. 탭을 넘겨 가며 여러 부위를 같이 입어 보고 한 번에 살 수 있어요. 기본 눈썹·콩알 눈·작은 입·발그레 볼은 옷장에서 무료로 골라요.'
      : '한 번 구매하면 계속 사용할 수 있어요. 다른 부위끼리는 겹쳐 입고 같은 부위는 바꿔 입어요. 한벌옷을 입으면 상의·하의를 벗어요.'}</p>
    {slot === 'hairItem' && player.look.type !== 'human' ? <p>헤어 아이템은 사람 캐릭터 전용이에요. 동물도 옷과 액세서리를 착용할 수 있어요.</p> : <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
      {slot === 'furniture' ? <FurnitureCategoryTabs items={shown} value={category} onChange={setCategory} />
      : <div className="shop-tabs">{choices.map((id) => <button key={id} className={`chip${slot === id ? ' on' : ''}`} onClick={() => { setSlot(id); if (face) setSelected(trial[id] || null); else { setSelected(null); engine.previewLook({}); } }}>{TITLES[id]}</button>)}</div>}
      <div className="item-grid">{shown.filter(slot === 'furniture' ? inFurnitureCategory(category) : Boolean).map((item) => {
        const count = player.inventory[item.id] || 0, wearing = player.look[item.slot] === item.id;
        // 카드 그림: 가구는 그린 PNG (논현 가구점) · 그림이 없는 가구(트로피 등)는 3D 모형을 찍은 아이콘
        return <button key={item.id} className={`item-card${selected === item.id ? ' sel' : ''}`} onClick={(event) => {
          if (slot === 'furniture') keepFurniturePanelSize(event);
          setSelected(item.id);
          if (face) tryOn({ ...trial, [slot]: item.id });
          else if (slot !== 'furniture') engine.previewLook(wearPatch(item.slot, item.id, player.look));
        }}>{WEAR.includes(slot) || slot === 'hairItem' || (slot === 'furniture' && !furnitureImage(item)) ? <ItemIcon id={item.id} fallback={icons[slot]} /> : face ? <Portrait look={{ ...normalizeLook(player.look), ...item.patch, hat: 'none' }} size={56} part={FACE_PART[slot]} /> : <span className="item-icon">{furnitureImage(item) ? <img src={furnitureImage(item)} alt="" draggable={false} /> : icons[slot]}</span>}<b>{item.name}</b><span>{item.price}냥</span><em>{wearing ? '장착 중' : count ? `${count}개 보유` : '미보유'}</em></button>;
      })}</div>
      {ownedOnly && !list.some((it) => player.inventory[it.id]) && <p>가진 아이템이 없어요. 상점에서 먼저 구매해 주세요.</p>}
      {slot === 'furniture' && selected && <FurniturePreview itemId={selected} />}
      {selected && (() => {
        const item = CUSTOM_ITEMS[selected], count = player.inventory[selected] || 0;
        const placed = player.house.filter((h) => h.itemId === selected).length;
        return <div className="shop-foot"><b>{item.name}</b>
          {!ownedOnly && !item.reward && (slot === 'furniture' || !count) && <button className="btn green" disabled={player.coins < item.price} onClick={() => action(() => engine.buy(item.id))}>{player.coins < item.price ? '냥 부족' : count ? '하나 더 구매' : '구매'} · {item.price}냥</button>}
          {count > 0 && slot !== 'furniture' && <button className="btn green" disabled={player.look[slot] === item.id} onClick={() => action(() => engine.changeLook({ [slot]: item.id }, 'wear'))}>장착</button>}
          {slot === 'furniture' && onTry && <button className="btn" onClick={() => onTry(item.id)}>🏠 내 집에 놓아 보기</button>}
          {kind === 'homeEdit' && <button className="btn green" disabled={count <= placed} onClick={() => engine.startPlacing(item.id)}>배치 · 남은 {count - placed}개</button>}
        </div>;
      })()}
      {face && trying.length > 0 && <div className="shop-foot">
        <span className="shop-sel">입어 보는 중: {trying.map((it) => it.name).join(' · ')}</span>
        <button className="btn" onClick={() => { setTrial({}); setSelected(null); engine.previewLook({}); }}>그만 보기</button>
        <button className="btn green" disabled={trialDone || player.coins < trialCost} onClick={applyAll}>
          {trialDone ? '모두 장착 중' : player.coins < trialCost ? '냥 부족' : trialCost ? `모두 구매·장착 · ${trialCost}냥` : '모두 장착'}
        </button>
      </div>}
      {/* 성형외과에서 이 부위를 입어 보는 중이면 입어 보기만 그만둠 (원래 끼던 부위로, 서버는 그대로) */}
      {face && trial[slot] ? <button className="btn" onClick={() => {
        const { [slot]: _, ...rest } = trial;
        setSelected(null); tryOn(rest);
      }}>원래대로 · {CUSTOM_ITEMS[player.look[slot]]?.name || RESET_NAME[slot]}</button>
      : slot !== 'furniture' && <button className="btn" onClick={() => {
        const { [slot]: _, ...rest } = trial;
        if (face) { setSelected(null); tryOn(rest); }
        action(() => engine.changeLook({ [slot]: reset }, 'wear'), rest);
      }}>장착 해제 · {RESET_NAME[slot] || '기본 모습'}</button>}
      {kind === 'homeEdit' && player.house.length > 0 && <div><p>배치된 가구 회수</p>{player.house.map((h, i) => <button className="btn" key={i} onClick={() => action(() => engine.recallFurniture(i))}>{CUSTOM_ITEMS[h.itemId]?.name || h.itemId} 회수</button>)}</div>}
    </fieldset>}
    <p aria-live="polite">{busy ? '서버에 저장하고 있어요…' : '구매·장착과 확정한 배치는 계정에 저장됩니다.'}</p>
    {message && <p role="alert">{message}</p>}
  </>;
}
