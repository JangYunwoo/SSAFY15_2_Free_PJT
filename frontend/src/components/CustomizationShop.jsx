import { useState } from 'react';
import { CUSTOM_ITEMS, slotItems, EQUIPMENT, WEAR_SLOTS, BARE, CLINIC_PARTS, wearPatch, SETS, setCost, fittingOutfit } from '../data/customization.js';
import FurniturePreview, { keepFurniturePanelSize } from './FurniturePreview.jsx';
import ItemIcon from './ItemIcon.jsx';
import Portrait from './Portrait.jsx';
import { normalizeLook } from '../game/character.js';
import FittingRoom from './FittingRoom.jsx';

const TITLES = { ...Object.fromEntries(EQUIPMENT), furniture: '가구', sets: '🎁 세트' };
// 아이콘을 아직 못 찍었을 때 (또는 WebGL 이 없을 때) 부위 이모지
const icons = { top: '👕', bottom: '👖', belt: '🎗️', onepiece: '👗', knit: '🧶', outer: '🧥', stocking: '🧦', socks: '🧦', shoes: '👞', bag: '👜', neckAcc: '📿', hat: '🧢', faceAcc: '👓', backAcc: '🎒', hairItem: '✂️', browItem: '〰️', eyeItem: '👀', noseItem: '👃', mouthItem: '👄', cheekItem: '😊', furniture: '🪑' };
const WEAR = WEAR_SLOTS.map(([slot]) => slot);
// 성형외과: 눈썹 · 눈 · 코 · 입 · 볼을 따로 사고 장착 (기본 눈썹 · 눈 · 입 · 볼은 옷장에서 무료)
const FACE_SLOTS = CLINIC_PARTS.map(([slot]) => slot);
const FACE_PART = Object.fromEntries(CLINIC_PARTS.map(([slot, part]) => [slot, part])); // 카드 그림: 내 얼굴에 그 부위만 (민머리 · 크게)
const RESET_NAME = { browItem: '기본 눈썹', eyeItem: '기본 눈', noseItem: '기본 코', mouthItem: '기본 입', cheekItem: '기본 볼' };
// 입어 보는 중인 얼굴 { 부위: 아이템 id } → 미리보기 patch (탭을 바꿔도 같이 보임)
const trialPatch = (trial) => Object.assign({}, ...Object.values(trial).map((id) => ({ [CUSTOM_ITEMS[id].slot]: id, ...CUSTOM_ITEMS[id].patch })));

// 성수 편집샵 (회원): 상점(하나씩 입어 보고 사기) · 피팅룸(여러 벌 겹쳐 입어 보고 한 번에 사기) · 화면을 끌어 캐릭터 돌려 보기
export default function CustomizationShop({ engine, player, kind }) {
  const [room, setRoom] = useState(false);
  if (kind === 'boutique' && player.customReady) return <>
    <div className="shop-tabs fit-mode">
      <button type="button" className={`chip${room ? '' : ' on'}`} onClick={() => setRoom(false)}>상점</button>
      <button type="button" className={`chip${room ? ' on' : ''}`} onClick={() => setRoom(true)}>👗 피팅룸</button>
      <button type="button" className="btn fit-front" title="화면을 끌면 캐릭터를 돌려 볼 수 있어요" onClick={() => engine.faceFront()}>↺ 정면</button>
    </div>
    <p className="shop-hint">게임 화면을 마우스로 끌거나 손가락으로 쓸면 캐릭터를 돌려 뒷모습도 볼 수 있어요.</p>
    {room ? <FittingRoom engine={engine} player={player} /> : <ItemShop engine={engine} player={player} kind={kind} />}
  </>;
  // 헤어살롱: 편집샵처럼 거울 앞에서 돌려 보기 (피팅룸은 옷 전용)
  if (kind === 'salon' && player.customReady) return <>
    <div className="shop-tabs fit-mode">
      <button type="button" className="btn fit-front" title="화면을 끌면 캐릭터를 돌려 볼 수 있어요" onClick={() => engine.faceFront()}>↺ 정면</button>
    </div>
    <p className="shop-hint">게임 화면을 마우스로 끌거나 손가락으로 쓸면 캐릭터를 돌려 뒷머리도 볼 수 있어요.</p>
    <ItemShop engine={engine} player={player} kind={kind} />
  </>;
  return <ItemShop engine={engine} player={player} kind={kind} />;
}

