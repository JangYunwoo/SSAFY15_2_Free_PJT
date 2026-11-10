import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../src/api/v1.js';
import { when, why } from './adminFormat.js';
import { askConfirm, askText } from './adminDialog.js';
import { autoReason } from './adminActions.js';

// ============================================================
//  대화 관리 (2026-11-10 관리자 재설계 ⑤) — 대화 품질 + 대사 후보 관리(고급)를 한 화면 탭 4개로
//  [품질]      반복률 · 무관 답변률 · 무응답률 · AI 즉석 비율 + 자주 반복된 문장 + 에이전트 한 명 시험(최근 답 · 재현 · 좋아요/싫어요)
//  [문장 창고] 의도 × 말투 표 (승인 문장 수, 모자란 칸은 빨강 → 누르면 AI 로 보충) · 벡터 미생성 · 생성 작업
//  [검토 대기] 문장 카드 한 장씩: ← 거절(비활성) · E 고쳐서 승인 · → 승인
//  [모든 문장] 찾기 · 거르기 · 직접 추가 · 일괄 승인 · 비활성
//  문제가 생긴 문장은 지우지 않고 비활성(enabled=false)으로 막는다 — 감사 이력이 남는다.
// ============================================================

export const INTENT_LABEL = {
  CALL_NAME: '이름만 부름', GREETING: '인사', WHAT_DOING: '뭐 해', WHERE_ARE_YOU: '어디야', WHY: '왜', INVITE: '같이 하자',
  INVITE_ACCEPT: '수락', INVITE_DECLINE: '거절', ACTIVITY_COMMENT: '활동 이야기', GOAL_PROGRESS: '목표 이야기', RECENT_EVENT: '최근 일',
  FOLLOW_UP: '이어서', ACKNOWLEDGE: '짧은 확인', UNKNOWN: '분류 못 함',
};
export const STYLE_LABEL = { casual: '반말', polite: '존댓말', terse: '짧은 반말', playful: '장난스러운' };
const pct = (v) => `${Math.round(Number(v || 0) * 100)}%`;
/** 문장 창고에서 이보다 적으면 모자란 칸 (빨강) */
export const SHORT_BELOW = 5;

/** 벡터가 없는 후보 비율 (승인 + 대기 중) */
export function vectorMissingRate(coverage = []) {
  const total = coverage.reduce((a, c) => a + Number(c.approved || 0) + Number(c.pending || 0), 0);
  const missing = coverage.reduce((a, c) => a + Number(c.noVector || 0), 0);
  return total === 0 ? 0 : missing / total;
}

/** 생성 작업 합계: 요청 · 승인 · 거절 · 오류 수 */
export function batchTotals(batches = []) {
  return batches.reduce((t, b) => ({ requests: t.requests + 1, accepted: t.accepted + Number(b.accepted || 0), rejected: t.rejected + Number(b.rejected || 0),
    errors: t.errors + (b.status === 'failed' || b.error ? 1 : 0) }), { requests: 0, accepted: 0, rejected: 0, errors: 0 });
}

/** coverage 목록 → 의도 × 말투 표 (행: 의도, 칸: 말투별 승인 수 · 모자람 여부) */
export function coverageMatrix(coverage = [], shortages = []) {
  const styles = Object.keys(STYLE_LABEL);
  const short = new Set((shortages || []).map((s) => `${s.intent}|${s.style}`));
  const byKey = new Map((coverage || []).map((c) => [`${c.intent}|${c.style}`, c]));
  const intents = [...new Set((coverage || []).map((c) => c.intent))].sort((a, b) => Object.keys(INTENT_LABEL).indexOf(a) - Object.keys(INTENT_LABEL).indexOf(b));
  return intents.map((intent) => ({
    intent,
    cells: styles.map((style) => {
      const c = byKey.get(`${intent}|${style}`) || { approved: 0, pending: 0, noVector: 0 };
      const approved = Number(c.approved || 0);
      return { intent, style, approved, pending: Number(c.pending || 0), short: short.has(`${intent}|${style}`) || approved < SHORT_BELOW };
    }),
  }));
}

const TABS = [['quality', '품질'], ['warehouse', '문장 창고'], ['review', '검토 대기'], ['all', '모든 문장']];
const isTyping = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');

