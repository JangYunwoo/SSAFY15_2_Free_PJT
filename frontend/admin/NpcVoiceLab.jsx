import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '../src/api/v1.js';
import { adminReason } from './adminApi.js';
import { LABELS, NAMES, OPTIONS, candidateBatch, generateMissingCandidates, settingsChanged, validSettings } from './npcVoiceSettings.js';

const errorText = (error) => error?.message || '요청에 실패했어요.';
const rowFrom = (entry, candidates = [null, null, null]) => ({ saved: entry, draft: { ...entry.settings }, candidates, selected: null, candidateError: '', busy: false, error: '', conflict: false });

export default function NpcVoiceLab() {
  const [rows, setRows] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [reason, setReason] = useState('');
  const [text, setText] = useState('');
  const [preview, setPreview] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [generating, setGenerating] = useState('');
  const generationLock = useRef(false);
  const audio = useRef(null);
  const sequence = useRef(0);
  const mounted = useRef(true);

  const stopAudio = useCallback(() => {
    sequence.current += 1;
    if (audio.current) {
      audio.current.player.pause();
      URL.revokeObjectURL(audio.current.url);
      audio.current = null;
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stopAudio(); };
  }, [stopAudio]);

  const load = useCallback(async () => {
    setLoading(true); setLoadError('');
    try {
      const data = await call('GET', '/admin/npc/voices');
      if (!data?.voices || Object.keys(NAMES).some((code) => !validSettings(data.voices[code]?.settings))) throw new Error('음성 설정 응답이 올바르지 않아요.');
      if (mounted.current) setRows(Object.fromEntries(Object.keys(NAMES).map((code) => [code, rowFrom(data.voices[code])])));
    } catch (error) { if (mounted.current) setLoadError(errorText(error)); }
    finally { if (mounted.current) setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const patch = (code, update) => setRows((old) => ({ ...old, [code]: { ...old[code], ...update } }));
  const save = async (code, candidateId = null) => {
    const row = rows[code], why = adminReason(reason);
    if (!why || row.busy || generating === code || row.conflict || (candidateId ? !row.candidates.some((c) => c?.id === candidateId) : !validSettings(row.draft) || !settingsChanged(row.saved.settings, row.draft))) return;
    patch(code, { busy: true, error: '' });
    try {
      const entry = await call('PUT', `/admin/npc/voices/${code}`, { ...(candidateId ? { candidateId } : { settings: row.draft }), revision: row.saved.revision, reason: why });
      if (!validSettings(entry?.settings)) throw new Error('저장 응답이 올바르지 않아요. 다시 불러와 확인해 주세요.');
      if (mounted.current) patch(code, rowFrom(entry));
    } catch (error) {
      if (mounted.current && error?.status === 410 && candidateId) {
        patch(code, { busy: false, candidates: row.candidates.map((c) => c?.id === candidateId ? null : c), selected: null, candidateError: '후보가 만료됐어요. 빠진 후보를 다시 생성해 주세요.' });
      } else if (mounted.current) patch(code, { busy: false, conflict: error?.status === 409, error: error?.status === 409 ? '다른 관리자가 설정을 변경했어요. 현재 편집 내용은 유지됩니다. 다시 불러오면 편집 내용이 사라져요.' : errorText(error) });
    }
  };
  const reload = async (code) => {
    patch(code, { busy: true, error: '' });
    try {
      const data = await call('GET', '/admin/npc/voices');
      const entry = data?.voices?.[code];
      if (!validSettings(entry?.settings)) throw new Error('음성 설정 응답이 올바르지 않아요.');
      if (mounted.current) patch(code, rowFrom(entry, rows[code].candidates));
    } catch (error) { if (mounted.current) patch(code, { busy: false, error: errorText(error) }); }
  };
  const generate = async (code) => {
    if (generationLock.current || (preview && Object.hasOwn(NAMES, preview))) return;
    generationLock.current = true; setGenerating(code);
    const complete = rows[code].candidates.every(Boolean);
    const existing = candidateBatch(rows[code].candidates);
    if (preview) { stopAudio(); setPreview(''); }
    patch(code, { candidateError: '', ...(complete ? { candidates: existing, selected: null } : {}) });
    try {
      const failed = await generateMissingCandidates(existing,
        (variant) => call('POST', `/admin/npc/voices/${code}/candidates`, { variant }, undefined, 20000),
        (candidates) => patch(code, { candidates }), () => mounted.current);
      if (mounted.current && failed) patch(code, { candidateError: '일부 후보를 생성하지 못했어요. 빠진 후보를 다시 생성해 주세요.' });
    } finally { generationLock.current = false; if (mounted.current) setGenerating(''); }
  };
  const playBlob = async (blob, request) => {
    if (!mounted.current || request !== sequence.current) return;
    const url = URL.createObjectURL(blob), player = new Audio(url);
    audio.current = { player, url };
    const finish = () => { if (audio.current?.player === player) { stopAudio(); if (mounted.current) setPreview(''); } };
    player.onended = finish;
    player.onerror = () => { if (audio.current?.player === player) { finish(); if (mounted.current) setPreviewError('음성을 재생하지 못했어요.'); } };
    await player.play();
  };
  const listenCandidate = async (candidate) => {
    stopAudio(); const request = sequence.current;
    setPreview(candidate.id); setPreviewError('');
    try {
      const bytes = Uint8Array.from(atob(candidate.audio), (char) => char.charCodeAt(0));
      await playBlob(new Blob([bytes], { type: 'audio/wav' }), request);
    } catch (error) {
      if (mounted.current && request === sequence.current) { stopAudio(); setPreview(''); setPreviewError('후보 음성을 재생하지 못했어요.'); }
    }
  };
  const listen = async (code, current = false) => {
    stopAudio(); const request = sequence.current;
    setPreview(code); setPreviewError('');
    try {
      const blob = await call('POST', '/admin/npc/voice-preview', { code, text: text.trim() || null, ...(current ? {} : { settings: rows[code].draft }) }, undefined, 20000, { responseType: 'blob' });
      await playBlob(blob, request);
    } catch (error) {
      if (mounted.current && request === sequence.current) {
        stopAudio(); setPreview(''); setPreviewError(error?.status === 503 ? '서버 음성을 지금 사용할 수 없어요. 잠시 뒤 다시 시도해 주세요.' : errorText(error));
      }
    }
  };

  return <div className="npc-voice-lab">
    <h3>주민 목소리 설정</h3>
    <p className="muted">AI 주민 {Object.keys(NAMES).length}명의 음성을 설정할 수 있어요. 같은 대사로 후보를 비교하고 마음에 드는 목소리를 기준 음성으로 저장하세요.</p>
    <label>미리 들을 문장 <input value={text} maxLength={80} placeholder="비우면 주민 기본 문장" onChange={(e) => setText(e.target.value)} /></label>
    <label>변경 사유 (2~500자) <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></label>
    {previewError && <p className="error" role="alert">{previewError}</p>}
    {loadError && <p className="error" role="alert">{loadError} <button type="button" onClick={load} disabled={loading}>다시 시도</button></p>}
    {loading && <p role="status">설정을 불러오는 중…</p>}
    {rows && <div className="npc-voice-grid">{Object.entries(rows).map(([code, row]) => {
      const dirty = settingsChanged(row.saved.settings, row.draft);
      return <section className="npc-voice-card" key={code} aria-labelledby={`voice-${code}`}>
        <h4 id={`voice-${code}`}>{NAMES[code]}</h4>
        <p className="muted" aria-live="polite">{row.busy ? '저장 또는 불러오는 중…' : dirty ? '저장하지 않은 변경' : row.saved.customized ? '저장됨' : '기본 설정'}</p>
        <p>{row.saved.referenceSaved ? '참조 음성 저장됨' : '저장된 참조 음성 없음'}</p>
        {row.saved.referenceSaved && <button type="button" onClick={() => listen(code, true)} disabled={row.busy || !!generating}>현재 참조 음성 듣기</button>}
        <div><button type="button" onClick={() => generate(code)} disabled={!!generating || (!!preview && Object.hasOwn(NAMES, preview)) || row.busy}>{generating === code ? '후보 생성 중…' : row.candidates.every(Boolean) ? '새 후보 3개 생성' : row.candidates.some(Boolean) ? '빠진 후보 다시 생성' : '음성 후보 3개 생성'}</button></div>
        {row.candidates.some(Boolean) && <div>
          <p>후보 문장: {row.candidates.find(Boolean).text}</p>
          {row.candidates.map((candidate, index) => candidate && <div className="row" key={candidate.id}>
            <label><input type="radio" name={`candidate-${code}`} checked={row.selected === candidate.id} onChange={() => patch(code, { selected: candidate.id })} /> 후보 {index + 1} 선택</label>
            <button type="button" onClick={() => listenCandidate(candidate)}>{preview === candidate.id ? '다시 듣기' : '후보 듣기'}</button>
          </div>)}
          <button type="button" onClick={() => save(code, row.selected)} disabled={!row.selected || row.busy || generating === code || row.conflict || !adminReason(reason)}>선택한 후보 저장</button>
        </div>}
        {row.candidateError && <p className="error" role="alert">{row.candidateError}</p>}
        <p>직접 설정{row.saved.referenceSaved && dirty ? '을 저장하면 현재 참조 음성이 교체됩니다.' : ''}</p>
        <fieldset disabled={row.busy}>
          {Object.entries(OPTIONS).map(([key, options]) => <label key={key}>{LABELS[key]} <select value={row.draft[key]} onChange={(e) => patch(code, { draft: { ...row.draft, [key]: e.target.value } })}>{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>)}
          <label>말하기 속도 <input type="number" min="0.5" max="2" step="0.01" value={row.draft.speed} onChange={(e) => patch(code, { draft: { ...row.draft, speed: e.target.value === '' ? '' : Number(e.target.value) } })} /></label>
        </fieldset>
        {row.error && <p className="error" role="alert">{row.error}</p>}
        <div className="row"><button type="button" onClick={() => listen(code)} disabled={!validSettings(row.draft) || row.busy || !!generating}>{preview === code ? '다시 듣기' : '직접 설정 미리 듣기'}</button>
          <button type="button" onClick={() => save(code)} disabled={row.busy || generating === code || row.conflict || !dirty || !validSettings(row.draft) || !adminReason(reason)}>저장</button>
          {row.conflict && <button type="button" onClick={() => reload(code)} disabled={row.busy || generating === code}>서버 설정 다시 불러오기</button>}</div>
      </section>;
    })}</div>}
  </div>;
}
