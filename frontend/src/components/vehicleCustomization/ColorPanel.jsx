import { FINISHES, normalizeHex } from '../../vehicle/customization.js';

// 섬 분위기에 맞춘 추천 조합 (차체 · 보조)
export const PALETTE = [
  ['#FF8FA3', '#FFFFFF'], ['#C61E32', '#111111'], ['#2E6BD8', '#F5F5F5'], ['#3FA34D', '#FFE14D'],
  ['#FFB020', '#3A3220'], ['#7A4FD0', '#FFD23F'], ['#F5F5F5', '#2B2B33'], ['#111111', '#E8461E'],
];
const FINISH_LABEL = { matte: '무광', glossy: '유광', metallic: '메탈릭' };

export default function ColorPanel({ doc, dispatch, disabled }) {
  return (
    <section className="vc-section" aria-label="색">
      <h3>색</h3>
      <div className="vc-palette">
        {PALETTE.map(([b, s]) => (
          <button key={b + s} type="button" className={`vc-swatch${doc.bodyColor === b && doc.secondaryColor === s ? ' sel' : ''}`} disabled={disabled}
            style={{ background: `linear-gradient(135deg, ${b} 60%, ${s} 60%)` }} aria-label={`차체 ${b} 보조 ${s}`}
            onClick={() => dispatch({ type: 'palette', bodyColor: b, secondaryColor: s })} />
        ))}
      </div>
      <div className="vc-row">
        <label>차체 <input type="color" value={doc.bodyColor.toLowerCase()} disabled={disabled} onChange={(e) => dispatch({ type: 'bodyColor', color: normalizeHex(e.target.value) })} /></label>
        <label>보조 <input type="color" value={doc.secondaryColor.toLowerCase()} disabled={disabled} onChange={(e) => dispatch({ type: 'secondaryColor', color: normalizeHex(e.target.value) })} /></label>
        <button type="button" className="btn" disabled={disabled} onClick={() => dispatch({ type: 'restoreColors' })}>원래 색</button>
      </div>
      <div className="vc-row" role="radiogroup" aria-label="마감">
        {FINISHES.map((f) => (
          <button key={f} type="button" role="radio" aria-checked={doc.finish === f} disabled={disabled}
            className={`btn${doc.finish === f ? ' green' : ''}`} onClick={() => dispatch({ type: 'finish', finish: f })}>{FINISH_LABEL[f]}</button>
        ))}
      </div>
    </section>
  );
}
