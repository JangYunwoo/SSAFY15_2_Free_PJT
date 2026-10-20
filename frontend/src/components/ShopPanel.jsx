import { useEffect, useMemo, useState } from 'react';
import { useUi } from '../game/ui.js';
import CATALOG, { ITEMS, itemsOf, isFree, SERVICES, FACES, HAIR_STYLES } from '../data/catalog.js';
import { normalizeLook } from '../game/character.js';
import { MarketBuy, MyWorks, Earnings } from './MarketTabs.jsx';
import CreatorStudio from './CreatorStudio.jsx';
import ServerMarket from './ServerMarket.jsx';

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

// 창작물 판매 탭 (편집샵·가구점 공통): 주민 작품 사기 · 내 작품 올리기 · 판매 수익
const MARKET_TABS = [['market', '주민 작품'], ['mine', '내 작품'], ['earn', '판매 수익']];
function MarketTab({ tab, ...p }) {
  const account = useUi((s) => s.account);
  if (account) return <ServerMarket key={`${p.player.id}:${tab}`} tab={tab} {...p} />;
  if (tab === 'market') return <MarketBuy {...p} />;
  if (tab === 'mine') return <MyWorks {...p} />;
  return <Earnings {...p} />;
}

// 편집샵(사기·주민 작품·내 작품·판매 수익·갈아입기) · 옷장(입기)
function Clothes({ engine, player, wardrobe, openStudio, startTab }) {
  const account = useUi((s) => s.account);
  const [tab, setTab] = useState(wardrobe ? 'wear' : startTab || (account ? 'market' : 'buy'));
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
    if (tab === 'wear' || (tab === 'buy' && owned(it.id))) {
      const wearing = look[slot] === it.id;
      action = <>{action}<button type="button" className="btn big green" disabled={wearing} onClick={() => engine.changeLook({ [slot]: it.id }, 'wear')}>{wearing ? '입고 있어요' : '입기'}</button></>;
    }
  }
  return (
    <>
      {!wardrobe && (
        <div className="shop-tabs">
          {[...(!account ? [['buy', '기본 상품']] : []), ...MARKET_TABS, ['wear', '갈아입기']].map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{t}</button>)}
        </div>
      )}
      {MARKET_TABS.some(([k]) => k === tab) ? <MarketTab tab={tab} engine={engine} player={player} kind="top" onNew={() => openStudio('top')} /> : <>
      <div className="shop-tabs small">
        {SLOTS.map(([k, t]) => <button key={k} type="button" className={`chip${slot === k ? ' on' : ''}`} onClick={() => setSlot(k)}>{t}</button>)}
      </div>
      <div className="item-grid">
        {list.length ? list.map((x) => (
          <Card key={x.id} it={x} sel={sel?.id === x.id} onClick={() => pick(x)}
            colors={x.id === 'tee' ? [look.shirt] : x.id === 'pants' ? [look.pants] : undefined}
            price={tab === 'buy' ? x.price : undefined}
            badge={look[slot] === x.id ? '입는 중' : (inv[x.id] || 0) > 0 && tab !== 'wear' ? `${inv[x.id]}벌` : null} />
        )) : <p className="shop-empty">아직 가진 옷이 없어요. 편집샵에서 사 보세요!</p>}
      </div>
      <div className="shop-foot">{it ? <><span className="shop-sel">{it.name}</span>{action}</> : <span className="shop-hint">{tab === 'buy' ? '옷을 누르면 입어 볼 수 있어요' : '갈아입을 옷을 골라요'}</span>}</div>
      </>}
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

