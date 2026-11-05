import { useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { isDecoratableHome } from '../game/housing.js';
import { sfx } from '../game/sfx.js';
import { HOME_RULES, HOUSE_STYLES, ROOF_COLORS, WALL_COLORS, houseStyle } from '../game/homeSites.js';
import { HouseSwatch, StyleChips, ColorChips, customSwatch } from './RealtyShop.jsx';
import { DECOR, STAIRS_MIN_LEVEL, colored, decorImage, decorPatch, patternKey, patternOf } from '../game/homeDecor.js';
import { ITEMS, furnitureImage, soldAt } from '../data/catalog.js';
import FurniturePreview, { keepFurniturePanelSize } from './FurniturePreview.jsx';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { englishContent, localizeItemName } from '../i18n/content.js';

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
const paintable = isDecoratableHome;
const TABS = [['look', 'shopDecorTabLook'], ['wallpaper', 'shopDecorTabWallpaper'], ['floor', 'shopDecorTabFloor'], ['door', 'shopDecorTabDoor'], ['stairs', 'shopDecorTabStairs'], ['window', 'shopDecorTabWindow']];
const WINDOWS = soldAt('homedecor');
// 부위 이름 · 기본 모습 · 설명은 번역 키 (name · base · what)
const PART = {
  wallpaper: { name: 'shopDecorPartWallpaper', base: 'shopDecorBaseWallpaper', what: 'shopDecorWhatWallpaper', colors: [], ...DECOR.wallpaper },
  floor: { name: 'shopDecorPartFloor', base: 'shopDecorBaseFloor', what: 'shopDecorWhatFloor', colors: [], ...DECOR.floor },
  door: { name: 'shopDecorPartDoor', base: 'shopDecorBaseDoor', what: 'shopDecorWhatDoor', colors: [], ...DECOR.door },
  stairs: { name: 'shopDecorPartStairs', base: 'shopDecorBaseStairs', what: 'shopDecorWhatStairs', colors: [], ...DECOR.stairs },
};
const hasStairs = (h) => (h.homeLevel || 1) >= STAIRS_MIN_LEVEL;
// 색 · 무늬 이름 (shared/home-decor.json 은 한국어 — 영어는 id 로)
const decorName = (entry, language) => englishContent(entry.name, { language, code: entry.id, fallback: 'Style' });

export default function HomeDecorShop({ engine, player }) {
  const { t } = useI18n();
  const account = useUi((s) => s.account);
  if (!account) return <p className="shop-empty">{t('shopDecorLogin')}</p>;
  return <Decor engine={engine} player={player} />;
}

function Decor({ engine, player }) {
  const { t } = useI18n();
  const [tab, setTab] = useState('look');
  const [state, setState] = useState({ loading: true, mine: [], error: null });
  const load = async () => {
    try {
      const { mine } = await engine.loadHomes();
      setState({ loading: false, mine, error: null });
    } catch (e) { setState((s) => ({ ...s, loading: false, error: localizedErrorMessage(e, i18n.t, 'shopDecorLoadFailed') })); }
  };
  useEffect(() => { load(); }, []);
  // 내 방 미리보기는 외관 · 창문 탭 · 가게 판을 닫을 때 끔 (벽지 ↔ 바닥 탭을 오갈 때는 방을 그대로 두고 칠만 바꿈)
  useEffect(() => { if (tab === 'look' || tab === 'window') void engine.decorRoom(null); }, [engine, tab]);
  useEffect(() => () => void engine.decorRoom(null), [engine]);
  let body;
  if (state.loading) body = <p className="shop-empty">{t('shopDecorLoading')}</p>;
  else if (state.error) body = <p className="shop-empty">{state.error} <button type="button" className="btn" onClick={load}>{t('shopReload')}</button></p>;
  else if (tab === 'window') body = <WindowTab engine={engine} player={player} />;
  else if (tab === 'look') body = <LookTab engine={engine} player={player} house={state.mine.find((m) => m.homeSite)} reload={load} />;
  else body = <PaintTab key={tab} engine={engine} player={player} part={tab} homes={state.mine.filter(paintable)}
    onPainted={(spaceId, patch) => setState((s) => ({ ...s, mine: s.mine.map((h) => h.spaceId === spaceId ? { ...h, ...patch } : h) }))} reload={load} />;
  return (
    <div className="homedecor">
      <div className="shop-tabs" role="tablist" aria-label={t('shopDecorAreaAria')}>
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`chip${tab === id ? ' on' : ''}`}
          onClick={() => { sfx.click(); setTab(id); }}>{t(label)}</button>)}
      </div>
      {body}
    </div>
  );
}

