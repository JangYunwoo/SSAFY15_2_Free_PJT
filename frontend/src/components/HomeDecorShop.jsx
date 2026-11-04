import { useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { HOME_RULES, HOUSE_STYLES, ROOF_COLORS, WALL_COLORS, houseStyle } from '../game/homeSites.js';
import { HouseSwatch, StyleChips, ColorChips, customSwatch } from './RealtyShop.jsx';
import { DECOR, STAIRS_MIN_LEVEL, colored, decorImage, decorPatch, patternKey, patternOf } from '../game/homeDecor.js';
import { ITEMS, furnitureImage, soldAt } from '../data/catalog.js';
import FurniturePreview, { keepFurniturePanelSize } from './FurniturePreview.jsx';

// 🎨 논현 홈데코 (논현 가구점 서쪽 길 건너 · 페인트공 코코에게 말 걸면 열림, ui.shop.kind 'homedecor')
//  외관: 내 단독주택 모양 · 지붕 · 벽 색 (색칠비 shared/home-sites.json recolorFee · engine.recolorHome) — 지은 뒤 외관 바꾸기는 여기서만 (부동산은 처음 지을 때 고르기 · 옮기기)
//  벽지 · 바닥: 내 집을 고르고 → 추천 색 · 직접 고른 색 · 무늬 → 냥을 내고 칠하기 (shared/home-decor.json · engine.paintHome) — 기본으로 되돌리기는 무료
//  문 · 계단: 실내 입구 문 · 계단 모양 (무늬만 · 하나씩 따로 팖 · 계단은 2층집부터) — 무늬 그림은 public/textures/homedecor (homeDecor.js)
//  창문: 벽에 거는 가구 (shared/items.json shop 'homedecor') — 사면 가구 보관함에 들어가고 내 집 [가구 배치]에서 원하는 벽에 검 (engine.buy · 가구점에서는 안 팖)
//  내 방 미리보기: 벽지 · 바닥 · 문 · 계단 탭에서는 게임 화면이 고른 집을 본뜬 방으로 바뀌고 고른 색 · 무늬가 바로 칠해짐 (engine.decorRoom · decorTryRoom.js)
//  값 · 소유는 서버가 정함. 결과 안내(토스트) · 냥 잔액은 engine(homeResult) 이 맞춤
const num = (n) => (Number(n) || 0).toLocaleString();
const hexOk = (c) => /^#[0-9a-f]{6}$/.test(c || '');
// 실내를 칠할 수 있는 집: 실내 공간이 있는 · 쓸 수 있는 · 다 지은 집 (텃밭 제외 — 서버와 같은 조건)
const paintable = (m) => m.spaceId && m.status === 'ACTIVE' && m.propertyClass !== 'FARM' && (!m.developmentStage || m.developmentStage === 'BUILT');
const TABS = [['look', '🏠 외관'], ['wallpaper', '🎨 벽지'], ['floor', '🪵 바닥'], ['door', '🚪 문'], ['stairs', '🪜 계단'], ['window', '🪟 창문']];
const WINDOWS = soldAt('homedecor');
const PART = {
  wallpaper: { name: '벽지', base: '기본 벽', colors: [], ...DECOR.wallpaper },
  floor: { name: '바닥', base: '기본 바닥', colors: [], ...DECOR.floor },
  door: { name: '문', base: '기본 나무 문', colors: [], ...DECOR.door },
  stairs: { name: '계단', base: '기본 나무 계단', colors: [], ...DECOR.stairs },
};
const hasStairs = (h) => (h.homeLevel || 1) >= STAIRS_MIN_LEVEL;

export default function HomeDecorShop({ engine, player }) {
  const account = useUi((s) => s.account);
  if (!account) return <p className="shop-empty">집 꾸미기는 로그인한 주민만 할 수 있어요. 시작 화면에서 로그인해 주세요.</p>;
  return <Decor engine={engine} player={player} />;
}

function Decor({ engine, player }) {
  const [tab, setTab] = useState('look');
  const [state, setState] = useState({ loading: true, mine: [], error: null });
  const load = async () => {
    try {
      const { mine } = await engine.loadHomes();
      setState({ loading: false, mine, error: null });
    } catch (e) { setState((s) => ({ ...s, loading: false, error: e.message || '내 집 목록을 불러오지 못했어요' })); }
  };
  useEffect(() => { load(); }, []);
  // 내 방 미리보기는 외관 · 창문 탭 · 가게 판을 닫을 때 끔 (벽지 ↔ 바닥 탭을 오갈 때는 방을 그대로 두고 칠만 바꿈)
  useEffect(() => { if (tab === 'look' || tab === 'window') void engine.decorRoom(null); }, [engine, tab]);
  useEffect(() => () => void engine.decorRoom(null), [engine]);
  let body;
  if (state.loading) body = <p className="shop-empty">내 집 목록을 불러오는 중이에요…</p>;
  else if (state.error) body = <p className="shop-empty">{state.error} <button type="button" className="btn" onClick={load}>다시 불러오기</button></p>;
  else if (tab === 'window') body = <WindowTab engine={engine} player={player} />;
  else if (tab === 'look') body = <LookTab engine={engine} player={player} house={state.mine.find((m) => m.homeSite)} reload={load} />;
  else body = <PaintTab key={tab} engine={engine} player={player} part={tab} homes={state.mine.filter(paintable)}
    onPainted={(spaceId, patch) => setState((s) => ({ ...s, mine: s.mine.map((h) => h.spaceId === spaceId ? { ...h, ...patch } : h) }))} reload={load} />;
  return (
    <div className="homedecor">
      <div className="shop-tabs" role="tablist" aria-label="꾸밀 곳">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`chip${tab === id ? ' on' : ''}`}
          onClick={() => { sfx.click(); setTab(id); }}>{label}</button>)}
      </div>
      {body}
    </div>
  );
}