// 가구점: 사기 · 주민 작품 · 내 작품 · 판매 수익
function Furniture({ engine, player, openStudio, startTab }) {
  const account = useUi((s) => s.account);
  const [tab, setTab] = useState(startTab || (account ? 'market' : 'buy'));
  const [sel, setSel] = useState(null);
  const inv = player.inventory || {}, house = player.house || [];
  const placed = (id) => house.filter((h) => h.itemId === id).length;
  const list = itemsOf('furniture');
  return (
    <>
      <div className="shop-tabs">{[...(!account ? [['buy', '기본 상품']] : []), ...MARKET_TABS].map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} onClick={() => { setTab(k); setSel(null); }}>{t}</button>)}</div>
      {tab !== 'buy' ? <MarketTab tab={tab} engine={engine} player={player} kind="furniture" onNew={() => openStudio('furniture')} /> : <>
      <div className="item-grid">
        {list.length ? list.map((x) => (
          <Card key={x.id} it={x} sel={sel?.id === x.id} onClick={() => setSel(x)} price={x.price}
            badge={(inv[x.id] || 0) > 0 ? `${inv[x.id]}개${placed(x.id) ? ` · ${placed(x.id)}개 놓음` : ''}` : null} />
        )) : <p className="shop-empty">팔 수 있는 가구가 없어요</p>}
      </div>
      <div className="shop-foot">
        {sel
          ? <><span className="shop-sel">{sel.name}</span><button type="button" className="btn big green" disabled={player.coins < sel.price} onClick={() => engine.buy(sel.id)}>{player.coins < sel.price ? '벨이 모자라요' : `사기 · ${sel.price}벨`}</button></>
          : <span className="shop-hint">산 가구는 종로 내 집에 놓을 수 있어요</span>}
      </div>
      </>}
    </>
  );
}

// 자동차 매장: 주민 작품 · 내 작품 · 판매 수익 (매장이 직접 파는 차는 없음)
function CarDealer({ engine, player, openStudio, startTab }) {
  const [tab, setTab] = useState(startTab || 'market');
  return (
    <>
      <div className="shop-tabs">{MARKET_TABS.map(([k, t]) => <button key={k} type="button" className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{t}</button>)}</div>
      <MarketTab tab={tab} engine={engine} player={player} kind="car" onNew={() => openStudio('car')} />
    </>
  );
}

