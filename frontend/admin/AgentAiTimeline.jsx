import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '../src/api/v1.js';
import { when } from './adminFormat.js';
import { NONE, TIMELINE_PATH, errorState, fromTimeline } from './aiTimeline.js';

// ============================================================
//  AI 시민 판단 · 행동 타임라인 탭 (7단계, 읽기 전용). 에이전트 상세 패널 안 "AI 판단 타임라인".
//  실제 서버 기록만 보여 준다 (GET /admin/agents/{id}/ai-timeline). 켜기 · 가격 변경 · 초기화 · 구매 버튼은 없다.
//  상태는 글과 아이콘으로 함께 (색만으로 구분하지 않음). 글은 모두 React 텍스트 (HTML 로 넣지 않음).
// ============================================================

const POLICIES = [['all', '전체'], ['AI', 'AI 실행'], ['RULE', '규칙 실행 (Shadow · 폴백)']];
const OUTCOMES = [['all', '전체'], ['success', '성공'], ['failure', '실패'], ['skipped', '건너뜀 · 무효'], ['replan', '재계획'], ['none', '결과 없음']];
const PAGE = 20;

/** 탭: 불러오기 · 필터 · 새로고침 · 쪽 넘기기. 늦게 온 옛 응답은 버리고, 화면이 닫히면 결과를 쓰지 않는다 */
export function AiTimelineTab({ playerId, name = null, load = call }) {
  const [filters, setFilters] = useState({ policy: 'all', outcome: 'all', order: 'asc', correlationId: '', page: 0 });
  const [state, setState] = useState({ status: 'loading', view: null, error: null });
  const seq = useRef(0);
  const fetchNow = useCallback(() => {
    const my = ++seq.current;
    setState((s) => ({ ...s, status: 'loading', error: null }));
    const q = { page: filters.page, size: PAGE, order: filters.order, policy: filters.policy, outcome: filters.outcome,
      correlationId: /^[0-9a-f-]{36}$/i.test(filters.correlationId.trim()) ? filters.correlationId.trim() : '' };
    load('GET', TIMELINE_PATH(playerId, q), null, null, 20_000)
      .then((data) => { if (my === seq.current) setState({ status: 'ready', view: fromTimeline(data), error: null }); })
      .catch((e) => { if (my === seq.current) setState({ status: 'error', view: null, error: errorState(e, name) }); });
  }, [playerId, name, filters, load]);
  useEffect(() => { fetchNow(); return () => { seq.current++; }; }, [fetchNow]);
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value, page: 0 }));
  return (
    <div className="ai-timeline">
      <div className="row ai-timeline-filters" role="group" aria-label="타임라인 필터">
        <label>정책 <select value={filters.policy} onChange={set('policy')}>{POLICIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>결과 <select value={filters.outcome} onChange={set('outcome')}>{OUTCOMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>순서 <select value={filters.order} onChange={set('order')}><option value="asc">오래된 것부터</option><option value="desc">최근 것부터</option></select></label>
        <label>실행 묶음(correlationId) <input value={filters.correlationId} onChange={set('correlationId')} placeholder="UUID (선택)" size={14} /></label>
        <button type="button" className="ghost" onClick={fetchNow} disabled={state.status === 'loading'}>↻ 새로고침</button>
      </div>
      <TimelineView state={state} onRetry={fetchNow}
        onPage={(p) => setFilters((f) => ({ ...f, page: Math.max(0, p) }))} />
    </div>
  );
}

/** 화면 (데이터만 받아 그림 — 시험은 이것을 직접 그린다) */
export function TimelineView({ state, onRetry = () => {}, onPage = () => {} }) {
  if (state.status === 'loading' && !state.view) return <p className="muted" role="status">⏳ 타임라인 불러오는 중…</p>;
  if (state.status === 'error') {
    const e = state.error;
    return (
      <p className={e.kind === 'error' ? 'error' : 'muted'} role="alert">
        {e.kind === 'forbidden' ? '🔒 ' : e.kind === 'missing' ? '🔍 ' : '⚠ '}{e.text}
        {e.kind === 'error' && <> <button type="button" className="ghost" onClick={onRetry}>다시 시도</button></>}
      </p>
    );
  }
  const v = state.view;
  if (!v) return null;
  return (
    <div>
      <Summary v={v} />
      {v.cards.length === 0
        ? <p className="muted" role="status">📭 AI 시민 판단 기록이 없어요. (Shadow · ACTIVE 실험을 한 계정에만 기록이 생깁니다)</p>
        : <ol className="ai-timeline-list">{v.cards.map((c) => <Card key={c.id} c={c} />)}</ol>}
      {v.total > v.size && (
        <div className="row" aria-label="쪽">
          <button type="button" className="ghost" disabled={v.page === 0} onClick={() => onPage(v.page - 1)}>‹ 이전</button>
          <span className="muted">{v.page + 1} / {Math.ceil(v.total / v.size)} 쪽 · 판단 {v.total}개</span>
          <button type="button" className="ghost" disabled={(v.page + 1) * v.size >= v.total} onClick={() => onPage(v.page + 1)}>다음 ›</button>
        </div>
      )}
    </div>
  );
}

function Summary({ v }) {
  const s = v.summary;
  return (
    <section className="card inner ai-timeline-summary" aria-label="목표 · 현재 상태">
      <p className="muted">출처: <b>{v.source}</b> · 지금 상태(최신 관측)는 아래 카드의 "판단 당시" 값과 다릅니다.</p>
      <dl className="ai-timeline-grid">
        <dt>목표</dt><dd>🏠 {s.goal}</dd>
        <dt>저장된 목표 상태</dt><dd>{s.goalStatus}</dd>
        <dt>현재 주거용 집 소유</dt><dd>{s.residentialHomes} <span className="muted">(서버 판정 · 텃밭 · 차고 제외)</span></dd>
        {s.goalNote && <><dt>안내</dt><dd role="note">ℹ {s.goalNote}</dd></>}
        <dt>최신 잔액</dt><dd>{s.coins}</dd>
        <dt>목표 집 (지금 값)</dt><dd>{s.target}</dd>
        <dt>지금 부족액</dt><dd>{s.shortfall}</dd>
        {s.alternatives.length > 0 && <><dt>허락한 대안 집 (지금 값)</dt><dd>{s.alternatives.join(' · ')}</dd></>}
        <dt>모드</dt><dd>
          서버 ACTIVE 허가 {v.mode.activeAllowed ? '✔ 켜짐' : '✖ 꺼짐'} · 마지막 기록 {v.mode.record ?? NONE} · {v.mode.state}
          {v.mode.running && ` (지금 ${v.mode.running} 중)`}
        </dd>
        <dt>마지막 갱신</dt><dd>{s.observedAt ? when(s.observedAt) : NONE}{s.lastDecisionAt && ` · 마지막 판단 ${when(s.lastDecisionAt)}`}</dd>
      </dl>
    </section>
  );
}

function Card({ c }) {
  return (
    <li className={`card inner ai-timeline-card mode-${c.mode.toLowerCase()}`} aria-label={`판단 ${c.id}`}>
      <header className="row">
        <b>#{c.id}</b><span className="muted">{when(c.at)}</span>
        <span className="ai-timeline-badge">{c.badge.icon} {c.badge.text}</span>
        {c.correlationId && <span className="muted mono" title="correlationId">묶음 {String(c.correlationId).slice(0, 8)}</span>}
      </header>
      {c.replan && (
        <div className="ai-timeline-replan" role="note">
          ↻ <b>재계획</b>: 판단 #{c.replan.from ?? '?'} 무효 ({c.replan.cause ?? '원인 없음'})
          {c.replan.changes.map((x, i) => <div key={i}>· {x}</div>)}
          <div>· {c.replan.price}</div><div>· {c.replan.shortfall}</div>
        </div>
      )}
      <h5>1. 판단 당시 (기록된 값)</h5>
      <p>잔액 {c.atDecision.coins} · 목표 집 {c.atDecision.target} · 부족액 {c.atDecision.shortfall} <span className="muted">· {c.atDecision.versions}</span></p>
      <p className="muted">관찰한 대안 집: {c.atDecision.alternatives === null ? NONE : c.atDecision.alternatives.join(' · ') || '없음'}
        {' '}· 지금 살 수 있는 집: {c.atDecision.buyable === null ? NONE : c.atDecision.buyable.join(' · ') || '없음'}</p>
      <h5>2. 행동 후보</h5>
      <p>가능: {c.candidates.allowed.join(' · ') || '없음'}{c.candidates.blocked.length > 0 && <span className="muted"> · 막힘: {c.candidates.blocked.join(' · ')}</span>}</p>
      {c.candidates.excluded.length > 0 && <p className="muted">제외: {c.candidates.excluded.join(' · ')}</p>}
      <h5>3. 선택</h5>
      <ul>{c.choice.map((x, i) => <li key={i} className={`choice-${x.kind}`}>{x.text}</li>)}</ul>
      <p>이유: <q>{c.reason}</q>{c.ruleReason && c.mode !== 'ACTIVE' && <span className="muted"> · 규칙 이유: {c.ruleReason}</span>}</p>
      <p className="muted">모델 · 프롬프트 · 입력: {c.model}</p>
      {c.targetSwitch && (
        <div className="ai-timeline-switch" role="note">⇄ <b>{c.targetSwitch.text}</b><div>· {c.targetSwitch.price}</div><div>· 이유: {c.targetSwitch.reason}</div></div>
      )}
      <h5>4. 서버 검증</h5>
      <p>{c.check.icon} {c.check.label}</p>
      {c.check.lines.length > 0 && <p className="muted">{c.check.lines.join(' · ')}</p>}
      <h5>5. 실제 실행 결과 <span className="muted">— {c.execution.heading}</span></h5>
      <p>{c.execution.icon} {c.execution.label}</p>
      {c.execution.lines.length > 0 && <ul className="muted">{c.execution.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {c.replacedBy && <p className="ai-timeline-next">→ 이 판단 다음: 판단 #{c.replacedBy} 로 다시 판단함</p>}
      {c.resultText && <details><summary>기록된 결과 글</summary><p className="muted">{c.resultText}</p></details>}
    </li>
  );
}
