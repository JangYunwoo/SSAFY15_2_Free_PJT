import { useCallback, useEffect, useState } from 'react';
import DrawnVehicleCustomizer from './DrawnVehicleCustomizer.jsx';
import { deleteDrawnVehicle, getDrawnVehicle, listDrawnVehicles, SAVE_ERROR, updateDrawnVehicle } from '../api/drawnVehicleApi.js';
import { canonicalLook } from '../vehicle/drawing3d/look.js';
import { shapeOf } from '../vehicle/drawing3d/meshDoc.js';
import { loadSavedModel } from '../vehicle/drawing3d/savedModel.js';
import { disposeModel } from '../vehicle/drawing3d/generate.js';
import { GRADES } from '../game/vehicleModels.js';
import { deleteConfirmText } from '../vehicle/ownership.js';

// ============================================================
//  내 그린 탈것 목록 (회원 · 서버 저장): 타기 · 꾸미기 · 지우기
//  - 불러오기 실패 복구: 저장 문서 → 원본 그림으로 다시 만들기 → 기본 3D 실루엣 (오류로 멈추지 않고 안내)
//  - 꾸미기 저장은 revision 을 같이 보낸다: 다른 창에서 먼저 바뀌었으면 409 → 최신 모습을 다시 불러와 보여 줌
// ============================================================
const RECOVERED = {
  regenerated: '저장된 몸통을 읽지 못해서 원본 그림으로 다시 만들었어요.',
  fallback: '저장된 몸통과 원본 그림을 읽지 못해서 기본 3D 실루엣으로 불러왔어요.',
};

// onCounts: 등급별 보유 대수(차 + 그린 탈것 · 서버 gradeCounts)를 차고 창 위쪽 줄에 알린다
export default function DrawnVehicleList({ engine, onCounts }) {
  const [items, setItems] = useState(null), [limit, setLimit] = useState(null); // limit: 서버가 정한 저장 한도 (지금 20대)
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [editing, setEditing] = useState(null); // { saved, model }

  const load = useCallback(async () => {
    try {
      const r = await listDrawnVehicles();
      setItems(r.items); setLimit(r.limit ?? null);
      if (r.gradeCounts) onCounts?.(r.gradeCounts);
    } catch { setItems([]); setNote({ kind: 'warn', text: '그린 탈것 목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.' }); }
  }, [onCounts]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => { if (editing && !editing.model.kept) disposeModel(editing.model); }, [editing]);

  async function open(id) {
    const saved = await getDrawnVehicle(id);
    const { model, recovered } = await loadSavedModel(saved);
    if (recovered) setNote({ kind: 'warn', text: RECOVERED[recovered] });
    return { saved, model };
  }

  async function ride(item) {
    setBusy(item.id); setNote(null);
    try {
      const { saved, model } = await open(item.id);
      engine?.rideDrawnVehicle?.(model, { modelCode: saved.model.modelCode, physics: saved.model.physics }, saved.id);
    } catch (e) { setNote({ kind: 'error', text: SAVE_ERROR[e?.code] ?? e?.message ?? '불러오지 못했어요.' }); }
    finally { setBusy(null); }
  }

  async function edit(item) {
    setBusy(item.id); setNote(null);
    try { setEditing(await open(item.id)); }
    catch (e) { setNote({ kind: 'error', text: SAVE_ERROR[e?.code] ?? '불러오지 못했어요.' }); }
    finally { setBusy(null); }
  }

  async function saveLook(look) {
    const { saved } = editing;
    try {
      // 부풀린 몸이면 꾸미기 모양 탭(두께 · 바퀴)도 같이 (서버는 mesh 의 그 두 값만 바꿈)
      const shape = editing.model.kind === 'inflate' && saved.mesh?.kind === 'inflate' ? shapeOf(editing.model) : null;
      const res = await updateDrawnVehicle(saved.id, { look: canonicalLook(look), revision: saved.revision, ...(shape ? { shape } : {}) });
      setNote({ kind: 'success', text: `'${res.name}' 꾸미기를 저장했어요.` });
      setEditing(null); load();
    } catch (e) {
      if (e?.code === 'DRAWN_VEHICLE_CONFLICT') {
        setNote({ kind: 'warn', text: SAVE_ERROR.DRAWN_VEHICLE_CONFLICT });
        setEditing(await open(saved.id));   // 최신 모습으로 다시 열기 (내 편집은 덮지 않고 버림 · 안내)
      } else setNote({ kind: 'error', text: SAVE_ERROR[e?.code] ?? e?.message ?? '저장하지 못했어요.' });
    }
  }

  async function remove(item) {
    if (!window.confirm(deleteConfirmText(item.name))) return;
    setBusy(item.id); setNote(null);
    try {
      await deleteDrawnVehicle(item.id);
      if (item.active) engine?.dropDrawnVehicle?.();
      setNote({ kind: 'success', text: `'${item.name}'을(를) 지웠어요.` });
      load();
    } catch (e) { setNote({ kind: 'error', text: SAVE_ERROR[e?.code] ?? '지우지 못했어요.' }); }
    finally { setBusy(null); }
  }

  if (editing) {
    return (
      <div className="drawn-list-edit">
        {note && <p className={`vc-notice ${note.kind}`} role="status">{note.text}</p>}
        <DrawnVehicleCustomizer key={`${editing.saved.id}:${editing.saved.revision}`} model={editing.model} doneLabel="꾸미기 저장" onDone={saveLook}>
          <button type="button" className="btn" onClick={() => setEditing(null)}>취소</button>
        </DrawnVehicleCustomizer>
      </div>
    );
  }

  return (
    <section className="vc-section drawn-list" aria-label="내 그린 탈것">
      <h3>내 그린 탈것 <small>{items ? (limit ? `${items.length} / ${limit}대` : `${items.length}대`) : '불러오는 중…'}</small></h3>
      {note && <p className={`vc-notice ${note.kind}`} role="status">{note.text}</p>}
      {items?.length === 0 && <p className="vc-cap">아직 저장한 그린 탈것이 없어요. 자동차 매장에서 그려 만들고 저장해 보세요.</p>}
      <div className="garage-list">
        {items?.map((v) => (
          <div key={v.id} className={`garage-card-wrap drawn-item${v.active ? ' active' : ''}`} data-id={v.id}>
            <div className="garage-card drawn-card">
              {v.sourceUrl
                ? <img className="garage-source" src={v.sourceUrl} alt="이 탈것을 만든 그림" />
                : <span className="drawn-swatches" aria-hidden="true">{v.colors.slice(0, 6).map((c, i) => <i key={i} style={{ background: c }} />)}</span>}
              <b>{v.name}</b>
              <small><i className="garage-grade-dot" style={{ background: (GRADES[v.grade] ?? GRADES.COMMON).color }} />{(GRADES[v.grade] ?? GRADES.COMMON).name} · {v.modelName} · {new Date(v.createdAt).toLocaleDateString()}</small>
              {v.active && <em>타는 중</em>}
            </div>
            <div className="vc-row">
              <button type="button" className="btn green" disabled={busy === v.id} onClick={() => ride(v)}>{busy === v.id ? '불러오는 중…' : '타기'}</button>
              <button type="button" className="btn" disabled={busy === v.id} onClick={() => edit(v)}>꾸미기</button>
              <button type="button" className="btn" disabled={busy === v.id} onClick={() => remove(v)}>지우기</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