// 외관: 배치형 단독주택 (한 사람당 한 채) — 자리를 정한 집만 (색칠은 놓인 자리 그대로 HomeSiteService.place)
function LookTab({ engine, player, house, reload }) {
  const { t } = useI18n();
  const placement = house?.placement || null;
  const [look, setLook] = useState(() => placement
    ? { style: houseStyle(placement.style), roof: placement.roof, wall: placement.wall }
    : { style: HOUSE_STYLES[0].id, roof: ROOF_COLORS[0].id, wall: WALL_COLORS[0].id });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (placement) setLook({ style: houseStyle(placement.style), roof: placement.roof, wall: placement.wall }); }, [house?.propertyId, placement?.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!house) return <p className="shop-empty">{t('shopDecorNoHouse')}</p>;
  if (!placement) return <p className="shop-empty">{t('shopDecorNotPlaced', { name: house.name })}</p>;
  const fee = HOME_RULES.recolorFee, changed = look.style !== houseStyle(placement.style) || look.roof !== placement.roof || look.wall !== placement.wall;
  const apply = async () => {
    if (busy) return;
    setBusy(true);
    try { const r = await engine.recolorHome(house.propertyId, placement, look); if (r?.ok) await reload(); }
    finally { setBusy(false); }
  };
  return <>
    <p className="shop-desc">{t('shopDecorLookDesc', { fee: num(fee) })}</p>
    <div className="realty-row home-build">
      <HouseSwatch style={look.style} roof={look.roof} wall={look.wall} />
      <span className="realty-info">
        <b>{house.name}</b>
        <StyleChips look={look} disabled={busy} onPick={(style) => setLook((l) => ({ ...l, style }))} />
        <ColorChips label={t('realtyRoof')} colors={ROOF_COLORS} value={look.roof} disabled={busy} onPick={(roof) => setLook((l) => ({ ...l, roof }))} />
        <ColorChips label={t('realtyWall')} colors={WALL_COLORS} value={look.wall} disabled={busy} onPick={(wall) => setLook((l) => ({ ...l, wall }))} />
      </span>
    </div>
    <div className="shop-foot">
      {changed && <button type="button" className="btn" disabled={busy} onClick={() => setLook({ style: houseStyle(placement.style), roof: placement.roof, wall: placement.wall })}>{t('shopDecorRevert')}</button>}
      <button type="button" className="btn big green" disabled={busy || !changed || house.status !== 'ACTIVE' || player.coins < fee} onClick={apply}>
        {busy ? t('shopDecorPainting') : !changed ? t('shopDecorCurrentLook') : player.coins < fee ? t('shopShort') : <><i className="coin" />{num(fee)} · {t('shopDecorChangeLook')}</>}
      </button>
    </div>
  </>;
}