// 외관: 배치형 단독주택 (한 사람당 한 채) — 자리를 정한 집만 (색칠은 놓인 자리 그대로 HomeSiteService.place)
function LookTab({ engine, player, house, reload }) {
  const placement = house?.placement || null;
  const [look, setLook] = useState(() => placement
    ? { style: houseStyle(placement.style), roof: placement.roof, wall: placement.wall }
    : { style: HOUSE_STYLES[0].id, roof: ROOF_COLORS[0].id, wall: WALL_COLORS[0].id });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (placement) setLook({ style: houseStyle(placement.style), roof: placement.roof, wall: placement.wall }); }, [house?.propertyId, placement?.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!house) return <p className="shop-empty">꾸밀 단독주택이 없어요. 성북구 동글서울 부동산에서 단독주택을 사서 섬에 지어 보세요!</p>;
  if (!placement) return <p className="shop-empty">{house.name}은 아직 섬에 자리를 정하지 않았어요. 동글서울 부동산의 [내 부동산]에서 자리를 먼저 정해 주세요.</p>;
  const fee = HOME_RULES.recolorFee, changed = look.style !== houseStyle(placement.style) || look.roof !== placement.roof || look.wall !== placement.wall;
  const apply = async () => {
    if (busy) return;
    setBusy(true);
    try { const r = await engine.recolorHome(house.propertyId, placement, look); if (r?.ok) await reload(); }
    finally { setBusy(false); }
  };
  return <>
    <p className="shop-desc">섬에 지은 내 단독주택의 모양 · 지붕 · 벽 색을 바꿔요. [아무 색]을 누르면 원하는 색을 마음대로 고를 수 있어요. 한 번 바꿀 때 {num(fee)}냥이고, 섬의 모두가 새 모습을 봐요.</p>
    <div className="realty-row home-build">
      <HouseSwatch style={look.style} roof={look.roof} wall={look.wall} />
      <span className="realty-info">
        <b>{house.name}</b>
        <StyleChips look={look} disabled={busy} onPick={(style) => setLook((l) => ({ ...l, style }))} />
        <ColorChips label="지붕" colors={ROOF_COLORS} value={look.roof} disabled={busy} onPick={(roof) => setLook((l) => ({ ...l, roof }))} />
        <ColorChips label="벽" colors={WALL_COLORS} value={look.wall} disabled={busy} onPick={(wall) => setLook((l) => ({ ...l, wall }))} />
      </span>
    </div>
    <div className="shop-foot">
      {changed && <button type="button" className="btn" disabled={busy} onClick={() => setLook({ style: houseStyle(placement.style), roof: placement.roof, wall: placement.wall })}>되돌리기</button>}
      <button type="button" className="btn big green" disabled={busy || !changed || house.status !== 'ACTIVE' || player.coins < fee} onClick={apply}>
        {busy ? '칠하는 중…' : !changed ? '지금 외관이에요' : player.coins < fee ? '냥이 모자라요' : <><i className="coin" />{num(fee)} · 외관 바꾸기</>}
      </button>
    </div>
  </>;
}

