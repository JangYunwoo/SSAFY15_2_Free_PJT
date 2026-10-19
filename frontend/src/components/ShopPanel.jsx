import { useEffect, useMemo, useState } from 'react';
import { useUi } from '../game/ui.js';
import CATALOG, { ITEMS, itemsOf, sellPrice, isFree, SERVICES, FACES, HAIR_STYLES } from '../data/catalog.js';
import { normalizeLook } from '../game/character.js';

// 물건 아이콘 (그림 대신 귀여운 이모지 + 색 동그라미)
const ICON = {
  tee: '👕', stripe: '👕', hoodie: '🧥', overalls: '👖', jacket: '🧥', dress: '👗',
  pants: '👖', shorts: '🩳', skirt: '👗', straw: '👒', cap: '🧢', beanie: '🧶', bow: '🎀', crown: '🌼',
  glasses: '👓', sunglasses: '🕶️', backpack: '🎒', scarf: '🧣',
  sofa: '🛋️', table: '🟤', chair: '🪑', bed: '🛏️', lamp: '💡', shelf: '📚', plant: '🪴', rug: '⭕', tv: '📺', piano: '🎹', fridge: '🧊', cushion: '🟡',
};
const SLOTS = [['top', '윗옷'], ['bottom', '아래옷'], ['hat', '모자'], ['acc', '소품']];
const FREE_ITEMS = { top: { id: 'tee', name: '기본 티셔츠', style: 'tee' }, bottom: { id: 'pants', name: '기본 바지', style: 'pants' }, hat: { id: 'none', name: '안 쓰기', style: '' }, acc: { id: 'none', name: '안 하기', style: '' } };

function Card({ it, sel, onClick, badge, price, colors }) {
  return (
    <button type="button" className={`item-card${sel ? ' sel' : ''}`} onClick={onClick}>
      <span className="item-icon">{ICON[it.style] || '✨'}</span>
      <span className="item-swatches">{(colors || it.colors || []).slice(0, 3).map((c) => <i key={c} style={{ background: c }} />)}</span>
      <b>{it.name}</b>
      {price !== undefined && <span className="item-price"><i className="coin" />{price}</span>}
      {badge && <em>{badge}</em>}
    </button>
  );
}

function Header({ title, coins, onClose }) {
  return (
    <div className="shop-head">
      <h2>{title}</h2>
      <span className="pill shop-coins"><span className="coin" /><b>{coins.toLocaleString()}</b> 벨</span>
      <button type="button" className="btn shop-x" onClick={onClose}>닫기</button>
    </div>
  );
}

// 편집샵(사기·팔기·입어 보기) · 옷장(입기)
function Clothes({ engine, player, wardrobe }) {
  const [tab, setTab] = useState(wardrobe ? 'wear' : 'buy');
  const [slot, setSlot] = useState('top');
  const [sel, setSel] = useState(null);
  const look = normalizeLook(player.look), inv = player.inventory || {};
  const owned = (id) => isFree(id) || (inv[id] || 0) > 0;
  const list = useMemo(() => {
    if (tab === 'buy') return itemsOf(slot);
    const mine = itemsOf(slot).filter((it) => (inv[it.id] || 0) > 0);
    return tab === 'wear' ? [FREE_ITEMS[slot], ...(slot === 'hat' ? [ITEMS.straw] : []), ...mine.filter((it) => it.id !== 'straw')] : mine;
  }, [tab, slot, inv]);
  useEffect(() => { setSel(null); engine.previewLook({}); }, [tab, slot, engine]);
  const pick = (it) => { setSel(it); engine.previewLook({ [slot]: it.id }); };
  const it = sel;
  let action = null;
  if (it) {
    if (tab === 'buy') action = owned(it.id) && !isFree(it.id)
      ? <button type="button" className="btn big" onClick={() => engine.buy(it.id)}>하나 더 사기 · {it.price}벨</button>
      : <button type="button" className="btn big green" disabled={player.coins < it.price} onClick={() => engine.buy(it.id)}>{player.coins < it.price ? '벨이 모자라요' : `사기 · ${it.price}벨`}</button>;
    if (tab === 'sell') action = <button type="button" className="btn big green" onClick={() => engine.sell(it.id).then(() => setSel(null))}>팔기 · +{sellPrice(it)}벨</button>;
    if (tab === 'wear' || (tab === 'buy' && owned(it.id))) {
      const wearing = look[slot] === it.id;
      action = <>{action}<button type="button" className="btn big green" disabled={wearing} onClick={() => engine.changeLook({ [slot]: it.id }, 'wear')}>{wearing ? '입고 있어요' : '입기'}</button></>;
    }
  }
  return (
    <>
      {!wardrobe && (
        <div className="shop-tabs">
          {[['buy', '사기'], ['sell', '팔기'], ['wear', '갈아입기']].map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{t}</button>)}
        </div>
      )}
      <div className="shop-tabs small">
        {SLOTS.map(([k, t]) => <button key={k} type="button" className={`chip${slot === k ? ' on' : ''}`} onClick={() => setSlot(k)}>{t}</button>)}
      </div>
      <div className="item-grid">
        {list.length ? list.map((x) => (
          <Card key={x.id} it={x} sel={sel?.id === x.id} onClick={() => pick(x)}
            colors={x.id === 'tee' ? [look.shirt] : x.id === 'pants' ? [look.pants] : undefined}
            price={tab === 'buy' ? x.price : tab === 'sell' ? sellPrice(x) : undefined}
            badge={look[slot] === x.id ? '입는 중' : (inv[x.id] || 0) > 0 && tab !== 'wear' ? `${inv[x.id]}벌` : null} />
        )) : <p className="shop-empty">{tab === 'sell' ? '팔 수 있는 옷이 없어요' : '아직 가진 옷이 없어요. 편집샵에서 사 보세요!'}</p>}
      </div>
      <div className="shop-foot">{it ? <><span className="shop-sel">{it.name}</span>{action}</> : <span className="shop-hint">{tab === 'buy' ? '옷을 누르면 입어 볼 수 있어요' : tab === 'sell' ? '반값에 사 드려요 (입고 있는 옷은 못 팔아요)' : '갈아입을 옷을 골라요'}</span>}</div>
    </>
  );
}