// 벽지 · 바닥 · 문 · 계단: 내 집 고르기 → 미리보기 방 → 색 · 무늬 고르기 → 바꾸기 (같은 종류는 하나만 — 무늬를 바르면 색은 지워짐)
function PaintTab({ engine, player, part, homes, onPainted, reload }) {
  const { language, t } = useI18n();
  const P = PART[part], pk = patternKey(part), withColor = colored(part);
  const partName = t(P.name), baseName = t(P.base);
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
  if (!homes.length) return <p className="shop-empty">{t('shopDecorNoHomes', { part: partName })}</p>;
  const pat = patternOf(part, sel.pattern), noStairs = part === 'stairs' && !hasStairs(home);
  const same = sel.color === current.color && sel.pattern === current.pattern, plain = !sel.color && !sel.pattern;
  const price = pat ? pat.price : sel.color ? P.price : 0, poor = player.coins < price;
  const nameOf = (s) => {
    const found = patternOf(part, s.pattern) || P.colors.find((c) => c.hex === s.color);
    return found ? decorName(found, language) : s.color || baseName;
  };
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
  return <>
    <p className="shop-desc">
      {t('shopDecorPaintDesc', { what: t(P.what), color: withColor ? t('shopDecorColorPrice', { price: num(P.price) }) : '', part: partName, base: baseName })}
      {part === 'door' && t('shopDecorDoorNote')}
    </p>
    <div className="shop-tabs" role="radiogroup" aria-label={t('shopDecorHomesAria', { part: partName })}>
      {homes.map((h) => { const sw = chipSwatch(h); return <button key={h.spaceId} type="button" role="radio" aria-checked={h.spaceId === home.spaceId}
        className={`chip decor-home${h.spaceId === home.spaceId ? ' on' : ''}`} onClick={() => { sfx.click(); setSpaceId(h.spaceId); setPick(null); }}>
        <i className={sw ? '' : 'plain'} style={sw || undefined} />{h.name}</button>; })}
    </div>
    <p className="decor-now"><b>{nameOf(sel)}</b> · {same ? t('shopDecorNow', { part: partName }) : t('shopDecorTrying')}</p>
    <p className="shop-hint">{t('shopDecorRoomHint', { name: home.name })}</p>
    {roomError && <p role="alert">{roomError}</p>}
    {noStairs && <p className="shop-empty">{t('shopDecorNoStairs', { name: home.name, level: STAIRS_MIN_LEVEL })}</p>}
    {withColor && <div className="shop-tabs decor-colors" role="radiogroup" aria-label={t('shopDecorColorAria', { part: partName })}>
      {P.colors.map((c) => <button key={c.id} type="button" role="radio" aria-checked={sel.color === c.hex} title={decorName(c, language)} aria-label={decorName(c, language)}
        className={`chip${sel.color === c.hex ? ' on' : ''}`} disabled={busy} onClick={() => { sfx.click(); setPick({ color: c.hex, pattern: null }); }}><i style={{ background: c.hex }} /></button>)}
      {/* 직접 고르기: 아무 색 (#rrggbb) — 무지개 테 · 추천 색이 아니면 가운데가 그 색 */}
      <label className={`chip decor-custom${custom ? ' on' : ''}${busy ? ' off' : ''}`} title={t('shopCustomColorTitle')}>
        <i style={{ background: customSwatch(custom && sel.color) }} />{t('shopAnyColor')}
        <input type="color" aria-label={t('shopCustomColorAria', { label: partName })} value={hexOk(sel.color) ? sel.color : P.colors[0].hex} disabled={busy}
          onChange={(e) => setPick({ color: e.target.value.toLowerCase(), pattern: null })} />
      </label>
    </div>}
    <div className="shop-tabs decor-patterns" role="radiogroup" aria-label={t('shopDecorPatternAria', { part: partName })}>
      {P.patterns.map((p) => <button key={p.id} type="button" role="radio" aria-checked={sel.pattern === p.id} title={decorName(p, language)}
        className={`chip decor-pattern decor-${part}${sel.pattern === p.id ? ' on' : ''}`} disabled={busy || noStairs} onClick={() => { sfx.click(); setPick({ color: null, pattern: p.id }); }}>
        <i style={{ backgroundImage: `url(${decorImage(p.png)})`, backgroundColor: p.swatch }} />
        <span>{decorName(p, language)}<small><i className="coin" />{num(p.price)}</small></span>
      </button>)}
    </div>
    <div className="shop-foot">
      {(current.color || current.pattern) && <button type="button" className="btn" disabled={busy} onClick={() => paint({ color: null, pattern: null })}>{t('shopDecorResetFree', { base: baseName })}</button>}
      <button type="button" className="btn big green" disabled={busy || same || plain || poor || (noStairs && !!sel.pattern)} onClick={() => paint(sel)}>
        {busy ? t('shopDecorChanging') : same ? t('shopDecorIsCurrent', { part: partName }) : plain ? t('shopDecorPick', { part: partName }) : poor ? t('shopShort') : <><i className="coin" />{num(price)} · {t(sel.color ? 'shopDecorPaintAction' : 'shopDecorChangeAction', { part: partName })}</>}
      </button>
    </div>
  </>;
}

// 창문: 벽에 거는 가구 — 고르면 아래 미리보기에서 돌려 보고, 사면 가구 보관함으로 (같은 창문 여러 개 가능 · 걸기는 내 집 [가구 배치])
function WindowTab({ engine, player }) {
  const { language, t } = useI18n();
  const [selected, setSelected] = useState(WINDOWS[0]?.id || null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!player.customReady) return <p className="shop-empty">{t('shopDecorNeedInfo')} <button type="button" className="btn" onClick={() => engine.refreshCustomization()}>{t('shopReload')}</button></p>;
  const item = ITEMS[selected], count = player.inventory[selected] || 0, poor = !!item && player.coins < item.price;
  const buy = async () => {
    if (busy) return;
    setBusy(true); setMessage('');
    try { const r = await engine.buy(selected); if (r?.ok === false) setMessage(r.message); }
    catch (e) { setMessage(e.message); }
    finally { setBusy(false); }
  };
  return <>
    <p className="shop-desc">{t('shopDecorWindowDesc')}</p>
    <div className="item-grid">{WINDOWS.map((it) => <button key={it.id} type="button" className={`item-card${selected === it.id ? ' sel' : ''}`}
      onClick={(event) => { keepFurniturePanelSize(event); sfx.click(); setSelected(it.id); }}>
      <span className="item-icon"><img src={furnitureImage(it)} alt="" draggable={false} /></span><b>{localizeItemName(it.name, it.id, language)}</b><span>{t('shopNyang', { amount: num(it.price) })}</span>
      <em>{player.inventory[it.id] ? t('shopOwnedCount', { count: player.inventory[it.id] }) : t('shopNotOwned')}</em>
    </button>)}</div>
    {item && <FurniturePreview itemId={selected} />}
    {item && <div className="shop-foot"><b>{localizeItemName(item.name, item.id, language)}</b>
      <button type="button" className="btn big green" disabled={busy || poor} onClick={buy}>
        {busy ? t('shopBuying') : poor ? t('shopShort') : <><i className="coin" />{num(item.price)} · {count ? t('shopBuyAnother') : t('shopBuy')}</>}
      </button>
    </div>}
    {message && <p role="alert">{message}</p>}
  </>;
}