// 벽지 · 바닥 · 문 · 계단: 내 집 고르기 → 미리보기 방 → 색 · 무늬 고르기 → 바꾸기 (같은 종류는 하나만 — 무늬를 바르면 색은 지워짐)
function PaintTab({ engine, player, part, homes, onPainted, reload }) {
  const P = PART[part], pk = patternKey(part), withColor = colored(part);
  const [spaceId, setSpaceId] = useState(null);
  const [pick, setPick] = useState(null); // { color, pattern } · null 이면 지금 그대로
  const [busy, setBusy] = useState(false);
  const [roomError, setRoomError] = useState('');
  const home = homes.find((h) => h.spaceId === spaceId) || homes[0];
  const current = home && { color: withColor ? home[part] || null : null, pattern: home[pk] || null }, sel = pick || current;
  // 미리보기: 지금 고른 쪽만 바꾸고 나머지는 그 집 지금 모습 그대로
  const look = home && Object.fromEntries(['wallpaper', 'floor', 'door', 'stairs'].map((k) => [k, k === part ? sel : { color: colored(k) ? home[k] || null : null, pattern: home[patternKey(k)] || null }]));
  const lookKey = JSON.stringify(look);
  useEffect(() => {
    if (!home) return;
    let live = true;
    void engine.decorRoom({ spaceId: home.spaceId, look: JSON.parse(lookKey), part }).then((r) => { if (live) setRoomError(r?.ok === false && r.message ? r.message : ''); });
    return () => { live = false; };
  }, [engine, home?.spaceId, lookKey, part]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!homes.length) return <p className="shop-empty">{P.name}를 꾸밀 집이 없어요. 성북구 동글서울 부동산에서 집을 먼저 마련해 주세요!</p>;
  const pat = patternOf(part, sel.pattern), noStairs = part === 'stairs' && !hasStairs(home);
  const same = sel.color === current.color && sel.pattern === current.pattern, plain = !sel.color && !sel.pattern;
  const price = pat ? pat.price : sel.color ? P.price : 0, poor = player.coins < price;
  const nameOf = (s) => patternOf(part, s.pattern)?.name || P.colors.find((c) => c.hex === s.color)?.name || s.color || P.base;
  const paint = async (next) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await engine.paintHome(home.spaceId, part, next.color, next.pattern);
      if (r.ok) { setPick(null); onPainted(home.spaceId, decorPatch(part, r)); }
      else if (r.code === 'SPACE_NOT_FOUND') reload();
    } finally { setBusy(false); }
  };
  const custom = withColor && hexOk(sel.color) && !P.colors.some((c) => c.hex === sel.color);
  const chipSwatch = (h) => {
    const hp = patternOf(part, h[pk]);
    if (hp) return { backgroundImage: `url(${decorImage(hp.png)})`, backgroundColor: hp.swatch };
    return withColor && h[part] ? { background: h[part] } : null;
  };
  const what = { wallpaper: '실내 벽지 색이나 무늬를', floor: '실내 바닥 색이나 무늬를', door: '입구 문(안쪽) 모양을', stairs: '2층으로 오르는 계단 모양을' }[part];
  return <>
    <p className="shop-desc">
      내 집 {what} 바꿔요. {withColor && <>색은 한 번 칠할 때 {num(P.price)}냥, </>}무늬는 무늬마다 값이 달라요. 놀러 온 주민도 새 {P.name}를 봐요. {P.base}으로 되돌리는 건 무료예요.
      {part === 'door' && ' 드나드는 건 지금처럼 문 앞 발판에서 해요.'}
    </p>
    <div className="shop-tabs" role="radiogroup" aria-label={`${P.name}를 꾸밀 집`}>
      {homes.map((h) => { const sw = chipSwatch(h); return <button key={h.spaceId} type="button" role="radio" aria-checked={h.spaceId === home.spaceId}
        className={`chip decor-home${h.spaceId === home.spaceId ? ' on' : ''}`} onClick={() => { sfx.click(); setSpaceId(h.spaceId); setPick(null); }}>
        <i className={sw ? '' : 'plain'} style={sw || undefined} />{h.name}</button>; })}
    </div>
    <p className="decor-now"><b>{nameOf(sel)}</b>{same ? ` · 지금 ${P.name}` : ' · 칠해 보는 중'}</p>
    <p className="shop-hint">게임 화면에 {home.name}이 보여요. 화면을 끌면 방 안을 둘러볼 수 있어요. 사기 전에는 저장되지 않아요.</p>
    {roomError && <p role="alert">{roomError}</p>}
    {noStairs && <p className="shop-empty">{home.name}에는 계단이 없어요. 계단은 {STAIRS_MIN_LEVEL}단계 2층집부터 있어요 (동글서울 부동산에서 집 넓히기).</p>}
    {withColor && <div className="shop-tabs decor-colors" role="radiogroup" aria-label={`${P.name} 색`}>
      {P.colors.map((c) => <button key={c.id} type="button" role="radio" aria-checked={sel.color === c.hex} title={c.name} aria-label={c.name}
        className={`chip${sel.color === c.hex ? ' on' : ''}`} disabled={busy} onClick={() => { sfx.click(); setPick({ color: c.hex, pattern: null }); }}><i style={{ background: c.hex }} /></button>)}
      {/* 직접 고르기: 아무 색 (#rrggbb) — 무지개 테 · 추천 색이 아니면 가운데가 그 색 */}
      <label className={`chip decor-custom${custom ? ' on' : ''}${busy ? ' off' : ''}`} title="원하는 색 직접 고르기">
        <i style={{ background: customSwatch(custom && sel.color) }} />아무 색
        <input type="color" aria-label={`${P.name} 색 직접 고르기`} value={hexOk(sel.color) ? sel.color : P.colors[0].hex} disabled={busy}
          onChange={(e) => setPick({ color: e.target.value.toLowerCase(), pattern: null })} />
      </label>
    </div>}
    <div className="shop-tabs decor-patterns" role="radiogroup" aria-label={`${P.name} 무늬`}>
      {P.patterns.map((p) => <button key={p.id} type="button" role="radio" aria-checked={sel.pattern === p.id} title={p.name}
        className={`chip decor-pattern decor-${part}${sel.pattern === p.id ? ' on' : ''}`} disabled={busy || noStairs} onClick={() => { sfx.click(); setPick({ color: null, pattern: p.id }); }}>
        <i style={{ backgroundImage: `url(${decorImage(p.png)})`, backgroundColor: p.swatch }} />
        <span>{p.name}<small><i className="coin" />{num(p.price)}</small></span>
      </button>)}
    </div>
    <div className="shop-foot">
      {(current.color || current.pattern) && <button type="button" className="btn" disabled={busy} onClick={() => paint({ color: null, pattern: null })}>{P.base}으로 (무료)</button>}
      <button type="button" className="btn big green" disabled={busy || same || plain || poor || (noStairs && !!sel.pattern)} onClick={() => paint(sel)}>
        {busy ? '바꾸는 중…' : same ? `지금 ${P.name}예요` : plain ? `${P.name}를 골라 주세요` : poor ? '냥이 모자라요' : <><i className="coin" />{num(price)} · {P.name} {sel.color ? '칠하기' : '바꾸기'}</>}
      </button>
    </div>
  </>;
}