export default function AgentUtterances({ agents = [], setError, view = 'quality' }) {
  const [tab, setTab] = useState(view === 'candidates' ? 'review' : view);
  const [metrics, setMetrics] = useState(null);
  const [pending, setPending] = useState(null);
  const loadMetrics = useCallback(() => call('GET', '/admin/agent-utterances/metrics?hours=24').then(setMetrics).catch((e) => setError(why(e))), [setError]);
  const loadPending = useCallback(() => call('GET', '/admin/agent-utterances?status=pending').then((r) => setPending(r.items || [])).catch((e) => setError(why(e))), [setError]);
  useEffect(() => { loadMetrics(); loadPending(); }, [loadMetrics, loadPending]);
  const pendingCount = pending?.length ?? 0;
  return (
    <div className="dlg">
      <div className="seg-tabs" role="tablist" aria-label="대화 관리">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}{id === 'review' && pendingCount > 0 && <span className="count-badge">{pendingCount}</span>}
          </button>
        ))}
      </div>
      {tab === 'quality' && <QualityTab metrics={metrics} agents={agents} setError={setError} />}
      {tab === 'warehouse' && <WarehouseTab metrics={metrics} setError={setError} onChanged={() => { loadMetrics(); loadPending(); }} onReview={() => setTab('review')} />}
      {tab === 'review' && <ReviewTab items={pending} setError={setError} onChanged={() => { loadMetrics(); loadPending(); }} />}
      {tab === 'all' && <AllTab setError={setError} onChanged={() => { loadMetrics(); loadPending(); }} />}
    </div>
  );
}

/** 품질: 숫자 4칸 + 자주 반복된 문장 + 에이전트 한 명 시험 */
function QualityTab({ metrics, agents, setError }) {
  const [who, setWho] = useState('');
  const [replies, setReplies] = useState(null);
  const [replay, setReplay] = useState(null);
  const r = metrics?.rates || {};
  const agent = agents.find((a) => a.playerId === who) || null;
  const top = metrics?.topRepeated || [];
  const most = Math.max(1, ...top.map((x) => Number(x.times) || 0));
  const showReplies = () => agent && call('GET', `/admin/agents/${agent.playerId}/replies`).then((x) => setReplies({ agent: agent.nickname, agentId: agent.playerId, list: x.replies || [] })).catch((e) => setError(why(e)));
  const runReplay = async () => {
    if (!agent) return;
    const text = await askText(`${agent.nickname} 에게 보낼 말 (선택 재현, 기록 안 함)`);
    if (!text) return;
    call('POST', '/admin/agent-utterances/replay', { agentId: agent.playerId, text: text.trim(), speechStyle: 'casual', reason: autoReason(`${agent.nickname} 대답 재현`) })
      .then((x) => setReplay({ agent: agent.nickname, text, ...x })).catch((e) => setError(why(e)));
  };
  const rate = (reply, positive) => call('POST', `/admin/agents/${replies.agentId}/chat-feedback`, { text: reply.text, positive, reason: autoReason(`${replies.agent}의 말을 ${positive ? '좋아요' : '싫어요'}로 평가`) })
    .then(() => setReplies((x) => ({ ...x, list: x.list.map((y) => (y === reply ? { ...y, rated: positive ? 'up' : 'down' } : y)) }))).catch((e) => setError(why(e)));
  if (!metrics) return <p className="muted">불러오는 중…</p>;
  return (
    <div className="dlg-body">
      <div className="dlg-tiles">
        <div className="tile"><span>같은 말 반복 (반복률)</span><b>{pct(r.repeatRate)}</b><small className="muted">최근 24시간 답 {r.replies ?? 0}개</small></div>
        <div className="tile"><span>엉뚱한 답 (무관 답변률)</span><b>{pct(r.unrelatedRate)}</b><small className="muted">말과 상관없는 대답</small></div>
        <div className="tile"><span>대답 안 함 (무응답률)</span><b>{pct(r.noReplyRate)}</b><small className="muted">말 걸었는데 조용</small></div>
        <div className="tile"><span>AI가 직접 쓴 비율</span><b>{pct(r.aiShare)}</b><small className="muted">나머지는 창고 문장</small></div>
      </div>
      {!r.replies && <p className="ad-note">최근 24시간 동안 에이전트가 한 대답이 없어요. 출근한 에이전트가 없거나 판단 AI가 꺼져 있으면 0으로 보여요.</p>}
      <div className="card">
        <h3 className="wf-title">자주 반복된 문장 <small className="muted">최근 24시간</small></h3>
        {top.length === 0 ? <p className="muted">없어요 ✓</p> : top.slice(0, 8).map((x) => (
          <div key={x.text} className="dlg-bar"><span className="ellipsis">"{x.text}"</span><i style={{ '--v': `${Math.round((Number(x.times) / most) * 100)}%` }} /><small>{x.times}번</small></div>
        ))}
      </div>
      <div className="card">
        <div className="wf-title"><h3>에이전트 한 명 시험</h3><small className="muted">최근 답 보기 · 같은 말을 보내 고른 답 재현 (기록 안 함)</small></div>
        <div className="ac-row">
          <label className="inline"><span className="sr-only">에이전트</span>
            <select value={who} onChange={(e) => { setWho(e.target.value); setReplies(null); setReplay(null); }}>
              <option value="">에이전트 고르기 ({agents.length}명)</option>{agents.map((a) => <option key={a.playerId} value={a.playerId}>{a.nickname}</option>)}</select></label>
          <button type="button" className="secondary" disabled={!agent} onClick={showReplies}>최근 답</button>
          <button type="button" className="secondary" disabled={!agent} onClick={runReplay}>재현</button>
        </div>
        {replay && <p className="ad-note">재현 ({replay.agent}): "{replay.text}" → {INTENT_LABEL[replay.intent] || replay.intent} · {replay.reply ?? '답하지 않음'} — {replay.why}</p>}
        {replies && <div className="scroll-x"><table><thead><tr><th>시각</th><th>상대</th><th>의도</th><th>말</th><th>출처</th><th>평가</th></tr></thead>
          <tbody>{replies.list.map((x, i) => <tr key={i}><td className="muted">{when(x.at)}</td><td>{x.to || '-'}</td><td>{INTENT_LABEL[x.intent] || x.intent}</td><td>{x.text ?? '(무응답)'}</td><td className="muted">{x.source}</td>
            <td>{x.text && (x.rated ? <span className="chip">{x.rated === 'up' ? '좋아요 함' : '싫어요 함'}</span> : <><button type="button" className="ghost" aria-label={`${x.text} 좋아요`} onClick={() => rate(x, true)}>좋아요</button><button type="button" className="ghost" aria-label={`${x.text} 싫어요`} onClick={() => rate(x, false)}>싫어요</button></>)}</td></tr>)}</tbody></table></div>}
      </div>
    </div>
  );
}

