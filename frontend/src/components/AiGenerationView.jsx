import { useState } from 'react';
import VehiclePreview from './VehiclePreview.jsx';
import WheelChoicePanel from './WheelChoicePanel.jsx';
import { AI_RULES, cancelView, failureView, progressNotes, progressView, refundRule, resultView } from '../vehicle/generationUx.js';
import { formatDuration } from '../vehicle/creationFlow.js';

// ============================================================
//  AI로 새 자동차 만들기 화면 (새 진입 화면이 켜졌을 때 · 차고 "그리기" 탭)
//  만들기 전 확인 → 5단계 진행(서버 상태 그대로) → 실패(입력 · 서버 사정 · 환불) / 결과(원본과 비교 · 3D)
//  문구 · 단계 계산은 vehicle/generationUx.js (테스트), 작업 상태는 game/garageJob.js
// ============================================================

/** 만들기 전 확인: 그림 · 비용 · 예상 시간 · 지원 형식 · 권장/피할 그림 · 환불 규칙 */
export function AiConfirm({ preview, sidePreview, cost, seconds, coins, busy, onCancel, onConfirm }) {
  const short = cost > 0 && coins < cost;
  return (
    <div className="ai-confirm" role="group" aria-labelledby="ai-confirm-title">
      <h3 id="ai-confirm-title">이 그림으로 AI 자동차를 만들까요?</h3>
      <div className="ai-confirm-body">
        {sidePreview ? <div className="ai-input-pair">
          <figure><img className="ai-original" src={preview} alt="AI로 만들 자동차 앞모습" /><figcaption>앞모습</figcaption></figure>
          <figure><img className="ai-original" src={sidePreview} alt="AI로 만들 자동차 옆모습" /><figcaption>옆모습</figcaption></figure>
        </div> : preview ? <img className="ai-original" src={preview} alt="AI 로 만들 그림" /> : <p className="garage-note">그림 미리보기를 준비하는 중…</p>}
        <div className="ai-facts">
          <p><b>💰 {cost > 0 ? `${cost.toLocaleString()} 냥` : '무료'}</b> · ⏱ {formatDuration(seconds) ?? '약 1분'} 걸려요</p>
          <p className="garage-note">{refundRule(cost)}</p>
          <p className="garage-note">쓸 수 있는 형식: {AI_RULES.formats}</p>
          <div className="ai-tips">
            <div><b>👍 이런 그림이 좋아요</b><ul>{AI_RULES.good.map((t) => <li key={t}>{t}</li>)}</ul></div>
            <div><b>✋ 이런 그림은 피해 주세요</b><ul>{AI_RULES.avoid.map((t) => <li key={t}>{t}</li>)}</ul></div>
          </div>
          {short && <p className="garage-note" role="alert">냥이 {(cost - coins).toLocaleString()} 모자라요. 미니게임으로 냥을 모아 주세요.</p>}
        </div>
      </div>
      <div className="garage-actions">
        <button type="button" className="btn" onClick={onCancel}>그림 고치기</button>
        <button type="button" className="btn green big" disabled={busy || short || !preview} onClick={onConfirm}>
          {busy ? '보내는 중…' : `AI로 만들기${cost > 0 ? ` (${cost.toLocaleString()} 냥)` : ''}`}
        </button>
      </div>
    </div>
  );
}

/** 만드는 중: 5단계 · 서버 진행률 · 자동 재시도 · 오래 걸림 · 취소 가능 여부 */
export function AiProgress({ phase, job, note, cancelling, onCancel, onClose }) {
  if (phase === 'uploading') {
    return <div className="ai-progress" role="status"><b>{note || '그림을 보내는 중…'}</b><small>아직 냥은 쓰지 않았어요.</small></div>;
  }
  const v = progressView(job), notes = progressNotes(job), c = cancelView(cancelling ? { ...job, cancelRequested: true } : job);
  return (
    <div className="ai-progress">
      <ol className="ai-steps" aria-label="만드는 단계">
        {v.steps.map((s, i) => (
          <li key={s.label} className={s.state} aria-current={s.state === 'now' ? 'step' : undefined}>
            <span aria-hidden="true">{s.state === 'done' ? '✓' : i + 1}</span> {s.label}{s.state === 'now' && v.waiting ? ' (차례를 기다리는 중)' : ''}
            {s.state === 'done' && <span className="sr-only"> 끝남</span>}
          </li>
        ))}
      </ol>
      {v.percent != null && (
        <div className="ai-percent" role="status">
          <i className="garage-bar"><i style={{ width: `${v.percent}%` }} /></i>
          <small>서버 진행률 {v.percent}% · 창을 닫아도 계속 만들어져요</small>
        </div>
      )}
      {notes.map((n) => <p key={n} className="garage-note" role="status">{n}</p>)}
      <p className="garage-note">{c.text}</p>
      <div className="garage-actions">
        <button type="button" className="btn" onClick={onClose}>창 닫기</button>
        <button type="button" className="btn" disabled={!c.can} onClick={onCancel}>{cancelling ? '취소하는 중…' : '만들기 취소'}</button>
      </div>
    </div>
  );
}

