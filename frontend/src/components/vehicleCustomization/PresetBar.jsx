import { useState } from 'react';
import { CONTRACT } from '../../vehicle/schema.js';
import { snapshotLabel } from '../../vehicle/presets.js';
import { useI18n } from '../../i18n.js';

const MAX_NAME = CONTRACT.limits.presetNameMaxLength;

// 차 한 대의 꾸미기(preset) 목록: 열기 · 이름 바꾸기 · 복제 · 지우기. 장착 중인 것은 ★
export default function PresetBar({ presets, openId, draft, busy, onOpen, onRename, onClone, onDelete }) {
  const { t } = useI18n();
  const [renaming, setRenaming] = useState(null); // { id, name }
  const current = presets.find((p) => p.customizationId === openId);
  return (
    <div className="vc-presets">
      <div className="vc-chips" role="tablist" aria-label={t('vehiclePresetList')}>
        {presets.map((p) => (
          <button key={p.customizationId} type="button" role="tab" aria-selected={p.customizationId === openId}
            className={`vc-chip${p.customizationId === openId ? ' sel' : ''}`} onClick={() => onOpen(p)} disabled={busy}>
            {p.active && <span title={t('vehiclePresetActive')}>★ </span>}{p.name}
            {snapshotLabel(p.snapshot) && <small className="vc-chip-note"> {snapshotLabel(p.snapshot)}</small>}
          </button>
        ))}
        {draft && <span className="vc-chip sel draft">{t('vehiclePresetUnsaved')}</span>}
      </div>
      {current && !renaming && (
        <div className="vc-preset-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => setRenaming({ id: current.customizationId, name: current.name })}>{t('vehicleRename')}</button>
          <button type="button" className="btn" disabled={busy} onClick={() => onClone(current)}>{t('vehicleDuplicate')}</button>
          <button type="button" className="btn" disabled={busy || presets.length <= 1} title={presets.length <= 1 ? t('vehicleCannotDeleteLastPreset') : current.active ? t('vehicleDeleteActivePreset') : ''} onClick={() => onDelete(current)}>{t('vehicleDelete')}</button>
        </div>
      )}
      {renaming && (
        <form className="vc-rename" onSubmit={(e) => { e.preventDefault(); const name = renaming.name.trim(); if (name) { onRename(current, name); setRenaming(null); } }}>
          <input value={renaming.name} maxLength={MAX_NAME} autoFocus aria-label={t('vehiclePresetName')} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} />
          <button type="submit" className="btn green" disabled={busy || !renaming.name.trim()}>{t('vehicleChange')}</button>
          <button type="button" className="btn" onClick={() => setRenaming(null)}>{t('cancel')}</button>
        </form>
      )}
    </div>
  );
}
