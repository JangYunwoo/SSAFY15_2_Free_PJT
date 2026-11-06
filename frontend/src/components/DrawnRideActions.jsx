import { useEffect, useRef, useState } from 'react';
import { vehicleModels } from '../api/vehicleModelApi.js';
import { createDrawnVehicle, DRAWN_SAVE_COST, SAVE_ERROR } from '../api/drawnVehicleApi.js';
import { uploadImage } from '../api/generationApi.js';
import { newKey } from '../api/v1.js';
import { fallbackModels, STARTER } from '../game/vehicleModels.js';
import { canonicalLook } from '../vehicle/drawing3d/look.js';
import { toMeshDoc } from '../vehicle/drawing3d/meshDoc.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

// 그린 탈것 다 꾸민 뒤: 성능(보유한 차종 모델) 고르기 · 저장(회원) · 섬에서 타기.
// 다른 주민 화면에는 서버에 저장 · 소환 선택된 탈것만 보인다 → 회원이 저장 안 하고 타면 먼저 저장하고 탄다
// 겉모습과 성능은 따로다 — 같은 몸통에 어떤 차종 모델이든 입힐 수 있다. 목록·보유·저장 검증은 서버가 한다
// 저장 실패 복구: 올린 원본 그림(fileId)과 저장 키를 기억해 두고, 결과를 모르는 실패(네트워크·5xx)는 같은 키로 다시 → 두 대가 생기지 않음
// 저장은 유료(DRAWN_SAVE_COST 냥 · 환불 없음) — 처음 저장할 때 한 번 묻는다. 같은 키 재시도는 다시 묻지 않음(서버도 한 번만 뺌)
export default function DrawnRideActions({ model, blob, sideBlob = null, member, onRide, onCoins, onSaved }) {
  const { t, formatNumber } = useI18n();
  const [owned, setOwned] = useState(null);
  const [code, setCode] = useState(STARTER);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(model.saved ?? null); // 서버 응답 { id, revision, … }
  const [note, setNote] = useState(null);
  const pending = useRef(null); // { key, fileId, body }

  useEffect(() => {
    let live = true;
    vehicleModels()
      .then((res) => { if (live) setOwned(res.models.filter((m) => m.owned)); })
      .catch(() => { if (live) setOwned(fallbackModels().filter((m) => m.starter)); });
    return () => { live = false; };
  }, []);

  const pick = owned?.find((m) => m.modelCode === code) ?? owned?.[0] ?? null;

  // 저장한 탈것 { id, … } 또는 실패하면 null
  async function save() {
    if (!blob) { setNote({ kind: 'error', text: t('drawnSaveNoSource') }); return null; }
    setSaving(true); setNote(null);
    const body = { name: name.trim() || t('drawnDefaultName'), mesh: toMeshDoc(model), look: canonicalLook(model.look), modelCode: pick?.modelCode ?? STARTER };
    const sameBody = pending.current && JSON.stringify(pending.current.body) === JSON.stringify(body);
    if (!sameBody && !window.confirm(t('drawnSaveConfirm', { cost: formatNumber(DRAWN_SAVE_COST) }))) { setSaving(false); return null; }
    // 내용이 바뀌었으면 새 키 (같은 키에 다른 본문은 서버가 거절). 올린 원본 그림은 그대로 다시 씀
    if (!sameBody) pending.current = { key: newKey(), fileId: pending.current?.fileId ?? null, sideFileId: pending.current?.sideFileId ?? null, body };
    const p = pending.current;
    // 앞 + 옆: 옆모습 원본 그림도 보관 (저장 문서가 깨졌을 때 두 그림으로 다시 만들기)
    const withSide = model.view === 'both' && sideBlob;
    try {
      if (!p.fileId) p.fileId = (await uploadImage(blob)).fileId;
      if (withSide && !p.sideFileId) p.sideFileId = (await uploadImage(sideBlob)).fileId;
      const res = await createDrawnVehicle({ ...body, sourceFileId: p.fileId, ...(withSide ? { sideSourceFileId: p.sideFileId } : {}) }, p.key);
      pending.current = null;
      if (res.coinBalance != null) onCoins?.(res.coinBalance);
      model.saved = res;
      setSaved(res);
      onSaved?.(res);
      setNote({ kind: 'success', text: t('drawnSaved', { name: res.name }) });
      return res;
    } catch (e) {
      const known = e?.status >= 400 && e.status < 500;
      if (e?.code === 'SOURCE_FILE_NOT_FOUND') { p.fileId = null; p.sideFileId = null; }      // 원본 그림부터 다시
      if (known && e?.code !== 'SOURCE_FILE_NOT_FOUND') pending.current = null;
      setNote({ kind: 'error', text: e?.code && SAVE_ERROR[e.code] ? t(`drawnSaveError${e.code}`) : (known ? localizedErrorMessage(e, t, 'drawnSaveFailed') : t('drawnSaveNetwork')) });
      return null;
    } finally { setSaving(false); }
  }

  // 섬에서 타기: 회원이면 저장(안 했으면)부터 → 소환 선택이 서버에 남아 다른 주민에게도 이 모습으로 보임
  async function ride() {
    const perf = pick ? { modelCode: pick.modelCode, physics: pick.physics } : null;
    const id = saved?.id ?? (member ? (await save())?.id ?? null : null);
    if (member && !id && !window.confirm(t('drawnRideUnsavedConfirm'))) return;
    onRide(perf, id);
  }

  return (
    <>
      {note && <p className={`vc-notice ${note.kind} drawn-save-note`} role="status">{note.text}</p>}
      <label className="drawn-perf">
        {t('drawnPerformance')}
        <select value={code} onChange={(e) => setCode(e.target.value)} disabled={!owned || !!saved} aria-label={t('drawnPerformanceModel')}>
          {(owned ?? []).map((m) => <option key={m.modelCode} value={m.modelCode}>{m.name} ({t('drawnStats', { speed: m.stats.speed, accel: m.stats.accel, steer: m.stats.steer })})</option>)}
        </select>
      </label>
      {member && !saved && <>
        <input className="vc-name" value={name} maxLength={30} placeholder={t('drawnVehicleName')} aria-label={t('drawnVehicleName')} onChange={(e) => setName(e.target.value)} />
        <button type="button" className="btn" disabled={saving || !owned} onClick={save}>{saving ? t('drawnSaving') : t('drawnSave', { cost: formatNumber(DRAWN_SAVE_COST) })}</button>
      </>}
      {!member && <span className="vc-cap">{t('drawnGuestSaveHelp')}</span>}
      <button type="button" className="btn green big" disabled={!owned || saving} onClick={ride}>
        {saving ? t('drawnSaving') : member && !saved ? t('drawnSaveAndRide', { cost: formatNumber(DRAWN_SAVE_COST) }) : t('drawnRideIsland')}</button>
    </>
  );
}
