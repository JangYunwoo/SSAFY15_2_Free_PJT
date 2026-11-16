import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { deleteDrawnVehicle, getDrawnVehicle, listDrawnVehicles, SAVE_ERROR } from '../api/drawnVehicleApi.js';
import { deleteVehicle, seatEditorOptions } from '../api/vehicleApi.js';
import { sessionVersion } from '../api/v1.js';
import { useUi } from '../game/ui.js';
import VehicleSeatEditor from './VehicleSeatEditor.jsx';
import { pendingEdits } from '../game/resultEdit.js';
import { resultSave } from '../vehicle/resultSave.js';
import { loadSavedModel } from '../vehicle/drawing3d/savedModel.js';
import { GRADES } from '../game/vehicleModels.js';
import { countByGrade, filterByGrade, garageItems, gradeSummary, tierSpeed, toggleGradeFilter } from '../vehicle/ownership.js';
import { market } from '../game/market.js';
import { rewardVehicleName, rewardVehicleThumbnail } from '../game/racingF1.js';
import RepairShop from './RepairShop.jsx';
import { localizedErrorMessage, useI18n } from '../i18n.js';

// ============================================================
//  내 차 (1101 #18): 차(AI · F1 보상)와 그린 탈것을 한 목록으로. 등급 칩을 누르면 그 등급만
//  - 기본 차는 무료로 주지 않는다 (자동차 매장에서 산다) · F1 보상은 1/1, 받기 전엔 회색
//  - 등급마다 5대 (차 + 그린 탈것 합산 · 서버 VehicleGradeLimits 가 정본). 예전 그린 탈것 20대 한도는 없음
//  - 카드: 등급 배지 · 속도(등급에서만 나옴) · 타기 · 팔기(AI 차 · 매장 안) / 지우기
//  - 꾸미기 · 색 바꾸기는 뺐다. 저장된 꾸미기는 그대로 섬에 보인다 (서버 데이터는 건드리지 않음)
// ============================================================
const RECOVERED = {
  regenerated: 'vehicleRecoveredRegenerated',
  fallback: 'vehicleRecoveredFallback',
};

