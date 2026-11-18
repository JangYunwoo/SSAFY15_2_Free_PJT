import { useCallback, useEffect, useRef, useState } from 'react';
import { PURCHASE_ERROR, purchaseVehicleModel, vehicleModels } from '../api/vehicleModelApi.js';
import { newKey } from '../api/v1.js';
import { nextGoal, shopFallbackModels, STAT_KEYS, STAT_LABEL, statDiff, STARTER } from '../game/vehicleModels.js';
import ChassisPreview from './ChassisPreview.jsx';
import { i18n, useI18n } from '../i18n.js';
import { englishContent } from '../i18n/content.js';

// ============================================================
//  🏁 차 상점: 기본 카트(처음부터 가짐) + 슈퍼카 한 대를 산다. 산 뒤에는 꾸미기(색 · 스티커)만
//  - 산 모델은 그린 탈것 · AI 차 · 기본 차 어디에나 입힌다. 시스템 차(기본 차 · 기준 차)는 그 차체로 바뀌고,
//    그린 탈것 · AI 차는 고유 겉모습 그대로 성능만 바뀐다. 위 미리보기는 섬과 같은 차체
//  - 가격 · 보유 · physics 는 서버가 정한다. 구매는 Idempotency-Key 로 한 번만 차감 (네트워크 오류 재시도는 같은 키)
//  - 서버에 못 닿으면 같은 계산식의 폴백 표로 둘러보기만 (구매 · 적용 막음)
// ============================================================
const BAR_MIN = 60, BAR_MAX = 170;
const barWidth = (v) => `${Math.max(4, Math.min(100, ((v - BAR_MIN) / (BAR_MAX - BAR_MIN)) * 100))}%`;
const sign = (d) => (d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '±0');

const realOf = (m) => m?.appearance?.realModel ?? null;
// 매장 라인업이 많으면(200대+) 갈래 단추와 '더 보기'로 나눠 보여 준다
const PAGE = 24;
const CATS = ['all', 'korean', 'foreign', 'game', 'mine'];
// 갈래: 라인업 차는 appearance.category · 슈퍼카처럼 갈래 없는 차는 외제차 · 기본 카트는 전체 · 내 차에만
const catOf = (m) => m.appearance?.category ?? (m.starter ? null : 'foreign');
const inCat = (c, m) => c === 'all' || (c === 'mine' ? !!m.owned : catOf(m) === c);
const CAT_KEY = { all: 'shopModelCatAll', korean: 'shopModelCatKorean', foreign: 'shopModelCatForeign', game: 'shopModelCatGame', mine: 'shopModelCatMine' };
// 능력치 · 거절 사유 · 모델 이름 (STAT_LABEL · PURCHASE_ERROR 는 한국어 표 — 고른 언어로)
const STAT_KEY = { speed: 'shopModelStatSpeed', accel: 'shopModelStatAccel', brake: 'shopModelStatBrake', steer: 'shopModelStatSteer', offroad: 'shopModelStatOffroad', durability: 'shopModelStatDurability' };
const statLabel = (k) => (STAT_KEY[k] ? i18n.t(STAT_KEY[k]) : STAT_LABEL[k]);
const ERROR_KEY = { VEHICLE_MODEL_OWNED: 'shopModelErrOwned', VEHICLE_MODEL_STARTER: 'shopModelErrStarter', INSUFFICIENT_COIN: 'shopModelErrCoins', VEHICLE_MODEL_NOT_FOUND: 'shopModelErrNotFound', VEHICLE_MODEL_NOT_OWNED: 'shopModelErrNotOwned', AUTH_REQUIRED: 'shopModelErrAuth' };
const purchaseError = (code) => (ERROR_KEY[code] ? i18n.t(ERROR_KEY[code]) : PURCHASE_ERROR[code]);
const modelName = (m, language = i18n.get()) => englishContent(m.name, { language, code: m.modelCode, fallback: 'Car' });
const gradeName = (g, language) => englishContent(g.name, { language, code: g.code, fallback: 'Grade' });

