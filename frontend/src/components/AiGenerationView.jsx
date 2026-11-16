import { useEffect, useMemo, useState } from 'react';
import VehiclePreview from './VehiclePreview.jsx';
import WheelChoicePanel from './WheelChoicePanel.jsx';
import { AI_RULES, GAME_AI_RULES,cancelView, failureView, progressNotes, progressView, refundRule, resultView } from '../vehicle/generationUx.js';
import { useI18n } from '../i18n.js';
import { durationText, shownMessage } from './creatorText.js';
import { AiModeBadge, AiPhotoTips } from './AiModePicker.jsx';
import { isPhotoMode } from '../vehicle/generationModes.js';
import { VehicleQualitySummary } from './VehicleQualityPanel.jsx';
import ResultEditPanel from './ResultEditPanel.jsx';
import { createDraftSession, resultEdits } from '../game/resultEdit.js';

// ============================================================
//  AI로 새 자동차 만들기 화면 (새 진입 화면이 켜졌을 때 · 차고 "그리기" 탭)
//  만들기 전 확인 → 5단계 진행(서버 상태 그대로) → 실패(입력 · 서버 사정 · 환불) / 결과(원본과 비교 · 3D)
//  문구 · 단계 계산은 vehicle/generationUx.js (테스트), 작업 상태는 game/garageJob.js
// ============================================================

/** 만들기 전 확인: 그림 · 비용 · 예상 시간 · 지원 형식 · 권장/피할 그림 · 환불 규칙. mode: 베타 만들기 방식 (없으면 예전 화면 그대로) */
export function AiConfirm({ preview, sidePreview, cost, seconds, coins, busy, mode, onCancel, onConfirm, children, confirmDisabled = false }) {
  const { t, formatNumber } = useI18n();
  const short = cost > 0 && coins < cost;
  const photo = isPhotoMode(mode);
  const rules = mode==='GAME_DESIGN' ? GAME_AI_RULES : AI_RULES;
  return (
    <div className="ai-confirm" role="group" aria-labelledby="ai-confirm-title">
      <h3 id="ai-confirm-title">{photo ? t('aiModePhotoConfirmTitle') : t('aiGenConfirmTitle')}</h3>
      <AiModeBadge mode={mode} />
      <div className="ai-confirm-body">
        {sidePreview ? <div className="ai-input-pair">
          <figure><img className="ai-original" src={preview} alt={t('aiGenFrontAlt')} /><figcaption>{t('aiGenFront')}</figcaption></figure>
          <figure><img className="ai-original" src={sidePreview} alt={t('aiGenSideAlt')} /><figcaption>{t('aiGenSide')}</figcaption></figure>
        </div> : preview ? <img className="ai-original" src={preview} alt={photo ? t('aiModePhotoAlt') : t('aiGenDrawingAlt')} /> : <p className="garage-note">{t('aiGenPreparing')}</p>}
        <div className="ai-facts">
          <p><b>💰 {cost > 0 ? t('aiGenCost', { amount: formatNumber(cost) }) : t('aiGenFree')}</b> · ⏱ {t('aiGenTakes', { time: durationText(seconds) })}</p>
          <p className="garage-note">{refundRule(cost)}</p>
          {photo ? <AiPhotoTips /> : <>
            <p className="garage-note">{t('aiGenFormats', { formats: AI_RULES.formats })}</p>
            <div className="ai-tips">
              <div><b>{t('aiGenGoodTitle')}</b><ul>{rules.good.map((text) => <li key={text}>{text}</li>)}</ul></div>
              <div><b>{t('aiGenAvoidTitle')}</b><ul>{rules.avoid.map((text) => <li key={text}>{text}</li>)}</ul></div>
            </div>
          </>}
          {short && <p className="garage-note" role="alert">{t('aiGenShort', { amount: formatNumber(cost - coins) })}</p>}
        </div>
      </div>
      {children}
      <div className="garage-actions">
        <button type="button" className="btn" onClick={onCancel}>{t('aiGenFix')}</button>
        <button type="button" className="btn green big" disabled={busy || short || !preview || confirmDisabled} onClick={onConfirm}>
          {busy ? t('aiGenSending') : cost > 0 ? t('aiGenMakeCost', { amount: formatNumber(cost) }) : t('aiGenMake')}
        </button>
      </div>
    </div>
  );
}

