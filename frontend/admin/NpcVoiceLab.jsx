import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '../src/api/v1.js';
import { adminReason } from './adminApi.js';
import { LABELS, NAMES, OPTIONS, settingsChanged, validSettings } from './npcVoiceSettings.js';

const errorText = (error) => error?.message || '요청에 실패했어요.';
const rowFrom = (entry) => ({ saved: entry, draft: { ...entry.settings }, busy: false, error: '', conflict: false });

export default function NpcVoiceLab() {
  const [rows, setRows] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [reason, setReason] = useState('');
  const [text, setText] = useState('');
  const [preview, setPreview] = useState('');
  const [previewError, setPreviewError] = useState('');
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
  const save = async (code) => {
    const row = rows[code], why = adminReason(reason);
    if (!why || row.busy || row.conflict || !validSettings(row.draft) || !settingsChanged(row.saved.settings, row.draft)) return;
    patch(code, { busy: true, error: '' });
    try {
      const entry = await call('PUT', `/admin/npc/voices/${code}`, { settings: row.draft, revision: row.saved.revision, reason: why });
      if (!validSettings(entry?.settings)) throw new Error('저장 응답이 올바르지 않아요. 다시 불러와 확인해 주세요.');
      if (mounted.current) patch(code, rowFrom(entry));
    } catch (error) {
      if (mounted.current) patch(code, { busy: false, conflict: error?.status === 409, error: error?.status === 409 ? '다른 관리자가 설정을 변경했어요. 현재 편집 내용은 유지됩니다. 다시 불러오면 편집 내용이 사라져요.' : errorText(error) });
    }
  };
  const reload = async (code) => {
    patch(code, { busy: true, error: '' });
    try {
      const data = await call('GET', '/admin/npc/voices');
      const entry = data?.voices?.[code];
      if (!validSettings(entry?.settings)) throw new Error('음성 설정 응답이 올바르지 않아요.');
      if (mounted.current) patch(code, rowFrom(entry));
    } catch (error) { if (mounted.current) patch(code, { busy: false, error: errorText(error) }); }
  };
  const listen = async (code) => {
    stopAudio(); const request = sequence.current;
    setPreview(code); setPreviewError('');
    try {
      const blob = await call('POST', '/admin/npc/voice-preview', { code, text: text.trim() || null, settings: rows[code].draft }, undefined, 20000, { responseType: 'blob' });
      if (!mounted.current || request !== sequence.current) return;
      const url = URL.createObjectURL(blob), player = new Audio(url);
      audio.current = { player, url };
      const finish = () => { if (audio.current?.player === player) { stopAudio(); if (mounted.current) setPreview(''); } };
      player.onended = finish;
      player.onerror = () => { if (audio.current?.player === player) { finish(); if (mounted.current) setPreviewError('음성을 재생하지 못했어요.'); } };
      await player.play();
    } catch (error) {
      if (mounted.current && request === sequence.current) {
        stopAudio(); setPreview(''); setPreviewError(error?.status === 503 ? '서버 음성을 지금 사용할 수 없어요. 잠시 뒤 다시 시도해 주세요.' : errorText(error));
      }
    }
  };

  return <div className="npc-voice-lab">
    <h3>주민 목소리 설정</h3>
    <p className="muted">AI 주민 16명의 OmniVoice를 설정하고 저장 전 미리 들을 수 있어요. 저장한 설정은 기존 참조 음성보다 우선합니다. OmniVoice를 사용할 수 없으면 게임에서는 브라우저 음성으로 대체됩니다.</p>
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
        <fieldset disabled={row.busy}>
          {Object.entries(OPTIONS).map(([key, options]) => <label key={key}>{LABELS[key]} <select value={row.draft[key]} onChange={(e) => patch(code, { draft: { ...row.draft, [key]: e.target.value } })}>{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>)}
          <label>말하기 속도 <input type="number" min="0.5" max="2" step="0.01" value={row.draft.speed} onChange={(e) => patch(code, { draft: { ...row.draft, speed: e.target.value === '' ? '' : Number(e.target.value) } })} /></label>
        </fieldset>
        {row.error && <p className="error" role="alert">{row.error}</p>}
        <div className="row"><button type="button" onClick={() => listen(code)} disabled={!validSettings(row.draft) || row.busy}>{preview === code ? '다시 듣기' : '미리 듣기'}</button>
          <button type="button" onClick={() => save(code)} disabled={row.busy || row.conflict || !dirty || !validSettings(row.draft) || !adminReason(reason)}>저장</button>
          {row.conflict && <button type="button" onClick={() => reload(code)} disabled={row.busy}>서버 설정 다시 불러오기</button>}</div>
      </section>;
    })}</div>}
  </div>;
}