/** 문장 창고: 의도 × 말투 표 · 모자란 칸 AI 로 보충 · 벡터 미생성 · 생성 작업 */
function WarehouseTab({ metrics, setError, onChanged, onReview }) {
  const [busy, setBusy] = useState(false);
  const matrix = useMemo(() => coverageMatrix(metrics?.coverage || [], metrics?.shortages || []), [metrics]);
  const shortCells = matrix.flatMap((row) => row.cells.filter((c) => c.short));
  const totals = batchTotals(metrics?.batches || []);
  const fill = async (cells) => {
    if (!cells.length) return;
    const label = cells.length === 1 ? `${INTENT_LABEL[cells[0].intent] || cells[0].intent} · ${STYLE_LABEL[cells[0].style]}` : `모자란 칸 ${cells.length}개`;
    if (!(await askConfirm(`${label}에 AI 로 문장 10개씩 만들까요? 바로 쓰이지 않고 [검토 대기]로 가요.`, { title: 'AI 로 보충' }))) return;
    setBusy(true);
    for (const c of cells) {
      try { await call('POST', '/admin/agent-utterances/generate', { intent: c.intent, speechStyle: c.style, count: 10, reason: autoReason(`${INTENT_LABEL[c.intent] || c.intent} · ${STYLE_LABEL[c.style]} 문장 보충`) }, null, 60_000); }
      catch (e) { setError(why(e)); break; }
    }
    setBusy(false); onChanged?.(); onReview?.();
  };
  if (!metrics) return <p className="muted">불러오는 중…</p>;
  return (
    <div className="dlg-body">
      <div className="card">
        <div className="wf-title"><h3>문장 창고</h3><small className="muted">칸 = 승인된 문장 수 · 빨강 = {SHORT_BELOW}개보다 적음 (후보 부족) · 누르면 AI 로 보충</small><span className="grow" />
          <button type="button" disabled={busy || !shortCells.length} onClick={() => fill(shortCells)}>{busy ? '만드는 중…' : `모자란 칸 ${shortCells.length}개 채우기`}</button></div>
        {matrix.length === 0 ? <p className="muted">문장이 아직 없어요.</p> : <div className="scroll-x"><table className="dlg-matrix">
          <thead><tr><th>의도 · 말투</th>{Object.values(STYLE_LABEL).map((l) => <th key={l}>{l}</th>)}</tr></thead>
          <tbody>{matrix.map((row) => (
            <tr key={row.intent}><th>{INTENT_LABEL[row.intent] || row.intent}</th>
              {row.cells.map((c) => <td key={c.style}><button type="button" className={`cell${c.short ? ' short' : ''}`} style={{ '--v': Math.min(1, c.approved / 20) }} disabled={busy}
                aria-label={`${INTENT_LABEL[c.intent] || c.intent} · ${STYLE_LABEL[c.style]} 승인 ${c.approved}개${c.pending ? ` · 검토 대기 ${c.pending}` : ''}${c.short ? ' · 모자람' : ''}`}
                onClick={() => c.short && fill([c])}>{c.approved}{c.pending ? <small> +{c.pending}</small> : null}</button></td>)}
            </tr>
          ))}</tbody></table></div>}
      </div>
      <div className="dlg-tiles">
        <div className="tile"><span>벡터 미생성</span><b>{pct(vectorMissingRate(metrics.coverage || []))}</b><small className="muted">비슷한 문장 찾기에 아직 못 쓰는 비율</small></div>
        <div className="tile"><span>생성 작업</span><b>{totals.requests}건</b><small className="muted">승인 {totals.accepted} · 거절 {totals.rejected} · 오류 {totals.errors}</small></div>
        {metrics.searchLatencyMs != null && <div className="tile"><span>검색 지연</span><b>{metrics.searchLatencyMs}ms</b></div>}
      </div>
      {(metrics.batches || []).length > 0 && <details className="card"><summary>생성 작업 기록</summary>
        <table><thead><tr><th>시각</th><th>의도</th><th>말투</th><th>상태</th><th>통과/거절</th><th>오류</th></tr></thead>
          <tbody>{metrics.batches.map((b) => <tr key={b.id}><td>{when(b.at)}</td><td>{INTENT_LABEL[b.intent] || b.intent}</td><td>{STYLE_LABEL[b.style] || b.style}</td><td>{b.status}</td><td>{b.accepted}/{b.rejected}</td><td>{b.error || ''}</td></tr>)}</tbody></table>
      </details>}
    </div>
  );
}

