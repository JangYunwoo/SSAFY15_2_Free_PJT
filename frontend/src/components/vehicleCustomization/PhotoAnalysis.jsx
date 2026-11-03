import { useEffect, useRef, useState } from 'react';
import { uploadImage } from '../../api/generationApi.js';
import { newKey } from '../../api/v1.js';
import {
  analyzeImage, analysisErrorText, ANALYSIS_LABEL, canRetryAnalysis, cancelAnalysis, deleteAnalysisSource, errorText,
  isAnalysisDone, latestAnalysisJob, retryAnalysis, watchAnalysisJob,
} from '../../vehicle/customizationApi.js';
import { TEMPLATE_CODE, TEMPLATE_VERSION } from '../../vehicle/customization.js';
import { checkPhoto } from './imageFiles.js';
import { STYLE_NOTE, chassisHintText, splitCandidates } from '../../vehicle/photoDesign.js';

// ============================================================
//  📷 실차 사진으로 꾸미기 초깃값 만들기
//  사진 올리기(presign → 스토리지 → finalize) → 분석 접수(QUEUED) → 진행 상황 → 후보 고르기 → 편집기에 저장 전 사본으로 열기
//  - 결과는 저장해야 preset 이 된다. 실패·취소·재시도는 preset·장착을 바꾸지 않음
//  - 창을 닫거나 새로고침해도 서버 작업은 계속: 열 때 서버에 "가장 최근 분석"을 물어 이 차 것이면 이어서 본다 (9단계)
//  - 올릴 권리 확인을 받아야 접수된다. 끝난 분석의 원본 사진은 바로 지울 수 있다 (안 지워도 1시간 뒤 정리)
//  - 계정이 바뀌면(SESSION_CHANGED) 이전 계정의 진행 상황은 조용히 버린다 (이 화면은 편집기와 함께 다시 그려짐)
// ============================================================
const UPLOAD_STEP = { presign: '올릴 자리를 받는 중…', upload: '사진을 올리는 중…', finalize: '사진을 확인하는 중…' };
const quiet = (e) => e?.code === 'SESSION_CHANGED';