export default function VehicleModelShop({ engine, coins }) {
  const { language, t } = useI18n();
  const [data, setData] = useState(null);       // { models, member, dailyRoutineCoins, offline }
  const [peek, setPeek] = useState(null);       // 미리보기 모델 코드 (카드에 마우스 · 키보드 포커스) · null = 칸의 첫 모델
  const [busy, setBusy] = useState(null);       // 사거나 입히는 중인 모델 코드
  const [note, setNote] = useState(null);       // { kind: 'success'|'error'|'warn', text }
  const [current, setCurrent] = useState(() => engine?.currentModelCode?.() ?? STARTER);
  const keys = useRef(new Map());               // 모델 코드 → 아직 결과를 모르는 구매 키 (재시도 때 같은 키)
  const [cat, setCat] = useState('all');        // 매장 라인업 갈래: all · korean · foreign · game · mine(가진 차)
  const [limit, setLimit] = useState(PAGE);     // 한 번에 보여 줄 카드 수 (차가 200대가 넘어서)

  const load = useCallback(async () => {
    try {
      const res = await vehicleModels();
      setData({ ...res, offline: false });
      if (res.member && typeof res.coinBalance === 'number') engine?.coinsChanged?.(res.coinBalance);
    } catch {
      setData({ models: shopFallbackModels(), member: false, dailyRoutineCoins: 640, offline: true });
    }
  }, [engine]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <p className="garage-note">{t('shopModelOpening')}</p>;
  const models = data.models;
  const currentModel = models.find((m) => m.modelCode === current) ?? models.find((m) => m.starter);
  const goal = data.member ? nextGoal(models, current, coins, data.dailyRoutineCoins) : null;

  async function buy(m) {
    setBusy(m.modelCode); setNote(null);
    const key = keys.current.get(m.modelCode) ?? newKey();
    keys.current.set(m.modelCode, key);
    try {
      const res = await purchaseVehicleModel(m.modelCode, key);
      keys.current.delete(m.modelCode);
      engine?.coinsChanged?.(res.coinBalance);
      setData((d) => ({ ...d, coinBalance: res.coinBalance, models: d.models.map((x) => (x.modelCode === m.modelCode ? { ...x, owned: true } : x)) }));
      setNote({ kind: 'success', text: i18n.t('shopModelBought', { name: modelName(m) }) });
    } catch (e) {
      // 서버가 답한 거절(4xx)은 확정 → 키를 버림. 결과를 모르면(네트워크 · 5xx) 같은 키로 다시 시도할 수 있게 둔다
      const known = e?.status >= 400 && e.status < 500;
      if (known) keys.current.delete(m.modelCode);
      if (e?.code === 'VEHICLE_MODEL_OWNED') setData((d) => ({ ...d, models: d.models.map((x) => (x.modelCode === m.modelCode ? { ...x, owned: true } : x)) }));
      setNote({ kind: 'error', text: purchaseError(e?.code) ?? (!known ? i18n.t('shopModelDisconnected') : i18n.get() === 'ko' ? e.message : i18n.t('marketErrorGeneric')) });
    } finally { setBusy(null); }
  }

  async function wear(m) {
    setBusy(m.modelCode); setNote(null);
    try {
      const r = await engine?.applyVehicleModel?.(m);
      if (r?.applied) {
        setCurrent(m.modelCode);
        setNote({ kind: 'success', text: r.chassis
          ? i18n.t('shopModelChassis', { name: modelName(m), local: r.target === 'local' ? i18n.t('shopModelLocal') : '' })
          : i18n.t('shopModelPerf', { name: modelName(m) }) });
      }
    } catch (e) {
      setNote({ kind: 'error', text: purchaseError(e?.code) ?? (i18n.get() === 'ko' ? e?.message : null) ?? i18n.t('shopModelWearFailed') });
    } finally { setBusy(null); }
  }

  const sorted = [...models].sort((a, b) => a.sortOrder - b.sortOrder);
  const filtered = sorted.filter((m) => inCat(cat, m)), shown = filtered.slice(0, limit);
  const peeked = shown.find((m) => m.modelCode === peek) ?? shown[0];
  const pickCat = (c) => { setCat(c); setLimit(PAGE); setPeek(null); };

  return (
    <div className="vc vm-shop">
      {data.offline && <p className="vc-notice warn">{t('shopModelOffline')}</p>}
      {!data.offline && !data.member && <p className="vc-notice">{t('shopModelGuest')}</p>}
      {note && <p className={`vc-notice ${note.kind}`} role="status">{note.text}</p>}

      {goal && (
        <section className="vc-section vm-goal" aria-label={t('shopModelGoal')}>
          <h3>{t('shopModelGoal')} <small>{t('shopModelDaily', { amount: data.dailyRoutineCoins })}</small></h3>
          <div className="vc-row">
            <span className="vm-badge" style={{ background: goal.model.grade.color }}>{gradeName(goal.model.grade, language)}</span>
            <b>{modelName(goal.model, language)}</b>
            <span className="vm-gain">{STAT_KEYS.map((k) => [k, statDiff(goal.model, currentModel)[k]]).filter(([, d]) => d > 0).map(([k, d]) => `${statLabel(k)} +${d}`).join(' · ') || t('shopModelNewType')}</span>
          </div>
          <p className="vc-cap">{goal.remaining === 0 ? t('shopModelCanBuy') : t('shopModelSaveMore', { amount: goal.remaining.toLocaleString(), days: goal.days })}</p>
        </section>
      )}

      <p className="vc-cap">{t('shopModelCap')}</p>
      {peeked && <ChassisPreview bodyClass={peeked.bodyClass} grade={peeked.grade.code} realModel={realOf(peeked)} />}

      {sorted.length > PAGE && (
        <div className="vc-row vm-cats" role="tablist">
          {CATS.map((c) => <button key={c} type="button" role="tab" aria-selected={cat === c} className={`btn${cat === c ? ' green' : ''}`} onClick={() => pickCat(c)}>{t(CAT_KEY[c])} <small>{sorted.filter((m) => inCat(c, m)).length}</small></button>)}
        </div>
      )}

      <div className="vm-grid">
        {shown.map((m) => {
          const diff = statDiff(m, currentModel), using = m.modelCode === current;
          const short = !m.owned && data.member && (coins ?? 0) < m.price;
          return (
            <article key={m.modelCode} className={`vm-card${using ? ' using' : ''}${peeked?.modelCode === m.modelCode ? ' peek' : ''}`} data-model={m.modelCode}
              onMouseEnter={() => setPeek(m.modelCode)} onFocus={() => setPeek(m.modelCode)}>
              <header>
                <span className="vm-badge" style={{ background: m.grade.color }}>{gradeName(m.grade, language)}</span>
                <b>{modelName(m, language)}</b>
                <span className={`vm-status${short ? ' short' : ''}`}>
                  {using ? t('shopModelUsing') : m.owned ? t('shopModelOwned') : short ? t('shopModelShortBy', { amount: (m.price - (coins ?? 0)).toLocaleString() }) : t('shopNyang', { amount: m.price.toLocaleString() })}
                </span>
              </header>
              <ul className="vm-stats">
                {STAT_KEYS.map((k) => (
                  <li key={k}>
                    <span>{statLabel(k)}</span>
                    <i className="vm-bar"><i style={{ width: barWidth(m.stats[k]) }} /></i>
                    <output>{m.stats[k]}</output>
                    <em className={diff[k] > 0 ? 'up' : diff[k] < 0 ? 'down' : ''}>{sign(diff[k])}</em>
                  </li>
                ))}
              </ul>
              <div className="vc-row">
                {!m.owned && <button type="button" className="btn green" disabled={data.offline || !data.member || short || busy === m.modelCode} onClick={() => buy(m)}>
                  {busy === m.modelCode ? t('shopBuying') : t('shopBuy')}
                </button>}
                {m.owned && !using && <button type="button" className="btn green" disabled={data.offline || busy === m.modelCode} onClick={() => wear(m)}>
                  {busy === m.modelCode ? t('shopModelWearing') : t('shopModelWear')}
                </button>}
              </div>
            </article>
          );
        })}
      </div>
      {filtered.length > shown.length && <button type="button" className="btn vm-more" onClick={() => setLimit((n) => n + PAGE)}>{t('shopModelMore', { count: filtered.length - shown.length })}</button>}
    </div>
  );
}