/** 검토 대기: 카드 한 장씩 승인 · 거절 (키보드 ← → E) */
function ReviewTab({ items, setError, onChanged }) {
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const list = items || [];
  const it = list[Math.min(i, Math.max(0, list.length - 1))];
  const act = useCallback(async (kind) => {
    if (!it || busy) return;
    let text = it.text;
    if (kind === 'edit') { const t = await askText('고칠 문장', it.text); if (!t) return; text = t.trim(); }
    setBusy(true);
    const reason = autoReason(`"${it.text}" ${kind === 'reject' ? '비활성' : '승인'}`);
    try {
      if (kind === 'edit') await call('PUT', `/admin/agent-utterances/${it.id}`, { intent: it.intent, meaningGroup: it.meaningGroup, speechStyle: it.style, text, reason });
      await call('POST', `/admin/agent-utterances/${it.id}/${kind === 'reject' ? 'disable' : 'approve'}`, { reason });
      onChanged?.();
    } catch (e) { setError(why(e)); } finally { setBusy(false); }
  }, [it, busy, onChanged, setError]);
  useEffect(() => {
    const onKey = (e) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); act('reject'); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); act('approve'); }
      else if (e.key === 'e' || e.key === 'E') { e.preventDefault(); act('edit'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act]);
  if (!items) return <p className="muted">불러오는 중…</p>;
  if (!it) return <div className="card dlg-empty"><b>검토할 문장이 없어요 ✓</b><span className="muted">[문장 창고]에서 모자란 칸을 AI 로 채우면 여기로 와요.</span></div>;
  return (
    <div className="card dlg-review">
      <div className="wf-title"><h3>검토할 문장 <small className="muted">1 / {list.length}</small></h3><span className="grow" /><small className="muted">← 거절 · E 고쳐서 승인 · → 승인</small></div>
      <div className="dlg-card">
        <div className="ac-row"><span className="chip">의도 · {INTENT_LABEL[it.intent] || it.intent}</span><span className="chip">말투 · {STYLE_LABEL[it.style] || it.style}</span>
          <span className="chip">{({ seed: '시드', ai: 'AI가 만듦', admin: '관리자' })[it.source] || it.source}</span>{it.meaningGroup && <span className="chip">{it.meaningGroup}</span>}</div>
        <p className="dlg-text">"{it.text}"</p>
        {it.quality != null && <small className="muted">자동 점수 {it.quality}</small>}
      </div>
      <div className="dlg-actions">
        <button type="button" className="secondary" disabled={busy} onClick={() => act('reject')}>← 거절</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => act('edit')}>고쳐서 승인</button>
        <button type="button" disabled={busy} onClick={() => act('approve')}>승인 →</button>
      </div>
    </div>
  );
}

