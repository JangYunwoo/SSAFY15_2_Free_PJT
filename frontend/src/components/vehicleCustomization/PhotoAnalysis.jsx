import { useEffect, useRef, useState } from 'react';
import { uploadImage } from '../../api/generationApi.js';
import { newKey } from '../../api/v1.js';
import {
  analyzeImage, analysisErrorText, ANALYSIS_LABEL, canRetryAnalysis, cancelAnalysis, errorText, getAnalysisJob, isAnalysisDone, retryAnalysis, watchAnalysisJob,
} from '../../vehicle/customizationApi.js';
import { TEMPLATE_CODE, TEMPLATE_VERSION } from '../../vehicle/customization.js';
import { checkPhoto } from './imageFiles.js';

// ============================================================
//  📷 실차 사진으로 꾸미기 초깃값 만들기
//  사진 올리기(presign → 스토리지 → finalize) → 분석 접수(QUEUED) → 진행 상황 → 후보 고르기 → 편집기에 저장 전 사본으로 열기
//  - 결과는 저장해야 preset 이 된다. 실패·취소·재시도는 preset·장착을 바꾸지 않음
//  - 창을 닫아도 서버 작업은 계속: 이번 접속 동안은 jobId 를 메모리에 두고 다시 열면 이어서 본다
// ============================================================
let remembered = null; // { jobId, vehicleAssetId }

const UPLOAD_STEP = { presign: '올릴 자리를 받는 중…', upload: '사진을 올리는 중…', finalize: '사진을 확인하는 중…' };

export default function PhotoAnalysis({ vehicleAssetId, onPick, disabled }) {
  const [job, setJob] = useState(null);
  const [step, setStep] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const watcher = useRef(null), file = useRef(null), key = useRef(null);

  const watch = (jobId) => {
    watcher.current?.stop();
    const w = watchAnalysisJob(jobId, (j) => setJob(j));
    watcher.current = w;
    w.promise.then((j) => { if (j && isAnalysisDone(j.status) && remembered?.jobId === jobId && j.status !== 'COMPLETED' && !canRetryAnalysis(j)) remembered = null; })
      .catch((e) => { if (watcher.current === w) { setNote(errorText(e)); if (e?.status === 404) remembered = null; } });
  };

  // 다시 열면 같은 차의 분석을 이어서 본다
  useEffect(() => {
    setJob(null); setNote(''); setStep('');
    if (remembered?.vehicleAssetId === vehicleAssetId) {
      getAnalysisJob(remembered.jobId).then((j) => { setJob(j); if (!isAnalysisDone(j.status)) watch(j.jobId); })
        .catch((e) => { remembered = null; if (e?.status !== 404) setNote(errorText(e)); });
    }
    return () => { watcher.current?.stop(); watcher.current = null; };
  }, [vehicleAssetId]);

  async function start(f) {
    setNote(''); setJob(null);
    try { checkPhoto(f); } catch (e) { setNote(e.message); return; }
    setBusy(true);
    try {
      const up = await uploadImage(f, (s) => setStep(UPLOAD_STEP[s] || ''));
      setStep('분석을 맡기는 중…');
      key.current = newKey();
      const res = await analyzeImage({ fileId: up.fileId, vehicleAssetId, templateCode: TEMPLATE_CODE, templateVersion: TEMPLATE_VERSION }, key.current);
      remembered = { jobId: res.jobId, vehicleAssetId };
      setJob({ jobId: res.jobId, status: res.status, attempt: res.attempt, progressPercent: 0 });
      watch(res.jobId);
    } catch (e) {
      setNote(errorText(e));
    } finally { setBusy(false); setStep(''); }
  }

  async function retry() {
    setBusy(true); setNote('');
    try { const r = await retryAnalysis(job.jobId); setJob({ ...job, ...r, error: null, candidates: [] }); watch(job.jobId); }
    catch (e) { setNote(errorText(e)); }
    finally { setBusy(false); }
  }
  async function cancel() {
    setBusy(true); setNote('');
    try { watcher.current?.stop(); const r = await cancelAnalysis(job.jobId); setJob({ ...job, ...r }); remembered = null; }
    catch (e) { setNote(errorText(e)); if (job && !isAnalysisDone(job.status)) watch(job.jobId); }
    finally { setBusy(false); }
  }
  const clear = () => { watcher.current?.stop(); remembered = null; setJob(null); setNote(''); };

  const active = job && !isAnalysisDone(job.status);
  return (
    <section className="vc-section" aria-label="사진으로 꾸미기">
      <h3>📷 실제 차 사진으로 시작하기</h3>
      <p className="garage-note">차 옆모습 사진을 올리면 색과 무늬를 골라 꾸미기 후보를 만들어 줘요. 고른 뒤에 마음대로 고칠 수 있어요.</p>
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) start(f); }} />
      {!job && (
        <button type="button" className="btn" disabled={disabled || busy} onClick={() => file.current?.click()}>{busy ? step || '올리는 중…' : '사진 올리기'}</button>
      )}
      {active && (
        <div className="garage-wait vc-wait" role="status">
          <div className="garage-spin" aria-hidden="true" />
          <b>{ANALYSIS_LABEL[job.status] || '분석하는 중'}</b>
          <i className="garage-bar"><i style={{ width: `${Math.max(4, job.progressPercent ?? 0)}%` }} /></i>
          <small>{job.progressPercent ?? 0}%{job.attempt > 1 ? ` · ${job.attempt}번째 시도` : ''}</small>
          <button type="button" className="btn" disabled={busy} onClick={cancel}>분석 그만두기</button>
        </div>
      )}
      {job && ['FAILED', 'TIMEOUT', 'CANCELLED'].includes(job.status) && (
        <div className="garage-fail vc-fail" role="alert">
          <b>{analysisErrorText(job)}</b>
          <div className="vc-row">
            {canRetryAnalysis(job) && <button type="button" className="btn green" disabled={busy} onClick={retry}>다시 시도</button>}
            <button type="button" className="btn" disabled={busy} onClick={() => { clear(); file.current?.click(); }}>다른 사진</button>
          </div>
        </div>
      )}
      {job?.status === 'COMPLETED' && (
        <CandidatePicker candidates={job.candidates ?? []} onPick={onPick} onAgain={() => { clear(); file.current?.click(); }} />
      )}
      {note && <p className="garage-note" role="alert">{note}</p>}
    </section>
  );
}

// 분석 후보: 대표색 등. 고르면 편집기에 저장 전 사본으로 열린다 (source image)
export function CandidatePicker({ candidates, onPick, onAgain }) {
  if (!candidates.length) return <p className="garage-note">후보를 만들지 못했어요. <button type="button" className="btn" onClick={onAgain}>다른 사진</button></p>;
  return (
    <div className="vc-candidates">
      {candidates.map((c) => (
        <button key={c.candidateId} type="button" className="vc-candidate" onClick={() => onPick(c)}>
          <span className="vc-cand-swatch" style={{ background: `linear-gradient(135deg, ${c.customization.bodyColor} 62%, ${c.customization.secondaryColor} 62%)` }} />
          <b>{c.label}</b>
          {c.metrics?.confidence != null && <small>확신 {Math.round(c.metrics.confidence * 100)}%</small>}
          <em>이걸로 꾸미기</em>
        </button>
      ))}
      <button type="button" className="btn" onClick={onAgain}>다른 사진</button>
    </div>
  );
}
