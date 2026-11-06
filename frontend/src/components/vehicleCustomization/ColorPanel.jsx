import { FINISHES, normalizeHex } from '../../vehicle/customization.js';
import { useI18n } from '../../i18n.js';

// 섬 분위기에 맞춘 추천 조합 (차체 · 보조)
export const PALETTE = [
  ['#FF8FA3', '#FFFFFF'], ['#C61E32', '#111111'], ['#2E6BD8', '#F5F5F5'], ['#3FA34D', '#FFE14D'],
  ['#FFB020', '#3A3220'], ['#7A4FD0', '#FFD23F'], ['#F5F5F5', '#2B2B33'], ['#111111', '#E8461E'],
];
export default function ColorPanel({ doc, dispatch, disabled }) {
  const { t } = useI18n();
  const finishLabel = { matte: t('vehicleFinishMatte'), glossy: t('vehicleFinishGlossy'), metallic: t('vehicleFinishMetallic') };
  return (
    <section className="vc-section" aria-label={t('vehicleColor')}>
      <h3>{t('vehicleColor')}</h3>
      <div className="vc-palette">
        {PALETTE.map(([b, s]) => (
          <button key={b + s} type="button" className={`vc-swatch${doc.bodyColor === b && doc.secondaryColor === s ? ' sel' : ''}`} disabled={disabled}
            style={{ background: `linear-gradient(135deg, ${b} 60%, ${s} 60%)` }} aria-label={t('vehicleColorPair', { body: b, secondary: s })}
            onClick={() => dispatch({ type: 'palette', bodyColor: b, secondaryColor: s })} />
        ))}
      </div>
      <div className="vc-row">
        <label>{t('vehicleBodyColor')} <input type="color" value={doc.bodyColor.toLowerCase()} disabled={disabled} onChange={(e) => dispatch({ type: 'bodyColor', color: normalizeHex(e.target.value) })} /></label>
        <label>{t('vehicleSecondaryColor')} <input type="color" value={doc.secondaryColor.toLowerCase()} disabled={disabled} onChange={(e) => dispatch({ type: 'secondaryColor', color: normalizeHex(e.target.value) })} /></label>
        <button type="button" className="btn" disabled={disabled} onClick={() => dispatch({ type: 'restoreColors' })}>{t('vehicleOriginalColors')}</button>
      </div>
      <div className="vc-row" role="radiogroup" aria-label={t('vehicleFinish')}>
        {FINISHES.map((f) => (
          <button key={f} type="button" role="radio" aria-checked={doc.finish === f} disabled={disabled}
            className={`btn${doc.finish === f ? ' green' : ''}`} onClick={() => dispatch({ type: 'finish', finish: f })}>{finishLabel[f]}</button>
        ))}
      </div>
    </section>
  );
}
