import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call } from '../src/api/v1.js';
import { why } from './adminFormat.js';
import { askConfirm, askText } from './adminDialog.js';
import { autoReason } from './adminActions.js';
import { ACT_LABEL, ActionsTab, GoalsTab, MemoryTab, ONCE_OK, STAT_LABEL, placeLabel } from './AgentConsole.jsx';
import { CardEditor } from './AgentCards.jsx';
import { DecisionPanel } from './Agents.jsx';
import { loadObservation } from './agentObservation.js';
import { AiTimelineTab } from './AgentAiTimeline.jsx';
import { dutyLines } from './agentDutyUx.js';
import {
  AGENT_FILTERS, COMMAND_HELP, DUTY_CHOICES, STATE_LABEL, countAgents, decorateAgents, dutyChoice, filterAgents, namesPreview, parseAgentCommand, toggleSelection,
} from './agentWorkspace.js';

// ============================================================
//  에이전트 목록 + 상세 (2026-11-10 관리자 재설계 ②)
//  왼쪽: 이름만 한 줄씩 · 상태 필터 · 여러 명 고르기 (Shift 범위 · J/K/X 키) · 고른 사람 출근 / 퇴근 / 자동 / 삭제
//  오른쪽: 고른 한 명 상세 — 모든 에이전트가 같은 칸 (이름 바로 고치기 · 근무 버튼 · 개요 · 목표 · 기억 · 활동 · 카드 · 데이터와 명령)
//  삭제는 바로 지우지 않고 UNDO_MS 동안 되돌릴 수 있다 (그 뒤 한 명씩 DELETE).
// ============================================================

export const UNDO_MS = 8_000;
const isTyping = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