// 성형외과: 눈·입·눈썹·볼
const PART_NAME = { eyes: '눈', mouth: '입', brows: '눈썹', cheek: '볼' };
function Clinic({ engine, player }) {
  const look = normalizeLook(player.look);
  const [draft, setDraft] = useState({ eyes: look.eyes, mouth: look.mouth, brows: look.brows, cheek: look.cheek });
  const changed = Object.keys(draft).some((k) => draft[k] !== look[k]);
  const price = changed ? SERVICES.face.price : 0;
  const set = (k, v) => { const d = { ...draft, [k]: v }; setDraft(d); engine.previewLook(d); };
  return (
    <>
      <p className="shop-desc">거울을 보며 골라요. 마음에 들면 결정! (한 번에 {SERVICES.face.price}벨)</p>
      {Object.entries(FACES).map(([part, opts]) => (
        <div className="opt" key={part}><span>{PART_NAME[part]}</span>
          <div className="chips">{opts.map((o) => <button key={o.id} type="button" className={`chip${draft[part] === o.id ? ' on' : ''}`} onClick={() => set(part, o.id)}>{o.name}</button>)}</div>
        </div>
      ))}
      <div className="shop-foot">
        <button type="button" className="btn" onClick={() => { const d = { eyes: look.eyes, mouth: look.mouth, brows: look.brows, cheek: look.cheek }; setDraft(d); engine.previewLook(d); }}>처음대로</button>
        <button type="button" className="btn big green" disabled={!changed || player.coins < price} onClick={() => engine.changeLook(draft, 'clinic')}>
          {!changed ? '바뀐 게 없어요' : player.coins < price ? '벨이 모자라요' : `이 얼굴로 결정 · ${price}벨`}
        </button>
      </div>
    </>
  );
}

// 미용실: 사람은 머리 모양·색, 동물은 털색
function Salon({ engine, player }) {
  const look = normalizeLook(player.look), human = look.type === 'human';
  const colorKey = human ? 'hair' : 'fur';
  const [draft, setDraft] = useState(human ? { hairStyle: look.hairStyle, hair: look.hair } : { fur: look.fur });
  let price = 0;
  if (human && draft.hairStyle !== look.hairStyle) price += SERVICES.hair.price;
  if (draft[colorKey] !== look[colorKey]) price += SERVICES.dye.price;
  const set = (k, v) => { const d = { ...draft, [k]: v }; setDraft(d); engine.previewLook(d); };
  return (
    <>
      <p className="shop-desc">{human ? `머리 모양 ${SERVICES.hair.price}벨 · 색 ${SERVICES.dye.price}벨` : `털색 바꾸기 ${SERVICES.dye.price}벨`}</p>
      {human && (
        <div className="opt"><span>모양</span>
          <div className="chips">{HAIR_STYLES.map((h) => <button key={h.id} type="button" className={`chip${draft.hairStyle === h.id ? ' on' : ''}`} onClick={() => set('hairStyle', h.id)}>{h.name}</button>)}</div>
        </div>
      )}
      <div className="opt"><span>{human ? '색' : '털색'}</span>
        <div className="chips">{(human ? CATALOG.hairColors : CATALOG.furColors).map((c) => <button key={c} type="button" className={`chip${draft[colorKey] === c ? ' on' : ''}`} onClick={() => set(colorKey, c)}><i style={{ background: c }} /></button>)}</div>
      </div>
      <div className="shop-foot">
        <button type="button" className="btn" onClick={() => { const d = human ? { hairStyle: look.hairStyle, hair: look.hair } : { fur: look.fur }; setDraft(d); engine.previewLook(d); }}>처음대로</button>
        <button type="button" className="btn big green" disabled={!price || player.coins < price} onClick={() => engine.changeLook(draft, 'salon')}>
          {!price ? '바뀐 게 없어요' : player.coins < price ? '벨이 모자라요' : `이 머리로 결정 · ${price}벨`}
        </button>
      </div>
    </>
  );
}

