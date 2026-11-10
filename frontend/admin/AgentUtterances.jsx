import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { when, why } from './adminFormat.js';
import { askText } from './adminDialog.js';

// ============================================================
//  대사 후보 관리 (에이전트 로드맵 13단계) — 2026-11-07 터미널 2: 화면 두 개로 나눔 (일반 생성 화면에는 없다)
//  view="quality"   대화 품질: 반복률 · 무관 답변률 · 무응답률 · AI 비율 · 자주 반복된 문장 · 후보 부족 · 에이전트 최근 50개 답 · 선택 재현 · 말 평가
//  view="candidates" 고급 후보 관리: 의도 · 말투별 승인 후보 수 · 벡터 미생성 비율 · 생성 작업(요청 · 승인 · 거절 · 오류) · 검토 · 승인 · 비활성 · 일괄 승인
//  문제가 생긴 문장은 지우지 않고 비활성(enabled=false)으로 바로 막는다 — 감사 이력이 남는다.
// ============================================================

export const INTENT_LABEL = {
  CALL_NAME: '이름만 부름', GREETING: '인사', WHAT_DOING: '뭐 해', WHERE_ARE_YOU: '어디야', WHY: '왜', INVITE: '같이 하자',
  INVITE_ACCEPT: '수락', INVITE_DECLINE: '거절', ACTIVITY_COMMENT: '활동 이야기', GOAL_PROGRESS: '목표 이야기', RECENT_EVENT: '최근 일',
  FOLLOW_UP: '이어서', ACKNOWLEDGE: '짧은 확인', UNKNOWN: '분류 못 함',
};
export const STYLE_LABEL = { casual: '반말', polite: '존댓말', terse: '짧은 반말', playful: '장난스러운' };
const pct = (v) => `${Math.round(Number(v || 0) * 100)}%`;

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