export function AgentWorkspace({ onCreate, setError, initialFilter = null }) {
  const [list, setList] = useState(null);
  const [onDutyIds, setOnDutyIds] = useState(null);
  const [problemMap, setProblemMap] = useState(() => new Map());
  const [filter, setFilter] = useState(() => (AGENT_FILTERS.some(([id]) => id === initialFilter) ? initialFilter : 'all'));
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [activeId, setActiveId] = useState(null);
  const [hidden, setHidden] = useState(() => new Set()); // 삭제 대기 (되돌리기 전까지 목록에서만 숨김)
  const [toast, setToast] = useState(null);
  const anchor = useRef(null);
  const searchRef = useRef(null);
  const undoTimer = useRef(null);

  // 이름 목록은 가벼운 API 로 먼저 그리고, 출근 · 문제는 뒤따라 채운다
  const load = useCallback(() => {
    call('GET', '/admin/agents/names', null, null, 15_000).then((r) => setList(r.agents || [])).catch((e) => setError(why(e)));
    call('GET', '/admin/agents/workforce', null, null, 15_000).then((w) => setOnDutyIds(new Set(w.onDutyIds || []))).catch(() => setOnDutyIds(null));
    call('GET', '/admin/agents/board/page?size=100&problem=any&sort=problems', null, null, 30_000)
      .then((p) => setProblemMap(new Map((p.agents || []).map((a) => [a.playerId, a.problemLabels || []])))).catch(() => {});
  }, [setError]);
  useEffect(load, [load]);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const rows = useMemo(() => decorateAgents((list || []).filter((a) => !hidden.has(a.loginId)), onDutyIds, problemMap), [list, hidden, onDutyIds, problemMap]);
  const counts = useMemo(() => countAgents(rows), [rows]);
  const shown = useMemo(() => filterAgents(rows, filter, q), [rows, filter, q]);
  const ids = useMemo(() => shown.map((r) => r.loginId), [shown]);
  const active = rows.find((r) => r.loginId === activeId) || null;
  useEffect(() => { if (!activeId && shown.length) setActiveId(shown[0].loginId); }, [activeId, shown]);

  const pick = (id, e) => {
    setSelected((s) => toggleSelection(s, ids, id, anchor.current, !!e?.shiftKey));
    anchor.current = id;
  };
  const allOn = ids.length > 0 && ids.every((id) => selected.has(id));
  const chosen = rows.filter((r) => selected.has(r.loginId));

  // 키보드: / 검색 · J K 위아래 · X 고르기 · Esc 고르기 풀기 (입력 중에는 끔)
  useEffect(() => {
    const onKey = (e) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      const i = ids.indexOf(activeId);
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === 'j' || e.key === 'k') { e.preventDefault(); const n = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === 'j' ? 1 : -1)))]; if (n) setActiveId(n); }
      else if (e.key === 'x' && activeId) { e.preventDefault(); pick(activeId); }
      else if (e.key === 'Escape') setSelected(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const bulkDuty = (onDuty) => {
    const targets = chosen.filter((r) => r.playerId);
    const ids = targets.map((r) => r.playerId);
    if (!ids.length) { setToast({ text: '고른 사람 중 섬에 들어온 적 있는 에이전트가 없어요.' }); return; }
    const label = onDuty == null ? '자동 교대로 되돌렸어요' : onDuty ? '출근시켰어요' : '퇴근시켰어요';
    call('POST', '/admin/agents/duty', { playerIds: ids, onDuty, reason: autoReason(`에이전트 ${ids.length}명 ${onDuty == null ? '자동 교대' : onDuty ? '출근' : '퇴근'}`) })
      .then(() => { setToast({ text: `${ids.length}명을 ${label}${targets.length < chosen.length ? ` (입장 전 ${chosen.length - targets.length}명 빼고)` : ''}` }); setSelected(new Set()); load(); })
      .catch((e) => setError(why(e)));
  };

  const bulkDelete = async () => {
    const doomed = chosen;
    if (!doomed.length) return;
    if (!(await askConfirm(`에이전트 ${doomed.length}명을 지울까요?\n${namesPreview(doomed.map((r) => r.nickname))}\n카드가 지워지고 게임 계정도 닫혀요. ${UNDO_MS / 1000}초 안에는 되돌릴 수 있어요.`, { title: '에이전트 삭제', danger: true }))) return;
    clearTimeout(undoTimer.current);
    const loginIds = doomed.map((r) => r.loginId);
    setHidden((h) => new Set([...h, ...loginIds]));
    setSelected(new Set());
    if (loginIds.includes(activeId)) setActiveId(null);
    const restore = () => { clearTimeout(undoTimer.current); setHidden((h) => { const n = new Set(h); loginIds.forEach((x) => n.delete(x)); return n; }); setToast({ text: '삭제를 취소했어요.' }); };
    setToast({ text: `${doomed.length}명을 지워요 · ${UNDO_MS / 1000}초 안에 되돌릴 수 있어요`, undo: restore });
    undoTimer.current = setTimeout(async () => {
      const failed = [];
      for (const r of doomed) { // 한 명씩 (서버가 한 명씩 감사 기록을 남긴다)
        try { await call('DELETE', `/admin/agents/cards/${encodeURIComponent(r.loginId)}?reason=${encodeURIComponent(autoReason(`${r.nickname} 에이전트 삭제 (여러 명)`))}`); }
        catch (e) { failed.push(`${r.nickname}: ${why(e)}`); }
      }
      setToast({ text: failed.length ? `${doomed.length - failed.length}명 지웠어요 · ${failed.length}명 실패 — ${failed.slice(0, 2).join(' / ')}` : `${doomed.length}명을 지웠어요.` });
      setHidden((h) => { const n = new Set(h); failed.length && doomed.forEach((r) => failed.some((f) => f.startsWith(`${r.nickname}:`)) && n.delete(r.loginId)); return n; });
      load();
    }, UNDO_MS);
  };

  return (
    <div className="agent-ws">
      <div className="agent-ws-head">
        <div className="seg-tabs" role="tablist" aria-label="상태로 거르기">
          {AGENT_FILTERS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>
              {label} <span>{counts[id]}</span>
            </button>
          ))}
        </div>
        <span className="grow" />
        <button type="button" className="ghost" onClick={load}>새로고침</button>
        {onCreate && <button type="button" onClick={() => onCreate('life')}>+ 새 에이전트</button>}
      </div>

      <div className="agent-ws-body">
        <section className="agent-ws-list card" aria-label="에이전트 목록">
          <label className="ws-search">
            <span className="sr-only">이름 검색</span>
            <input ref={searchRef} type="search" placeholder="이름 · 로그인 아이디 검색" value={q} onChange={(e) => setQ(e.target.value)} />
            <kbd>/</kbd>
          </label>
          {chosen.length > 0 && (
            <div className="ws-bulk" role="toolbar" aria-label="고른 에이전트 한꺼번에">
              <b>{chosen.length}명 선택됨</b>
              <button type="button" onClick={() => bulkDuty(true)}>출근</button>
              <button type="button" className="secondary" onClick={() => bulkDuty(false)}>퇴근</button>
              <button type="button" className="secondary" onClick={() => bulkDuty(null)}>자동</button>
              <button type="button" className="ghost danger" onClick={bulkDelete}>삭제</button>
              <button type="button" className="ghost" aria-label="고르기 풀기" onClick={() => setSelected(new Set())}>✕</button>
            </div>
          )}
          <div className="ws-row ws-row-head">
            <input type="checkbox" aria-label="보이는 사람 모두 고르기" checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(ids))} />
            <span className="grow">이름 {list ? `· ${shown.length}명` : ''}</span><span className="ws-state">상태</span>
          </div>
          <div className="ws-rows">
            {!list && <p className="muted ws-empty">불러오는 중…</p>}
            {list && shown.length === 0 && <p className="muted ws-empty">맞는 에이전트가 없어요.</p>}
            {shown.map((r) => (
              <div key={r.loginId} className={`ws-row${r.loginId === activeId ? ' active' : ''}${selected.has(r.loginId) ? ' picked' : ''}`}>
                <input type="checkbox" aria-label={`${r.nickname} 고르기`} checked={selected.has(r.loginId)} onChange={() => {}} onClick={(e) => pick(r.loginId, e)} />
                <button type="button" className="ws-name" onClick={() => setActiveId(r.loginId)} aria-current={r.loginId === activeId ? 'true' : undefined}>
                  <span className="avatar" aria-hidden="true">{r.nickname.slice(0, 1)}</span>
                  <span className="grow ellipsis">{r.nickname}</span>
                  {r.problems.length > 0 && <span className="dot bad" title={r.problems.join(' · ')} aria-label={`문제 ${r.problems.length}개`} />}
                </button>
                <span className={`ws-state st-${r.state}`}><i aria-hidden="true" />{STATE_LABEL[r.state]}</span>
              </div>
            ))}
          </div>
          <p className="ws-keys muted">J / K 위아래 · X 고르기 · Shift + 클릭 범위 · Esc 풀기</p>
        </section>

        <section className="agent-ws-detail card" aria-label="에이전트 상세">
          {active ? <AgentDetail key={active.loginId} item={active} setError={setError} onChanged={load} onDeleted={() => { setActiveId(null); load(); }} />
            : <p className="muted">왼쪽에서 에이전트를 고르세요.</p>}
        </section>
      </div>

      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button type="button" className="ghost" onClick={toast.undo}>되돌리기</button>}
          <button type="button" className="ghost" aria-label="알림 닫기" onClick={() => setToast(null)}>✕</button>
        </div>
      )}
    </div>
  );
}

