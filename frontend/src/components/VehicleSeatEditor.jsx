import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { getVehicleSeat, saveVehicleSeat, interpretVehicleSeat } from '../api/vehicleApi.js';
import { sessionVersion } from '../api/v1.js';
import { createSeatSession, SEAT_LIMITS, SEAT_STEP } from '../game/seatEdit.js';
import VehicleSeatPreview from './VehicleSeatPreview.jsx';
import VehicleQualityPanel from './VehicleQualityPanel.jsx';
import { BODY_PAINT_KINDS, SLOT_KIND } from '../game/vehicleAppearance.js';
import { PAINT_SLOT_LABELS } from '../game/visualEdit.js';
import '../styles/vehicleSeat.css';

export default function VehicleSeatEditor({ item, engine, onClose, onSaved }) {
  const [loaded, setLoaded] = useState(null), [error, setError] = useState('');
  const epoch = sessionVersion();
  useEffect(() => {
    let active = true; setLoaded(null); setError('');
    getVehicleSeat(item.assetId).then(result => { if (active && epoch === sessionVersion()) setLoaded(result); })
      .catch(e => { if (active && epoch === sessionVersion()) setError(e.message || '불러오지 못했습니다.'); });
    return () => { active = false; };
  }, [item.assetId, epoch]);
  if (!loaded) return <div><p role="status">{error || '착석 설정을 불러오는 중…'}</p><button className="btn" onClick={onClose}>닫기</button></div>;
  return <SeatControls key={`${epoch}:${item.assetId}`} item={item} loaded={loaded} epoch={epoch} engine={engine} onClose={onClose} onSaved={onSaved} />;
}

