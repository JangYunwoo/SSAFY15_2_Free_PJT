import { useMemo, useState, useSyncExternalStore } from 'react';
import WheelChoicePanel from './WheelChoicePanel.jsx';
import { wheelsOf } from '../game/vehicleAppearance.js';
import VehiclePreview from './VehiclePreview.jsx';
import { CONFLICT_NOTE, createPaintSession, SAVE_NOTE, SWATCHES, UNSUPPORTED_REASON } from '../game/paintDraft.js';
import { saveAppearance } from '../api/vehicleApi.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

// ============================================================
//  🎨 내 차 색 바꾸기 (차체 단일 색상 MVP · 무료)
//  색 고르기(12색 · 직접 고르기) → 미리보기에 바로 보임 → 저장 · 처음 색으로 · 취소
//  칠할 자리가 검증되지 않은 차는 막고 이유를 보여 줌. 휠 · 부품 · 스티커 · 번호판 · 광택은 아직 없음
// ============================================================
export default function VehiclePaintEditor({ item, onSaved, onClose }) {
  const { language, t } = useI18n();
  // 차가 바뀔 때만 새로 시작 (저장 뒤 목록 항목이 갱신돼도 지금 상태 · 안내는 유지)
  const session = useMemo(() => createPaintSession(item, saveAppearance), [item.assetId]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = useSyncExternalStore(session.subscribe, session.get);
  const primary = s.draft.paint.primary;
  const dirty = primary !== s.baseline.appearance.paint.primary;
  const locked = !s.supported || s.saving;
  const paintMessage = (value, fallback) => {
    if (!value) return '';
    if (value === UNSUPPORTED_REASON) return t('vehiclePaintUnsupported');
    if (value === CONFLICT_NOTE) return t('vehiclePaintConflict');
    if (value === SAVE_NOTE) return t('vehiclePaintSaved');
    return language === 'ko' ? value : t(fallback);
  };

  async function save() {
    const saved = await session.save();
    if (saved) onSaved?.(s.vehicleAssetId, saved);
  }

  // 바퀴 방식 (4단계): 색과 따로 고르고 저장. 칠할 수 없는 차(AI 차체)도 바퀴는 바꿀 수 있다
  const [wheel, setWheel] = useState(() => wheelsOf(item.appearance));
  const [resolved, setResolved] = useState(null);
  const [wheelBusy, setWheelBusy] = useState(false);
  const [wheelNote, setWheelNote] = useState('');
  const savedWheel = wheelsOf(s.baseline.appearance);
  async function saveWheels() {
    if (wheelBusy || s.saving) return;
    setWheelBusy(true); setWheelNote('');
    try {
      const res = await saveAppearance(s.vehicleAssetId, s.baseline.revision, { ...s.baseline.appearance, wheels: wheel });
      const baseline = { revision: res.appearanceRevision, appearance: res.appearance };
      session.adopt(baseline);
      onSaved?.(s.vehicleAssetId, baseline);
      setWheelNote(t('vehicleWheelSaved'));
    } catch (e) {
      setWheel(savedWheel);
      setWheelNote(e?.code === 'APPEARANCE_REVISION_CONFLICT' ? t('vehicleAppearanceConflict') : localizedErrorMessage(e, t, 'vehicleWheelSaveFailed'));
    } finally { setWheelBusy(false); }
  }

  return (
    <div className="paint-editor">
      {item.glbUrl
        ? <VehiclePreview url={item.glbUrl} height={240} appearance={s.draft} onPaint={(kind) => session.modelPaint(kind)} views wheels={wheel} onWheels={setResolved} />
        : <p className="garage-note">{t('vehicleNo3dPreview')}</p>}

      {!s.supported && <p className="paint-reason" role="status">🔒 {paintMessage(s.reason, 'vehiclePaintUnsupported')}</p>}

      <div className="paint-swatches" role="radiogroup" aria-label={t('vehicleBodyColor')}>
        {SWATCHES.map((hex) => (
          <button key={hex} type="button" role="radio" aria-checked={primary === hex} aria-label={hex}
            className={`paint-swatch${primary === hex ? ' on' : ''}`} style={{ background: hex }}
            disabled={locked} onClick={() => session.pick(hex)} />
        ))}
        <label className={`paint-custom${locked ? ' off' : ''}`}>
          {t('vehiclePickCustomColor')}
          <input type="color" value={(primary || '#FFFFFF').toLowerCase()} disabled={locked}
            onChange={(e) => session.pick(e.target.value)} />
        </label>
      </div>
      <p className="garage-note">{primary ? t('vehiclePickedColor', { color: primary }) : t('vehicleOriginalCreatedColor')}</p>

      <div className="garage-actions">
        <button type="button" className="btn" disabled={s.saving} onClick={() => { session.cancel(); onClose?.(); }}>{t('vehicleClose')}</button>
        <button type="button" className="btn" disabled={locked || !primary} onClick={() => session.reset()}>{t('vehicleResetColor')}</button>
        <button type="button" className="btn" disabled={locked || !dirty} onClick={() => session.cancel()}>{t('vehicleUndo')}</button>
        <button type="button" className="btn green" disabled={locked || !dirty} onClick={save}>
          {t(s.saving ? 'vehicleSaving' : 'vehicleSaveFree')}
        </button>
      </div>
      {s.error && <p className="garage-note paint-error" role="alert">{paintMessage(s.error, 'vehiclePaintSaveFailed')}</p>}

      {item.glbUrl && <>
        <WheelChoicePanel resolved={resolved} value={wheel} disabled={wheelBusy || s.saving} onChange={setWheel} />
        <div className="garage-actions">
          <button type="button" className="btn" disabled={wheelBusy || wheel === savedWheel} onClick={() => setWheel(savedWheel)}>{t('vehicleUndoWheels')}</button>
          <button type="button" className="btn green" disabled={wheelBusy || wheel === savedWheel} onClick={saveWheels}>{t(wheelBusy ? 'vehicleSaving' : 'vehicleSaveWheelsFree')}</button>
        </div>
        {wheelNote && <p className="garage-note" role="status">{wheelNote}</p>}
      </>}
      {s.note && <p className="garage-note">{paintMessage(s.note, 'vehiclePaintSaved')}</p>}
    </div>
  );
}