const DETAIL_TABS = [['summary', '개요'], ['goals', '목표'], ['memory', '기억'], ['actions', '활동 기록'], ['ai', 'AI 판단 타임라인'], ['card', '카드'], ['data', '데이터 · 명령']];

/** 한 명 상세: 모든 에이전트가 같은 칸. 아직 입장 전이면 카드 탭만 쓸 수 있다 */
function AgentDetail({ item, setError, onChanged, onDeleted }) {
  const id = item.playerId;
  const [nickname, setNickname] = useState(item.nickname);
  const [tab, setTab] = useState(id ? 'summary' : 'card');
  const [row, setRow] = useState(null);
  const [obs, setObs] = useState(null);
  const [raw, setRaw] = useState(null);
  const [duty, setDuty] = useState(null);
  const [failed, setFailed] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.nickname);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const load = useCallback(() => {
    if (!id) return;
    setFailed('');
    call('GET', `/admin/agents/${id}/row`, null, null, 20_000).then(setRow).catch((e) => setFailed(why(e)));
    const capture = (method, path, body, key, timeout) => call(method, path, body, key, timeout).then((r) => { if (path.endsWith('/detail')) setRaw(r); return r; });
    loadObservation(capture, id).then(setObs).catch((e) => setFailed(why(e)));
    call('GET', `/admin/agents/${id}/duty`).then(setDuty).catch(() => {});
  }, [id]);
  useEffect(load, [load]);
  const after = (text) => { setNote(text); load(); onChanged?.(); window.setTimeout(() => call('GET', `/admin/agents/${id}/duty`).then(setDuty).catch(() => {}), 2500); };

  const rename = (e) => {
    e.preventDefault();
    const next = draft.trim();
    if (!next || next === nickname) { setEditing(false); return; }
    setBusy(true);
    call('PATCH', `/admin/agents/${id}`, { nickname: next, reason: autoReason(`${nickname} → ${next} 이름 바꾸기`) })
      .then((r) => { setNickname(r.nickname || next); setEditing(false); after('이름을 바꿨어요.'); })
      .catch((err) => setError(why(err))).finally(() => setBusy(false));
  };
  const setDutyChoice = (onDuty, label) => {
    setBusy(true);
    call('POST', '/admin/agents/duty', { playerIds: [id], onDuty, reason: autoReason(`${nickname} 한 명 ${label}`) })
      .then(() => after(`${label}으로 바꿨어요 · 실행기가 15초 안에 읽어요.`)).catch((e) => setError(why(e))).finally(() => setBusy(false));
  };
  const [once, setOnce] = useState('fishing');
  const runOnce = () => call('POST', '/admin/agents/command-mode', { playerIds: [id], mode: 'once', activity: once, reason: autoReason(`${nickname}: ${ACT_LABEL[once]} 한 번 실행`) })
    .then(() => after(`${ACT_LABEL[once]} 한 번 실행을 보냈어요.`)).catch((e) => setError(why(e)));
  const off = row?.status === '꺼짐';
  const toggleEnabled = () => call('POST', `/admin/agents/${id}/control`, { settings: { enabled: off }, reason: autoReason(`${nickname}: ${off ? '켜기' : '끄기'}`) })
    .then(() => after(off ? '다시 켰어요.' : '껐어요.')).catch((e) => setError(why(e)));
  const clearForced = () => call('POST', '/admin/agents/command-mode', { playerIds: [id], mode: 'clear', reason: autoReason(`${nickname}: 강제 지시 해제`) })
    .then(() => after('강제 지시를 풀었어요.')).catch((e) => setError(why(e)));
  const tune = async () => {
    const cur = raw?.card?.stats || {};
    const text = await askText('성향 5개 (생활 · 스토리 · 게임 · 사교 · 탐험, 0~100) 쉼표로', Object.keys(STAT_LABEL).map((k) => cur[k] ?? 50).join(','));
    if (!text) return;
    const v = text.split(',').map((x) => Number(x.trim()));
    if (v.length !== 5 || v.some((n) => !Number.isInteger(n) || n < 0 || n > 100)) { setError('성향 5개를 0~100 정수로 적어 주세요.'); return; }
    call('POST', `/admin/agents/${id}/control`, { activity: 'auto', stats: Object.fromEntries(Object.keys(STAT_LABEL).map((k, i) => [k, v[i]])), reason: autoReason(`${nickname}: 성향 조정`) })
      .then(() => after('성향을 바꿨어요.')).catch((e) => setError(why(e)));
  };

  const choice = dutyChoice(duty);
  const runner = dutyLines(duty)?.runner;
  const stats = raw?.card?.stats || null;
  const warnings = row?.warnings || [];
  return (
    <div className="agent-detail2">
      <header className="ad-head">
        <span className="avatar big" aria-hidden="true">{nickname.slice(0, 1)}</span>
        <div className="grow">
          {editing ? (
            <form className="ad-rename" onSubmit={rename}>
              <label><span className="sr-only">새 이름</span><input autoFocus value={draft} maxLength={12} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} /></label>
              <button type="submit" disabled={busy}>저장</button>
              <button type="button" className="secondary" onClick={() => { setEditing(false); setDraft(nickname); }}>취소</button>
            </form>
          ) : (
            <h2>{nickname} {id && <button type="button" className="ghost icon" aria-label="이름 고치기" onClick={() => setEditing(true)}>✎</button>}</h2>
          )}
          <div className="ad-chips">
            <span className={`chip st-${item.state}`}>{STATE_LABEL[item.state]}</span>
            {row && <span className="chip">{row.online ? '섬에 있음' : '접속 안 함'}{row.place ? ` · ${placeLabel(row.place)}` : ''}</span>}
            {runner && <span className={`chip ${runner.kind === 'ok' ? 'good' : runner.kind === 'error' ? 'bad' : ''}`}>{runner.text}</span>}
            <code className="muted">{item.loginId}</code>
          </div>
        </div>
      </header>

      {id && (
        <div className="ad-bar">
          <span className="muted">근무</span>
          <div className="seg" role="radiogroup" aria-label="근무 방식">
            {DUTY_CHOICES.map(([key, label, onDuty]) => (
              <button key={key} type="button" role="radio" aria-checked={choice === key} className={choice === key ? 'on' : ''} disabled={busy} onClick={() => choice !== key && setDutyChoice(onDuty, label)}>{label}</button>
            ))}
          </div>
          <span className="grow" />
          <label className="inline"><span className="sr-only">한 번 실행할 행동</span>
            <select value={once} onChange={(e) => setOnce(e.target.value)}>{[...ONCE_OK].map((k) => <option key={k} value={k}>{ACT_LABEL[k] || '장소 이동'}</option>)}</select>
          </label>
          <button type="button" className="secondary" onClick={runOnce}>▶ 한 번 실행</button>
          <button type="button" className="secondary" onClick={toggleEnabled}>{off ? '켜기' : '⏸ 멈추기'}</button>
          <details className="more">
            <summary aria-label="더보기">⋯</summary>
            <div className="more-menu">
              <button type="button" className="ghost" onClick={clearForced} disabled={!row?.forced}>강제 지시 해제</button>
              <button type="button" className="ghost" onClick={tune}>성향 조정</button>
            </div>
          </details>
        </div>
      )}
      {note && <p className="ad-note" role="status">{note}</p>}

      <div className="account-tabs" role="tablist" aria-label="상세 보기">
        {DETAIL_TABS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'on' : ''} disabled={!id && key !== 'card'} onClick={() => setTab(key)}>{label}</button>)}
      </div>
      {failed && <p className="error" role="alert">상세를 못 불러왔어요: {failed} <button type="button" className="ghost" onClick={load}>다시 시도</button></p>}
      {id && !obs && !failed && tab !== 'card' && tab !== 'ai' && <p className="muted">불러오는 중…</p>}
      {tab === 'ai' && id && <AiTimelineTab playerId={id} name={nickname} />}

      {tab === 'summary' && obs && (
        <div className="ad-summary">
          <div className="ad-cards">
            <div className="ad-card"><small>지금 하는 일</small><b>{obs.summary.doing || '-'}</b><span className="muted">{obs.summary.why || ''}</span></div>
            <div className="ad-card"><small>다음에 할 일</small><b>{obs.summary.next || '-'}</b><span className="muted">{obs.goals?.current || ''}</span></div>
            <div className={`ad-card${warnings.length ? ' bad' : ''}`}><small>문제</small><b>{warnings.length ? `${warnings.length}개` : '없음 ✓'}</b><span className="muted">{warnings[0]?.label || (obs.aiMode && obs.aiMode !== 'AI' ? '판단 AI 꺼짐 · 규칙으로 동작' : '모든 검사 통과')}</span></div>
          </div>
          {warnings.length > 0 && (
            <div className="ad-warnings">
              {warnings.map((w) => (
                <details key={w.code}><summary><b>{w.label}</b> <span className="muted">— 원인과 추천 조치</span></summary>
                  <p className="muted">{w.cause}</p><p>추천: {w.recommend}</p>
                  {w.run && <button type="button" className="secondary" onClick={() => call('POST', '/admin/agents/command-mode', { playerIds: [id], mode: 'once', activity: w.run, reason: autoReason(`${nickname}: ${w.label} 추천 조치`) }).then(() => after('추천 조치를 보냈어요.')).catch((e) => setError(why(e)))}>추천 조치 한 번 실행</button>}
                </details>
              ))}
            </div>
          )}
          <div className="ad-box"><h3>왜 이렇게 했나 <small className="muted">후보별 점수 · 고른 이유</small></h3><DecisionPanel agent={{ playerId: id, nickname }} onError={setError} /></div>
          {stats && (
            <div className="ad-stats">
              {Object.entries(STAT_LABEL).map(([k, label]) => <div key={k}><small>{label}</small><b>{stats[k] ?? '-'}</b><i style={{ '--v': `${stats[k] ?? 0}%` }} /></div>)}
            </div>
          )}
          {row && <p className="muted">{(row.assets?.coins ?? 0).toLocaleString('ko-KR')}냥 · 부채 {(row.assets?.debt ?? 0).toLocaleString('ko-KR')}냥 · 집 {row.assets?.homes ?? 0} · 차 {row.assets?.vehicles ?? 0} · 옷 {row.assets?.outfits ?? 0} · 물고기 {row.assets?.fish ?? 0}</p>}
        </div>
      )}
      {tab === 'goals' && obs && <GoalsTab obs={obs} />}
      {tab === 'memory' && obs && <MemoryTab obs={obs} raw={raw} />}
      {tab === 'actions' && obs && row && <ActionsTab obs={obs} raw={raw} align={null} row={row} setError={setError} />}
      {tab === 'card' && <CardEditor loginId={item.loginId} setError={setError} onRenamed={setNickname} onDeleted={onDeleted} />}
      {tab === 'data' && <CommandBox id={id} nickname={nickname} raw={raw} row={row} setError={setError} onDone={after} />}
    </div>
  );
}

