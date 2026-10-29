import { useEffect, useMemo, useState } from 'react';
import { CUSTOM_ITEMS, slotItems, WEAR_SLOTS, CLINIC_PARTS, EQUIPMENT, SLOT_ICON as icons, fittingOutfit } from '../data/customization.js';
import { normalizeLook } from '../game/character.js';
import ItemIcon from './ItemIcon.jsx';
import Portrait from './Portrait.jsx';

// 👗 피팅룸 (성수 옷가게 · 홍대 미용실 · 뷰티 성형외과 · 회원): 여러 개를 겹쳐 해 보고 없는 것만 한 번에 사서 그대로 하기
//  들어오기 전 모습 위에 해 본 것만 덮어 미리보기 · 같은 부위는 바꿔 하고 한벌옷 ↔ 상의/하의는 부위 규칙(wearPatch) 그대로
//  해 본 순서를 기억해 하나를 빼면 그것 때문에 벗겨졌던 부위도 되돌아옴 · 사지 않고 나가면 원래 모습 (미리보기만 지움)
//  가게마다 다른 건 파는 부위와 말뿐 (옷 = 벌 · 헤어 · 얼굴 = 개)
const FACE_PART = Object.fromEntries(CLINIC_PARTS.map(([slot, part]) => [slot, part]));
export const ROOMS = {
  boutique: { icon: '👗', slots: WEAR_SLOTS, tried: '입어 본 옷', unit: '벌', bought: '벌을', off: '벗기', allOff: '전체 벗기', keep: '이대로 입기', trying: '입어 보는 중', done: '입었어요', same: '입어 본 그대로 입었어요.',
    desc: '여러 벌을 겹쳐 입어 보고, 없는 옷만 한 번에 사서 그대로 입어요. 사지 않고 나가면 원래 옷으로 돌아가요.',
    empty: '아래에서 옷을 눌러 입어 보세요. 다른 부위끼리는 겹쳐 입어요.' },
  salon: { icon: '✂️', slots: [['hairItem', '헤어']], tried: '해 본 헤어', unit: '개', bought: '개를', off: '빼기', allOff: '원래 머리', keep: '이대로 하기', trying: '해 보는 중', done: '했어요', same: '해 본 그대로 했어요.',
    desc: '헤어를 해 보고, 마음에 들면 한 번에 사서 그대로 해요. 사지 않고 나가면 원래 머리로 돌아가요.',
    empty: '아래에서 헤어를 눌러 해 보세요.' },
  clinic: { icon: '🪞', slots: CLINIC_PARTS.map(([slot, , name]) => [slot, name]), tried: '해 본 얼굴', unit: '개', bought: '개를', off: '빼기', allOff: '원래 얼굴', keep: '이대로 하기', trying: '해 보는 중', done: '했어요', same: '해 본 그대로 했어요.',
    desc: '눈썹·눈·코·입·볼을 같이 해 보고, 없는 것만 한 번에 사서 그대로 해요. 사지 않고 나가면 원래 얼굴로 돌아가요.',
    empty: '아래에서 부위를 눌러 해 보세요. 다른 부위끼리는 같이 해 볼 수 있어요.' },
};
const EQUIP_SLOTS = new Set(EQUIPMENT.map(([slot]) => slot));

// 상점 · 피팅룸 카드 그림: 옷 · 헤어 = 3D 아이콘 · 얼굴 부위 = 내 얼굴에 그 부위만 (민머리 · 크게)
export function ItemArt({ item, look, size = 56 }) {
  const part = FACE_PART[item.slot];
  if (part) return <Portrait look={{ ...normalizeLook(look), ...item.patch, hat: 'none' }} size={size} part={part} />;
  return <ItemIcon id={item.id} fallback={icons[item.slot]} />;
}

