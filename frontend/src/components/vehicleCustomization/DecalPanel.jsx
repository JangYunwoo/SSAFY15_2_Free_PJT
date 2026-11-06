import { useRef } from 'react';
import { STOCK, MAX_DECALS } from '../../vehicle/customization.js';
import { STOCK_URLS } from '../../vehicle/template.js';
import { useI18n } from '../../i18n.js';

// 스티커 고르기(stock) · 내 그림 올리기 · 이 면에 붙은 스티커 목록
export default function DecalPanel({ doc, side, selected, dispatch, onUpload, uploading, disabled }) {
  const { t } = useI18n();
  const file = useRef(null);
  const full = doc.decals.length >= MAX_DECALS;
  return (
    <section className="vc-section" aria-label={t('vehicleDecals')}>
      <h3>{t('vehicleDecals')} <small>{doc.decals.length}/{MAX_DECALS}</small></h3>
      <div className="vc-stock">
        {STOCK.items.map((s) => (
          <button key={s.stockId} type="button" className="vc-stock-item" disabled={disabled || full} title={s.label}
            onClick={() => dispatch({ type: 'addDecal', ref: { kind: 'stock', stockId: s.stockId }, side, scale: s.width > s.height * 2 ? 0.4 : 0.15 })}>
            <img src={STOCK_URLS[s.stockId]} alt={s.label} className={s.tint === 'secondary' ? 'tinted' : ''} />
          </button>
        ))}
      </div>
      <div className="vc-row">
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onUpload(f); }} />
        <button type="button" className="btn" disabled={disabled || full || uploading} onClick={() => file.current?.click()}>
          {uploading ? t('vehicleImageUploading') : t('vehicleAttachMyImage')}
        </button>
        {full && <small className="garage-note">{t('vehicleDecalLimit', { count: MAX_DECALS })}</small>}
      </div>
      <ol className="vc-layers" aria-label={t('vehicleSideDecalList')}>
        {doc.decals.map((d, i) => d.side === side && (
          <li key={i}>
            <button type="button" className={`vc-layer${i === selected ? ' sel' : ''}`} onClick={() => dispatch({ type: 'select', index: i })}>
              {i + 1}. {d.ref.kind === 'stock' ? (STOCK.items.find((s) => s.stockId === d.ref.stockId)?.label ?? d.ref.stockId) : t('vehicleMyImage')}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