// 창문: 벽에 거는 가구 — 고르면 아래 미리보기에서 돌려 보고, 사면 가구 보관함으로 (같은 창문 여러 개 가능 · 걸기는 내 집 [가구 배치])
function WindowTab({ engine, player }) {
  const [selected, setSelected] = useState(WINDOWS[0]?.id || null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!player.customReady) return <p className="shop-empty">꾸미기 정보를 불러와야 살 수 있어요. <button type="button" className="btn" onClick={() => engine.refreshCustomization()}>다시 불러오기</button></p>;
  const item = ITEMS[selected], count = player.inventory[selected] || 0, poor = !!item && player.coins < item.price;
  const buy = async () => {
    if (busy) return;
    setBusy(true); setMessage('');
    try { const r = await engine.buy(selected); if (r?.ok === false) setMessage(r.message); }
    catch (e) { setMessage(e.message); }
    finally { setBusy(false); }
  };
  return <>
    <p className="shop-desc">벽에 거는 창문이에요. 사면 가구 보관함에 들어가고, 내 집 [가구 배치]에서 네 벽 중 원하는 곳에 걸어요. 같은 창문을 여러 개 살 수 있어요.</p>
    <div className="item-grid">{WINDOWS.map((it) => <button key={it.id} type="button" className={`item-card${selected === it.id ? ' sel' : ''}`}
      onClick={(event) => { keepFurniturePanelSize(event); sfx.click(); setSelected(it.id); }}>
      <span className="item-icon"><img src={furnitureImage(it)} alt="" draggable={false} /></span><b>{it.name}</b><span>{num(it.price)}냥</span>
      <em>{player.inventory[it.id] ? `${player.inventory[it.id]}개 보유` : '미보유'}</em>
    </button>)}</div>
    {item && <FurniturePreview itemId={selected} />}
    {item && <div className="shop-foot"><b>{item.name}</b>
      <button type="button" className="btn big green" disabled={busy || poor} onClick={buy}>
        {busy ? '사는 중…' : poor ? '냥이 모자라요' : <><i className="coin" />{num(item.price)} · {count ? '하나 더 사기' : '사기'}</>}
      </button>
    </div>}
    {message && <p role="alert">{message}</p>}
  </>;
}