export default function FittingRoom({ engine, player, kind = 'boutique' }) {
  const room = ROOMS[kind];
  const slots = room.slots.map(([slot]) => slot);
  const titles = Object.fromEntries(room.slots);
  const [slot, setSlot] = useState(slots[0]);
  const [tried, setTried] = useState([]);
  const [message, setMessage] = useState('');
  const busy = player.customBusy;
  const inv = player.inventory || {};
  const outfit = useMemo(() => fittingOutfit(tried, player.look), [tried, player.look]);
  // 지금 보이는 모습 = 원래 모습 + 해 본 것 (부위마다 하나만 목록에 남음)
  const wearing = useMemo(() => slots.map((s) => outfit[s]).filter((id) => CUSTOM_ITEMS[id]), [outfit, kind]);
  const missing = wearing.filter((id) => !inv[id]);
  const cost = missing.reduce((sum, id) => sum + CUSTOM_ITEMS[id].price, 0);
  const short = Math.max(0, cost - player.coins);
  useEffect(() => { engine.previewLook(outfit); }, [engine, outfit]);
  useEffect(() => () => engine.previewLook({}), [engine]); // 사지 않고 나가면 원래 모습으로
  // 천막 친 탈의실 배경 (가게 · 다른 주민 안 보임) · 상점 탭으로 돌아가거나 가게를 나가면 되돌림
  useEffect(() => { engine.fittingRoom?.(true); return () => engine.fittingRoom?.(false); }, [engine]);

  const tryOn = (id) => {
    setMessage('');
    // 같은 부위에서 지금 해 보는 걸 또 누르면 뺌 · 아니면 목록 끝에 (같은 부위 옛 것은 빼서 순서를 짧게)
    const s = CUSTOM_ITEMS[id].slot;
    setTried((list) => (outfit[s] === id ? list.filter((x) => x !== id) : [...list.filter((x) => CUSTOM_ITEMS[x].slot !== s), id]));
  };
  const takeOff = (id) => { setMessage(''); setTried((list) => list.filter((x) => x !== id)); };
  const checkout = async () => {
    if (short) { setMessage(`${short.toLocaleString()}냥이 모자라요. (필요 ${cost.toLocaleString()}냥 · 가진 냥 ${player.coins.toLocaleString()}냥)`); return; }
    setMessage('');
    // 미리보기용 생김새 (hairStyle · eyes 같은 patch) 는 빼고 장착 부위만 보냄
    const r = await engine.checkout(Object.fromEntries(Object.entries(outfit).filter(([k]) => EQUIP_SLOTS.has(k))));
    if (r?.ok === false) { setMessage(r.message); return; }
    setTried([]); setMessage(cost ? `${cost.toLocaleString()}냥으로 ${missing.length}${room.bought} 사서 ${room.done}.` : room.same);
  };

  if (kind === 'salon' && player.look.type !== 'human') return <p>헤어 아이템은 사람 캐릭터 전용이에요.</p>;
  return <div className="fitting">
    <p className="shop-desc">{room.desc}</p>
    <section className="fit-tried" aria-label={room.tried}>
      <div className="fit-tried-head"><b>{room.tried} {wearing.length ? `${wearing.length}${room.unit}` : ''}</b>
        <button type="button" className="btn" disabled={!tried.length || busy} onClick={() => { setTried([]); setMessage(''); }}>{room.allOff}</button></div>
      {wearing.length ? <ul>{wearing.map((id) => {
        const it = CUSTOM_ITEMS[id], own = !!inv[id];
        return <li key={id} className={own ? 'own' : ''}>
          <ItemArt item={it} look={player.look} size={36} />
          <span><b>{it.name}</b><small>{titles[it.slot]} · {own ? '보유' : `${it.price}냥`}</small></span>
          <button type="button" className="btn" aria-label={`${it.name} ${room.off}`} disabled={busy} onClick={() => takeOff(id)}>{room.off}</button>
        </li>;
      })}</ul> : <p className="shop-hint">{room.empty}</p>}
      <div className="fit-total">
        <span>미보유 {missing.length}{room.unit} · 합계 <i className="coin" /><b>{cost.toLocaleString()}</b>냥{short ? <em> · {short.toLocaleString()}냥 모자람</em> : null}</span>
        <button type="button" className="btn big green" disabled={!tried.length || busy} onClick={checkout}>
          {cost ? `한 번에 구매 · ${cost.toLocaleString()}냥` : room.keep}
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
      {slots.length > 1 && <div className="shop-tabs">{slots.map((s) => <button key={s} type="button" className={`chip${slot === s ? ' on' : ''}`} onClick={() => setSlot(s)}>{titles[s]}</button>)}</div>}
      <div className="item-grid">{slotItems(slot).filter((it) => !it.reward || inv[it.id]).map((it) => {
        const on = outfit[slot] === it.id, own = !!inv[it.id];
        return <button key={it.id} type="button" className={`item-card${on ? ' sel' : ''}`} aria-pressed={on} onClick={() => tryOn(it.id)}>
          <ItemArt item={it} look={player.look} /><b>{it.name}</b>
          <span>{own ? '보유' : `${it.price}냥`}</span><em>{on ? room.trying : player.look[slot] === it.id ? '장착 중' : ''}</em>
        </button>;
      })}</div>
    </fieldset>
    <p aria-live="polite">{busy ? '서버에 저장하고 있어요…' : '구매·장착은 계정에 저장됩니다.'}</p>
  </div>;
}
