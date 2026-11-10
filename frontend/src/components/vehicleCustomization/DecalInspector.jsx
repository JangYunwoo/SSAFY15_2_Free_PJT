import { useI18n } from '../../i18n.js';

// 고른 스티커 세부 조정: 위치·크기·회전·투명도 · 좌우 뒤집기 · 앞뒤 순서 · 복제 · 지우기
//  슬라이더 하나를 끄는 동안은 되돌리기 한 번 (pointer down/up 에 gesture)
const FIELDS = [
  { key: 'x', labelKey: 'vehicleDecalX', min: 0, max: 1, step: 0.001 },
  { key: 'y', labelKey: 'vehicleDecalY', min: 0, max: 1, step: 0.001 },
  { key: 'scale', labelKey: 'vehicleDecalScale', min: 0.01, max: 1, step: 0.001 },
  { key: 'rotation', labelKey: 'vehicleDecalRotation', min: -180, max: 179.99, step: 0.5, unit: '°' },
  { key: 'opacity', labelKey: 'vehicleDecalOpacity', min: 0, max: 1, step: 0.01 },
];

export default function DecalInspector({ doc, index, dispatch, disabled }) {
  const { t } = useI18n();
  const d = doc.decals[index];
  if (!d) return <p className="garage-note">{t('vehicleDecalSelectHint')}</p>;
  const set = (patch, live = true) => dispatch({ type: 'updateDecal', index, patch, live });
  const g = { onPointerDown: () => dispatch({ type: 'gestureStart' }), onPointerUp: () => dispatch({ type: 'gestureEnd' }), onKeyUp: () => dispatch({ type: 'gestureEnd' }), onKeyDown: () => dispatch({ type: 'gestureStart' }) };
  const n = doc.decals.length;
  return (
    <section className="vc-section" aria-label={t('vehicleDecalEdit')}>
      <h3>{t('vehicleSelectedDecal')} <small>{t(d.side === 'left' ? 'vehicleLeftSide' : 'vehicleRightSide')}</small></h3>
      {FIELDS.map((f) => (
        <label key={f.key} className="vc-slider">
          <span>{t(f.labelKey)}</span>
          <input type="range" min={f.min} max={f.max} step={f.step} value={d[f.key]} disabled={disabled} {...g}
            onChange={(e) => set({ [f.key]: Number(e.target.value) })} />
          <output>{f.key === 'rotation' ? `${d.rotation.toFixed(1)}°` : d[f.key].toFixed(f.key === 'opacity' ? 2 : 3)}</output>
        </label>
      ))}
      <div className="vc-row">
        <label><input type="checkbox" checked={d.flipX} disabled={disabled} onChange={(e) => set({ flipX: e.target.checked }, false)} /> {t('vehicleFlipHorizontal')}</label>
        <button type="button" className="btn" disabled={disabled} onClick={() => set({ side: d.side === 'left' ? 'right' : 'left' }, false)}>{t('vehicleMoveToOtherSide')}</button>
      </div>
      <div className="vc-row" aria-label={t('vehicleLayerOrder')}>
        <button type="button" className="btn" disabled={disabled || index === n - 1} onClick={() => dispatch({ type: 'zOrder', index, to: 'top' })}>{t('vehicleLayerTop')}</button>
        <button type="button" className="btn" disabled={disabled || index === n - 1} onClick={() => dispatch({ type: 'zOrder', index, to: 'up' })}>{t('vehicleLayerUp')}</button>
        <button type="button" className="btn" disabled={disabled || index === 0} onClick={() => dispatch({ type: 'zOrder', index, to: 'down' })}>{t('vehicleLayerDown')}</button>
        <button type="button" className="btn" disabled={disabled || index === 0} onClick={() => dispatch({ type: 'zOrder', index, to: 'bottom' })}>{t('vehicleLayerBottom')}</button>
      </div>
      <div className="vc-row">
        <button type="button" className="btn" disabled={disabled} onClick={() => dispatch({ type: 'duplicate', index })}>{t('vehicleDuplicate')}</button>
        <button type="button" className="btn" disabled={disabled} onClick={() => dispatch({ type: 'remove', index })}>{t('vehicleDelete')}</button>
      </div>
    </section>
  );
}