function ItemShop({ engine, player, kind }) {
  const [slot, setSlot] = useState(kind === 'salon' ? 'hairItem' : kind === 'clinic' ? FACE_SLOTS[0] : kind === 'furniture' || kind === 'homeEdit' ? 'furniture' : 'top');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(null);
  const [trial, setTrial] = useState({});
  const busy = player.customBusy;
  const face = FACE_SLOTS.includes(slot);
  const choices = FACE_SLOTS.includes(slot) ? FACE_SLOTS : ['furniture', 'hairItem'].includes(slot) ? [slot] : kind === 'boutique' && SETS.length ? [...WEAR, 'sets'] : WEAR;
  const list = slotItems(slot);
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
  return <>
    <p className="shop-desc">{slot === 'furniture' ? '같은 가구를 여러 개 살 수 있어요. 배치는 반 칸 이동 · 90도 회전으로 저장해요.'
      : slot === 'hairItem' ? '한 번 구매하면 계속 사용할 수 있어요. 헤어는 하나만 쓸 수 있고, 새로 고르면 지금 머리와 바꿔요. 주민 작품 거래소에서는 다른 주민이 그린 헤어를 살 수 있어요.'
      : slot === 'sets' ? '세트로 사면 조금 싸요. 이미 가진 아이템은 빼고 계산하고, 사면 세트 그대로 입어요. 세트 아이템도 하나씩 따로 입고 벗을 수 있어요.'
      : FACE_SLOTS.includes(slot) ? '성형외과에서만 살 수 있는 눈썹·눈·코·입·볼이에요. 탭을 넘겨 가며 여러 부위를 같이 입어 보고 한 번에 살 수 있어요. 기본 눈썹·눈·입·볼은 옷장에서 무료로 골라요.'
      : '한 번 구매하면 계속 사용할 수 있어요. 다른 부위끼리는 겹쳐 입고 같은 부위는 바꿔 입어요. 한벌옷을 입으면 상의·하의를 벗어요.'}</p>
    {slot === 'hairItem' && player.look.type !== 'human' ? <p>헤어 아이템은 사람 캐릭터 전용이에요. 동물도 옷과 액세서리를 착용할 수 있어요.</p> : <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
      <div className="shop-tabs">{choices.map((id) => <button key={id} className={`chip${slot === id ? ' on' : ''}`} onClick={() => { setSlot(id); if (face) setSelected(trial[id] || null); else { setSelected(null); engine.previewLook({}); } }}>{TITLES[id]}</button>)}</div>
      {slot === 'sets' && <div className="shop-sets">{SETS.map((set) => <SetCard key={set.id} set={set} engine={engine} player={player} action={action} onPreview={() => setSelected(null)} />)}</div>}
      <div className="item-grid">{list.filter((it) => !ownedOnly || player.inventory[it.id]).map((item) => {
        const count = player.inventory[item.id] || 0, wearing = player.look[item.slot] === item.id;
        return <button key={item.id} className={`item-card${selected === item.id ? ' sel' : ''}`} onClick={(event) => {
          if (slot === 'furniture') keepFurniturePanelSize(event);
          setSelected(item.id);
          if (face) tryOn({ ...trial, [slot]: item.id });
          else if (slot !== 'furniture') engine.previewLook(wearPatch(item.slot, item.id, player.look));
        }}>{WEAR.includes(slot) || slot === 'hairItem' ? <ItemIcon id={item.id} fallback={icons[slot]} /> : face ? <Portrait look={{ ...normalizeLook(player.look), ...item.patch, hat: 'none' }} size={56} part={FACE_PART[slot]} /> : <span className="item-icon">{icons[slot]}</span>}<b>{item.name}</b><span>{item.price}벨</span><em>{wearing ? '장착 중' : count ? `${count}개 보유` : '미보유'}</em></button>;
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
      {face && trying.length > 0 && <div className="shop-foot">
        <span className="shop-sel">입어 보는 중: {trying.map((it) => it.name).join(' · ')}</span>
        <button className="btn" onClick={() => { setTrial({}); setSelected(null); engine.previewLook({}); }}>그만 보기</button>
        <button className="btn green" disabled={trialDone || player.coins < trialCost} onClick={applyAll}>
          {trialDone ? '모두 장착 중' : player.coins < trialCost ? '벨 부족' : trialCost ? `모두 구매·장착 · ${trialCost}벨` : '모두 장착'}
        </button>
      </div>}
      {slot !== 'furniture' && slot !== 'sets' && <button className="btn" onClick={() => {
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

// 🎁 세트 카드 (편집샵 상점): 묶음 아이템 아이콘 · 정가 → 세트가 · 입어 보기 · 할인가로 사서 그대로 입기 (이미 가진 건 빼고 계산)
function SetCard({ set, engine, player, action, onPreview }) {
  const inv = player.inventory || {}, { full, missing, price } = setCost(set, inv);
  const wearing = set.items.every((id) => player.look[CUSTOM_ITEMS[id].slot] === id);
  return <section className="shop-set" aria-label={set.name}>
    <div className="shop-set-items">{set.items.map((id) => <span key={id} className={inv[id] ? 'own' : ''} title={CUSTOM_ITEMS[id].name}><ItemIcon id={id} fallback={icons[CUSTOM_ITEMS[id].slot]} /></span>)}</div>
    <div className="shop-set-info">
      <b>🎁 {set.name}</b>
      <small>{set.items.map((id) => CUSTOM_ITEMS[id].name).join(' · ')}</small>
      <span>{missing ? <><s>{missing.toLocaleString()}벨</s> → <b>{price.toLocaleString()}벨</b>{missing < full && <em> · 가진 {set.items.filter((id) => inv[id]).length}개는 빼고 계산</em>}</> : '세트를 모두 가지고 있어요'}</span>
    </div>
    <div className="shop-set-btns">
      <button type="button" className="btn" onClick={() => { onPreview(); engine.previewLook(fittingOutfit(set.items, player.look)); }}>입어 보기</button>
      <button type="button" className="btn green" disabled={wearing || player.coins < price} onClick={() => action(() => engine.buySet(set))}>
        {wearing ? '세트 착용 중' : player.coins < price ? '벨 부족' : missing ? `세트 구매·입기 · ${price.toLocaleString()}벨` : '세트로 입기'}
      </button>
    </div>
  </section>;
}