/** 만드는 중: 5단계 · 서버 진행률 · 자동 재시도 · 오래 걸림 · 취소 가능 여부 */
export function AiProgress({ phase, job, note, mode, cancelling, onCancel, onClose }) {
  const { t } = useI18n();
  if (phase === 'uploading') {
    return <div className="ai-progress" role="status"><AiModeBadge mode={mode} /><b>{note || t('aiGenUploading')}</b><small>{t('aiGenNoCoinsYet')}</small></div>;
  }
  const v = progressView(job), notes = progressNotes(job), c = cancelView(cancelling ? { ...job, cancelRequested: true } : job);
  return (
    <div className="ai-progress">
      <AiModeBadge mode={job?.mode ?? mode} />
      <ol className="ai-steps" aria-label={t('aiGenStepsAria')}>
        {v.steps.map((s, i) => (
          <li key={s.label} className={s.state} aria-current={s.state === 'now' ? 'step' : undefined}>
            <span aria-hidden="true">{s.state === 'done' ? '✓' : i + 1}</span> {s.label}{s.state === 'now' && v.waiting ? ` ${t('aiGenWaitingTurn')}` : ''}
            {s.state === 'done' && <span className="sr-only"> {t('aiGenStepDone')}</span>}
          </li>
        ))}
      </ol>
      {v.percent != null && (
        <div className="ai-percent" role="status">
          <i className="garage-bar"><i style={{ width: `${v.percent}%` }} /></i>
          <small>{t('aiGenServerProgress', { percent: v.percent })}</small>
        </div>
      )}
      {notes.map((n) => <p key={n} className="garage-note" role="status">{n}</p>)}
      <p className="garage-note">{c.text}</p>
      <div className="garage-actions">
        <button type="button" className="btn" onClick={onClose}>{t('aiGenCloseWindow')}</button>
        <button type="button" className="btn" disabled={!c.can} onClick={onCancel}>{cancelling ? t('aiGenCancelling') : t('aiGenCancel')}</button>
      </div>
    </div>
  );
}

/** 끝났는데 차가 없음: 무엇이 문제였는지 · 다음 행동 · 환불 */
export function AiFailure({ job, note, notice, retryable, mode, onRedraw, onRetry, onCustomize, onDrawn }) {
  // 작업 상세가 없으면(그림 올리기 실패 · 접수 거절) 받은 안내를 그대로. 아직 냥을 쓰지 않았다
  const { t } = useI18n();
  const f = job?.status ? failureView(job) : { kind: 'request', title: shownMessage(note, 'aiGenSendFailed'), hint: '', refund: null, canRetry: false };
  return (
    <div className="ai-failure" role="alert">
      <AiModeBadge mode={job?.mode ?? mode} />
      <b>{f.title}</b>
      {f.hint && <small>{f.hint}</small>}
      {f.refund && <small className={f.refund.done ? 'ai-refund done' : 'ai-refund'}>{f.refund.done ? '✓ ' : '⏳ '}{f.refund.text}</small>}
      {notice && <small>{notice}</small>}
      {job?.artifact?.validationReport?.qualityWarnings && <VehicleQualitySummary report={job.artifact.validationReport.qualityWarnings} />}
      <div className="garage-actions">
        <button type="button" className={`btn${f.canRetry && retryable ? '' : ' green'}`} onClick={onRedraw}>{t('aiGenFix')}</button>
        {f.canRetry && retryable && <button type="button" className="btn green" onClick={onRetry}>{t('aiGenRetry')}</button>}
        {onDrawn && <button type="button" className="btn" onClick={onDrawn}>{t('aiGenDrawnRide')}</button>}
        {onCustomize && <button type="button" className="btn" onClick={onCustomize}>{t('aiGenCustomize')}</button>}
      </div>
    </div>
  );
}