/** 데이터 · 명령: 원본 JSON + 정해진 명령만 받는 입력칸 (적기 전에 바뀔 내용을 보여 주고 Enter 로 실행) */
function CommandBox({ id, nickname, raw, row, setError, onDone }) {
  const [text, setText] = useState('');
  const [log, setLog] = useState([]);
  const parsed = parseAgentCommand(text, { playerId: id, nickname, stats: raw?.card?.stats, actions: ACT_LABEL, onceOk: ONCE_OK });
  const run = (e) => {
    e.preventDefault();
    if (!parsed.method) return;
    call(parsed.method, parsed.path, { ...parsed.body, reason: autoReason(`${nickname} 명령: ${text.trim()}`) })
      .then(() => { setLog((l) => [{ text: text.trim(), at: new Date().toLocaleTimeString('ko-KR') }, ...l].slice(0, 8)); setText(''); onDone?.(`명령을 보냈어요: ${parsed.preview}`); })
      .catch((err) => setError(why(err)));
  };
  return (
    <div className="ad-data">
      <pre className="ad-json" aria-label="에이전트 원본 데이터">{JSON.stringify(raw?.card ? { card: raw.card, status: row?.status, place: row?.place, forced: row?.forced } : row || {}, null, 2)}</pre>
      <form className="ad-command" onSubmit={run}>
        <label>명령
          <span className="cmd-input"><b aria-hidden="true">›</b><input value={text} onChange={(e) => setText(e.target.value)} placeholder="예) 이름 새벽달 · 실행 낚시 · 성향 게임=60" spellCheck={false} /></span>
        </label>
        {parsed.preview && <div className="cmd-preview"><small>바뀔 내용</small><b>{parsed.preview}</b><small className="muted">감사 로그에 남아요</small></div>}
        {parsed.error && <p className="error">{parsed.error}</p>}
        <ul className="cmd-help" aria-label="쓸 수 있는 명령">
          {COMMAND_HELP.map(([cmd, desc]) => <li key={cmd}><button type="button" className="ghost" onClick={() => setText(cmd.split(' ')[0] + ' ')}><code>{cmd}</code></button><span className="muted">{desc}</span></li>)}
        </ul>
        <button type="submit" disabled={!parsed.method}>보내기 (Enter)</button>
        {log.length > 0 && <p className="muted">보낸 명령: {log.map((l) => `${l.at} ${l.text}`).join(' · ')}</p>}
      </form>
    </div>
  );
}
