import { useState, useSyncExternalStore } from 'react';
import { interpretDraftSeat } from '../api/vehicleApi.js';
import VehicleSeatPreview from './VehicleSeatPreview.jsx';
import { SeatFields, AppearanceControls } from './VehicleSeatEditor.jsx';
import { SLOT_KIND } from '../game/vehicleAppearance.js';
import '../styles/vehicleSeat.css';

// 저장 전 생성 결과 편집 (1116 기능 2). 미리보기에만 바로 반영하고, 저장은 "내 차로 저장" 이 한다.
// draft = GET /me/vehicles/drafts/{jobId}/seat-editor 응답, session = createDraftSession (부모가 가짐: 패널을 닫아도 편집 유지).
export default function ResultEditPanel({ job, draft, session, wheels, look, disabled }) {
  const capability = draft.appearanceEnabled ? draft.appearanceCapability : null;
  const state = useSyncExternalStore(session.subscribe, session.get);
  // mode: camera 돌리기 · seat 착석점 찍기 · part 부위 색칠 (미리 만든 차)
  const [mode, setMode] = useState('camera'), [ready, setReady] = useState(false), [automatic, setAutomatic] = useState(null);
  const [part, setPart] = useState('body');
  const slotCar = !!capability && draft.partsEnabled === true && capability.primaryPaint === SLOT_KIND;
  const pickMode = mode === 'seat';
  const [text, setText] = useState(''), [inputError, setInputError] = useState('');
  const value = state.draft, locked = disabled || !ready;
  const change = next => { try { session.change(next); setInputError(''); } catch (e) { setInputError(e.message); } };
  const modify = (field, n, axis) => {
    const base = value ?? automatic;
    if (!base || !Number.isFinite(n)) return;
    change(axis === undefined ? { ...base, [field]: n } : { ...base, position: base.position.map((x, i) => i === axis ? n : x) });
  };
  const appearance = session.appearance();
  const preview = { assetId: job.jobId, glbUrl: job.artifact.previewUrl, appearance: { ...appearance, ...(wheels && wheels !== 'auto' ? { wheels } : {}) } };
  return <section className="seat-editor result-edit" aria-label="저장 전 편집" onKeyDown={e => e.stopPropagation()} onKeyUp={e => e.stopPropagation()}>
    <VehicleSeatPreview key={wheels} item={preview} seat={value} look={look} pickMode={pickMode && !locked}
      onPick={next => { try { session.select(next); setInputError(''); } catch (e) { setInputError(e.message); } }}
      onReady={seat => { setAutomatic(seat); setReady(true); }}
      partPick={slotCar && mode === 'part' && !locked} onPickPart={setPart} />
    <div className="vc-row">
      <button type="button" className="btn" aria-pressed={mode === 'camera'} onClick={() => setMode('camera')}>카메라 회전</button>
      <button type="button" className="btn" aria-pressed={pickMode} disabled={locked} onClick={() => setMode('seat')}>착석점 찍기</button>
      {slotCar && <button type="button" className="btn" aria-pressed={mode === 'part'} disabled={locked} onClick={() => setMode('part')}>부위 색칠</button>}
    </div>
    <p>{pickMode ? '차를 눌러 앉을 자리를 고르세요.' : mode === 'part' ? '색을 바꿀 부위를 눌러 고르세요. 드래그로 돌릴 수 있어요.' : '드래그로 돌려 보세요. 착석점 찍기로 앉을 자리를 고를 수 있어요.'} · {session.dirty() ? '고친 내용은 "내 차로 저장" 때 같이 저장돼요.' : '아직 고친 내용이 없어요.'}</p>
    <SeatFields value={value ?? automatic} locked={locked} modify={modify} />
    {capability && <AppearanceControls state={state} capability={capability} locked={locked} command={c => { try { session.command(c); setInputError(''); } catch (e) { setInputError(e.message); } }}
      partsEnabled={draft.partsEnabled === true} part={part} onPart={setPart} />}
    {draft.chatEnabled && <form onSubmit={e => { e.preventDefault(); session.chat(text, interpretDraftSeat, automatic).catch(err => setInputError(err.message)); }}>
      <label>채팅으로 고치기 <input aria-label="결과 편집 명령" maxLength={400} value={text} onChange={e => setText(e.target.value)} placeholder="조금 높여줘 / 노란색으로 해줘" disabled={locked} /></label>
      <button className="btn" disabled={locked || state.chatPending || !text.trim()}>{state.chatPending ? '해석 중…' : '미리보기 적용'}</button>
      {state.chatNote && <p role="status">{state.chatNote}</p>}
    </form>}
    <div className="vc-row">
      <button type="button" className="btn" disabled={locked || !state.past.length} onClick={() => session.undo()}>실행 취소</button>
      <button type="button" className="btn" disabled={locked || !state.future.length} onClick={() => session.redo()}>다시 적용</button>
      <button type="button" className="btn" disabled={locked || !session.dirty()} onClick={() => session.cancel()}>처음 상태로</button>
    </div>
    {(inputError || state.error) && <p role="alert">{inputError || state.error}</p>}
  </section>;
}
