import { useCallback, useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { farmApi } from '../api/farmApi.js';
import { CROPS, FERTILIZER } from '../data/catalog.js';
import { SELLABLE, plotState, clockSkew, farmSummary, earliestReady, leftText, plotCell } from '../game/farmView.js';

// 🌱 폰 농장 앱 — 보기 전용 (회원만, 서버 /api/v1/me/farms)
//  내 텃밭 칸 상태 · 남은 시간 · 가진 씨앗 · 작물 · 빈 칸 E 로 심을 씨앗 고르기(이 브라우저에만 기억). 분양은 부동산, 넓히기 · 씨앗 사기 · 작물 팔기는 농장섬 농장 상점(FarmShop.jsx),
//  심기 · 물주기 · 거두기는 농장 빌딩 층 칸 앞 E

const why = (e) => (e?.status === 401 ? '로그인하면 쓸 수 있어요' : e?.message || '잠시 뒤에 다시 해 주세요');
const SHOP_HINT = '넓히기 · 씨앗 · 작물 팔기는 농장섬 광장 옆 농장 상점에서 해요 (강동 선착장 수상택시)';

export function FarmApp({ engine }) {
  const account = useUi((s) => s.account);
  if (!account) return <FarmEmpty title="회원 전용 텃밭이에요" note="로그인하고 부동산에서 텃밭을 분양받으면 씨앗을 심고 키울 수 있어요." />;
  return <Farm engine={engine} />;
}

function FarmEmpty({ title, note }) {
  return (
    <div className="mail-empty farm-empty">
      <span className="phone-icon tone-green" aria-hidden="true">🌱</span>
      <b>{title}</b>
      <small>{note}</small>
    </div>
  );
}

function Farm({ engine }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [pick, setPick] = useState(0);
  const [seed, setSeed] = useState(() => engine.farmSeed?.() || null); // 빈 칸 E 로 계속 심을 씨앗
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    try { const r = await farmApi.mine(); setData({ ...r, skew: clockSkew(r.serverTime) }); setError(null); engine.farmChanged?.(r); }
    catch (e) { setError(why(e)); }
  }, [engine]);
  useEffect(() => { load(); }, [load]);
  // 남은 시간 표시는 1초마다, 서버 다시 부르기는 가장 이른 다음 단계 때 한 번만
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const next = data && earliestReady(data.farms);
    if (next == null) return undefined;
    const t = setTimeout(load, Math.min(Math.max(300, next - (Date.now() + data.skew) + 300), 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [data, load]);

  if (error && !data) return <p className="phone-empty">{error}</p>;
  if (!data) return <p className="phone-empty">불러오는 중…</p>;
  if (!data.farms.length) return <FarmEmpty title="아직 내 텃밭이 없어요" note="동글서울 성북구 부동산 건물에서 텃밭을 분양받을 수 있어요. 받으면 농장섬 농장 빌딩에 밭 4칸이 생겨요." />;
  const now = Date.now() + data.skew;
  const farm = data.farms[Math.min(pick, data.farms.length - 1)];
  const sum = farmSummary(farm);
  const seeds = CROPS.filter((c) => data.inventory?.[c.seedItem]).map((c) => `${c.icon}${data.inventory[c.seedItem]}`);
  const crops = SELLABLE.filter((it) => data.inventory?.[it.code]).map((it) => `${it.icon}${data.inventory[it.code]}`);
  const fertilizers = data.inventory?.[FERTILIZER.item] || 0;
  const seedKinds = CROPS.filter((c) => data.inventory?.[c.seedItem]);
  const chooseSeed = (code) => { sfx.click(); setSeed(code); engine.chooseFarmSeed?.(code); };
  return (
    <div className="farm-app farm-readonly">
      {data.farms.length > 1 && (
        <select className="rank-select" aria-label="텃밭 고르기" value={pick} onChange={(e) => setPick(Number(e.target.value))}>
          {data.farms.map((f, i) => <option key={f.farmId} value={i}>{f.name}</option>)}
        </select>
      )}
      <div className="farm-summary">
        <span>💧 물 <b>{sum.water}</b></span>
        <span>🧺 수확 <b>{sum.ripe}</b></span>
        <span>⏱ {sum.harvest == null ? '-' : leftText(sum.harvest - now)}</span>
      </div>
      {farm.floor != null && <p className="phone-hint">🏢 농장 빌딩 {farm.floor}층 · {farm.lotNo}번 텃밭 · 칸 앞에서 E로 심기 · 물 · 거두기</p>}
      <div className="farm-grid" role="list" aria-label={`${farm.name} 칸`}>
        {farm.plots.map((p, _, all) => {
          const st = plotState(p);
          // 빌딩에서 지금 보는 모양과 같은 자리에 (칸이 16개보다 적으면 있는 칸만 왼쪽 위로 당김)
          const facing = engine?.farmViewFacing?.() || 'N', cells = all.map((q) => plotCell(q.slot, facing));
          const [row, col] = plotCell(p.slot, facing), r0 = Math.min(...cells.map((x) => x[0])), c0 = Math.min(...cells.map((x) => x[1]));
          const sub = st.kind === 'empty' ? '빈 칸' : p.harvestable ? '거두기' : p.needsWater ? '💧 물' : p.harvestAt ? leftText(Date.parse(p.harvestAt) - now) : '';
          return (
            <div key={p.slot} role="listitem" style={{ gridRow: row - r0 + 1, gridColumn: col - c0 + 1 }} className={`farm-plot ${st.kind}${st.water ? ' thirsty' : ''}`} aria-label={`${p.slot + 1}번 칸 ${st.label} ${sub}`}>
              <span aria-hidden="true">{st.icon}</span>
              <small>{sub}</small>
            </div>
          );
        })}
      </div>
      <div className="farm-summary">
        <span>씨앗 <b>{seeds.length ? seeds.join(' ') : '없음'}</b></span>
        <span>작물 <b>{crops.length ? crops.join(' ') : '없음'}</b></span>
        {fertilizers > 0 && <span>{FERTILIZER.name} <b>{FERTILIZER.icon}{fertilizers}</b></span>}
      </div>
      {seedKinds.length > 1 && <p className="phone-hint">🌱 빈 칸 앞 E로 바로 심을 씨앗</p>}
      {seedKinds.length > 1 && (
        <div className="farm-qty" role="radiogroup" aria-label="빈 칸 E로 심을 씨앗">
          {seedKinds.map((c) => (
            <button key={c.code} type="button" role="radio" aria-checked={seed === c.code} className={seed === c.code ? 'on' : ''} onClick={() => chooseSeed(c.code)}>
              {c.icon} {c.name}
            </button>
          ))}
        </div>
      )}
      <p className="phone-hint">🌾 {SHOP_HINT}</p>
    </div>
  );
}