/** 끝났는데 차가 없음: 무엇이 문제였는지 · 다음 행동 · 환불 */
export function AiFailure({ job, note, notice, retryable, onRedraw, onRetry, onCustomize, onDrawn }) {
  // 작업 상세가 없으면(그림 올리기 실패 · 접수 거절) 받은 안내를 그대로. 아직 냥을 쓰지 않았다
  const f = job?.status ? failureView(job) : { kind: 'request', title: note || '보내지 못했어요. 잠시 뒤 다시 해 주세요.', hint: '', refund: null, canRetry: false };
  return (
    <div className="ai-failure" role="alert">
      <b>{f.title}</b>
      {f.hint && <small>{f.hint}</small>}
      {f.refund && <small className={f.refund.done ? 'ai-refund done' : 'ai-refund'}>{f.refund.done ? '✓ ' : '⏳ '}{f.refund.text}</small>}
      {notice && <small>{notice}</small>}
      <div className="garage-actions">
        <button type="button" className={`btn${f.canRetry && retryable ? '' : ' green'}`} onClick={onRedraw}>그림 고치기</button>
        {f.canRetry && retryable && <button type="button" className="btn green" onClick={onRetry}>다시 시도</button>}
        {onDrawn && <button type="button" className="btn" onClick={onDrawn}>이 그림으로 바로 탈것 만들기 (무료)</button>}
        {onCustomize && <button type="button" className="btn" onClick={onCustomize}>기존 자동차 꾸미기</button>}
      </div>
    </div>
  );
}

/** 다 만듦: 원본과 결과 · 3D 방향 · 바퀴 고르기 · 저장 / 다시 만들기 / 꾸미기로. onSave(바퀴 방식) */
export function AiResult({ job, localOriginal, phase, note, onRemake, onSave, onCustomize }) {
  const r = resultView(job), original = r.original ?? localOriginal;
  const [wheel, setWheel] = useState('auto');
  const [resolved, setResolved] = useState(null); // 이 모델에서 고를 수 있는 바퀴 방식 · 자동 선택 이유 (미리보기가 알려 줌)
  const fmt = (v) => (v == null ? '?' : Number(v).toFixed(2));
  return (
    <div className="ai-result">
      <div className="ai-compare">
        <figure>
          {original ? <img className="ai-original" src={original} alt="원본 그림" /> : <span className="garage-noimg" aria-hidden="true">🖼</span>}
          <figcaption>원본 그림</figcaption>
        </figure>
        <figure>
          {job?.artifact?.previewUrl && <VehiclePreview url={job.artifact.previewUrl} height={260} views wheels={wheel} onWheels={setResolved} />}
          <figcaption>만든 자동차 (끌어서 돌려 보세요)</figcaption>
        </figure>
      </div>
      {r.templateNote && <p className="garage-note" role="status">ℹ️ {r.templateNote}</p>}
      {r.size && <p className="garage-size">길이 {fmt(r.size.length)}m · 폭 {fmt(r.size.width)}m · 높이 {fmt(r.size.height)}m</p>}
      <WheelChoicePanel resolved={resolved} value={wheel} disabled={phase !== 'ready'} onChange={setWheel} />
      {note && <p className="garage-note" role="status">{note}</p>}
      <div className="garage-actions">
        {phase !== 'saved' && <button type="button" className="btn" disabled={phase === 'saving'} onClick={onRemake}>다시 만들기</button>}
        {phase !== 'saved' && <button type="button" className="btn green big" disabled={phase === 'saving'} onClick={() => onSave(wheel)}>{phase === 'saving' ? '저장하는 중…' : onCustomize ? '저장하고 꾸미기' : '내 차로 저장'}</button>}
        {phase === 'saved' && <button type="button" className="btn green big" onClick={onRemake}>한 대 더 만들기</button>}
        {onCustomize && <button type="button" className="btn" onClick={onCustomize}>기존 자동차 꾸미기로</button>}
      </div>
    </div>
  );
}
