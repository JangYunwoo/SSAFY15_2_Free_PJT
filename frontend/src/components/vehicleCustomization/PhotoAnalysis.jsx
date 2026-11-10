import { useEffect, useRef, useState } from 'react';
import { uploadImage } from '../../api/generationApi.js';
import { newKey } from '../../api/v1.js';
import {
  analyzeImage, canRetryAnalysis, cancelAnalysis, deleteAnalysisSource,
  isAnalysisDone, latestAnalysisJob, retryAnalysis, watchAnalysisJob,
} from '../../vehicle/customizationApi.js';
import { TEMPLATE_CODE, TEMPLATE_VERSION } from '../../vehicle/customization.js';
import { checkPhoto } from './imageFiles.js';
import { splitCandidates } from '../../vehicle/photoDesign.js';
import { localizedErrorMessage, useI18n } from '../../i18n.js';

// ============================================================
//  📷 실차 사진으로 꾸미기 초깃값 만들기
//  사진 올리기(presign → 스토리지 → finalize) → 분석 접수(QUEUED) → 진행 상황 → 후보 고르기 → 편집기에 저장 전 사본으로 열기
//  - 결과는 저장해야 preset 이 된다. 실패·취소·재시도는 preset·장착을 바꾸지 않음
//  - 창을 닫거나 새로고침해도 서버 작업은 계속: 열 때 서버에 "가장 최근 분석"을 물어 이 차 것이면 이어서 본다 (9단계)
//  - 올릴 권리 확인을 받아야 접수된다. 끝난 분석의 원본 사진은 바로 지울 수 있다 (안 지워도 1시간 뒤 정리)
//  - 계정이 바뀌면(SESSION_CHANGED) 이전 계정의 진행 상황은 조용히 버린다 (이 화면은 편집기와 함께 다시 그려짐)
// ============================================================
const UPLOAD_STEP = { presign: 'vehiclePhotoPresign', upload: 'vehiclePhotoUploading', finalize: 'vehiclePhotoFinalize' };
const quiet = (e) => e?.code === 'SESSION_CHANGED';

export default function PhotoAnalysis({ vehicleAssetId, onPick, disabled }) {
  const { t } = useI18n();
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
    w.promise.catch((e) => { if (watcher.current === w && alive.current && !quiet(e)) setNote(localizedErrorMessage(e, t, 'vehiclePhotoError')); });
  };

  // 열 때 · 차를 바꿀 때: 서버의 가장 최근 분석이 이 차 것이면 이어서 (진행 중이면 지켜보고, 끝났으면 결과 · 실패 이유)
  useEffect(() => {
    alive.current = true;
    setJob(null); setNote(''); setStep(''); setSourceGone(false);
    latestAnalysisJob().then((j) => {
      if (!alive.current || !j || j.vehicleAssetId !== vehicleAssetId) return;
      setJob(j);
      if (!isAnalysisDone(j.status)) watch(j.jobId);
    }).catch((e) => { if (alive.current && !quiet(e)) setNote(localizedErrorMessage(e, t, 'vehiclePhotoError')); });
    return () => { alive.current = false; watcher.current?.stop(); watcher.current = null; };
  }, [vehicleAssetId]); // eslint-disable-line react-hooks/exhaustive-deps -- 차마다 한 번

  async function start(f) {
    setNote(''); setJob(null); setSourceGone(false);
    setBusy(true);
    try {
      await checkPhoto(f); // 형식 · 확장자 · 크기 · 해상도 (서버 · worker 도 다시 본다)
      const up = await uploadImage(f, (s) => setStep(UPLOAD_STEP[s] ? t(UPLOAD_STEP[s]) : ''));
      setStep(t('vehiclePhotoSubmitting'));
      key.current = newKey();
      const res = await analyzeImage({ fileId: up.fileId, vehicleAssetId, templateCode: TEMPLATE_CODE, templateVersion: TEMPLATE_VERSION, rightsConfirmed: rights }, key.current);
      if (!alive.current) return;
      setJob({ jobId: res.jobId, vehicleAssetId, status: res.status, attempt: res.attempt, progressPercent: 0 });
      watch(res.jobId);
    } catch (e) {
      if (alive.current && !quiet(e)) setNote(localizedErrorMessage(e, t, 'vehiclePhotoError'));
    } finally { if (alive.current) { setBusy(false); setStep(''); } }
  }

  async function retry() {
    setBusy(true); setNote('');
    try { const r = await retryAnalysis(job.jobId); setJob({ ...job, ...r, error: null, candidates: [] }); watch(job.jobId); }
    catch (e) { if (!quiet(e)) setNote(e?.details?.reason === 'source-deleted' ? t('vehiclePhotoSourceDeleted') : localizedErrorMessage(e, t, 'vehiclePhotoError')); }
    finally { setBusy(false); }
  }
  async function cancel() {
    setBusy(true); setNote('');
    try { watcher.current?.stop(); const r = await cancelAnalysis(job.jobId); setJob({ ...job, ...r }); }
    catch (e) { if (!quiet(e)) setNote(localizedErrorMessage(e, t, 'vehiclePhotoError')); if (job && !isAnalysisDone(job.status)) watch(job.jobId); }
    finally { setBusy(false); }
  }
  async function removePhoto() {
    setBusy(true); setNote('');
    try { await deleteAnalysisSource(job.jobId); setSourceGone(true); setJob((j) => (j ? { ...j, retryable: false } : j)); }
    catch (e) { if (!quiet(e)) setNote(localizedErrorMessage(e, t, 'vehiclePhotoError')); }
    finally { setBusy(false); }
  }
  const clear = () => { watcher.current?.stop(); setJob(null); setNote(''); setSourceGone(false); };
  const pick = () => { if (!rights) { setNote(t('vehiclePhotoConfirmRights')); return; } clear(); file.current?.click(); };

  const active = job && !isAnalysisDone(job.status);
  const done = job && isAnalysisDone(job.status);
  return (
    <section className="vc-section" aria-label={t('vehiclePhotoCustomize')}>
      <h3>📷 {t('vehiclePhotoStart')}</h3>
      <p className="garage-note">{t('vehiclePhotoIntro')}</p>
      <label className="vc-consent">
        <input type="checkbox" checked={rights} disabled={busy || active} onChange={(e) => setRights(e.target.checked)} />
        {' '}{t('vehiclePhotoRights')}
      </label>
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) start(f); }} />
      {!job && (
        <button type="button" className="btn" disabled={disabled || busy || !rights} onClick={pick}>{busy ? step || t('vehiclePhotoUploadingShort') : t('vehiclePhotoUpload')}</button>
      )}
      {active && (
        <div className="garage-wait vc-wait" role="status">
          <div className="garage-spin" aria-hidden="true" />
          <b>{t(`vehiclePhotoStatus${job.status || 'Working'}`)}</b>
          <i className="garage-bar"><i style={{ width: `${Math.max(4, job.progressPercent ?? 0)}%` }} /></i>
          <small>{job.progressPercent ?? 0}%{job.attempt > 1 ? t('vehiclePhotoAttempt', { attempt: job.attempt }) : ''}</small>
          <button type="button" className="btn" disabled={busy} onClick={cancel}>{t('vehiclePhotoCancel')}</button>
        </div>
      )}
      {job && ['FAILED', 'TIMEOUT', 'CANCELLED'].includes(job.status) && (
        <div className="garage-fail vc-fail" role="alert">
          <b>{t('vehiclePhotoError')}</b>
          <small>{t('vehiclePhotoFailureSafe')}</small>
          <div className="vc-row">
            {canRetryAnalysis(job) && !sourceGone && <button type="button" className="btn green" disabled={busy} onClick={retry}>{t('garageRetry')}</button>}
            <button type="button" className="btn" disabled={busy || !rights} onClick={pick}>{t('vehiclePhotoAnother')}</button>
          </div>
        </div>
      )}
      {job?.status === 'COMPLETED' && (
        <CandidatePicker candidates={job.candidates ?? []} onPick={(c) => onPick({ ...c, jobId: job.jobId })} onAgain={pick} />
      )}
      {done && (
        <div className="vc-row">
          {sourceGone
            ? <small className="garage-note">{t('vehiclePhotoDeleted')}</small>
            : <button type="button" className="btn" disabled={busy} onClick={removePhoto}>{t('vehiclePhotoDelete')}</button>}
        </div>
      )}
      {note && <p className="garage-note" role="alert">{note}</p>}
    </section>
  );
}