export default function PhotoAnalysis({ vehicleAssetId, onPick, disabled }) {
  const [job, setJob] = useState(null);
  const [step, setStep] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [rights, setRights] = useState(false);
  const [sourceGone, setSourceGone] = useState(false);
  const watcher = useRef(null), file = useRef(null), key = useRef(null), alive = useRef(true);

  const watch = (jobId) => {
    watcher.current?.stop();
    const w = watchAnalysisJob(jobId, (j) => { if (alive.current) setJob(j); });
    watcher.current = w;
    w.promise.catch((e) => { if (watcher.current === w && alive.current && !quiet(e)) setNote(errorText(e)); });
  };

  // 열 때 · 차를 바꿀 때: 서버의 가장 최근 분석이 이 차 것이면 이어서 (진행 중이면 지켜보고, 끝났으면 결과 · 실패 이유)
  useEffect(() => {
    alive.current = true;
    setJob(null); setNote(''); setStep(''); setSourceGone(false);
    latestAnalysisJob().then((j) => {
      if (!alive.current || !j || j.vehicleAssetId !== vehicleAssetId) return;
      setJob(j);
      if (!isAnalysisDone(j.status)) watch(j.jobId);
    }).catch((e) => { if (alive.current && !quiet(e)) setNote(errorText(e)); });
    return () => { alive.current = false; watcher.current?.stop(); watcher.current = null; };
  }, [vehicleAssetId]); // eslint-disable-line react-hooks/exhaustive-deps -- 차마다 한 번

  async function start(f) {
    setNote(''); setJob(null); setSourceGone(false);
    setBusy(true);
    try {
      await checkPhoto(f); // 형식 · 확장자 · 크기 · 해상도 (서버 · worker 도 다시 본다)
      const up = await uploadImage(f, (s) => setStep(UPLOAD_STEP[s] || ''));
      setStep('분석을 맡기는 중…');
      key.current = newKey();
      const res = await analyzeImage({ fileId: up.fileId, vehicleAssetId, templateCode: TEMPLATE_CODE, templateVersion: TEMPLATE_VERSION, rightsConfirmed: rights }, key.current);
      if (!alive.current) return;
      setJob({ jobId: res.jobId, vehicleAssetId, status: res.status, attempt: res.attempt, progressPercent: 0 });
      watch(res.jobId);
    } catch (e) {
      if (alive.current && !quiet(e)) setNote(e?.code === 'UNSUPPORTED_IMAGE' && e.details?.reason ? analysisErrorText({ error: { code: e.code, reason: e.details.reason } }) : errorText(e));
    } finally { if (alive.current) { setBusy(false); setStep(''); } }
  }

  async function retry() {
    setBusy(true); setNote('');
    try { const r = await retryAnalysis(job.jobId); setJob({ ...job, ...r, error: null, candidates: [] }); watch(job.jobId); }
    catch (e) { if (!quiet(e)) setNote(e?.details?.reason === 'source-deleted' ? '올린 사진이 지워져 다시 시도할 수 없어요. 사진을 새로 올려 주세요.' : errorText(e)); }
    finally { setBusy(false); }
  }
  async function cancel() {
    setBusy(true); setNote('');
    try { watcher.current?.stop(); const r = await cancelAnalysis(job.jobId); setJob({ ...job, ...r }); }
    catch (e) { if (!quiet(e)) setNote(errorText(e)); if (job && !isAnalysisDone(job.status)) watch(job.jobId); }
    finally { setBusy(false); }
  }
  async function removePhoto() {
    setBusy(true); setNote('');
    try { await deleteAnalysisSource(job.jobId); setSourceGone(true); setJob((j) => (j ? { ...j, retryable: false } : j)); }
    catch (e) { if (!quiet(e)) setNote(errorText(e)); }
    finally { setBusy(false); }
  }
  const clear = () => { watcher.current?.stop(); setJob(null); setNote(''); setSourceGone(false); };
  const pick = () => { if (!rights) { setNote('먼저 사진을 올릴 권리가 있는지 확인해 주세요.'); return; } clear(); file.current?.click(); };

  const active = job && !isAnalysisDone(job.status);
  const done = job && isAnalysisDone(job.status);
  return (
    <section className="vc-section" aria-label="사진으로 꾸미기">
      <h3>📷 실제 차 사진으로 시작하기</h3>
      <p className="garage-note">차 옆모습 사진을 올리면 색과 무늬를 골라 꾸미기 후보를 만들어 줘요. 사진의 그림 · 글자 · 번호판 · 얼굴은 꾸미기에 옮기지 않고, 위치 정보 같은 사진 정보는 지워요.</p>
      <label className="vc-consent">
        <input type="checkbox" checked={rights} disabled={busy || active} onChange={(e) => setRights(e.target.checked)} />
        {' '}내가 찍었거나 올려도 되는 사진이에요 (다른 사람의 사진 · 작품을 허락 없이 올리지 않아요)
      </label>
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) start(f); }} />
      {!job && (
        <button type="button" className="btn" disabled={disabled || busy || !rights} onClick={pick}>{busy ? step || '올리는 중…' : '사진 올리기'}</button>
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
          <small>지금 꾸미기와 타는 차는 그대로예요.</small>
          <div className="vc-row">
            {canRetryAnalysis(job) && !sourceGone && <button type="button" className="btn green" disabled={busy} onClick={retry}>다시 시도</button>}
            <button type="button" className="btn" disabled={busy || !rights} onClick={pick}>다른 사진</button>
          </div>
        </div>
      )}
      {job?.status === 'COMPLETED' && (
        <CandidatePicker candidates={job.candidates ?? []} onPick={(c) => onPick({ ...c, jobId: job.jobId })} onAgain={pick} />
      )}
      {done && (
        <div className="vc-row">
          {sourceGone
            ? <small className="garage-note">올린 사진을 지웠어요. 만든 후보는 남아 있어요.</small>
            : <button type="button" className="btn" disabled={busy} onClick={removePhoto}>올린 사진 지우기</button>}
        </div>
      )}
      {note && <p className="garage-note" role="alert">{note}</p>}
    </section>
  );
}

// 분석 후보 (10단계: 동글서울풍 디자인 3종을 먼저, 사진 색 그대로는 아래에).
// 고르면 편집기에 저장 전 사본으로 열린다 (source image) — 저장하기 전에는 서버 정본이 바뀌지 않음
export function CandidatePicker({ candidates, onPick, onAgain }) {
  if (!candidates.length) return <p className="garage-note">후보를 만들지 못했어요. <button type="button" className="btn" onClick={onAgain}>다른 사진</button></p>;
  const { designs: designsMade, analysis } = splitCandidates(candidates);
  const card = (c) => (
    <button key={c.candidateId} type="button" className="vc-candidate" onClick={() => onPick(c)}>
      <span className="vc-cand-swatch" style={{ background: `linear-gradient(135deg, ${c.customization.bodyColor} 62%, ${c.customization.secondaryColor} 62%)` }} />
      <b>{c.label}</b>
      {STYLE_NOTE[c.metrics?.style] && <small>{STYLE_NOTE[c.metrics.style]}</small>}
      {c.metrics?.confidence != null && <small>확신 {Math.round(c.metrics.confidence * 100)}%</small>}
      <em>이걸로 꾸미기</em>
    </button>
  );
  const hint = chassisHintText(candidates[0]?.metrics);
  return (
    <div className="vc-candidates-wrap">
      {hint && <p className="garage-note">{hint}</p>}
      {designsMade.length > 0 && <div className="vc-candidates" aria-label="동글서울풍 디자인">{designsMade.map(card)}</div>}
      {candidates[0]?.metrics?.designFallback && <p className="garage-note">디자인을 만들지 못해 사진 색 그대로의 결과만 보여 드려요.</p>}
      {analysis.length > 0 && <>
        <small className="vc-cap">사진 색 그대로</small>
        <div className="vc-candidates" aria-label="사진 색 그대로">{analysis.map(card)}</div>
      </>}
      <button type="button" className="btn" onClick={onAgain}>다른 사진</button>
    </div>
  );
}