// 가구점: 사기·팔기
function Furniture({ engine, player }) {
  const [tab, setTab] = useState('buy');
  const [sel, setSel] = useState(null);
  const inv = player.inventory || {}, house = player.house || [];
  const placed = (id) => house.filter((h) => h.itemId === id).length;
  const list = tab === 'buy' ? itemsOf('furniture') : itemsOf('furniture').filter((it) => (inv[it.id] || 0) > 0);
  return (
    <>
      <div className="shop-tabs">{[['buy', '사기'], ['sell', '팔기']].map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} onClick={() => { setTab(k); setSel(null); }}>{t}</button>)}</div>
      <div className="item-grid">
        {list.length ? list.map((x) => (
          <Card key={x.id} it={x} sel={sel?.id === x.id} onClick={() => setSel(x)} price={tab === 'buy' ? x.price : sellPrice(x)}
            badge={(inv[x.id] || 0) > 0 ? `${inv[x.id]}개${placed(x.id) ? ` · ${placed(x.id)}개 놓음` : ''}` : null} />
        )) : <p className="shop-empty">팔 수 있는 가구가 없어요</p>}
      </div>
      <div className="shop-foot">
        {sel ? (tab === 'buy'
          ? <><span className="shop-sel">{sel.name}</span><button type="button" className="btn big green" disabled={player.coins < sel.price} onClick={() => engine.buy(sel.id)}>{player.coins < sel.price ? '벨이 모자라요' : `사기 · ${sel.price}벨`}</button></>
          : <><span className="shop-sel">{sel.name}</span><button type="button" className="btn big green" disabled={(inv[sel.id] || 0) - placed(sel.id) <= 0} onClick={() => engine.sell(sel.id).then(() => setSel(null))}>{(inv[sel.id] || 0) - placed(sel.id) <= 0 ? '집에 놓여 있어요' : `팔기 · +${sellPrice(sel)}벨`}</button></>)
          : <span className="shop-hint">{tab === 'buy' ? '산 가구는 북촌 내 집에 놓을 수 있어요' : '집에 놓인 가구는 먼저 치워야 팔 수 있어요'}</span>}
      </div>
    </>
  );
}

// 내 집: 가진 가구 놓기
function HomeEdit({ engine, player }) {
  const inv = player.inventory || {}, house = player.house || [];
  const mine = itemsOf('furniture').filter((it) => (inv[it.id] || 0) > 0);
  return (
    <>
      <p className="shop-desc">놓을 가구를 고르면 내 앞에 나타나요. E 놓기 · R 돌리기 · 놓인 가구 앞에서 E로 옮기기</p>
      <div className="item-grid">
        {mine.length ? mine.map((x) => {
          const left = (inv[x.id] || 0) - house.filter((h) => h.itemId === x.id).length;
          return <Card key={x.id} it={x} onClick={() => left > 0 && engine.startPlacing(x.id)} badge={left > 0 ? `${left}개 놓을 수 있어요` : '다 놓았어요'} />;
        }) : <p className="shop-empty">가진 가구가 없어요. 논현동 가구점에서 사 오세요!</p>}
      </div>
    </>
  );
}

const TITLES = { boutique: '👕 성수 편집샵', wardrobe: '🚪 옷장', clinic: '💗 뷰티 성형외과', salon: '✂️ 홍대 헤어살롱', furniture: '🛋️ 논현 가구점', homeEdit: '🛋️ 가구 배치' };

export default function ShopPanel({ engine }) {
  const shop = useUi((s) => s.shop);
  const player = useUi((s) => s.player);
  if (!shop || !player || !engine) return null;
  const close = () => engine.closeShop();
  const P = { boutique: Clothes, wardrobe: Clothes, clinic: Clinic, salon: Salon, furniture: Furniture, homeEdit: HomeEdit }[shop.kind];
  return (
    <div id="shopPanel" className={`panel shop-${shop.kind}`}>
      <Header title={TITLES[shop.kind]} coins={player.coins} onClose={close} />
      <P engine={engine} player={player} wardrobe={shop.kind === 'wardrobe'} />
    </div>
  );
}