/** 모든 문장: 찾기 · 거르기 · 직접 추가 · 일괄 승인 · 비활성 */
function AllTab({ setError, onChanged }) {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState({ intent: '', style: '', status: '', q: '' });
  const [checked, setChecked] = useState(() => new Set());
  const load = useCallback(() => {
    const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
    call('GET', `/admin/agent-utterances?${q}`).then((r) => setItems(r.items || [])).catch((e) => setError(why(e)));
  }, [filter, setError]);
  useEffect(() => { load(); }, [load]);
  const done = () => { load(); onChanged?.(); };
  const review = (item, approve) => call('POST', `/admin/agent-utterances/${item.id}/${approve ? 'approve' : 'disable'}`, { reason: autoReason(`"${item.text}" ${approve ? '승인' : '비활성'}`) }).then(done).catch((e) => setError(why(e)));
  const edit = async (item) => {
    const text = await askText('고칠 문장', item.text);
    if (!text) return;
    call('PUT', `/admin/agent-utterances/${item.id}`, { intent: item.intent, meaningGroup: item.meaningGroup, speechStyle: item.style, text: text.trim(), reason: autoReason('문장 고치기') }).then(done).catch((e) => setError(why(e)));
  };
  const add = async () => {
    const raw = await askText('의도 말투 의미군 | 문장  예) GREETING casual GREET_HELLO | 오 왔어?');
    if (!raw || !raw.includes('|')) return;
    const [head, text] = raw.split('|');
    const [intent, speechStyle, meaningGroup] = head.trim().split(/\s+/);
    call('POST', '/admin/agent-utterances', { intent, speechStyle, meaningGroup, text: text.trim(), reason: autoReason('문장 직접 추가') }).then((r) => {
      if (r?.stored === false) setError(`저장 안 됨: ${r.reason}`);
      done();
    }).catch((e) => setError(why(e)));
  };
  const bulk = () => call('POST', '/admin/agent-utterances/approve-bulk', { ids: [...checked], reason: autoReason(`${checked.size}개 일괄 승인`) }).then(() => { setChecked(new Set()); done(); }).catch((e) => setError(why(e)));
  return (
    <div className="card">
      <div className="ac-row">
        <select aria-label="의도" value={filter.intent} onChange={(e) => setFilter({ ...filter, intent: e.target.value })}><option value="">모든 의도</option>{Object.entries(INTENT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select aria-label="말투" value={filter.style} onChange={(e) => setFilter({ ...filter, style: e.target.value })}><option value="">모든 말투</option>{Object.entries(STYLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select aria-label="검토 상태" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}><option value="">전체</option><option value="pending">검토 대기</option><option value="approved">승인</option><option value="rejected">거절</option></select>
        <input aria-label="문장 검색" placeholder="문장 검색" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
        <span className="grow" />
        <button type="button" className="secondary" onClick={add}>직접 추가</button>
        {checked.size > 0 && <button type="button" onClick={bulk}>{checked.size}개 일괄 승인</button>}
      </div>
      {items.length === 0 ? <p className="muted">맞는 문장이 없어요.</p> : <div className="scroll-x"><table><thead><tr><th aria-label="고르기" /><th>문장</th><th>의도</th><th>말투</th><th>점수</th><th>출처</th><th>상태</th><th aria-label="작업" /></tr></thead>
        <tbody>{items.slice(0, 200).map((it) => (
          <tr key={it.id}>
            <td><input type="checkbox" aria-label={`${it.text} 선택`} checked={checked.has(it.id)} onChange={() => setChecked((b) => { const n = new Set(b); if (n.has(it.id)) n.delete(it.id); else n.add(it.id); return n; })} /></td>
            <td>{it.text}</td><td>{INTENT_LABEL[it.intent] || it.intent}</td><td>{STYLE_LABEL[it.style] || it.style}</td>
            <td>{it.quality}</td><td className="muted">{({ seed: '시드', ai: 'AI', admin: '관리자' })[it.source] || it.source}</td>
            <td>{it.enabled ? ({ pending: '검토 대기', approved: '승인', rejected: '거절' })[it.status] : '비활성'}</td>
            <td className="nowrap"><button type="button" className="ghost" onClick={() => review(it, true)}>승인</button><button type="button" className="ghost" onClick={() => edit(it)}>수정</button><button type="button" className="ghost danger" onClick={() => review(it, false)}>비활성</button></td>
          </tr>
        ))}</tbody></table></div>}
    </div>
  );
}