// 분석 후보 (10단계: 동글서울풍 디자인 3종을 먼저, 사진 색 그대로는 아래에).
// 고르면 편집기에 저장 전 사본으로 열린다 (source image) — 저장하기 전에는 서버 정본이 바뀌지 않음
export function CandidatePicker({ candidates, onPick, onAgain }) {
  const { t } = useI18n();
  if (!candidates.length) return <p className="garage-note">{t('vehiclePhotoNoCandidates')} <button type="button" className="btn" onClick={onAgain}>{t('vehiclePhotoAnother')}</button></p>;
  const { designs: designsMade, analysis } = splitCandidates(candidates);
  const card = (c) => (
    <button key={c.candidateId} type="button" className="vc-candidate" onClick={() => onPick(c)}>
      <span className="vc-cand-swatch" style={{ background: `linear-gradient(135deg, ${c.customization.bodyColor} 62%, ${c.customization.secondaryColor} 62%)` }} />
      <b>{c.label}</b>
      {['toy', 'racing', 'future'].includes(c.metrics?.style) && <small>{t(`vehiclePhotoStyle${c.metrics.style[0].toUpperCase()}${c.metrics.style.slice(1)}`)}</small>}
      {c.metrics?.confidence != null && <small>{t('vehiclePhotoConfidence', { percent: Math.round(c.metrics.confidence * 100) })}</small>}
      <em>{t('vehiclePhotoUseCandidate')}</em>
    </button>
  );
  const metrics = candidates[0]?.metrics;
  const guess = metrics?.bodyClassGuess ? t(`vehicleBody${metrics.bodyClassGuess}`) : '';
  const body = metrics?.bodyClass ? t(`vehicleBody${metrics.bodyClass}`) : '';
  const pct = Math.round((metrics?.bodyClassConfidence ?? 0) * 100);
  const hint = !metrics?.bodyClass ? '' : metrics.bodyClassReason === 'low-confidence'
    ? t('vehiclePhotoChassisLow', { body: guess, percent: pct })
    : metrics.bodyClassReason ? t('vehiclePhotoChassisUnknown') : t('vehiclePhotoChassisFound', { body, percent: pct });
  return (
    <div className="vc-candidates-wrap">
      {hint && <p className="garage-note">{hint}</p>}
      {designsMade.length > 0 && <div className="vc-candidates" aria-label={t('vehiclePhotoDonggleDesigns')}>{designsMade.map(card)}</div>}
      {candidates[0]?.metrics?.designFallback && <p className="garage-note">{t('vehiclePhotoDesignFallback')}</p>}
      {analysis.length > 0 && <>
        <small className="vc-cap">{t('vehiclePhotoOriginalColors')}</small>
        <div className="vc-candidates" aria-label={t('vehiclePhotoOriginalColors')}>{analysis.map(card)}</div>
      </>}
      <button type="button" className="btn" onClick={onAgain}>{t('vehiclePhotoAnother')}</button>
    </div>
  );
}
