import { useEffect, useState } from 'react';
import { sfx } from '../game/sfx.js';
import WALLPAPER from '../../../shared/wallpaper.json' with { type: 'json' };

// 논현 가구점 벽지 (회원): 내 집을 고르고 → 추천 색 · 직접 고른 색 → 냥을 내고 바르기. 값 · 소유는 서버가 정함 (WallpaperService)
//  같은 색 · 기본 벽으로 되돌리기는 무료
const hexOk = (c) => /^#[0-9a-f]{6}$/.test(c || '');
const colorName = (hex) => WALLPAPER.colors.find((c) => c.hex === hex)?.name || hex;
// 벽지를 바를 수 있는 집: 실내 공간이 있는 · 쓸 수 있는 · 다 지은 집 (텃밭 제외 — 서버와 같은 조건)
const paintable = (m) => m.spaceId && m.status === 'ACTIVE' && m.propertyClass !== 'FARM' && (!m.developmentStage || m.developmentStage === 'BUILT');

export default function WallpaperShop({ engine, player }) {
  const [state, setState] = useState({ loading: true, homes: [], error: null });
  const [spaceId, setSpaceId] = useState(null);
  const [color, setColor] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      const { mine } = await engine.loadHomes();
      setState({ loading: false, homes: mine.filter(paintable), error: null });
    } catch (e) { setState((s) => ({ ...s, loading: false, error: e.message || '내 집 목록을 불러오지 못했어요' })); }
  };
  useEffect(() => { load(); }, []);
  if (state.loading) return <p className="shop-empty">내 집 목록을 불러오는 중이에요…</p>;
  if (state.error) return <p className="shop-empty">{state.error} <button type="button" className="btn" onClick={load}>다시 불러오기</button></p>;
  if (!state.homes.length) return <p className="shop-empty">벽지를 바를 집이 없어요. 성북구 동글스울 부동산에서 집을 먼저 마련해 주세요!</p>;

  const home = state.homes.find((h) => h.spaceId === spaceId) || state.homes[0];
  const current = home.wallpaper || null, pick = color ?? current;
  const same = pick === current, poor = player.coins < WALLPAPER.price;
  const paint = async (next) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await engine.paintWallpaper(home.spaceId, next);
      if (r.ok) { setColor(null); setState((s) => ({ ...s, homes: s.homes.map((h) => h.spaceId === home.spaceId ? { ...h, wallpaper: r.wallpaper } : h) })); }
      else if (r.code === 'SPACE_NOT_FOUND') load();
    } finally { setBusy(false); }
  };
  return (
    <div className="wallpaper">
      <p className="shop-desc">내 집 실내 벽 색을 바꿔요. 한 번 바를 때 {WALLPAPER.price.toLocaleString()}냥이고, 놀러 온 주민도 새 벽지를 봐요. 기본 벽으로 되돌리는 건 무료예요.</p>
      <div className="shop-tabs" role="radiogroup" aria-label="벽지를 바를 집">
        {state.homes.map((h) => <button key={h.spaceId} type="button" role="radio" aria-checked={h.spaceId === home.spaceId}
          className={`chip${h.spaceId === home.spaceId ? ' on' : ''}`} onClick={() => { sfx.click(); setSpaceId(h.spaceId); setColor(null); }}>
          <i className="wallpaper-dot" style={h.wallpaper ? { background: h.wallpaper } : undefined} />{h.name}</button>)}
      </div>
      {/* 미리보기: 벽 · 걸레받이 · 바닥 · 창 */}
      <div className={`wallpaper-room${pick ? '' : ' plain'}`} style={pick ? { '--wall': pick } : undefined} aria-label={`미리보기: ${pick ? colorName(pick) : '기본 벽'}`}>
        <span className="wallpaper-window" /><span className="wallpaper-floor" />
        <em>{pick ? colorName(pick) : '기본 벽'}{same ? ' · 지금 벽지' : ''}</em>
      </div>
      <div className="shop-tabs wallpaper-colors" role="radiogroup" aria-label="벽지 색">
        {WALLPAPER.colors.map((c) => <button key={c.id} type="button" role="radio" aria-checked={pick === c.hex} title={c.name} aria-label={c.name}
          className={`chip${pick === c.hex ? ' on' : ''}`} disabled={busy} onClick={() => { sfx.click(); setColor(c.hex); }}><i style={{ background: c.hex }} /></button>)}
        {/* 직접 고르기: 아무 색 (#rrggbb) — 추천 색이 아니면 그 색, 아니면 무지개 */}
        {(() => { const custom = hexOk(pick) && !WALLPAPER.colors.some((c) => c.hex === pick); return (
          <label className={`chip wallpaper-custom${custom ? ' on' : ''}${busy ? ' off' : ''}`} title="직접 고르기">
            <i style={{ background: custom ? pick : 'conic-gradient(#ff6b6b, #ffd166, #8fd694, #6ec6ff, #b39ddb, #ff6b6b)' }} />
            <input type="color" aria-label="벽지 색 직접 고르기" value={hexOk(pick) ? pick : WALLPAPER.colors[0].hex} disabled={busy}
              onChange={(e) => setColor(e.target.value.toLowerCase())} />
          </label>); })()}
      </div>
      <div className="shop-foot">
        {current && <button type="button" className="btn" disabled={busy} onClick={() => paint(null)}>기본 벽으로 (무료)</button>}
        <button type="button" className="btn big green" disabled={busy || same || !pick || poor} onClick={() => paint(pick)}>
          {busy ? '바르는 중…' : same ? '지금 벽지예요' : poor ? '냥이 모자라요' : <><i className="coin" />{WALLPAPER.price.toLocaleString()} · 벽지 바르기</>}
        </button>
      </div>
    </div>
  );
}
