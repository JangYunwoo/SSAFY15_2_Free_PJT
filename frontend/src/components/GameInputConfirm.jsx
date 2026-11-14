import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { call, newKey, sessionVersion } from '../api/v1.js';
import { uploadImage } from '../api/generationApi.js';
import { createInputCorrection } from '../vehicle/inputCorrection.js';
import { AiConfirm } from './AiGenerationView.jsx';

// Mounted for a captured input only. A mode/input/account change unmounts this
// session; late replies cannot replace the next session's selected input.
export default function GameInputConfirm({ ask, onConfirm, generationAvailable=false, unavailableReason,onRefreshAvailability, ...props }) {
  const [options, setOptions] = useState(null);
  const [sameSubject, setSameSubject] = useState(false);
  const confirmationNeeded = ['GAME_DESIGN', 'REALISTIC_PHOTO'].includes(ask.mode) && ask.drawings.length > 1;
  const epoch = useRef(sessionVersion());
  const current = () => sessionVersion() === epoch.current;
  const session = useMemo(() => createInputCorrection({ drawings: ask.drawings,
    upload: uploadImage, key: newKey, isCurrent: current,
    create: body => call('POST', '/vehicle-input/corrections', body),
    get: id => call('GET', `/vehicle-input/corrections/${id}`),
    cancel: id => call('DELETE', `/vehicle-input/corrections/${id}`),
  }), [ask]);
  const { items, busy, note } = useSyncExternalStore(session.subscribe, session.get, session.get);
  useEffect(() => {
    let live = true;
    if (ask.mode === 'GAME_DESIGN') call('GET', '/vehicle-input/correction/options')
      .then(v => { if (live && current()) setOptions(v); }).catch(() => {});
    return () => { live = false; session.dispose(); };
  }, [ask, session]);
  const confirm = () => { if (!generationAvailable || (confirmationNeeded && !sameSubject)) return; const selected = session.selected(); if (selected) onConfirm(selected, confirmationNeeded ? sameSubject : undefined); };
  return <AiConfirm {...props} preview={ask.url} sidePreview={ask.sideUrl} mode={ask.mode} busy={busy} confirmDisabled={!generationAvailable || (confirmationNeeded && !sameSubject)} onConfirm={confirm}>
    {!generationAvailable && <p role="status">{unavailableReason || '이 방식의 생성 서버가 준비되지 않았습니다.'} 원본과 입력 보정 선택은 유지되며, 지금은 생성 요청을 보내지 않습니다.</p>}
    {onRefreshAvailability && <button type="button" className="btn" disabled={busy} onClick={onRefreshAvailability}>생성 가능 상태 다시 확인</button>}
    {confirmationNeeded && <label><input type="checkbox" checked={sameSubject} onChange={event => setSameSubject(event.target.checked)} />두 입력은 같은 탈것의 서로 다른 모습입니다. 자동으로 같은 대상인지 판별하지 않습니다.</label>}
    {ask.mode === 'REALISTIC_PHOTO' && <p role="note">사진의 배경과 색상 프로필을 확인한 뒤 형상을 생성합니다. 한 장은 앞이 왼쪽인 옆모습을 사용해 주세요. 색 투영과 선택 설치하는 색상 texture 모델을 지원하며, 금속성·거칠기나 보이지 않는 면을 정확히 복원하지 않습니다. 모델 실행과 품질은 아직 검증되지 않았습니다.</p>}
    {ask.mode === 'GAME_DESIGN' && <section aria-label="손그림 입력 보정">
      <p>원본을 보존하며 게임 스타일 입력을 제안합니다. 자유로운 탈것 형태를 허용합니다.</p>
      {!options?.available && <p role="status">보정 모델이 준비되지 않았습니다. 원본으로 진행할 수 있습니다.</p>}
      {ask.drawings.map((drawing, index) => <div key={index}>
        <button type="button" className="btn" disabled={busy || !options?.available} onClick={() => session.correct(index)}>{index + 1}번 입력 {items[index] ? '다시 보정' : '보정'}</button>
        {items[index] && <><img src={items[index].previewUrl} alt={`${index + 1}번 보정 제안`} style={{ maxWidth: 240 }} />
          <button type="button" className="btn" disabled={busy} aria-pressed={!items[index].selected} onClick={() => session.select(index, false)}>원본 사용</button>
          <button type="button" className="btn" disabled={busy} aria-pressed={items[index].selected} onClick={() => session.select(index, true)}>보정본 사용</button></>}
      </div>)}
      {note && <p role="status">{note}</p>}
    </section>}
  </AiConfirm>;
}
