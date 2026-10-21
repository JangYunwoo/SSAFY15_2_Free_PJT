import { useMemo, useSyncExternalStore } from 'react';
import VehiclePreview from './VehiclePreview.jsx';
import { createPaintSession, SWATCHES } from '../game/paintDraft.js';
import { saveAppearance } from '../api/vehicleApi.js';

// ============================================================
//  🎨 내 차 색 바꾸기 (차체 단일 색상 MVP · 무료)
//  색 고르기(12색 · 직접 고르기) → 미리보기에 바로 보임 → 저장 · 처음 색으로 · 취소
//  칠할 자리가 검증되지 않은 차는 막고 이유를 보여 줌. 휠 · 부품 · 스티커 · 번호판 · 광택은 아직 없음
// ============================================================
export default function VehiclePaintEditor({ item, onSaved, onClose }) {
  // 차가 바뀔 때만 새로 시작 (저장 뒤 목록 항목이 갱신돼도 지금 상태 · 안내는 유지)
  const session = useMemo(() => createPaintSession(item, saveAppearance), [item.assetId]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = useSyncExternalStore(session.subscribe, session.get);
  const primary = s.draft.paint.primary;
  const dirty = primary !== s.baseline.appearance.paint.primary;
  const locked = !s.supported || s.saving;

  async function save() {
    const saved = await session.save();
    if (saved) onSaved?.(s.vehicleAssetId, saved);
  }

  return (
    <div className="paint-editor">
      {item.glbUrl
        ? <VehiclePreview url={item.glbUrl} height={240} appearance={s.draft} onPaint={(kind) => session.modelPaint(kind)} />
        : <p className="garage-note">이 차는 3D 모델이 없어 미리 볼 수 없어요.</p>}

      {!s.supported && <p className="paint-reason" role="status">🔒 {s.reason}</p>}

      <div className="paint-swatches" role="radiogroup" aria-label="차체 색">
        {SWATCHES.map((hex) => (
          <button key={hex} type="button" role="radio" aria-checked={primary === hex} aria-label={hex}
            className={`paint-swatch${primary === hex ? ' on' : ''}`} style={{ background: hex }}
            disabled={locked} onClick={() => session.pick(hex)} />
        ))}
        <label className={`paint-custom${locked ? ' off' : ''}`}>
          직접 고르기
          <input type="color" value={(primary || '#FFFFFF').toLowerCase()} disabled={locked}
            onChange={(e) => session.pick(e.target.value)} />
        </label>
      </div>
      <p className="garage-note">{primary ? `고른 색 ${primary}` : '처음 만든 색 그대로'}</p>

      <div className="garage-actions">
        <button type="button" className="btn" disabled={s.saving} onClick={() => { session.cancel(); onClose?.(); }}>닫기</button>
        <button type="button" className="btn" disabled={locked || !primary} onClick={() => session.reset()}>처음 색으로</button>
        <button type="button" className="btn" disabled={locked || !dirty} onClick={() => session.cancel()}>되돌리기</button>
        <button type="button" className="btn green" disabled={locked || !dirty} onClick={save}>
          {s.saving ? '저장하는 중…' : '저장 (무료)'}
        </button>
      </div>
      {s.error && <p className="garage-note paint-error" role="alert">{s.error}</p>}
      {s.note && <p className="garage-note">{s.note}</p>}
    </div>
  );
}
