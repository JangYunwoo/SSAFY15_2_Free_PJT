import { useCallback, useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { farmApi } from '../api/farmApi.js';
import { CROPS, FERTILIZER } from '../data/catalog.js';
import { SELLABLE, plotState, clockSkew, farmSummary, earliestReady, plotCell } from '../game/farmView.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

// 🌱 폰 농장 앱 — 보기 전용 (회원만, 서버 /api/v1/me/farms)
//  내 텃밭 칸 상태 · 남은 시간 · 가진 씨앗 · 작물 · 빈 칸 E 로 심을 씨앗 고르기(이 브라우저에만 기억). 분양은 부동산, 넓히기 · 씨앗 사기 · 작물 팔기는 농장섬 농장 상점(FarmShop.jsx),
//  심기 · 물주기 · 거두기는 농장 빌딩 층 칸 앞 E

const why = (e) => (e?.status === 401 ? i18n.t('phoneLoginToUse') : localizedErrorMessage(e, i18n.t, 'phoneTryLater'));
// 남은 시간 (farmView.leftText 와 같은 모양 · 고른 언어로)
const leftText = (ms, t) => {
  if (!(ms > 0)) return t('phoneFarmSoon');
  const s = Math.ceil(ms / 1000);
  if (s >= 3600) return t('phoneFarmHoursMinutes', { hours: Math.floor(s / 3600), minutes: Math.floor((s % 3600) / 60) });
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
// 칸 이름 (farmView.plotState 의 label 을 고른 언어로)
const plotLabel = (st, p, t, language) => {
  if (st.kind === 'empty') return t('phoneFarmPlotEmptySoil');
  if (!st.crop) return t('phoneFarmPlotUnknown');
  const crop = localizeItemName(st.crop.name, st.crop.code, language);
  return st.kind === 'ripe' ? t('phoneFarmPlotRipe', { crop }) : t('phoneFarmPlotStage', { crop, stage: p.stage + 1, stages: p.stages });
};

export function FarmApp({ engine }) {
  const account = useUi((s) => s.account);
  const { t } = useI18n();
  if (!account) return <FarmEmpty title={t('phoneFarmMembersTitle')} note={t('phoneFarmMembersNote')} />;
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
  const { language, t } = useI18n();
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
  if (!data) return <p className="phone-empty">{t('phoneLoading')}</p>;
  if (!data.farms.length) return <FarmEmpty title={t('phoneFarmNoneTitle')} note={t('phoneFarmNoneNote')} />;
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
        <select className="rank-select" aria-label={t('phoneFarmPick')} value={pick} onChange={(e) => setPick(Number(e.target.value))}>
          {data.farms.map((f, i) => <option key={f.farmId} value={i}>{f.name}</option>)}
        </select>
      )}
      <div className="farm-summary">
        <span>💧 {t('phoneFarmWater')} <b>{sum.water}</b></span>
        <span>🧺 {t('phoneFarmHarvest')} <b>{sum.ripe}</b></span>
        <span>⏱ {sum.harvest == null ? '-' : leftText(sum.harvest - now, t)}</span>
      </div>
      {farm.floor != null && <p className="phone-hint">{t('phoneFarmFloorHint', { floor: farm.floor, lot: farm.lotNo })}</p>}
      <div className="farm-grid" role="list" aria-label={t('phoneFarmPlotsLabel', { name: farm.name })}>
        {farm.plots.map((p, _, all) => {
          const st = plotState(p);
          // 빌딩에서 지금 보는 모양과 같은 자리에 (칸이 16개보다 적으면 있는 칸만 왼쪽 위로 당김)
          const facing = engine?.farmViewFacing?.() || 'N', cells = all.map((q) => plotCell(q.slot, facing));
          const [row, col] = plotCell(p.slot, facing), r0 = Math.min(...cells.map((x) => x[0])), c0 = Math.min(...cells.map((x) => x[1]));
          const sub = st.kind === 'empty' ? t('phoneFarmEmptyPlot') : p.harvestable ? t('phoneFarmReap') : p.needsWater ? `💧 ${t('phoneFarmWater')}` : p.harvestAt ? leftText(Date.parse(p.harvestAt) - now, t) : '';
          return (
            <div key={p.slot} role="listitem" style={{ gridRow: row - r0 + 1, gridColumn: col - c0 + 1 }} className={`farm-plot ${st.kind}${st.water ? ' thirsty' : ''}`} aria-label={t('phoneFarmPlotLabel', { slot: p.slot + 1, state: plotLabel(st, p, t, language), sub })}>
              <span aria-hidden="true">{st.icon}</span>
              <small>{sub}</small>
            </div>
          );
        })}
      </div>
      <div className="farm-summary">
        <span>{t('phoneFarmSeeds')} <b>{seeds.length ? seeds.join(' ') : t('phoneFarmNone')}</b></span>
        <span>{t('phoneFarmCrops')} <b>{crops.length ? crops.join(' ') : t('phoneFarmNone')}</b></span>
        {fertilizers > 0 && <span>{localizeItemName(FERTILIZER.name, FERTILIZER.item, language)} <b>{FERTILIZER.icon}{fertilizers}</b></span>}
      </div>
      {seedKinds.length > 1 && <p className="phone-hint">{t('phoneFarmSeedHint')}</p>}
      {seedKinds.length > 1 && (
        <div className="farm-qty" role="radiogroup" aria-label={t('phoneFarmSeedLabel')}>
          {seedKinds.map((c) => (
            <button key={c.code} type="button" role="radio" aria-checked={seed === c.code} className={seed === c.code ? 'on' : ''} onClick={() => chooseSeed(c.code)}>
              {c.icon} {localizeItemName(c.name, c.code, language)}
            </button>
          ))}
        </div>
      )}
      <p className="phone-hint">🌾 {t('phoneFarmShopHint')}</p>
    </div>
  );
}
