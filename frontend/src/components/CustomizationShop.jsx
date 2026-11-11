import { useEffect, useState } from 'react';
import { CUSTOM_ITEMS, slotItems, WEAR_SLOTS, SHOP_TABS, SWIM_TAB, tabItems, tabSlot, BARE, CLINIC_PARTS, SLOT_ICON as icons, wearPatch } from '../data/customization.js';
import FurniturePreview from './FurniturePreview.jsx';
import ShopPurchaseLayout from './ShopPurchaseLayout.jsx';
import ShopCharacterPreview from './ShopCharacterPreview.jsx';
import { shopPreviewLook } from './shopPreviewLook.js';
import ItemIcon from './ItemIcon.jsx';
import CATALOG, { furnitureImage, inFurnitureCategory } from '../data/catalog.js';
import FurnitureCategoryTabs, { useFurnitureCategory } from './FurnitureCategoryTabs.jsx';
import Portrait from './Portrait.jsx';
import { normalizeLook, baseHair } from '../game/character.js';
import FittingRoom from './FittingRoom.jsx';
import FurnitureTryRoom from './FurnitureTryRoom.jsx';
import { useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

// 부위 이름 번역 키 (data/customization.js EQUIPMENT 의 부위 + 가구): top → shopSlotTop
const slotKey = (slot) => `shopSlot${slot[0].toUpperCase()}${slot.slice(1)}`;
const WEAR = WEAR_SLOTS.map(([slot]) => slot), WEAR_TABS = SHOP_TABS.map(([tab]) => tab); // 칸: 부위 + 수영복 (shopSlotSwim)
// 성형외과: 눈썹 · 눈 · 코 · 입 · 볼을 따로 사고 장착 (기본 눈썹 · 콩알 눈 · 작은 입 · 발그레 볼은 옷장에서 무료)
const FACE_SLOTS = CLINIC_PARTS.map(([slot]) => slot);
const FACE_PART = Object.fromEntries(CLINIC_PARTS.map(([slot, part]) => [slot, part])); // 카드 그림: 내 얼굴에 그 부위만 (민머리 · 크게)
const RESET_NAME = { browItem: 'shopItemResetBrow', eyeItem: 'shopItemResetEye', noseItem: 'shopItemResetNose', mouthItem: 'shopItemResetMouth', cheekItem: 'shopItemResetCheek' };
// 입어 보는 중인 얼굴 { 부위: 아이템 id } → 미리보기 patch (탭을 바꿔도 같이 보임)
const trialPatch = (trial) => Object.assign({}, ...Object.values(trial).map((id) => ({ [CUSTOM_ITEMS[id].slot]: id, ...CUSTOM_ITEMS[id].patch })));

// 성수 옷가게 (회원): 상점(하나씩 입어 보고 사기) · 피팅룸(여러 벌 겹쳐 입어 보고 한 번에 사기) · 화면을 끌어 캐릭터 돌려 보기
export default function CustomizationShop({ engine, player, kind }) {
  const { t } = useI18n();
  const [room, setRoom] = useState(false);
  const [privateRoom, setPrivateRoom] = useState(true);
  const [tryItem, setTryItem] = useState(null); // 상점에서 '내 집에 놓아 보기' 를 누른 가구 → 놓아 보기 탭에서 바로 띄움
  if (kind === 'boutique' && player.customReady) return <>
    <div className="shop-tabs fit-mode">
      <button type="button" className={`chip${room ? '' : ' on'}`} onClick={() => setRoom(false)}>{t('shopItemStore')}</button>
      <button type="button" className={`chip${room ? ' on' : ''}`} onClick={() => setRoom(true)}>{t('shopItemFittingRoom')}</button>
      <button type="button" className="btn fit-front" title={t('shopItemRotateTitle')} onClick={() => engine.faceFront()}>{t('shopItemFront')}</button>
    </div>
    <p className="shop-hint">{t('shopItemRotateHint')}</p>
    {room ? <FittingRoom engine={engine} player={player} /> : <ItemShop engine={engine} player={player} kind={kind} />}
  </>;
  // 논현 가구점: 상점 · 내 집에 놓아 보기 (피팅룸처럼 게임 화면이 내 집으로 바뀜)
  if (kind === 'furniture' && player.customReady) return <>
    <div className="shop-tabs fit-mode">
      <button type="button" className={`chip${room ? '' : ' on'}`} onClick={() => setRoom(false)}>{t('shopItemStore')}</button>
      <button type="button" className={`chip${room ? ' on' : ''}`} onClick={() => setRoom(true)}>{t('shopItemTryHome')}</button>
    </div>
    {room ? <FurnitureTryRoom engine={engine} player={player} startItem={tryItem} onStarted={() => setTryItem(null)} />
      : <ItemShop engine={engine} player={player} kind={kind} onTry={(id) => { setTryItem(id); setRoom(true); }} />}
  </>;
  // 미용실 · 성형외과: 옷가게 피팅룸처럼 따로 된 방(프라이빗 룸 · 상담실)에서 다른 주민에 가리지 않고 거울 보며 고르기 (처음부터 방 · 상점 탭은 가게 그대로)
  //  고르는 목록은 같은 ItemShop 이라 탭을 바꿔도 입어 보던 얼굴 · 머리가 그대로
  if (PRIVATE[kind] && player.customReady) return <>
    <div className="shop-tabs fit-mode">
      <button type="button" className={`chip${privateRoom ? '' : ' on'}`} onClick={() => setPrivateRoom(false)}>{t('shopItemStore')}</button>
      <button type="button" className={`chip${privateRoom ? ' on' : ''}`} onClick={() => setPrivateRoom(true)}>{t(PRIVATE[kind])}</button>
      <button type="button" className="btn fit-front" title={t('shopItemRotateTitle')} onClick={() => engine.faceFront()}>{t('shopItemFront')}</button>
    </div>
    <p className="shop-hint">{t('shopItemRotateHintPart', { part: kind === 'salon' ? t('shopItemBackHair') : t('shopItemSideFace') })}</p>
    {privateRoom && <BoothScene engine={engine} />}
    <ItemShop engine={engine} player={player} kind={kind} />
  </>;
  return <ItemShop engine={engine} player={player} kind={kind} />;
}

const PRIVATE = { salon: 'shopItemPrivateRoom', clinic: 'shopItemConsultRoom' };
// 미용실 칸: 헤어(사기) · 머리 색(무료 · 누르면 바로 바뀜 · 예전에는 옷장에 있었음)
const SALON_TABS = ['hairItem', 'hairColor'];
const sameColor = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

function HairColors({ engine, player }) {
  const { t } = useI18n();
  const [message, setMessage] = useState('');
  const pick = async (c) => {
    setMessage('');
    try { const r = await engine.changeBase({ hair: c }); if (r?.ok === false) setMessage(r.message); }
    catch (e) { setMessage(e.message); }
  };
  return <section className="salon-colors">
    <div className="salon-color-grid" role="radiogroup" aria-label={t('shopSlotHairColor')}>
      {CATALOG.hairColors.map((c) => {
        const on = sameColor(player.look?.hair, c);
        return <button key={c} type="button" role="radio" aria-checked={on} aria-label={c} className={`salon-color${on ? ' on' : ''}`} style={{ background: c }}
          onClick={() => !on && pick(c)} />;
      })}
    </div>
    {message && <p role="alert">{message}</p>}
  </section>;
}
// 켜져 있는 동안 게임 화면을 따로 된 방으로 (가게 · 다른 주민 숨김 · interior.setFitting) · 상점 탭이나 가게를 나가면 되돌림
function BoothScene({ engine }) {
  useEffect(() => { engine.fittingRoom?.(true); return () => engine.fittingRoom?.(false); }, [engine]);
  return null;
}

function ItemShop({ engine, player, kind, onTry }) {
  const { language, t } = useI18n();
  const [slot, setSlot] = useState(kind === 'salon' ? 'hairItem' : kind === 'clinic' ? FACE_SLOTS[0] : kind === 'furniture' || kind === 'homeEdit' ? 'furniture' : kind === 'swimshop' ? SWIM_TAB : 'top');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(null);
  const [trial, setTrial] = useState({});
  const [category, setCategory] = useFurnitureCategory(); // 가구: 소파·의자 · 조명 … 카테고리 탭
  const busy = player.customBusy;
  const face = FACE_SLOTS.includes(slot);
  const choices = FACE_SLOTS.includes(slot) ? FACE_SLOTS : SALON_TABS.includes(slot) ? SALON_TABS : slot === 'furniture' ? [slot] : kind === 'swimshop' ? [SWIM_TAB] : WEAR_TABS; // 수영장 옆 수영복 상점: 수영복 칸만
  const wearSlot = tabSlot(slot, player.look); // 수영복 칸: 입은 수영복 부위 (수영 반바지면 하의 · 아니면 한벌옷) 로 벗음
  const nameOf = (it) => localizeItemName(it.name, it.id, language);
  // 미용실: 자기 성별 기본 머리는 옷장에서 무료라 팔지 않음
  // 가구점: 다른 가게에서 파는 가구(창문 = 논현 홈데코)는 빼고 · 내 가구 배치(homeEdit)에는 산 것 모두
  const list = tabItems(slot).filter((it) => (slot !== 'hairItem' || it.patch?.hairStyle !== baseHair(player.look?.gender)) && (kind !== 'furniture' || !it.shop));
  // 장착하면 엔진이 미리보기를 지우므로 입어 보던 얼굴을 다시 씌움
  const action = async (fn, keep = trial) => {
    setMessage('');
    try { const r = await fn(); if (r?.ok === false) setMessage(r.message); }
    catch (e) { setMessage(e.message); }
    if (face && Object.keys(keep).length) engine.previewLook(trialPatch(keep));
  };
  const tryOn = (next) => { setTrial(next); engine.previewLook(trialPatch(next)); };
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
  if (!player.customReady) return <div><p>{t('shopItemNeedInfo')}</p><button className="btn" onClick={() => action(() => engine.refreshCustomization())}>{t('shopReload')}</button><p role="alert">{message}</p></div>;
  const reset = BARE[wearSlot] || 'none';
  const ownedOnly = kind === 'wardrobe' || kind === 'homeEdit';
  // 받기만 하는 보상 (레이싱 트로피 · 헬멧 …) 은 팔지 않음: 가진 것만 보여 줌 (옷은 장착용)
  const shown = list.filter((it) => player.inventory[it.id] || (!ownedOnly && !it.reward));
  return <>
    <p className="shop-desc">{slot === 'furniture' ? (onTry ? t('shopItemDescFurnitureTry') : t('shopItemDescFurniture'))
      : slot === 'hairItem' ? t('shopItemDescHair')
      : slot === 'hairColor' ? t('shopItemDescHairColor')
      : FACE_SLOTS.includes(slot) ? t('shopItemDescFace')
      : t('shopItemDescWear')}</p>
    {SALON_TABS.includes(slot) && player.look.type !== 'human' ? <p>{t('shopItemHairHumanOnly')}</p> : <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
      {slot === 'furniture' ? <FurnitureCategoryTabs items={shown} value={category} onChange={setCategory} />
      : <div className="shop-tabs">{choices.map((id) => <button key={id} className={`chip${slot === id ? ' on' : ''}`} onClick={() => { setSlot(id); if (face) setSelected(trial[id] || null); else { setSelected(null); engine.previewLook({}); } }}>{t(slotKey(id))}</button>)}</div>}
      {slot === 'hairColor' ? <HairColors engine={engine} player={player} /> : <>
      <ShopPurchaseLayout details={selected && <>
      {slot !== 'furniture' && <ShopCharacterPreview look={shopPreviewLook(player.look, selected, trial)} closeUp={face || slot === 'hairItem'} />}
      {slot === 'furniture' && selected && <FurniturePreview itemId={selected} />}
      {selected && (() => {
        const item = CUSTOM_ITEMS[selected], count = player.inventory[selected] || 0;
        const placed = player.house.filter((h) => h.itemId === selected).length;
        return <div className="shop-foot"><b>{nameOf(item)}</b>
          {!ownedOnly && !item.reward && (slot === 'furniture' || !count) && <button className="btn green" disabled={player.coins < item.price} onClick={() => action(() => engine.buy(item.id))}>{player.coins < item.price ? t('shopNotEnough') : count ? t('shopItemBuyAnother') : t('shopItemBuy')} · {t('shopNyang', { amount: item.price })}</button>}
          {count > 0 && slot !== 'furniture' && <button className="btn green" disabled={player.look[item.slot] === item.id} onClick={() => action(() => engine.changeLook({ [item.slot]: item.id }, 'wear'))}>{t('shopItemEquip')}</button>}
          {slot === 'furniture' && onTry && <button className="btn" onClick={() => onTry(item.id)}>{t('shopItemTryHome')}</button>}
          {kind === 'homeEdit' && <button className="btn green" disabled={count <= placed} onClick={() => engine.startPlacing(item.id)}>{t('shopItemPlaceLeft', { count: count - placed })}</button>}
        </div>;
      })()}
      </>}>
      <div className="item-grid">{shown.filter(slot === 'furniture' ? inFurnitureCategory(category) : Boolean).map((item) => {
        const count = player.inventory[item.id] || 0, wearing = player.look[item.slot] === item.id;
        // 카드 그림: 가구는 그린 PNG (논현 가구점) · 그림이 없는 가구(트로피 등)는 3D 모형을 찍은 아이콘
        return <button key={item.id} className={`item-card${selected === item.id ? ' sel' : ''}`} onClick={() => {
          setSelected(item.id);
          if (face) tryOn({ ...trial, [slot]: item.id });
          else if (slot !== 'furniture') engine.previewLook(wearPatch(item.slot, item.id, player.look));
        }}>{WEAR_TABS.includes(slot) || slot === 'hairItem' || (slot === 'furniture' && !furnitureImage(item)) ? <ItemIcon id={item.id} fallback={icons[slot]} /> : face ? <Portrait look={{ ...normalizeLook(player.look), ...item.patch, hat: 'none' }} size={56} part={FACE_PART[slot]} /> : <span className="item-icon">{furnitureImage(item) ? <img src={furnitureImage(item)} alt="" draggable={false} /> : icons[slot]}</span>}<b>{nameOf(item)}</b><span>{t('shopNyang', { amount: item.price })}</span><em>{wearing ? t('shopItemWearing') : count ? t('shopOwnedCount', { count }) : t('shopNotOwned')}</em></button>;
      })}</div>
      {ownedOnly && !list.some((it) => player.inventory[it.id]) && <p>{t('shopItemNoneOwned')}</p>}
      </ShopPurchaseLayout>
      {face && trying.length > 0 && <div className="shop-foot">
        <span className="shop-sel">{t('shopItemTrying', { names: trying.map(nameOf).join(' · ') })}</span>
        <button className="btn" onClick={() => { setTrial({}); setSelected(null); engine.previewLook({}); }}>{t('shopItemStopTrying')}</button>
        <button className="btn green" disabled={trialDone || player.coins < trialCost} onClick={applyAll}>
          {trialDone ? t('shopItemAllWorn') : player.coins < trialCost ? t('shopNotEnough') : trialCost ? t('shopItemBuyWearAll', { amount: trialCost }) : t('shopItemWearAll')}
        </button>
      </div>}
      {/* 성형외과에서 이 부위를 입어 보는 중이면 입어 보기만 그만둠 (원래 끼던 부위로, 서버는 그대로) */}
      {face && trial[slot] ? <button className="btn" onClick={() => {
        const { [slot]: _, ...rest } = trial;
        setSelected(null); tryOn(rest);
      }}>{t('shopItemRestore', { name: CUSTOM_ITEMS[player.look[slot]] ? nameOf(CUSTOM_ITEMS[player.look[slot]]) : t(RESET_NAME[slot]) })}</button>
      : slot !== 'furniture' && <button className="btn" onClick={() => {
        const { [slot]: _, ...rest } = trial;
        if (face) { setSelected(null); tryOn(rest); }
        action(() => engine.changeLook({ [wearSlot]: reset }, 'wear'), rest);
      }}>{t('shopItemUnequip', { name: RESET_NAME[slot] ? t(RESET_NAME[slot]) : t('shopItemDefaultLook') })}</button>}
      {kind === 'homeEdit' && player.house.length > 0 && <div><p>{t('shopHomeRecallTitle')}</p>{player.house.map((h, i) => <button className="btn" key={i} onClick={() => action(() => engine.recallFurniture(i))}>{t('shopHomeRecall', { name: CUSTOM_ITEMS[h.itemId] ? nameOf(CUSTOM_ITEMS[h.itemId]) : h.itemId })}</button>)}</div>}
      </>}
    </fieldset>}
    <p aria-live="polite">{busy ? t('shopSaving') : t('shopItemSavedNote')}</p>
    {message && <p role="alert">{message}</p>}
  </>;
}