export default function GarageVehicleList({ engine, cars, member, onCarsChanged, onDraw }) {
  const { language, t } = useI18n();
  const errorMessage = (error, fallback) => language === 'ko'
    ? (SAVE_ERROR[error?.code] ?? error?.message ?? t(fallback))
    : localizedErrorMessage(error, t, fallback);
  const [drawn, setDrawn] = useState(member ? null : []);
  const [counts, setCounts] = useState(null);
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [grade, setGrade] = useState(null);   // 등급 칩 필터 (null = 전체)
  const account = useUi(s => s.account?.id);
  const [seatIds, setSeatIds] = useState([]), [seatItem, setSeatItem] = useState(null);
  useEffect(() => {
    let active = true; const epoch = sessionVersion();
    setSeatIds([]);
    if (member) seatEditorOptions().then(result => {
      if (active && epoch === sessionVersion()) setSeatIds(result.enabled ? result.assetIds : []);
    }).catch(() => {});
    return () => { active = false; };
  }, [member, account, cars]);
  useEffect(() => { setSeatItem(null); }, [account, member]);

  const loadDrawn = useCallback(async () => {
    if (!member) { setDrawn([]); return; }
    try {
      const r = await listDrawnVehicles();
      setDrawn(r.items ?? []);
      setCounts(r.gradeCounts ?? null);
    } catch { setDrawn([]); setNote({ kind: 'warn', text: t('vehicleDrawnListFailed') }); }
  }, [member, t]);
  useEffect(() => { loadDrawn(); }, [loadDrawn]);

  const items = cars && drawn ? garageItems(cars, drawn) : null;
  const summary = gradeSummary(counts ?? (items ? countByGrade(items) : null));
  const shown = filterByGrade(items, grade);

  async function ride(it) {
    setBusy(it.key); setNote(null);
    try {
      if (it.kind === 'drawn') {
        const saved = await getDrawnVehicle(it.id);
        const { model, recovered } = await loadSavedModel(saved, { symmetric: true });
        if (recovered) setNote({ kind: 'warn', text: t(RECOVERED[recovered]) });
        engine?.rideDrawnVehicle?.(model, { modelCode: saved.model.modelCode, physics: saved.model.physics }, saved.id);
      } else {
        await engine?.chooseMyCar?.(it.id);
        await onCarsChanged?.();
        engine?.closeGarage?.();
      }
    } catch (e) { setNote({ kind: 'error', text: errorMessage(e, 'vehicleLoadFailed') }); }
    finally { setBusy(null); }
  }

  // 팔기: 차 소유권 거래소(자동차 매장의 주민 작품 · 내 작품)로 보낸다. 매장 밖에서는 안내만
  function sell() {
    if (!engine?.canTrade?.('car')) { setNote({ kind: 'warn', text: t('vehicleSellAtShowroom') }); return; }
    engine?.closeGarage?.();
    engine?.openMarket?.(undefined, 'mine');
  }

  async function remove(it, name) {
    if (!window.confirm(t('vehicleDeleteConfirm', { name }))) return;
    setBusy(it.key); setNote(null);
    try {
      if (it.kind === 'drawn') {
        await deleteDrawnVehicle(it.id);
        if (it.active) engine?.dropDrawnVehicle?.();
      } else {
        await deleteVehicle(it.id);
        await engine?.refreshMyCar?.();
      }
      setNote({ kind: 'success', text: t('vehicleDeleted', { name }) });
      await Promise.all([loadDrawn(), onCarsChanged?.()]);
    } catch (e) { setNote({ kind: 'error', text: errorMessage(e, 'vehicleDeleteFailed') }); }
    finally { setBusy(null); }
  }

  return (
    <section className="garage-mine" aria-label={t('vehicleMyCars')}>
      {member && (
        <div className="garage-grades" role="group" aria-label={t('vehicleGradeFilterAria')}>
          {summary.map((g) => (
            <button key={g.code} type="button" aria-pressed={grade === g.code}
              className={`garage-grade${g.full ? ' full' : ''}${g.locked ? ' locked' : ''}${grade === g.code ? ' sel' : ''}`} style={{ '--grade': g.color }}
              title={g.locked ? t('vehicleEliteLocked') : undefined}
              onClick={() => setGrade((cur) => toggleGradeFilter(cur, g.code))}>{g.locked && '🔒 '}{t(`vehicleGrade${g.code[0]}${g.code.slice(1).toLowerCase()}`)} <b>{g.count}</b>/{g.limit}</button>
          ))}
        </div>
      )}
      {member && <RepairShop nameOf={(id) => market.carName(id) || t('vehicleMyCar')} onRepaired={() => engine?.refreshMyCar?.()} />}
      {note && <p className={`vc-notice ${note.kind}`} role="status">{note.text}</p>}
      {member && <PendingEdits engine={engine} onSaved={onCarsChanged} nameOf={(id) => market.carName(id) || t('vehicleMyCar')} />}
      {seatItem && <VehicleSeatEditor key={`${account}:${seatItem.assetId}`} item={seatItem} engine={engine} onClose={() => setSeatItem(null)} onSaved={onCarsChanged} />}
      {!items && <p className="garage-note">{t('vehicleLoading')}</p>}
      {items?.length === 0 && (
        <p className="garage-note">{t('vehicleGarageEmpty')} <button type="button" className="btn green" onClick={onDraw}>{t('vehicleDraw')}</button></p>
      )}
      {items?.length > 0 && shown.length === 0 && <p className="garage-note">{t('vehicleGradeEmpty')}</p>}
      <div className="garage-list">
        {shown?.map((it) => {
          const v = it.raw, grade = GRADES[it.grade];
          const name = it.kind === 'drawn' ? v.name : (rewardVehicleName(v) || market.carName(v.assetId) || v.vehicleTemplate?.code || t('vehicleMyCar'));
          const thumb = it.kind === 'drawn' ? v.sourceUrl : rewardVehicleThumbnail(v);
          const on = busy === it.key;
          return (
            <div key={it.key} className={`garage-card-wrap garage-unified${it.active ? ' active' : ''}`} data-kind={it.kind} data-id={it.id}>
              <div className="garage-card">
                <span className="garage-card-pics">
                  {thumb ? <img src={thumb} alt="" />
                    : it.kind === 'drawn' ? <span className="drawn-swatches" aria-hidden="true">{(v.colors ?? []).slice(0, 6).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                      : <span className="garage-noimg">🚗</span>}
                  {it.kind === 'car' && v.sourceUrl && <img className="garage-source" src={v.sourceUrl} alt={t('vehicleSourceImage')} />}
                </span>
                <b>{name}</b>
                <span className="garage-tier-row">
                  <span className="garage-tier" style={{ '--grade': grade.color }}>{t(`vehicleGrade${it.grade[0]}${it.grade.slice(1).toLowerCase()}`)}</span>
                  <span className="garage-speed" title={t('vehicleTierSpeedHelp')}>{t('vehicleSpeedValue', { speed: tierSpeed(it.grade) })}</span>
                </span>
                {it.active && <em>{t('vehicleRiding')}</em>}
              </div>
              <div className="vc-row">
                <button type="button" className="btn green" disabled={on} onClick={() => ride(it)}>{t(on ? 'vehicleLoading' : 'vehicleRide')}</button>
                {it.kind === 'car' && seatIds.includes(it.id) && <button type="button" className="btn" disabled={on} onClick={() => setSeatItem(v)}>{t('vehicleSeatEdit')}</button>}
                {it.sellable && <button type="button" className="btn" disabled={on} onClick={sell}>{t('vehicleSell')}</button>}
                {!it.sellable && it.deletable && <button type="button" className="btn" disabled={on} onClick={() => remove(it, name)}>{t('vehicleDelete')}</button>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** 결과 화면에서 고친 편집 중 저장하지 못한 것 (1116 기능 2): 차는 이미 저장됨 → 편집만 다시 저장 · 버리기 */
function PendingEdits({ engine, onSaved, nameOf }) {
  const { t } = useI18n();
  useSyncExternalStore(pendingEdits.subscribe, pendingEdits.version);
  const [busy, setBusy] = useState(null), [done, setDone] = useState('');
  const items = pendingEdits.all();
  if (!items.length) return done ? <p className="vc-notice ok" role="status">{done}</p> : null;
  const retry = async (assetId) => {
    setBusy(assetId); setDone('');
    try {
      const result = await resultSave.retryEdits(assetId);
      if (result) { engine?.myCarAppearanceSaved?.(assetId, result.appearance); setDone(t('garageEditRetried')); onSaved?.(); }
    } catch { /* 실패 이유는 pendingEdits 에 남아 아래에 보인다 */ } finally { setBusy(null); }
  };
  return <div className="vc-notice warn" role="status" aria-label={t('garageEditRetryTitle')}>
    <b>{t('garageEditRetryTitle')}</b>
    {items.map(({ assetId, error }) => <div key={assetId} className="vc-row">
      <span>{nameOf(assetId)}{error ? ` — ${error}` : ''}</span>
      <button type="button" className="btn green" disabled={busy === assetId} onClick={() => retry(assetId)}>{busy === assetId ? t('garageEditRetrying') : t('garageEditRetry')}</button>
      <button type="button" className="btn" disabled={busy === assetId} onClick={() => pendingEdits.remove(assetId)}>{t('garageEditDiscard')}</button>
    </div>)}
  </div>;
}
