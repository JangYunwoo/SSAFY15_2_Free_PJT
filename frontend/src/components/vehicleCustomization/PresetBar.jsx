import { useState } from 'react';
import { CONTRACT } from '../../vehicle/schema.js';
import { snapshotLabel } from '../../vehicle/presets.js';

const MAX_NAME = CONTRACT.limits.presetNameMaxLength;

// 차 한 대의 꾸미기(preset) 목록: 열기 · 이름 바꾸기 · 복제 · 지우기. 장착 중인 것은 ★
export default function PresetBar({ presets, openId, draft, busy, onOpen, onRename, onClone, onDelete }) {
  const [renaming, setRenaming] = useState(null); // { id, name }
  const current = presets.find((p) => p.customizationId === openId);
  return (
    <div className="vc-presets">
      <div className="vc-chips" role="tablist" aria-label="꾸미기 목록">
        {presets.map((p) => (
          <button key={p.customizationId} type="button" role="tab" aria-selected={p.customizationId === openId}
            className={`vc-chip${p.customizationId === openId ? ' sel' : ''}`} onClick={() => onOpen(p)} disabled={busy}>
            {p.active && <span title="장착 중">★ </span>}{p.name}
            {snapshotLabel(p.snapshot) && <small className="vc-chip-note"> {snapshotLabel(p.snapshot)}</small>}
          </button>
        ))}
        {draft && <span className="vc-chip sel draft">새 꾸미기 (저장 전)</span>}
      </div>
      {current && !renaming && (
        <div className="vc-preset-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => setRenaming({ id: current.customizationId, name: current.name })}>이름 바꾸기</button>
          <button type="button" className="btn" disabled={busy} onClick={() => onClone(current)}>복제</button>
          <button type="button" className="btn" disabled={busy || presets.length <= 1} title={presets.length <= 1 ? '마지막 꾸미기는 지울 수 없어요' : current.active ? '지우면 기본 꾸미기로 바뀌어요' : ''} onClick={() => onDelete(current)}>지우기</button>
        </div>
      )}
      {renaming && (
        <form className="vc-rename" onSubmit={(e) => { e.preventDefault(); const name = renaming.name.trim(); if (name) { onRename(current, name); setRenaming(null); } }}>
          <input value={renaming.name} maxLength={MAX_NAME} autoFocus aria-label="꾸미기 이름" onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} />
          <button type="submit" className="btn green" disabled={busy || !renaming.name.trim()}>바꾸기</button>
          <button type="button" className="btn" onClick={() => setRenaming(null)}>취소</button>
        </form>
      )}
    </div>
  );
}
