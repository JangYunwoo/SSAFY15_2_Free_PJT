import { useRef } from 'react';
import { STOCK, MAX_DECALS } from '../../vehicle/customization.js';
import { STOCK_URLS } from '../../vehicle/template.js';

// 스티커 고르기(stock) · 내 그림 올리기 · 이 면에 붙은 스티커 목록
export default function DecalPanel({ doc, side, selected, dispatch, onUpload, uploading, disabled }) {
  const file = useRef(null);
  const full = doc.decals.length >= MAX_DECALS;
  return (
    <section className="vc-section" aria-label="스티커">
      <h3>스티커 <small>{doc.decals.length}/{MAX_DECALS}</small></h3>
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
          {uploading ? '그림 올리는 중…' : '내 그림 붙이기'}
        </button>
        {full && <small className="garage-note">스티커는 {MAX_DECALS}개까지예요</small>}
      </div>
      <ol className="vc-layers" aria-label="이 면의 스티커 (아래가 먼저 그려짐)">
        {doc.decals.map((d, i) => d.side === side && (
          <li key={i}>
            <button type="button" className={`vc-layer${i === selected ? ' sel' : ''}`} onClick={() => dispatch({ type: 'select', index: i })}>
              {i + 1}. {d.ref.kind === 'stock' ? (STOCK.items.find((s) => s.stockId === d.ref.stockId)?.label ?? d.ref.stockId) : '내 그림'}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