export default function AgentUtterances({ agents = [], setError, view = 'quality' }) {
  const [metrics, setMetrics] = useState(null);
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState({ intent: '', style: '', status: 'pending', q: '' });
  const [replies, setReplies] = useState(null);
  const [replay, setReplay] = useState(null);
  const [checked, setChecked] = useState(() => new Set());
  const load = useCallback(() => {
    call('GET', '/admin/agent-utterances/metrics?hours=24').then(setMetrics).catch((e) => setError(why(e)));
    if (view !== 'candidates') return;
    const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
    call('GET', `/admin/agent-utterances?${q}`).then((r) => setItems(r.items || [])).catch((e) => setError(why(e)));
  }, [filter, setError, view]);
  useEffect(() => { load(); }, [load]);
  const reasonFor = async (label) => { const r = await askText(label); return r && r.trim().length >= 2 ? r.trim() : null; };
  const review = async (item, approve) => {
    const reason = await reasonFor(`"${item.text}" ${approve ? '승인' : '비활성'} 이유`);
    if (!reason) return;
    call('POST', `/admin/agent-utterances/${item.id}/${approve ? 'approve' : 'disable'}`, { reason }).then(load).catch((e) => setError(why(e)));
  };
  const edit = async (item) => {
    const text = await askText('고칠 문장', item.text);
    if (!text) return;
    const reason = await reasonFor('고치는 이유');
    if (!reason) return;
    call('PUT', `/admin/agent-utterances/${item.id}`, { intent: item.intent, meaningGroup: item.meaningGroup, speechStyle: item.style, text: text.trim(), reason })
      .then(load).catch((e) => setError(why(e)));
  };
  const add = async () => {
    const raw = await askText('의도 말투 의미군 | 문장  예) GREETING casual GREET_HELLO | 오 왔어?');
    if (!raw || !raw.includes('|')) return;
    const [head, text] = raw.split('|');
    const [intent, speechStyle, meaningGroup] = head.trim().split(/\s+/);
    const reason = await reasonFor('추가하는 이유');
    if (!reason) return;
    call('POST', '/admin/agent-utterances', { intent, speechStyle, meaningGroup, text: text.trim(), reason }).then((r) => {
      if (r?.stored === false) setError(`저장 안 됨: ${r.reason}`);
      load();
    }).catch((e) => setError(why(e)));
  };
  const generate = async () => {
    const raw = await askText('AI 로 보충할 의도 말투 개수  예) GREETING polite 10');
    if (!raw) return;
    const [intent, speechStyle, count] = raw.trim().split(/\s+/);
    const reason = await reasonFor('보충하는 이유');
    if (!reason) return;
    call('POST', '/admin/agent-utterances/generate', { intent, speechStyle, count: Number(count) || 10, reason }).then(load).catch((e) => setError(why(e)));
  };
  const bulk = async () => {
    const reason = await reasonFor(`${checked.size}개를 한꺼번에 승인하는 이유`);
    if (!reason) return;
    call('POST', '/admin/agent-utterances/approve-bulk', { ids: [...checked], reason }).then(() => { setChecked(new Set()); load(); }).catch((e) => setError(why(e)));
  };
  const runReplay = async (agent) => {
    const text = await askText(`${agent.nickname} 에게 보낼 말 (선택 재현, 기록 안 함)`);
    if (!text) return;
    const reason = await reasonFor('재현하는 이유');
    if (!reason) return;
    call('POST', '/admin/agent-utterances/replay', { agentId: agent.playerId, text: text.trim(), speechStyle: 'casual', reason })
      .then((r) => setReplay({ agent: agent.nickname, text, ...r })).catch((e) => setError(why(e)));
  };
  const rate = async (reply, positive) => {
    const reason = await reasonFor(`${replies.agent}의 "${reply.text}" 을(를) ${positive ? '좋아요' : '싫어요'}로 평가하는 이유`);
    if (!reason) return;
    call('POST', `/admin/agents/${replies.agentId}/chat-feedback`, { text: reply.text, positive, reason }).catch((e) => setError(why(e)));
  };
  if (view === 'quality') return (
    <div className="card">
      <h3>대화 품질</h3>
      {!metrics && <p className="muted">불러오는 중…</p>}
      {metrics && <>
        <p>최근 24시간 답 {metrics.rates?.replies ?? 0}개 · 반복률 {pct(metrics.rates?.repeatRate)} · 무관 답변률 {pct(metrics.rates?.unrelatedRate)} · 무응답률 {pct(metrics.rates?.noReplyRate)} · AI 즉석 {pct(metrics.rates?.aiShare)}</p>
        {(metrics.shortages || []).length > 0 && <p className="error">후보 부족: {metrics.shortages.map((s) => `${INTENT_LABEL[s.intent] || s.intent} · ${STYLE_LABEL[s.style] || s.style} ${s.approved}개`).join(' / ')} — [고급 후보 관리]에서 보충하세요.</p>}
        <p className="muted">자주 반복된 문장: {(metrics.topRepeated || []).map((x) => `${x.text} (${x.times})`).join(' · ') || '없음'}</p>
      </>}
      <div className="row"><small className="muted">에이전트 최근 50개 답 · 선택 재현</small>
        {agents.length === 0 && <span className="muted">에이전트가 없어요.</span>}
        {agents.map((a) => <span key={a.playerId}>
          <button type="button" className="ghost" onClick={() => call('GET', `/admin/agents/${a.playerId}/replies`).then((r) => setReplies({ agent: a.nickname, agentId: a.playerId, list: r.replies || [] })).catch((e) => setError(why(e)))}>{a.nickname} 최근 답</button>
          <button type="button" className="ghost" onClick={() => runReplay(a)}>재현</button></span>)}
      </div>
      {replay && <p>재현 ({replay.agent}): "{replay.text}" → {INTENT_LABEL[replay.intent] || replay.intent} · {replay.reply ?? '답하지 않음'} — {replay.why}</p>}
      {replies && <table><thead><tr><th>시각</th><th>상대</th><th>의도</th><th>의미군</th><th>말</th><th>출처</th><th>평가</th></tr></thead>
        <tbody>{replies.list.map((r, i) => <tr key={i}><td>{when(r.at)}</td><td>{r.to || '-'}</td><td>{INTENT_LABEL[r.intent] || r.intent}</td><td className="muted">{r.meaningGroup || '-'}</td><td>{r.text ?? '(무응답)'}</td><td>{r.source}</td>
          <td>{r.text && <><button type="button" className="ghost" aria-label={`${r.text} 좋아요`} onClick={() => rate(r, true)}>좋아요</button><button type="button" className="ghost" aria-label={`${r.text} 싫어요`} onClick={() => rate(r, false)}>싫어요</button></>}</td></tr>)}</tbody></table>}
    </div>
  );
  const totals = batchTotals(metrics?.batches || []);
  return (
    <div className="card">
      <h3>대사 후보 관리 (고급)</h3>
      {metrics && <>
        <p>벡터 미생성 {pct(vectorMissingRate(metrics.coverage || []))} · 생성 작업 {totals.requests}건 (승인 {totals.accepted} · 거절 {totals.rejected} · 오류 {totals.errors}){metrics.searchLatencyMs != null ? ` · 검색 지연 ${metrics.searchLatencyMs}ms` : ''}</p>
        {(metrics.shortages || []).length > 0 && <p className="error">후보 부족: {metrics.shortages.map((s) => `${INTENT_LABEL[s.intent] || s.intent} · ${STYLE_LABEL[s.style] || s.style} ${s.approved}개`).join(' / ')}</p>}
        <details><summary>의도 · 말투별 승인 후보 수</summary>
          <table><thead><tr><th>의도</th><th>말투</th><th>승인</th><th>검토 대기</th><th>벡터 없음</th></tr></thead>
            <tbody>{(metrics.coverage || []).map((c) => <tr key={`${c.intent}-${c.style}`}><td>{INTENT_LABEL[c.intent] || c.intent}</td><td>{STYLE_LABEL[c.style] || c.style}</td><td>{c.approved}</td><td>{c.pending}</td><td>{c.noVector}</td></tr>)}</tbody></table>
        </details>
        <details><summary>생성 작업</summary>
          <table><thead><tr><th>시각</th><th>의도</th><th>말투</th><th>상태</th><th>통과/거절</th><th>오류</th></tr></thead>
            <tbody>{(metrics.batches || []).map((b) => <tr key={b.id}><td>{when(b.at)}</td><td>{INTENT_LABEL[b.intent] || b.intent}</td><td>{STYLE_LABEL[b.style] || b.style}</td><td>{b.status}</td><td>{b.accepted}/{b.rejected}</td><td>{b.error || ''}</td></tr>)}</tbody></table>
        </details>
      </>}
      <div className="row">
        <select aria-label="의도" value={filter.intent} onChange={(e) => setFilter({ ...filter, intent: e.target.value })}><option value="">모든 의도</option>{Object.entries(INTENT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select aria-label="말투" value={filter.style} onChange={(e) => setFilter({ ...filter, style: e.target.value })}><option value="">모든 말투</option>{Object.entries(STYLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select aria-label="검토 상태" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}><option value="">전체</option><option value="pending">검토 대기</option><option value="approved">승인</option><option value="rejected">거절</option></select>
        <input aria-label="문장 검색" placeholder="문장 검색" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
        <button type="button" className="ghost" onClick={add}>직접 추가</button>
        <button type="button" className="ghost" onClick={generate}>AI 로 보충</button>
        {checked.size > 0 && <button type="button" onClick={bulk}>{checked.size}개 일괄 승인</button>}
      </div>
      <table><thead><tr><th /><th>문장</th><th>의도</th><th>말투</th><th>의미군</th><th>점수</th><th>출처</th><th>상태</th><th /></tr></thead>
        <tbody>{items.slice(0, 100).map((it) => (
          <tr key={it.id}>
            <td><input type="checkbox" aria-label={`${it.text} 선택`} checked={checked.has(it.id)} onChange={() => setChecked((b) => { const n = new Set(b); if (n.has(it.id)) n.delete(it.id); else n.add(it.id); return n; })} /></td>
            <td>{it.text}</td><td>{INTENT_LABEL[it.intent] || it.intent}</td><td>{STYLE_LABEL[it.style] || it.style}</td><td className="muted">{it.meaningGroup}</td>
            <td>{it.quality}</td><td>{({ seed: '시드', ai: 'AI', admin: '관리자' })[it.source] || it.source}</td>
            <td>{it.enabled ? ({ pending: '검토 대기', approved: '승인', rejected: '거절' })[it.status] : '비활성'}</td>
            <td><button type="button" className="ghost" onClick={() => review(it, true)}>승인</button><button type="button" className="ghost" onClick={() => edit(it)}>수정</button><button type="button" className="ghost" onClick={() => review(it, false)}>비활성</button></td>
          </tr>
        ))}</tbody></table>
    </div>
  );
}