function SeatControls({ item, loaded, epoch, engine, onClose, onSaved }) {
  const session = useMemo(() => createSeatSession({ assetId: item.assetId, revision: loaded.appearanceRevision, seat: loaded.appearance?.seat,appearance:loaded.appearance,editCapability:loaded.appearanceEnabled?loaded.appearanceCapability:null }, saveVehicleSeat, () => epoch === sessionVersion()), [item.assetId, epoch, loaded]);
  useEffect(() => { session.activate(); return () => session.dispose(); }, [session]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  const [pickMode, setPickMode] = useState(false), [ready, setReady] = useState(false), [inputError, setInputError] = useState('');
  const [automatic, setAutomatic] = useState(null), [text, setText] = useState('');
  const [partMode, setPartMode] = useState(false), [part, setPart] = useState('body');
  const slotCar = loaded.appearanceEnabled && loaded.partsEnabled && loaded.appearanceCapability?.primaryPaint === SLOT_KIND;
  const dirty = session.dirty();
  const value = state.draft;
  const locked = state.saving || !ready;
  const change = next => { try { session.change(next); setInputError(''); } catch (e) { setInputError(e.message); } };
  const modify = (field, n, axis) => {
    if (!value || !Number.isFinite(n)) return;
    change(axis === undefined ? { ...value, [field]: n } : { ...value, position: value.position.map((x, i) => i === axis ? n : x) });
  };
  const save = async () => {
    const result = await session.save();
    if (result && epoch === sessionVersion()) { engine?.myCarAppearanceSaved?.(item.assetId, result.appearance); onSaved?.(); }
  };
  const requery = async () => {
    try { session.rebase(await getVehicleSeat(item.assetId)); } catch (e) { setInputError(e.message); }
  };
  return <section className="seat-editor" aria-label="착석 위치 편집" onKeyDown={e => e.stopPropagation()} onKeyUp={e => e.stopPropagation()}>
    <h3>착석 위치·방향·캐릭터 크기{loaded.appearanceEnabled?' · 기본 외형':''}</h3>
    <VehicleSeatPreview item={{ ...item, appearance: session.appearance() }} seat={value} look={engine?.seatPreviewLook} pickMode={pickMode && !locked} onPick={next => { try { session.select(next); setInputError(''); } catch (e) { setInputError(e.message); } }} onReady={seat => { setAutomatic(seat); setReady(true); }}
      partPick={slotCar && partMode && !locked} onPickPart={setPart} />
    <div className="vc-row"><button className="btn" aria-pressed={!pickMode && !partMode} onClick={() => { setPickMode(false); setPartMode(false); }}>카메라 회전</button><button className="btn" aria-pressed={pickMode} disabled={locked} onClick={() => { setPickMode(true); setPartMode(false); }}>차체 표면 선택</button>
      {slotCar && <button className="btn" aria-pressed={partMode} disabled={locked} onClick={() => { setPartMode(true); setPickMode(false); }}>부위 색칠</button>}</div>
    <p>{pickMode ? '차체를 눌러 엉덩이 기준점을 선택하세요. 확대·축소는 가능합니다.' : '드래그로 회전하고 확대·축소하세요. 표면 선택 모드에서 착석점을 찍을 수 있습니다.'}</p>
    <p role="status">{value ? `선택점: ${value.position.map(x => x.toFixed(3)).join(', ')} / ${value.yawDegrees}° / 크기 ${value.avatarScale}배` : '기존 자동 착석 사용 — 표면을 선택하면 수동 조절을 시작합니다.'} · {dirty ? '저장 전 변경 있음' : '저장된 상태'}</p>
    <p>위치는 차체 폭·높이·길이의 배수입니다. 운전자가 앞(+Z)을 볼 때 +X 왼쪽 · +Y 위 · −X 오른쪽입니다. 실제 cm가 아닙니다. 크기 1배는 서 있는 캐릭터 키가 차체 최대 치수의 절반인 기준입니다.</p>
    <SeatFields value={value} locked={locked} modify={modify} />
    {loaded.appearanceEnabled && <AppearanceControls state={state} capability={loaded.appearanceCapability} locked={locked} command={c=>{try{session.command(c);setInputError('');}catch(e){setInputError(e.message);}}}
      partsEnabled={loaded.partsEnabled} part={part} onPart={setPart} />}
    {loaded.chatEnabled && <form onSubmit={e => { e.preventDefault(); session.chat(text, interpretVehicleSeat, automatic).catch(e => setInputError(e.message)); }}>
      <label>{loaded.appearanceEnabled?'채팅으로 착석·지원 외형 수정':'채팅으로 착석 수정'} <input aria-label="착석 수정 명령" maxLength={400} value={text} onChange={e => setText(e.target.value)} placeholder="조금 높여줘 / 오른쪽으로 30도" disabled={locked} /></label>
      <button className="btn" disabled={locked || state.chatPending || !text.trim()}>{state.chatPending ? '해석 중…' : '미리보기 적용'}</button>
      <p>{loaded.appearanceEnabled?'착석과 아래에 지원으로 표시된 차체 색·바퀴 크기·기존 부품 표시만 수정합니다. 새 부품 생성·형상 재생성과 실제 cm는 지원하지 않습니다.':'위치·방향·캐릭터 크기·초기화·실행 취소·다시 적용만 지원합니다. 색상·바퀴·차체 수정과 실제 cm는 지원하지 않습니다.'} 조금 이동 = 차체 치수의 0.05배.</p>
      <p>{state.selected ? `마지막으로 찍은 표면: ${state.selected.position.map(n => n.toFixed(3)).join(', ')}` : '아직 찍은 표면이 없습니다.'}</p>
      {state.chatNote && <p role="status">{state.chatNote}</p>}
    </form>}
    <div className="vc-row">
      <button className="btn" disabled={locked || !state.past.length} onClick={() => session.undo()}>실행 취소</button>
      <button className="btn" disabled={locked || !state.future.length} onClick={() => session.redo()}>다시 적용</button>
      <button className="btn" disabled={locked || !value} onClick={() => session.reset()}>자동 착석으로 초기화</button>
      <button className="btn" disabled={state.saving} onClick={() => { session.cancel(); onClose(); }}>취소·닫기</button>
      <button className="btn green" disabled={locked || !dirty || state.conflict} onClick={save}>{state.saving ? '저장 중…' : '저장'}</button>
      {state.conflict && <button className="btn" onClick={requery}>최신 상태 다시 조회</button>}
    </div>
    {(inputError || state.error) && <p role="alert">{inputError || state.error}</p>}
    {state.note && <p role="status">{state.note}</p>}
    {loaded.qualityEnabled && <VehicleQualityPanel assetId={item.assetId} revision={state.revision} />}
  </section>;
}

/** 착석 슬라이더 (좌우 · 높이 · 앞뒤 · 방향 · 캐릭터 크기). 내 차 편집과 생성 결과 편집이 같이 씀 */
export function SeatFields({ value, locked, modify }) {
  const field = (label, n, limits, step, set) => <label className="seat-field">{label}
    <div><button type="button" className="btn" aria-label={`${label} 줄이기`} disabled={locked || !value || n <= limits[0]} onClick={() => set(Number(Math.max(limits[0], n - step).toFixed(4)))}>−</button>
      <input aria-label={label} type="number" min={limits[0]} max={limits[1]} step={step} value={n ?? ''} disabled={locked || !value} onChange={e => { if (e.target.value !== '') set(Number(e.target.value)); }} />
      <button type="button" className="btn" aria-label={`${label} 늘리기`} disabled={locked || !value || n >= limits[1]} onClick={() => set(Number(Math.min(limits[1], n + step).toFixed(4)))}>＋</button></div>
    <input aria-label={`${label} 슬라이더`} type="range" min={limits[0]} max={limits[1]} step={step} value={n ?? 0} disabled={locked || !value} onChange={e => set(Number(e.target.value))} />
  </label>;
  return <div className="seat-fields">
    {['좌/우 (폭 배수)', '위/아래 (높이 배수)', '앞/뒤 (길이 배수)'].map((label, i) => <div key={label}>{field(label, value?.position[i], SEAT_LIMITS.position[i], SEAT_STEP, n => modify('position', n, i))}</div>)}
    {field('방향 (도, +는 왼쪽 회전)', value?.yawDegrees, SEAT_LIMITS.yawDegrees, 5, n => modify('yawDegrees', n))}
    {field('캐릭터 크기 (배)', value?.avatarScale, SEAT_LIMITS.avatarScale, .05, n => modify('avatarScale', n))}
  </div>;
}

export function AppearanceControls({state,capability,locked,command,partsEnabled=false,part='body',onPart}) {
  const slotCar=capability?.primaryPaint===SLOT_KIND;
  const body=BODY_PAINT_KINDS.includes(capability?.primaryPaint) && !slotCar, visual=capability?.visual;
  const wheels=!!visual?.wheelNodes?.length, parts=Object.entries(visual?.parts ?? {});
  const scale=state.visualDraft?.wheelScale ?? 1;
  return <section aria-label="식별 가능한 기본 외형">
    <h4>이 차량에서 지원하는 외형</h4>
    <p>차체 색: {body?'지원':'구분되는 차체 재질 없음'} · 바퀴 크기: {wheels?'지원':'분리된 바퀴 mesh 없음'} · 기존 부품: {parts.length?`${parts.length}개`:'식별 정보 없음'}</p>
    {slotCar && <PartPaintControls state={state} slots={capability.slots ?? []} enabled={partsEnabled} locked={locked} part={part} onPart={onPart} command={command} />}
    {body && <label>차체 색 <input type="color" aria-label="차체 색" value={state.primaryDraft ?? '#FFFFFF'} disabled={locked} onChange={e=>command({type:'bodyColor',value:e.target.value})} /><button type="button" className="btn" disabled={locked || !state.primaryDraft} onClick={()=>command({type:'bodyColor',value:null})}>원본 색</button></label>}
    {wheels && <label>바퀴 시각 크기 ({scale}배)
      <div className="vc-row"><button type="button" className="btn" disabled={locked || scale<=.5} onClick={()=>command({type:'wheelScale',value:-.05,relative:true})}>−</button>
        <input type="number" aria-label="바퀴 시각 크기" min="0.5" max="1.5" step="0.05" value={scale} disabled={locked} onChange={e=>{if(e.target.value!=='')command({type:'wheelScale',value:Number(e.target.value),relative:false});}} />
        <button type="button" className="btn" disabled={locked || scale>=1.5} onClick={()=>command({type:'wheelScale',value:.05,relative:true})}>＋</button></div>
      <input type="range" aria-label="바퀴 크기 슬라이더" min="0.5" max="1.5" step="0.05" value={scale} disabled={locked} onChange={e=>command({type:'wheelScale',value:Number(e.target.value),relative:false})} />
    </label>}
    {parts.map(([id,label])=><label key={id}><input type="checkbox" disabled={locked} checked={!state.visualDraft?.hiddenParts.includes(id)} onChange={e=>command({type:'partVisibility',part:id,visible:e.target.checked})} />{label} 표시</label>)}
    <button type="button" className="btn" disabled={locked || (!state.primaryDraft && !state.visualDraft && !state.partsDraft)} onClick={()=>command({type:'visualReset'})}>외형 기본값 복원</button>
    <p>공유 원본 GLB·충돌체·속도는 바꾸지 않습니다. 착석과 외형은 함께 실행 취소하고 명시적으로 저장할 수 있습니다.</p>
  </section>;
}

/** 부위별 색 (1116 미리 만든 차): 부위를 고르고(차를 누르거나 단추) 그 부위 색만 바꾼다. 꺼져 있으면 저장된 색만 보인다 */
export function PartPaintControls({ state, slots, enabled, locked, part, onPart, command }) {
  const colorOf = slot => (slot === 'body' ? state.primaryDraft : state.partsDraft?.[slot]) ?? null;
  const current = slots.includes(part) ? part : slots[0];
  if (!enabled) return <p>부위별 색 바꾸기가 꺼져 있어요. 저장된 색은 그대로 보여요.</p>;
  return <section className="part-paint" aria-label="부위별 색">
    <p>부위 색칠 모드에서 차를 누르거나 아래에서 부위를 고른 뒤 색을 바꾸세요.</p>
    <div className="vc-row" role="group" aria-label="칠할 부위">
      {slots.map(slot => <button key={slot} type="button" className="btn" aria-pressed={slot === current} disabled={locked} onClick={() => onPart?.(slot)}>
        <span aria-hidden="true" className="part-swatch" style={{ background: colorOf(slot) ?? 'transparent' }} />{PAINT_SLOT_LABELS[slot] ?? slot}</button>)}
    </div>
    {current && <label>{PAINT_SLOT_LABELS[current] ?? current} 색 <input type="color" aria-label={`${PAINT_SLOT_LABELS[current] ?? current} 색`} value={colorOf(current) ?? '#FFFFFF'} disabled={locked}
      onChange={e => command({ type: 'partColor', part: current, value: e.target.value })} />
      <button type="button" className="btn" disabled={locked || !colorOf(current)} onClick={() => command({ type: 'partColor', part: current, value: null })}>원래 색</button></label>}
  </section>;
}