/**
 * 다 만듦: 원본과 결과 · 3D 방향 · 바퀴 고르기 · 저장 / 다시 만들기 / 꾸미기로. onSave(바퀴 방식, 편집 | null)
 * edit = { draft, look } 이면 저장 전 편집 패널 (1116 기능 2, 서버가 편집 대상이라고 한 작업만). 없으면 예전 결과 화면
 */
export function AiResult({ job, localOriginal, phase, note, onRemake, onSave, onCustomize, edit }) {
  const { t } = useI18n();
  const r = resultView(job), original = r.original ?? localOriginal;
  const [wheel, setWheel] = useState('auto');
  const [resolved, setResolved] = useState(null); // 이 모델에서 고를 수 있는 바퀴 방식 · 자동 선택 이유 (미리보기가 알려 줌)
  const [editing, setEditing] = useState(false);
  const session = useMemo(() => (edit?.draft && job?.jobId ? createDraftSession(job.jobId, edit.draft) : null), [edit?.draft, job?.jobId]);
  useEffect(() => () => session?.dispose(), [session]);
  const edits = () => (session ? resultEdits(session, !!edit.draft.appearanceEnabled) : null);
  const remake = () => { if (edits() && !window.confirm(t('aiGenRemakeConfirm'))) return; onRemake(); };
  const fmt = (v) => (v == null ? '?' : Number(v).toFixed(2));
  return (
    <div className="ai-result">
      <AiModeBadge mode={job?.mode} />
      <div className="ai-compare">
        <figure>
          {original ? <img className="ai-original" src={original} alt={t('aiGenOriginal')} /> : <span className="garage-noimg" aria-hidden="true">🖼</span>}
          <figcaption>{t('aiGenOriginal')}</figcaption>
        </figure>
        <figure>
          {job?.artifact?.previewUrl && !editing && <VehiclePreview url={job.artifact.previewUrl} height={260} views wheels={wheel} onWheels={setResolved} />}
          <figcaption>{t('aiGenMadeCar')}</figcaption>
        </figure>
      </div>
      {r.templateNote && <p className="garage-note" role="status">ℹ️ {r.templateNote}</p>}
      {r.photoNote && <p className="garage-note" role="status">{r.photoNote}</p>}
      {job?.artifact?.validationReport?.qualityWarnings && <VehicleQualitySummary report={job.artifact.validationReport.qualityWarnings} />}
      {r.size && <p className="garage-size">{t('aiGenSize', { length: fmt(r.size.length), width: fmt(r.size.width), height: fmt(r.size.height) })}</p>}
      <WheelChoicePanel resolved={resolved} value={wheel} disabled={phase !== 'ready'} onChange={setWheel} />
      {session && phase !== 'saved' && <button type="button" className="btn" aria-expanded={editing} onClick={() => setEditing(v => !v)}>{editing ? t('aiGenEditClose') : t('aiGenEditOpen')}</button>}
      {session && phase !== 'saved' && editing && <ResultEditPanel job={job} draft={edit.draft} session={session} wheels={wheel} look={edit.look} disabled={phase !== 'ready'} />}
      {note && <p className="garage-note" role="status">{note}</p>}
      <div className="garage-actions">
        {phase !== 'saved' && <button type="button" className="btn" disabled={phase === 'saving'} onClick={remake}>{t('aiGenRemake')}</button>}
        {phase !== 'saved' && <button type="button" className="btn green big" disabled={phase === 'saving'} onClick={() => onSave(wheel, edits())}>{phase === 'saving' ? t('aiGenSaving') : onCustomize ? t('aiGenSaveCustomize') : t('aiGenSaveMine')}</button>}
        {phase === 'saved' && <button type="button" className="btn green big" onClick={onRemake}>{t('aiGenOneMore')}</button>}
        {onCustomize && <button type="button" className="btn" onClick={onCustomize}>{t('aiGenToCustomize')}</button>}
      </div>
    </div>
  );
}