// 서울섬 부동산 (회원): 분양 목록 · 사기 · 내 집 들어가기 — 가격과 소유는 서버가 정함
const TYPE_NAMES = { STUDIO: '원룸', DELUXE: '투룸', PENTHOUSE: '펜트하우스' };
function Realty({ engine, player }) {
  const [state, setState] = useState({ loading: true, parcels: [], mine: [], error: null });
  const [busy, setBusy] = useState(false);
  const reload = async () => {
    try { const r = await engine.loadHomes(); setState({ loading: false, ...r, error: null }); }
    catch (e) { setState((s) => ({ ...s, loading: false, error: e.message || '목록을 불러오지 못했어요' })); }
  };
  useEffect(() => { reload(); }, []);
  const act = async (fn) => { if (busy) return; setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const spaceOf = (parcelId) => state.mine.find((m) => m.parcelId === parcelId)?.spaceId;
  if (state.loading) return <p className="shop-empty">분양 목록을 불러오는 중이에요…</p>;
  return (
    <>
      <p className="shop-desc">집을 사면 기본 가구가 함께 들어가요. 산 집은 나만 들어가고 꾸밀 수 있어요.</p>
      {state.error && <p className="shop-empty">{state.error} <button type="button" className="btn" onClick={reload}>다시 불러오기</button></p>}
      <div className="realty-list">
        {state.parcels.map((x) => {
          const space = spaceOf(x.parcelId), furniture = Object.values(x.furnitureAllowance || {}).reduce((a, b) => a + b, 0);
          return (
            <div key={x.parcelId} className={`realty-row${x.status === 'MINE' ? ' mine' : ''}`}>
              <span className="item-icon">{x.status === 'MINE' ? '🏡' : x.status === 'SOLD' ? '🔒' : '🏠'}</span>
              <span className="realty-info"><b>{x.name}</b><small>{x.district} · {TYPE_NAMES[x.propertyType] || x.propertyType} · 기본 가구 {furniture}개</small></span>
              {x.status === 'MINE' && space
                ? <button type="button" className="btn green" disabled={busy} onClick={() => act(() => engine.enterHome(space))}>들어가기</button>
                : x.status === 'AVAILABLE'
                  ? <button type="button" className="btn green" disabled={busy || player.coins < x.price} onClick={() => act(async () => { await engine.buyHome(x.parcelId); await reload(); })}><i className="coin" />{x.price.toLocaleString()}{player.coins < x.price ? ' · 벨 부족' : ' · 사기'}</button>
                  : <span className="realty-sold">{x.status === 'SOLD' ? '팔림' : '분양 중지'}</span>}
            </div>
          );
        })}
      </div>
    </>
  );
}

// 내 집: 가진 가구 놓기 (회원 집은 그 집의 기본 가구 개수만큼)
function HomeEdit({ engine, player }) {
  const home = useUi((s) => s.home);
  const inv = home ? home.allowance : player.inventory || {}, house = home ? engine.homeLayout() : player.house || [];
  const mine = itemsOf('furniture').filter((it) => (inv[it.id] || 0) > 0);
  return (
    <>
      <p className="shop-desc">놓을 가구를 고르면 내 앞에 나타나요. E 놓기 · R 돌리기 · 놓인 가구 앞에서 E로 옮기기</p>
      <div className="item-grid">
        {mine.length ? mine.map((x) => {
          const left = (inv[x.id] || 0) - house.filter((h) => h.itemId === x.id).length;
          return <Card key={x.id} it={x} onClick={() => left > 0 && engine.startPlacing(x.id)} badge={left > 0 ? `${left}개 놓을 수 있어요` : '다 놓았어요'} />;
        }) : <p className="shop-empty">{home ? '이 집에는 놓을 수 있는 가구가 없어요' : '가진 가구가 없어요. 논현동 가구점에서 사 오세요!'}</p>}
      </div>
    </>
  );
}

const TITLES = { cardealer: '🚗 부릉부릉 자동차 매장', boutique: '👕 성수 편집샵', wardrobe: '🚪 옷장', clinic: '💗 뷰티 성형외과', salon: '✂️ 홍대 헤어살롱', furniture: '🛋️ 논현 가구점', homeEdit: '🛋️ 가구 배치', realty: '🏠 서울섬 부동산' };

export default function ShopPanel({ engine }) {
  const shop = useUi((s) => s.shop);
  const player = useUi((s) => s.player);
  const account = useUi((s) => s.account);
  const [studio, setStudio] = useState(null); // 작업실에서 만드는 종류 (top | furniture)
  const [again, setAgain] = useState(0);       // 올린 뒤 '내 작품' 탭으로 새로 엶
  useEffect(() => { if (!shop) { setStudio(null); setAgain(0); } }, [shop]);
  if (!shop || !player || !engine) return null;
  const close = () => engine.closeShop();
  const P = { boutique: Clothes, wardrobe: Clothes, clinic: Clinic, salon: Salon, furniture: Furniture, homeEdit: HomeEdit, cardealer: CarDealer, realty: Realty }[shop.kind];
  return (
    <>
      <div id="shopPanel" className={`panel shop-${shop.kind}`} role="dialog" aria-label={TITLES[shop.kind]} onKeyDownCapture={(e) => { if (e.key === 'Escape' && !e.target.closest('dialog[open]')) { e.preventDefault(); e.stopPropagation(); close(); } }}>
        <Header title={TITLES[shop.kind]} coins={player.coins} onClose={close} />
        <P key={`${shop.kind}:${shop.market ? 'market' : 'shop'}:${again}`} engine={engine} player={player} wardrobe={shop.kind === 'wardrobe'} openStudio={setStudio} startTab={again ? 'mine' : shop.market ? 'market' : undefined} />
      </div>
      {studio && <CreatorStudio kind={studio} player={player} engine={engine} onClose={() => setStudio(null)} onDone={() => { setStudio(null); setAgain((n) => n + 1); }} />}
    </>
  );
}
