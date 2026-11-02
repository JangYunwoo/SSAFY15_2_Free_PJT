import { useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { HOME_RULES, HOUSE_STYLES, ROOF_COLORS, WALL_COLORS, houseStyle } from '../game/homeSites.js';
import { HouseSwatch, StyleChips, ColorChips, customSwatch } from './RealtyShop.jsx';
import DECOR from '../../../shared/home-decor.json' with { type: 'json' };

// 🎨 논현 홈데코 (논현 가구점 서쪽 길 건너 · 페인트공 코코에게 말 걸면 열림, ui.shop.kind 'homedecor')
//  외관: 내 단독주택 모양 · 지붕 · 벽 색 (색칠비 shared/home-sites.json recolorFee · engine.recolorHome) — 지은 뒤 외관 바꾸기는 여기서만 (부동산은 처음 지을 때 고르기 · 옮기기)
//  벽지 · 바닥: 내 집을 고르고 → 추천 색 · 직접 고른 색 → 냥을 내고 칠하기 (shared/home-decor.json · engine.paintHome) — 기본으로 되돌리기는 무료
//  값 · 소유는 서버가 정함. 결과 안내(토스트) · 냥 잔액은 engine(homeResult) 이 맞춤
const num = (n) => (Number(n) || 0).toLocaleString();
const hexOk = (c) => /^#[0-9a-f]{6}$/.test(c || '');
// 실내를 칠할 수 있는 집: 실내 공간이 있는 · 쓸 수 있는 · 다 지은 집 (텃밭 제외 — 서버와 같은 조건)
const paintable = (m) => m.spaceId && m.status === 'ACTIVE' && m.propertyClass !== 'FARM' && (!m.developmentStage || m.developmentStage === 'BUILT');
const TABS = [['look', '🏠 외관'], ['wallpaper', '🎨 벽지'], ['floor', '🪵 바닥']];
const PART = {
  wallpaper: { name: '벽지', base: '기본 벽', ...DECOR.wallpaper },
  floor: { name: '바닥', base: '기본 바닥', ...DECOR.floor },
};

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
  let body;
  if (state.loading) body = <p className="shop-empty">내 집 목록을 불러오는 중이에요…</p>;
  else if (state.error) body = <p className="shop-empty">{state.error} <button type="button" className="btn" onClick={load}>다시 불러오기</button></p>;
  else if (tab === 'look') body = <LookTab engine={engine} player={player} house={state.mine.find((m) => m.homeSite)} reload={load} />;
  else body = <PaintTab key={tab} engine={engine} player={player} part={tab} homes={state.mine.filter(paintable)}
    onPainted={(spaceId, color) => setState((s) => ({ ...s, mine: s.mine.map((h) => h.spaceId === spaceId ? { ...h, [tab]: color } : h) }))} reload={load} />;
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

// 벽지 · 바닥: 내 집 고르기 → 미리보기 방 → 색 고르기 → 칠하기
function PaintTab({ engine, player, part, homes, onPainted, reload }) {
  const P = PART[part];
  const [spaceId, setSpaceId] = useState(null);
  const [color, setColor] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!homes.length) return <p className="shop-empty">{P.name}를 칠할 집이 없어요. 성북구 동글서울 부동산에서 집을 먼저 마련해 주세요!</p>;
  const home = homes.find((h) => h.spaceId === spaceId) || homes[0];
  const current = home[part] || null, pick = color ?? current;
  const same = pick === current, poor = player.coins < P.price;
  const nameOf = (hex) => P.colors.find((c) => c.hex === hex)?.name || hex;
  const paint = async (next) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await engine.paintHome(home.spaceId, part, next);
      if (r.ok) { setColor(null); onPainted(home.spaceId, r[part]); }
      else if (r.code === 'SPACE_NOT_FOUND') reload();
    } finally { setBusy(false); }
  };
  // 미리보기: 지금 고른 쪽만 바꾸고 다른 쪽은 그 집 지금 색 그대로
  const wall = part === 'wallpaper' ? pick : home.wallpaper, floor = part === 'floor' ? pick : home.floor;
  const custom = hexOk(pick) && !P.colors.some((c) => c.hex === pick);
  return <>
    <p className="shop-desc">내 집 실내 {P.name} 색을 바꿔요. 한 번 칠할 때 {num(P.price)}냥이고, 놀러 온 주민도 새 {P.name}를 봐요. {P.base}으로 되돌리는 건 무료예요.</p>
    <div className="shop-tabs" role="radiogroup" aria-label={`${P.name}를 칠할 집`}>
      {homes.map((h) => <button key={h.spaceId} type="button" role="radio" aria-checked={h.spaceId === home.spaceId}
        className={`chip decor-home${h.spaceId === home.spaceId ? ' on' : ''}`} onClick={() => { sfx.click(); setSpaceId(h.spaceId); setColor(null); }}>
        <i className={h[part] ? '' : 'plain'} style={h[part] ? { background: h[part] } : undefined} />{h.name}</button>)}
    </div>
    <div className={`decor-room${wall ? '' : ' plain-wall'}${floor ? '' : ' plain-floor'}`} style={{ ...(wall && { '--wall': wall }), ...(floor && { '--floor': floor }) }}
      aria-label={`미리보기: ${pick ? nameOf(pick) : P.base}`}>
      <span className="decor-window" /><span className="decor-floor" />
      <em>{pick ? nameOf(pick) : P.base}{same ? ` · 지금 ${P.name}` : ''}</em>
    </div>
    <div className="shop-tabs decor-colors" role="radiogroup" aria-label={`${P.name} 색`}>
      {P.colors.map((c) => <button key={c.id} type="button" role="radio" aria-checked={pick === c.hex} title={c.name} aria-label={c.name}
        className={`chip${pick === c.hex ? ' on' : ''}`} disabled={busy} onClick={() => { sfx.click(); setColor(c.hex); }}><i style={{ background: c.hex }} /></button>)}
      {/* 직접 고르기: 아무 색 (#rrggbb) — 무지개 테 · 추천 색이 아니면 가운데가 그 색 */}
      <label className={`chip decor-custom${custom ? ' on' : ''}${busy ? ' off' : ''}`} title="원하는 색 직접 고르기">
        <i style={{ background: customSwatch(custom && pick) }} />아무 색
        <input type="color" aria-label={`${P.name} 색 직접 고르기`} value={hexOk(pick) ? pick : P.colors[0].hex} disabled={busy}
          onChange={(e) => setColor(e.target.value.toLowerCase())} />
      </label>
    </div>
    <div className="shop-foot">
      {current && <button type="button" className="btn" disabled={busy} onClick={() => paint(null)}>{P.base}으로 (무료)</button>}
      <button type="button" className="btn big green" disabled={busy || same || !pick || poor} onClick={() => paint(pick)}>
        {busy ? '칠하는 중…' : same ? `지금 ${P.name}예요` : poor ? '냥이 모자라요' : <><i className="coin" />{num(P.price)} · {P.name} 칠하기</>}
      </button>
    </div>
  </>;
}
