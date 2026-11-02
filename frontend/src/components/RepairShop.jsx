import { useCallback, useEffect, useState } from 'react';
import { repairVehicle, vehicleDurability } from '../api/vehicleApi.js';
import { newKey } from '../api/v1.js';
import { repairButtonText, repairRows, showRepairShop } from '../vehicle/repairShop.js';

// ============================================================
//  정비소 (13번 5장 · 10장 #9) — 차고 "내 차" 위에 고칠 차가 있을 때만 보인다
//  - 수리 한 번 = 버튼 한 번. 금액은 서버 값만 보여 주고 보내지 않는다
//  - 같은 버튼을 다시 눌러도 키를 다시 쓰면(응답 전 재시도) 한 번만 차감된다
// ============================================================
export default function RepairShop({ nameOf, onRepaired }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [keys] = useState(() => new Map());

  const load = useCallback(() => vehicleDurability().then(setData).catch(() => setData(null)), []);
  useEffect(() => { void load(); }, [load]);
  if (!showRepairShop(data)) return note ? <p className={`vc-notice ${note.kind}`} role="status">{note.text}</p> : null;

  async function repair(row) {
    setBusy(row.id); setNote(null);
    if (!keys.has(row.id)) keys.set(row.id, newKey());
    try {
      const r = await repairVehicle(row.id, keys.get(row.id));
      keys.delete(row.id);
      setNote({ kind: 'success', text: r.charged > 0 ? `수리했어요 (-${r.charged}냥).` : '수리했어요 (이번 주는 무료).' });
      onRepaired?.(r);
      await load();
    } catch (e) {
      if (e?.status && e.status < 500) keys.delete(row.id);
      setNote({ kind: 'error', text: e?.code === 'INSUFFICIENT_COIN' ? '냥이 모자라요.' : e?.message ?? '수리하지 못했어요.' });
    } finally { setBusy(null); }
  }

  const rows = repairRows(data, nameOf);
  return (
    <section className="garage-repair" aria-label="정비소">
      <b>🔧 정비소</b> <small>이번 주 수리비 상한 {data.weeklyRemaining}/{data.weeklyCap}냥 남음 · 내구도 {data.slowBelow}% 아래면 속도 −{data.slowPct}%</small>
      {note && <p className={`vc-notice ${note.kind}`} role="status">{note.text}</p>}
      {rows.map((row) => (
        <div key={row.id} className="vc-row">
          <span>{row.label}</span>
          <button type="button" className="btn green" disabled={busy === row.id} onClick={() => repair(row)}>
            {busy === row.id ? '수리 중…' : repairButtonText(row)}
          </button>
        </div>
      ))}
    </section>
  );
}
