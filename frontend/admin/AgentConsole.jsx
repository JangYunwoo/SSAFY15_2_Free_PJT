import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call } from '../src/api/v1.js';
import { when, why } from './adminFormat.js';
import { askText, askConfirm } from './adminDialog.js';
import { autoReason } from './adminActions.js';
import { ECONOMY_TYPES, GOAL_TYPES, PERSONALITY_TYPES, SPEECH_TYPES, applyEconomy, applyGoals, applyPersonality, applySpeech, randomize, resolveGoals } from './agentCardOptions.js';
import { pickCandidate, toggleGoalKeepingOne } from './agentGeneratorUx.js';
import {
  CREATE_ACTIONS, LIST_DEFAULTS, LIST_PROBLEMS, LIST_SORTS, LIST_STATUS, PAGE_SIZES, TALK_LEVELS, boardQuery, goalText, levelWord, listState,
  lastFailureText, locationText, movementText, pageButtons, presenceText, progressCell, waitText, problemText, profileChangeLines, progressText, readListPrefs, saveListPrefs, talkLevel, validationLine,
} from './agentAdminUx.js';
import { PHASE_LABEL, actionsByPhase, loadObservation } from './agentObservation.js';
import { AiTimelineTab } from './AgentAiTimeline.jsx';
import { DUTY_ACTIONS, DUTY_POLL_MS, dutyActionLabel, dutyChip, dutyLines, dutyRequestState, offDutyCommandHint } from './agentDutyUx.js';

// ============================================================
//  AI 에이전트 운영 화면 (로드맵 11단계 · 2026-11-07 터미널 2)
//  목록: 서버 페이지네이션 · 기본 6칸(이름 | 접속·출근 | 현재 행동 | 현재 목표 | 진행률 | 문제) · 검색 · 상태 · 장소 · 목표 · 문제 필터.
//  줄을 누르면 오른쪽 상세(요약 · 목표 · 기억 · 행동 기록), 운영 명령은 상세 맨 위 메뉴 하나. 여러 명 고르면 아래 고정 명령창.
//  새 에이전트 만들기 버튼은 목록 위에. 내부 코드(fishing · farming …)는 한국어 이름으로.
// ============================================================

export const ACT_LABEL = {
  fishing: '낚시', farming: '농사', minigame: '미니게임', explore: '구경', sell: '물고기 팔기', casino: '카지노', together: '같이 놀기',
  story: '스토리', chat: '대화', home: '집에 가기',
};

/** 명령창 묶음: 생활 · 게임 · 이동 · 대화 · 휴식 · 자동 행동 */
export const COMMAND_GROUPS = [
  { group: '생활', items: [['fishing', '낚시'], ['farming', '농사'], ['sell', '물고기 팔기']] },
  { group: '게임', items: [['minigame', '미니게임'], ['casino', '카지노']] },
  { group: '이동', items: [['explore', '구경'], ['place', '장소로 이동']] },
  { group: '대화', items: [['chat', '말 걸기'], ['together', '같이 놀기']] },
  { group: '휴식', items: [['home', '집에 가기']] },
  { group: '자동 행동', items: [['story', '스토리 진행']] },
];

/** 명령 모드 */
export const MODES = [['once', '지금 한 번 실행'], ['prefer', '당분간 우선'], ['clear', '강제 지시 해제'], ['autonomous', '완전 자율']];
export const ONCE_OK = new Set(['fishing', 'farming', 'minigame', 'explore', 'chat', 'home', 'place']);
const PREFER_OK = new Set(['fishing', 'farming', 'minigame', 'explore', 'casino', 'together', 'story', 'sell']);

export const STAT_LABEL = { life: '생활', story: '스토리', minigame: '게임', social: '사교', explore: '탐험' };
const CONTENT_LABEL = { fishing: '낚시', farming: '농사', minigame: '미니게임', kart: '레이싱', chat: '수다', explore: '탐험', home: '집 꾸미기', casino: '카지노', story: '스토리', shopping: '쇼핑' };
const CASINO_LABEL = { never: '절대 안 함', rarely: '체험만', sometimes: '가끔', often: '적극적' };
const SPENDING_LABEL = { home: '집', car: '차', style: '옷', furniture: '가구', savings: '저축' };
const CHAT_RATE = { low: '적음', mid: '보통', high: '많음' };
const ACTIVITY_WORD = { fishing: '낚시', farming: '농사', minigame: '미니게임', explore: '구경', casino: '카지노', chat: '대화', together: '같이 놀기', story: '스토리', shopping: '쇼핑' };

export function placeLabel(place) {
  if (!place || place === '-') return '-';
  if (place === 'world') return '섬';
  if (place.startsWith('mini:')) return '미니게임 안';
  if (place.startsWith('shop:')) return '가게 안';
  if (place.startsWith('space:')) return '집 안';
  return place;
}

/** 설정 → 예상 행동 비율 (실행기 가중치와 같은 성향 → 활동 연결) */
export function expectedBehavior(card) {
  const s = card.stats || {};
  const w = {
    '낚시 · 농사': (Number(s.life) || 0) * (card.likes?.some((x) => ['fishing', 'farming'].includes(x)) ? 1.35 : 1),
    미니게임: Number(s.minigame) || 0,
    '같이 놀기 · 대화': Number(s.social) || 0,
    구경: Number(s.explore) || 0,
    스토리: Number(s.story) || 0,
  };
  const total = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  const share = Object.entries(w).map(([k, v]) => [k, Math.round((v / total) * 100)]).sort((a, b) => b[1] - a[1]);
  const notes = [];
  if ((card.saving ?? 50) >= 70) notes.push('돈을 모았다가 크게 쓰는 편');
  if ((card.risk ?? 50) >= 70) notes.push('비싼 집 · 차를 노림');
  notes.push(`카지노 ${CASINO_LABEL[card.casino] || '체험만'}`);
  if ((card.talk ?? 50) >= 70) notes.push('말을 자주 검');
  return { share, notes };
}

const browserStorage = () => { try { return globalThis.localStorage; } catch { return null; } };

/** 목록 위 생성 버튼 (누르면 새 에이전트 만들기 화면에서 바로 초안) */
export function CreateButtons({ onCreate }) {
  return (
    <div className="row agent-create-bar" role="group" aria-label="새 에이전트 만들기">
      <b>새 에이전트</b>
      {CREATE_ACTIONS.map((a) => <button type="button" key={a.mode} className={a.mode === 'ai' ? '' : 'ghost'} onClick={() => onCreate?.(a.mode)}>{a.label}</button>)}
    </div>
  );
}

/** 에이전트 목록 (서버 페이지네이션). fixed 는 고정 필터 (경고 · 실패 화면은 problem=any) */
export function AgentConsole({ setError, onCreate, fixed = null, title = null, refreshMs = 0 }) {
  const [prefs] = useState(() => readListPrefs(browserStorage()));
  const [query, setQuery] = useState(() => ({ ...LIST_DEFAULTS, ...prefs, ...(fixed || {}) }));
  const [text, setText] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setLocalError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [openId, setOpenId] = useState(null);
  const seq = useRef(0);
  const load = useCallback(() => {
    const mine = ++seq.current;
    setLoading(true); setSlow(false); setLocalError('');
    const timer = setTimeout(() => { if (seq.current === mine) setSlow(true); }, 4000);
    call('GET', `/admin/agents/board/page?${boardQuery(query)}`, null, null, 30_000)
      .then((r) => { if (seq.current === mine) setData(r); })
      .catch((e) => { if (seq.current === mine) setLocalError(why(e)); })
      .finally(() => { clearTimeout(timer); if (seq.current === mine) setLoading(false); });
  }, [query]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!refreshMs) return undefined;
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, refreshMs);
    return () => window.clearInterval(timer);
  }, [load, refreshMs]);
  const set = (patch) => setQuery((q) => {
    const next = { ...q, ...patch, page: patch.page ?? 1 };
    if (patch.size || patch.sort) saveListPrefs(browserStorage(), { size: next.size, sort: next.sort });
    return next;
  });
  const rows = data?.agents || [];
  const state = listState({ loading, error, data, slow });
  const toggle = (id) => setSelected((before) => { const next = new Set(before); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const open = rows.find((a) => a.playerId === openId) || null;
  const changeDuty = (agent, onDuty) => {
    const label = onDuty ? '출근' : '퇴근';
    setNotice(`${agent.nickname} ${label} 요청 중…`);
    call('POST', '/admin/agents/duty', { playerIds: [agent.playerId], onDuty, reason: autoReason(`${agent.nickname} ${label}`) })
      .then(() => { setNotice(`${agent.nickname} 한 명만 ${label} 요청했어요 · 실제 반영은 상세 [운영 명령]의 출퇴근 상태에서 확인하세요.`); load(); })
      .catch((e) => { setNotice(''); setError(why(e)); });
  };
  const rename = async (agent) => {
    const nickname = (await askText('새 닉네임 (1~8글자)', agent.nickname))?.trim();
    if (!nickname || nickname === agent.nickname) return;
    call('PATCH', `/admin/agents/${agent.playerId}`, { nickname, reason: autoReason(`${agent.nickname} 이름 변경`) })
      .then(() => { setNotice(`${agent.nickname}의 이름을 ${nickname}(으)로 바꿨어요.`); load(); })
      .catch((e) => setError(why(e)));
  };
  const remove = async (agent) => {
    if (!(await askConfirm(`${agent.nickname} 에이전트를 삭제할까요? 계정과 카드는 비활성화하고 활동 기록은 보존합니다.`, { title: '에이전트 삭제', danger: true }))) return;
    call('DELETE', `/admin/agents/${agent.playerId}`, { reason: autoReason(`${agent.nickname} 에이전트 삭제`) })
      .then(() => { setNotice(`${agent.nickname} 에이전트를 삭제했어요.`); setSelected((s) => { const n = new Set(s); n.delete(agent.playerId); return n; }); setOpenId(null); load(); })
      .catch((e) => setError(why(e)));
  };
  const statusCounts = data?.statusCounts || {};
  return (
    <div className="agent-console">
      {title && <h3>{title}</h3>}
      {onCreate && <CreateButtons onCreate={onCreate} />}
      {!fixed?.status && <div className="agent-status-shortcuts" role="group" aria-label="빠른 상태 필터">
        {[['all', '전체'], ['active', '활동 중'], ['online', '접속 중'], ['duty', '출근 중'], ['offduty', '퇴근']].map(([id, label]) => (
          <button type="button" key={id} className={query.status === id ? 'on' : 'ghost'} aria-pressed={query.status === id} onClick={() => set({ status: id })}>
            {label}{statusCounts[id] != null ? ` ${statusCounts[id]}명` : ''}
          </button>
        ))}
        {data?.at && <small className="muted">마지막 갱신 {new Date(data.at).toLocaleTimeString('ko-KR')}</small>}
      </div>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); set({ q: text.trim() }); }}>
        <input aria-label="에이전트 검색" placeholder="이름 검색" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="ghost">찾기</button>
        {!fixed?.status && <select aria-label="상태" value={query.status} onChange={(e) => set({ status: e.target.value })}>{LIST_STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
        <select aria-label="장소" value={query.place} onChange={(e) => set({ place: e.target.value })}>
          <option value="">모든 장소</option>{(data?.places || []).map((p) => <option key={p} value={p}>{placeLabel(p)}</option>)}</select>
        <input aria-label="목표 검색" placeholder="목표 (예: 집)" value={query.goal} onChange={(e) => set({ goal: e.target.value })} style={{ width: 110 }} />
        {!fixed?.problem && <select aria-label="문제" value={query.problem} onChange={(e) => set({ problem: e.target.value })}>{LIST_PROBLEMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
        <select aria-label="정렬" value={query.sort} onChange={(e) => set({ sort: e.target.value })}>{LIST_SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <button type="button" className="ghost" onClick={load} disabled={loading}>새로고침</button>
        <span className="muted">{data ? `${data.total}명 (전체 ${data.allAgents}명)` : ''}{selected.size ? ` · ${selected.size}명 선택` : ''}</span>
      </form>
      {state.kind !== 'ok' && <p className={state.kind === 'error' ? 'error' : 'muted'} role={state.kind === 'error' ? 'alert' : 'status'}>
        {state.text} {state.retry && <button type="button" className="ghost" onClick={load}>다시 시도</button>}</p>}
      {notice && <p role="status" className="agent-notice">{notice}</p>}
      <div className="agent-layout">
        <div className="agent-table-wrap">
          <table className="agent-table">
            <thead><tr>
              <th><input type="checkbox" aria-label="이 쪽 전체 선택" checked={rows.length > 0 && rows.every((a) => selected.has(a.playerId))}
                onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((a) => a.playerId)) : new Set())} /></th>
              <th>닉네임</th><th>유형</th><th>현재 행동</th><th>현재 위치</th><th>진행도</th><th>대기 이유</th><th>최근 실패</th><th>다음 행동</th><th>최근 활동</th><th>접속 상태</th><th>빠른 작업</th>
            </tr></thead>
            <tbody>{rows.map((a) => {
              const p = problemText(a);
              return (
                <tr key={a.playerId} className={a.playerId === openId ? 'on' : ''} onClick={() => setOpenId(a.playerId)} tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter') setOpenId(a.playerId); }}>
                  <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`${a.nickname} 선택`} checked={selected.has(a.playerId)} onChange={() => toggle(a.playerId)} /></td>
                  <td><b>{a.nickname}</b> <span className={`duty-chip ${dutyChip(a).on ? 'on' : 'off'}`}>{dutyChip(a).text}</span>{a.forced ? <small className="muted"> · 지시 중</small> : null}
                    {p.severity !== 'none' && <> <span className={`warn-chip ${p.severity}`} title={(a.problemLabels || []).join(' · ')}>{p.text}</span></>}</td>
                  <td>{a.type || '-'}</td>
                  <td>{a.doing}</td>
                  <td>{locationText(a, placeLabel)}</td>
                  <td>{progressCell(a)}</td>
                  <td className={a.stuck ? 'error' : undefined}>{waitText(a)}</td>
                  <td>{lastFailureText(a)}</td>
                  <td>{a.nextGoal || '-'}</td>
                  <td>{a.lastActivityAt || a.lastSeenAt ? when(a.lastActivityAt || a.lastSeenAt) : '-'}</td>
                  <td>{presenceText(a)}</td>
                  <td className="agent-quick-actions" onClick={(e) => e.stopPropagation()}>
                    <button type="button" aria-label={`${a.nickname} 한 명만 ${a.onDuty ? '퇴근' : '출근'}`} onClick={() => changeDuty(a, !a.onDuty)}>{a.onDuty ? '퇴근' : '출근'}</button>
                    <button type="button" className="ghost" onClick={() => rename(a)}>이름</button>
                    <button type="button" className="ghost danger" onClick={() => remove(a)}>삭제</button>
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
          {data && data.totalPages > 1 && <nav className="player-pagination" aria-label="에이전트 목록 페이지">
            <button type="button" className="ghost" disabled={data.page <= 1} onClick={() => set({ page: data.page - 1 })}>이전</button>
            {pageButtons(data.page, data.totalPages).map((n) => <button type="button" key={n} className={n === data.page ? 'on' : 'ghost'} aria-current={n === data.page ? 'page' : undefined} onClick={() => set({ page: n })}>{n}</button>)}
            <button type="button" className="ghost" disabled={data.page >= data.totalPages} onClick={() => set({ page: data.page + 1 })}>다음</button>
          </nav>}
          <label className="muted">한 쪽에 <select aria-label="페이지 크기" value={query.size} onChange={(e) => set({ size: Number(e.target.value) })}>{PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select>명</label>
        </div>
        {open && <DetailPanel row={open} onClose={() => setOpenId(null)} onChanged={load} setError={setError} />}
      </div>
      {selected.size > 0 && <CommandBar ids={[...selected]} agents={rows.filter((a) => selected.has(a.playerId))}
        onDone={load} onClear={() => setSelected(new Set())} setError={setError} />}
    </div>
  );
}

/** 여러 명 선택 시 화면 아래 고정 명령창 */
function CommandBar({ ids, agents, onDone, onClear, setError }) {
  const [mode, setMode] = useState('once');
  const [hours, setHours] = useState(2);
  const [notice, setNotice] = useState('');
  const offDuty = agents.filter((a) => !a.onDuty).length;
  const send = async (activity) => {
    if (mode === 'once' && activity && !ONCE_OK.has(activity)) { setError('이 행동은 "당분간 우선"으로 지시해 주세요.'); return; }
    if (mode === 'prefer' && activity && !PREFER_OK.has(activity)) { setError('이 행동은 "지금 한 번 실행"으로 지시해 주세요.'); return; }
    let place = null;
    if (activity === 'place') { place = await askText('이동할 장소 ID (예: coex, noryangjin, gyeongbok)'); if (!place) return; }
    const label = MODES.find(([m]) => m === mode)[1];
    const what = `${ids.length}명에게 "${label}${activity ? ` · ${ACT_LABEL[activity] || '장소 이동'}` : ''}" 지시`;
    const reason = autoReason(what);
    const body = { playerIds: ids, mode, reason: reason.trim() };
    if (activity === 'place') body.place = place.trim(); else if (activity) body.activity = activity;
    if (mode === 'prefer') body.hours = Number(hours) || 2;
    setNotice('명령 요청 중…');
    call('POST', '/admin/agents/command-mode', body).then((r) => {
      setNotice(`${r.clockedIn ? `${r.clockedIn}명 출근 후 ` : ''}${r.count}명에게 바로 지시했어요.`); onDone();
    }).catch((e) => { setNotice(''); setError(why(e)); });
  };
  const duty = (onDuty) => {
    const label = onDuty == null ? '자동 교대 복귀' : onDuty ? '선택 출근' : '선택 퇴근';
    setNotice(`${label} 요청 중…`);
    call('POST', '/admin/agents/duty', { playerIds: ids, onDuty, reason: autoReason(label) })
      .then((r) => { setNotice(`${r.changed}명 ${label} 요청 완료 · 최대 15초 안에 반영합니다.`); onDone(); })
      .catch((e) => { setNotice(''); setError(why(e)); });
  };
  const natural = async () => {
    const text = await askText('자연어로 지시하세요. 예: 모두 코엑스로 가서 구경해');
    if (!text) return;
    const reason = autoReason('이 명령을 내리는 이유'); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    call('POST', '/admin/agents/command', { playerIds: ids, text: text.trim(), reason: reason.trim() }).then(onDone).catch((e) => setError(why(e)));
  };
  return (
    <div className="command-bar" role="region" aria-label="일괄 명령">
      <b>{ids.length}명</b>
      <button type="button" onClick={() => duty(true)}>선택 출근</button>
      <button type="button" className="ghost" onClick={() => duty(false)}>선택 퇴근</button>
      <button type="button" className="ghost" onClick={() => duty(null)}>자동 교대 복귀</button>
      {offDuty > 0 && <small className="command-duty-hint">퇴근 {offDuty}명은 행동을 누르면 자동 출근</small>}
      <select aria-label="명령 모드" value={mode} onChange={(e) => setMode(e.target.value)}>{MODES.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select>
      {mode === 'prefer' && <label>시간 <input type="number" min={1} max={24} value={hours} onChange={(e) => setHours(e.target.value)} style={{ width: 56 }} /></label>}
      {['once', 'prefer'].includes(mode) ? COMMAND_GROUPS.map((g) => (
        <span key={g.group} className="cmd-group"><small className="muted">{g.group}</small>
          {g.items.map(([id, label]) => <button type="button" className="ghost" key={id} onClick={() => send(id)}>{label}</button>)}</span>
      )) : <button type="button" onClick={() => send(null)}>{MODES.find(([m]) => m === mode)[1]}</button>}
      <button type="button" className="ghost" onClick={natural}>자연어 지시</button>
      <button type="button" className="ghost" onClick={onClear}>선택 해제</button>
      {notice && <span role="status" className="command-result">{notice}</span>}
    </div>
  );
}

const DETAIL_TABS = [['summary', '요약'], ['goals', '목표'], ['memory', '기억'], ['actions', '행동 기록'], ['ai', 'AI 판단 타임라인']];

/** 오른쪽 상세: 요약 · 목표 · 기억 · 행동 기록. 데이터는 관측 어댑터(agentObservation.js) 한 모양만 읽는다 */
export function DetailPanel({ row, onClose, onChanged, setError }) {
  const [obs, setObs] = useState(null);
  const [raw, setRaw] = useState(null);
  const [failed, setFailed] = useState('');
  const [tab, setTab] = useState('summary');
  const [align, setAlign] = useState(null);
  const load = useCallback(() => {
    setObs(null); setFailed('');
    // 같은 상세를 원본으로도 받아 운영 명령(성향 · 출퇴근)에 쓴다 — 화면에는 어댑터 모양만 보여 준다
    const capture = (method, path, body, key, timeout) => call(method, path, body, key, timeout).then((r) => { if (path.endsWith('/detail')) setRaw(r); return r; });
    loadObservation(capture, row.playerId).then(setObs).catch((e) => setFailed(why(e)));
    call('GET', `/admin/agents/${row.playerId}/alignment`).then(setAlign).catch(() => {});
  }, [row.playerId]);
  useEffect(() => { load(); }, [load]);
  const changed = () => { load(); onChanged?.(); };
  return (
    <aside className={`agent-detail card${tab === 'ai' ? ' wide' : ''}`} aria-label={`${row.nickname} 상세`}>
      <div className="row"><h3 style={{ margin: 0 }}>{row.nickname}</h3><span className="muted">{presenceText(row)} · {placeLabel(row.place)}</span>
        <OpsMenu row={row} raw={raw} onChanged={changed} setError={setError} />
        <button type="button" className="ghost" onClick={onClose}>닫기</button></div>
      <div className="row" role="tablist" aria-label="상세 구분">
        {DETAIL_TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : 'ghost'} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {failed && <p className="error" role="alert">상세를 못 불러왔어요: {failed} <button type="button" className="ghost" onClick={load}>다시 시도</button></p>}
      {!obs && !failed && <p className="muted">상세 불러오는 중…</p>}
      {obs && tab === 'summary' && <SummaryTab row={row} obs={obs} onChanged={changed} setError={setError} />}
      {obs && tab === 'goals' && <GoalsTab obs={obs} />}
      {obs && tab === 'memory' && <MemoryTab obs={obs} raw={raw} />}
      {obs && tab === 'actions' && <ActionsTab obs={obs} raw={raw} align={align} row={row} setError={setError} />}
      {tab === 'ai' && <AiTimelineTab playerId={row.playerId} name={row.nickname} />}
    </aside>
  );
}

function SummaryTab({ row, obs, onChanged, setError }) {
  const runOnce = async (w) => {
    const reason = autoReason(`${row.nickname}: "${w.label}" 추천 조치로 ${ACT_LABEL[w.run] || w.run} 한 번 실행하는 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    call('POST', '/admin/agents/command-mode', { playerIds: [row.playerId], mode: 'once', activity: w.run, reason: reason.trim() })
      .then(onChanged).catch((e) => setError(why(e)));
  };
  return (
    <div>
      <ol className="agent-summary-lines">
        <li><b>지금 하는 일:</b> {obs.summary.doing}</li>
        <li><b>왜:</b> {obs.summary.why || '-'}</li>
        <li><b>다음에 할 일:</b> {obs.summary.next || '-'}</li>
      </ol>
      {obs.degraded && <p className="muted" role="status">{obs.degraded} — 목표 · 기억 기록으로 대신 보여 줍니다.</p>}
      {obs.aiMode && obs.aiMode !== 'AI' && <p className="muted">판단 AI 꺼짐 · {obs.aiMode === 'PROBE' ? '다시 켜는지 확인 중' : '규칙으로 동작'}</p>}
      {offDutyCommandHint(row) && <p className="command-duty-hint" role="note">{offDutyCommandHint(row)}</p>}
      {(row.warnings || []).length > 0 && <div className="card inner warn">
        <b>문제 {row.warnings.length}개</b>
        {row.warnings.map((w) => (
          <div key={w.code}>
            <details><summary>{w.label} — 원인 보기</summary><p className="muted">{w.cause}</p><p>추천 조치: {w.recommend}</p></details>
            {w.run && <button type="button" className="ghost" onClick={() => runOnce(w)}>추천 조치 한 번 실행</button>}
          </div>
        ))}
      </div>}
      <details><summary>자산 · 콘텐츠 참여</summary>
        <p>{(row.assets?.coins ?? 0).toLocaleString('ko-KR')}냥 · 부채 {(row.assets?.debt ?? 0).toLocaleString('ko-KR')}냥 · 집 {row.assets?.homes ?? 0} · 차 {row.assets?.vehicles ?? 0} · 옷 {row.assets?.outfits ?? 0} · 물고기 {row.assets?.fish ?? 0}</p>
        <p className="muted">오늘 {(row.coverage?.day || []).join(' · ') || '없음'} / 7일 {(row.coverage?.week || []).join(' · ') || '없음'} · 한 번도 안 함: {(row.coverage?.never || []).join(' · ') || '없음'}</p>
      </details>
    </div>
  );
}

export function GoalsTab({ obs }) {
  const g = obs.goals;
  return (
    <div>
      <p><b>장기 목표:</b> {g.long || '없음'}</p>
      <p><b>현재 단계:</b> {g.current || '없음'} {g.progress != null && <span className="muted">· 진행률 {Math.round(g.progress * 100)}%</span>}</p>
      <p><b>완료 조건:</b> {g.doneWhen ? Object.entries(g.doneWhen).map(([k, v]) => `${k} ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ') : '-'}</p>
      <p><b>마지막 진전:</b> {g.lastProgressAt ? when(g.lastProgressAt) : '-'}</p>
      {g.blocked && <p className="error"><b>막힌 이유:</b> {g.blocked.title} — {g.blocked.reason}</p>}
      {(g.steps || []).length > 0 && <table><thead><tr><th>단계</th><th>목표</th><th>상태</th><th>진행률</th></tr></thead>
        <tbody>{g.steps.map((s, i) => <tr key={i}><td>{({ long: '장기', mid: '중기', short: '단기' })[s.level] || s.level}</td><td>{s.title}</td>
          <td>{s.status === 'BLOCKED' ? '막힘' : '진행 중'}</td><td>{s.progress == null ? '-' : `${Math.round(s.progress * 100)}%`}</td></tr>)}</tbody></table>}
    </div>
  );
}

export function MemoryTab({ obs, raw }) {
  const promiseStatus = { PROPOSED: '제안', ACCEPTED: '수락', MEETING: '도착 대기', ACTIVE: '함께 하는 중', DONE: '완료', DECLINED: '거절', CANCELLED: '취소', FAILED: '실패' };
  return (
    <div>
      {obs.memories.length === 0 ? <p className="muted">기억이 아직 없어요.</p> : (
        <table><thead><tr><th>종류</th><th>요약</th><th>상대</th><th>출처</th><th>신뢰도</th><th>최근 사용</th></tr></thead>
          <tbody>{obs.memories.slice(0, 20).map((m, i) => <tr key={i}><td>{m.kind}</td><td>{m.summary}</td><td>{m.counterpart || '-'}</td><td>{m.source || '-'}</td><td>{m.trust || '-'}</td><td>{m.lastUsedAt ? when(m.lastUsedAt) : '-'}</td></tr>)}</tbody></table>
      )}
      <h4>약속 상태</h4>
      {(raw?.socialPlans || []).length === 0 ? <p className="muted">약속 기록 없음</p> : (
        <table><thead><tr><th>상대/주최</th><th>활동</th><th>장소</th><th>시각</th><th>상태</th></tr></thead>
          <tbody>{raw.socialPlans.slice(0, 20).map((p) => <tr key={p.id}><td>{p.creatorName || '-'}</td><td>{p.activity}</td><td>{p.place}</td>
            <td>{p.scheduledAt ? when(p.scheduledAt) : '-'}</td><td>{promiseStatus[p.status] || p.status} · {p.response}</td></tr>)}</tbody></table>
      )}
      <p className="muted">인간관계: {(raw?.relations || []).map((r) => `${r.nickname} (${(r.kinds || []).map((k) => ({ friend: '친구', regular: '단골', rival: '라이벌', team: '팀' })[k]).join(' · ') || '아는 사이'} · 신뢰 ${r.trust ?? 50})`).join(' · ') || '없음'}</p>
      <p className="muted">민감한 원문(채팅 원문 · 개인정보)은 보여 주지 않고 요약만 남깁니다.</p>
    </div>
  );
}

export function ActionsTab({ obs, raw, align, row, setError }) {
  const groups = actionsByPhase(obs.actions);
  return (
    <div>
      {obs.actions.length === 0 && <p className="muted">최근 24시간 행동 기록이 없어요.</p>}
      {Object.entries(groups).filter(([, list]) => list.length).map(([phase, list]) => (
        <details key={phase} open={phase === 'failed' || phase === 'running'}><summary>{PHASE_LABEL[phase]} {list.length}건</summary>
          <table><tbody>{list.slice(0, 20).map((a, i) => <tr key={i}><td>{when(a.at)}</td><td>{a.activity}</td><td className="muted">{a.detail}</td></tr>)}</tbody></table>
        </details>
      ))}
      {(obs.evidence || []).length > 0 && <p className="muted">완료 증거: {obs.evidence.map((e) => `${e.activity} ${({ both: '서버 + 화면', server: '서버만', world: '화면만', none: '없음' })[e.level] || e.level}`).join(' · ')}</p>}
      <h4>7일 활동 분포 <small className="muted">성향과 실제 행동 일치도 {align ? `${Math.round(align.score * 100)}%` : '-'}</small></h4>
      <div className="bars">{(raw?.week || []).map((x) => (
        <div key={x.activity} className="bar-row"><span>{x.activity}</span><span className="bar" style={{ width: `${Math.min(100, Number(x.done) * 6)}%` }} /><small>{x.done}번{x.failed ? ` · 실패 ${x.failed}` : ''}</small></div>
      ))}</div>
      <h4>관리자 개입 기록</h4>
      <p className="muted">{(raw?.interventions || []).slice(0, 6).map((x) => `${when(x.at)} ${x.reason}`).join(' · ') || '없음'}</p>
      <StoryPanel agent={row} onError={setError} />
    </div>
  );
}

const STORY_KIND = {
  VISIT_PLACE: '장소 방문', NPC_CHAT: '주민 대화', NPC_REQUEST: '주민 부탁', MINIGAME: '미니게임', EARN_INCOME: '수입 만들기',
  DRIVING_LICENSE: '운전면허', BUY_HOME: '집 사기', REPAY_LOAN: '대출 상환', DECORATE_HOME: '집 꾸미기', BUSINESS: '사업',
  ACTIVE_DAYS: '활동일', CREATE_VEHICLE: '차 그리기', RACE: '레이싱', BATTLE_ROYALE: '배틀로얄', PASSPORT: '콘텐츠 스탬프',
  MASTERY: '숙련', RETURN_HOME: '집 들어가기', PREMIUM_HOME: '프리미엄 아파트', FINALE: '피날레',
};

/** 메인스토리 실행 (로드맵 7단계): 막 · 목표 · 만날 주민 · 막힌 조건 · 마지막 시도 · 다음 재시도. 스토리를 완료시키는 버튼은 없다 */
export function StoryPanel({ agent, onError }) {
  const [story, setStory] = useState(null);
  const load = () => call('GET', `/admin/agents/${agent.playerId}/story`).then(setStory).catch((e) => onError(why(e)));
  const command = async (cmd, label) => {
    const reason = autoReason(`${agent.nickname} 스토리: ${label} 하는 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    call('POST', `/admin/agents/${agent.playerId}/story/control`, { command: cmd, reason: reason.trim() }).then(setStory).catch((e) => onError(why(e)));
  };
  if (!story) return <div className="row"><button type="button" className="ghost" onClick={load}>메인스토리 보기</button></div>;
  const o = story.objective, ex = story.execution;
  return (
    <div className="card">
      <h4>메인스토리 <small className="muted">{story.act} · {story.status === 'COMPLETED' ? '완주' : story.status === 'BLOCKED' ? '막힘' : '진행 중'} · 완료 {(story.completedObjectives || []).length}개</small></h4>
      <p><b>지금 목표:</b> {o ? `${o.title} (${STORY_KIND[o.kind] || o.kind})` : '없음'}{o?.npcCode ? ` · 만날 주민 ${o.npcCode}` : ''}{o?.place ? ` · 장소 ${o.place}` : ''}</p>
      <p><b>실행:</b> {ex ? `${ex.status}${ex.paused ? ' (일시 정지)' : ''} · 시도 ${ex.attempts}번 · 막힌 이유 ${ex.blockerCode || '-'} · 마지막 시도 ${when(ex.lastActionAt)} · 다음 재시도 ${ex.nextRetryAt ? when(ex.nextRetryAt) : '-'}` : '아직 없음'}</p>
      {(story.blockers || []).length > 0 && <p className="error">막힌 단계: {story.blockers.map((b) => `${b.title} (${STORY_KIND[b.kind] || b.kind})`).join(' · ')}</p>}
      <div className="row">
        <button type="button" className="ghost" onClick={() => command('retry_once', '한 번 재시도')}>한 번 재시도</button>
        <button type="button" className="ghost" onClick={() => command(ex?.paused ? 'resume' : 'pause', ex?.paused ? '자동 진행 다시 켜기' : '자동 진행 일시 중지')}>{ex?.paused ? '자동 진행 다시 켜기' : '자동 진행 일시 중지'}</button>
        <button type="button" className="ghost" onClick={() => command('recompute', '원인 다시 계산')}>원인 다시 계산</button>
        <button type="button" className="ghost" onClick={load}>새로고침</button>
      </div>
    </div>
  );
}

/**
 * 운영 명령 · 이 에이전트 한 명 출퇴근 (2026-11-10): 지금 출근 · 지금 퇴근 · 자동 교대 복귀.
 * POST /admin/agents/duty 에 이 에이전트 ID 하나만 보낸다 (모두 출근 · 모두 퇴근과 다름: 다른 에이전트는 그대로).
 * 상태는 GET /admin/agents/{id}/duty 로 접속 여부 / 출근 여부 / 실행기 반영 여부를 나눠 보여 주고,
 * 요청 뒤 최대 15초 동안 다시 읽어 "출근 완료" 또는 "출근 요청됨 · 실행기 미응답"으로 끝낸다.
 */
export function DutyControls({ row, onChanged, setError }) {
  const [status, setStatus] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const watch = useRef(0);
  const read = useCallback(() => call('GET', `/admin/agents/${row.playerId}/duty`).then((s) => { setStatus(s); return s; }), [row.playerId]);
  useEffect(() => {
    watch.current += 1;
    setStatus(null); setResult(null);
    read().catch(() => {});
    return () => { watch.current += 1; };
  }, [read]);
  const follow = (want, mine, started) => {
    const tick = () => {
      if (watch.current !== mine) return;
      read().catch(() => null).then((s) => {
        if (watch.current !== mine) return;
        const r = dutyRequestState(s, want, Date.now() - started);
        setResult(r);
        if (r.done) { onChanged?.(); return; }
        window.setTimeout(tick, DUTY_POLL_MS);
      });
    };
    tick();
  };
  const change = (want) => {
    const mine = ++watch.current;
    const label = dutyActionLabel(want);
    setBusy(true);
    setResult({ kind: 'waiting', text: `${label} 요청 중…`, done: false });
    call('POST', '/admin/agents/duty', { playerIds: [row.playerId], onDuty: want, reason: autoReason(`${row.nickname} 한 명 ${label}`) })
      .then(() => { onChanged?.(); follow(want, mine, Date.now()); })
      .catch((e) => { if (watch.current === mine) setResult(null); setError(why(e)); })
      .finally(() => setBusy(false));
  };
  const lines = dutyLines(status);
  const hint = offDutyCommandHint(status ? { onDuty: status.onDuty, status: status.enabled === false ? '꺼짐' : row.status } : row);
  const tone = (kind) => (kind === 'error' ? 'error' : kind === 'ok' ? 'ok' : 'muted');
  return (
    <div className="duty-controls" role="group" aria-label={`${row.nickname} 한 명 출퇴근`}>
      <b>출퇴근 · {row.nickname} 한 명만</b>
      {lines ? (
        <ul className="duty-lines">
          <li><span>접속 여부</span> <b className={lines.presence.ok ? 'ok' : 'muted'}>{lines.presence.text}</b></li>
          <li><span>출근 여부</span> <b className={lines.duty.ok ? 'ok' : 'muted'}>{lines.duty.text}</b></li>
          <li><span>실행기 반영 여부</span> <b className={tone(lines.runner.kind)}>{lines.runner.text}</b></li>
        </ul>
      ) : <small className="muted">출퇴근 상태 불러오는 중…</small>}
      <div className="row">
        {DUTY_ACTIONS.map((a) => (
          <button type="button" key={a.key} className={a.key === 'in' ? '' : 'ghost'} disabled={busy} onClick={() => change(a.onDuty)}>{a.label}</button>
        ))}
        <button type="button" className="ghost" onClick={() => read().catch((e) => setError(why(e)))}>상태 새로고침</button>
      </div>
      {result && <p role="status" className={`duty-result ${tone(result.kind)}`}>{result.text}</p>}
      {hint && <small className="command-duty-hint">{hint}</small>}
      <small className="muted">이 버튼은 {row.nickname} 한 명만 바꾸고 자동 교대 · 관리자 고정보다 우선합니다. 전체를 바꾸는 모두 출근 · 모두 퇴근은 [출퇴근 · 인원] 화면에 있고, 그걸 고르면 개별 설정은 풀립니다.</small>
    </div>
  );
}

/** 상세 맨 위 운영 명령 메뉴 하나: 한 번 실행 · 강제 지시 해제 · 켜기/끄기 · 성향 조정 · 개인 출퇴근 */
function OpsMenu({ row, raw, onChanged, setError }) {
  const control = async (body, label) => {
    const reason = autoReason(`${row.nickname}: ${label} 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    call('POST', `/admin/agents/${row.playerId}/control`, { ...body, reason: reason.trim() }).then(onChanged).catch((e) => setError(why(e)));
  };
  const once = async () => {
    const pick = await askText(`한 번 실행할 행동: ${[...ONCE_OK].map((k) => ACT_LABEL[k] || '장소 이동').join(' · ')}`);
    const code = Object.entries(ACT_LABEL).find(([, l]) => l === pick?.trim())?.[0];
    if (!code || !ONCE_OK.has(code)) { if (pick) setError('목록에 있는 행동 이름으로 적어 주세요.'); return; }
    const reason = autoReason(`${row.nickname}: ${pick} 한 번 실행하는 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    call('POST', '/admin/agents/command-mode', { playerIds: [row.playerId], mode: 'once', activity: code, reason: reason.trim() }).then(onChanged).catch((e) => setError(why(e)));
  };
  const clear = async () => {
    const reason = autoReason(`${row.nickname}: 강제 지시 해제 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    call('POST', '/admin/agents/command-mode', { playerIds: [row.playerId], mode: 'clear', reason: reason.trim() }).then(onChanged).catch((e) => setError(why(e)));
  };
  const tune = async () => {
    const current = raw?.card?.stats || {};
    const text = await askText(`성향 5개 (생활 · 스토리 · 게임 · 사교 · 탐험, 0~100) 쉼표로\n지금: ${Object.entries(STAT_LABEL).map(([k, l]) => `${l} ${levelWord(current[k] ?? 50)}`).join(' · ')}`,
      Object.keys(STAT_LABEL).map((k) => current[k] ?? 50).join(','));
    if (!text) return;
    const values = text.split(',').map((x) => Number(x.trim()));
    if (values.length !== 5 || values.some((v) => !Number.isInteger(v) || v < 0 || v > 100)) { setError('성향 5개를 0~100 정수로 적어 주세요.'); return; }
    control({ activity: 'auto', stats: Object.fromEntries(Object.keys(STAT_LABEL).map((k, i) => [k, values[i]])) }, '성향 조정');
  };
  const disabled = row.status === '꺼짐';
  return (
    <details className="ops-menu" open><summary>운영 명령 ▾</summary>
      <DutyControls row={row} onChanged={onChanged} setError={setError} />
      <div className="ops-menu-items">
        <button type="button" className="ghost" onClick={once}>한 번 실행</button>
        <button type="button" className="ghost" onClick={clear} disabled={!row.forced}>강제 지시 해제</button>
        <button type="button" className="ghost" onClick={tune}>성향 조정</button>
        <button type="button" className="ghost" onClick={() => control({ settings: { enabled: disabled } }, disabled ? '켜기' : '끄기 (중지)')}>{disabled ? '켜기' : '중지 (끄기)'}</button>
      </div>
    </details>
  );
}

export const LOCALE_LABEL = { 'ko-KR': '한국어', 'en-US': '영어', 'ja-JP': '일본어', 'zh-CN': '중국어' };
/** 미리보기 이름 옆 국기 (public/flags) */
export const LOCALE_FLAG = { 'ko-KR': '/flags/kr.svg', 'en-US': '/flags/us.svg', 'ja-JP': '/flags/jp.svg', 'zh-CN': '/flags/cn.svg' };
export const KOREAN_LEVEL_LABEL = { none: '한국어 못 함', basic: '한국어 초급', conversational: '한국어 대화 가능', fluent: '한국어 유창' };

const BLANK = { nickname: '', gender: 'm', look: { skin: '#f6cba6', hair: '#3b2416', shirt: '#7bc8f6', pants: '#4a6fa5' }, firstGoal: '', summary: '', speech: '',
  talk: 50, risk: 50, saving: 50, casino: 'rarely', stats: { life: 50, story: 50, minigame: 50, social: 50, explore: 50 }, likes: [], dislikes: [], wish: '', spending: [], loanOk: true };

/** 프로필 한 줄 요약 (내부 숫자 대신 말로) */
function profileText(p) {
  if (!p) return '아직 없음 (저장하면 성향으로 정해짐)';
  const hours = Array.isArray(p.activeHours) ? `${p.activeHours[0]}시~${p.activeHours[1]}시` : '-';
  return `접속 ${hours} · 한 번에 ${p.sessionMinutes ?? '-'}분 · 자주 ${(p.favorites || []).map((a) => ACTIVITY_WORD[a] || a).join(' · ') || '-'} · 거의 안 함 ${(p.rare || []).map((a) => ACTIVITY_WORD[a] || a).join(' · ') || '-'} · 활동 전환 ${p.repeatLimit ?? '-'}번마다 · 채팅 ${CHAT_RATE[p.chatRate] || '-'} · 같이 놀기 ${levelWord(p.together ?? 50)}`;
}

/**
 * 새 에이전트 만들기. 맨 위 버튼 네 개(생활형 랜덤 · 게임형 랜덤 · AI로 생성 · 새 초안)를 누르면 닉네임까지 채운 초안이 바로 나온다.
 * 초안은 저장되지 않는다 — 아래에서 고치고 [저장]을 눌러야(관리자 승인) 카드가 생긴다. 이유는 저장할 때만 묻는다.
 */
export function CreateAgent({ onCreated, setError, intent = null, onIntentUsed }) {
  const [card, setCard] = useState(BLANK);
  const [draft, setDraft] = useState(null); // { by, reason, expected, issues, validation }
  const [candidates, setCandidates] = useState([]);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [method, setMethod] = useState(intent || null);
  const loadNicknames = (fill, base = null) => call('GET', '/admin/agents/nickname-candidates?count=4', null, null, 15_000).then((r) => {
    const list = r?.candidates || [];
    setCandidates(list);
    if (fill && list.length) setCard((c) => pickCandidate(base || c, list[0]));
    if (!list.length) setError('닉네임 후보를 만들지 못했어요. 다시 눌러 주세요.');
  }).catch((e) => setError(why(e)));
  /** 초안 만들기: life · game · ai 는 서버(검증 6단계), blank 는 화면에서 무작위 + 서버 닉네임 후보. 어느 쪽도 저장하지 않는다 */
  const create = useCallback((mode) => {
    setNotice('');
    if (mode === 'blank') {
      const next = randomize({ ...BLANK }, 'all');
      setCard(next); setDraft({ by: 'rule', reason: '화면에서 고른 무작위 초안', expected: null, issues: [], validation: null });
      loadNicknames(true, next);
      return;
    }
    setBusy(mode);
    call('POST', '/admin/agents/generate', { mode, count: 1 }, null, 30_000).then((r) => {
      const d = r?.drafts?.[0];
      if (!d) { setError('초안을 만들지 못했어요. 다시 눌러 주세요.'); return; }
      setCard({ ...BLANK, ...d.card, firstGoal: d.card.firstGoal || '' });
      setCandidates(d.nicknameCandidates || []);
      setDraft({ by: d.by, reason: d.reason, expected: d.expected, issues: d.issues || [], validation: d.validation || null });
    }).catch((e) => setError(why(e))).finally(() => setBusy(''));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setError]);
  useEffect(() => { if (intent) { create(intent); onIntentUsed?.(); } }, [intent, create, onIntentUsed]);
  const regenerateProfile = () => {
    setBusy('profile'); setNotice('');
    call('POST', '/admin/agents/generate', { mode: 'profile', base: card }, null, 30_000).then((r) => {
      const d = r?.drafts?.[0];
      const lines = profileChangeLines(d?.changes);
      if (!d || !lines) { setError('행동 프로필이 바뀌지 않았어요. 다시 눌러 주세요.'); return; }
      setCard((c) => ({ ...c, profile: d.card.profile }));
      setNotice(`행동 프로필을 바꿨어요: ${lines.join(' / ')}`);
    }).catch((e) => setError(why(e))).finally(() => setBusy(''));
  };
  const set = (patch) => setCard((c) => ({ ...c, ...patch }));
  const dice = (part) => setCard((c) => randomize(c, part));
  const toggleGoal = (code) => setCard((c) => toggleGoalKeepingOne(c, code, applyGoals));
  const setStat = (k, v) => setCard((c) => ({ ...c, stats: { ...c.stats, [k]: Math.max(0, Math.min(100, Number(v) || 0)) } }));
  const toggleList = (key, id) => setCard((c) => ({ ...c, [key]: c[key].includes(id) ? c[key].filter((x) => x !== id) : [...c[key], id] }));
  const preview = useMemo(() => expectedBehavior(card), [card]);
  const talk = talkLevel(card.talk);
  const save = async () => {
    if (!card.nickname.trim() || [...card.nickname.trim()].length > 8) { setError('닉네임은 1~8글자입니다.'); return; }
    if (!card.personalityType || !card.speechType) { setError('성격과 말투를 골라 주세요.'); return; }
    const reason = autoReason(`${card.nickname.trim()} 에이전트를 저장하는 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    call('POST', '/admin/agents/full', { card: { ...card, nickname: card.nickname.trim() }, reason: reason.trim() })
      .then(() => { setCard(BLANK); setDraft(null); setCandidates([]); setNotice('저장했어요. 실행기가 15초 안에 카드를 읽고 입장합니다.'); onCreated?.(); })
      .catch((e) => setError(why(e)));
  };
  // 취향: 단어 하나를 누를 때마다 보통 → 좋아함 → 싫어함 (좋아함 · 싫어함 두 줄 체크칸 대신)
  const likeState = (id) => (card.likes.includes(id) ? 1 : card.dislikes.includes(id) ? 2 : 0);
  const cycleLike = (id) => setCard((c) => {
    const st = c.likes.includes(id) ? 1 : c.dislikes.includes(id) ? 2 : 0;
    const likes = c.likes.filter((x) => x !== id), dislikes = c.dislikes.filter((x) => x !== id);
    if (st === 0) likes.push(id); else if (st === 1) dislikes.push(id);
    return { ...c, likes, dislikes };
  });
  const steps = Array.isArray(draft?.validation) ? draft.validation : [];
  const goalCount = (card.goalTypes || []).length;
  return (
    <div className="agent-create2">
      <div className="ac-methods" role="group" aria-label="초안 만들기">
        {CREATE_ACTIONS.map((a) => (
          <button type="button" key={a.mode} className={`mode-card${method === a.mode ? ' on' : ''}`} aria-pressed={method === a.mode} disabled={!!busy} onClick={() => { setMethod(a.mode); create(a.mode); }}>
            <b>{busy === a.mode ? '만드는 중…' : a.label.replace(' 생성', '').replace('새 초안 만들기', '빈 초안')}</b>
            <span className="muted">{CREATE_DESC[a.mode]}</span>
          </button>
        ))}
      </div>
      {notice && <p className="ad-note" role="status">{notice}</p>}
      <div className="ac-body">
        <div className="ac-form">
          <AcSection busy={busy} n="1" title="기본" onDice={() => loadNicknames(true)} diceLabel="다른 이름">
            <div className="ac-grid">
              <label className="span2">이름 (1~8글자)<input aria-label="새 에이전트 닉네임" value={card.nickname} maxLength={8} placeholder="닉네임" onChange={(e) => set({ nickname: e.target.value })} /></label>
              <label>성별<select aria-label="성별" value={card.gender} onChange={(e) => set({ gender: e.target.value })}><option value="m">남자</option><option value="f">여자</option></select></label>
              <label>지역<select aria-label="언어" value={card.locale || 'ko-KR'} onChange={(e) => { const l = e.target.value; const p = l.slice(0, 2); set({ locale: l, primaryLanguage: p, chatLanguages: p === 'ko' ? ['ko'] : [p], koreanLevel: p === 'ko' ? 'fluent' : 'none', nicknameStyle: undefined, timezone: undefined }); }}>
                {Object.entries(LOCALE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              {card.locale && card.locale !== 'ko-KR' && <label>한국어<select aria-label="한국어 수준" value={card.koreanLevel || 'none'} onChange={(e) => { const v = e.target.value; const p = card.primaryLanguage || card.locale.slice(0, 2); set({ koreanLevel: v, chatLanguages: v === 'none' ? [p] : [p, 'ko'] }); }}>
                {Object.entries(KOREAN_LEVEL_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
            </div>
            <div className="ac-row">
              {candidates.length > 0 && <span className="ac-row" role="group" aria-label="닉네임 후보"><small className="muted">이름 후보 (하나만 저장됩니다)</small>
                {candidates.map((n) => <button type="button" key={n} className={`pill${card.nickname === n ? ' on' : ''}`} aria-pressed={card.nickname === n} onClick={() => setCard((c) => pickCandidate(c, n))}>{n}</button>)}</span>}
              <span className="grow" />
              <small className="muted">외형</small>
              {['skin', 'hair', 'shirt', 'pants'].map((k) => <label key={k} className="swatch" title={({ skin: '피부', hair: '머리', shirt: '윗옷', pants: '바지' })[k]}><span className="sr-only">{({ skin: '피부', hair: '머리', shirt: '윗옷', pants: '바지' })[k]}</span><input type="color" value={card.look[k]} onChange={(e) => set({ look: { ...card.look, [k]: e.target.value } })} /></label>)}
            </div>
          </AcSection>
          <AcSection busy={busy} n="2" title="성향" onDice={() => dice('stats')}>
            <div className="ac-stats">
              {Object.entries(STAT_LABEL).map(([k, l]) => (
                <label key={k}><span className="ac-stat-top"><span>{l}</span><b>{card.stats[k]}</b></span>
                  <input type="range" aria-label={`${l} 성향`} min={0} max={100} value={card.stats[k]} onChange={(e) => setStat(k, e.target.value)} />
                  <small className="muted">{levelWord(card.stats[k])}</small></label>
              ))}
            </div>
          </AcSection>
          <AcSection busy={busy} n="3" title="성격 · 말투 · 취향" onDice={() => { dice('personality'); dice('speech'); }}>
            <div className="ac-grid three">
              <label>성격<select aria-label="성격 종류" value={card.personalityType || ''} onChange={(e) => setCard((c) => applyPersonality(c, e.target.value))}>
                <option value="">성격 고르기</option>{PERSONALITY_TYPES.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</select></label>
              <label>말투<select aria-label="말투 종류" value={card.speechType || ''} onChange={(e) => setCard((c) => applySpeech(c, e.target.value))}>
                <option value="">말투 고르기</option>{SPEECH_TYPES.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</select></label>
              <label title={`예상 채팅 시간당 ${talk.perHour}`}>말 거는 빈도<select aria-label="대화 빈도" value={talk.value} onChange={(e) => set({ talk: Number(e.target.value) })}>
                {TALK_LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label} · 시간당 {l.perHour ?? ''}</option>)}</select></label>
            </div>
            <div className="ac-label">취향 <small className="muted">누를 때마다 보통 → 좋아함 → 싫어함</small></div>
            <div className="ac-row" role="group" aria-label="취향">
              {Object.entries(CONTENT_LABEL).map(([id, l]) => {
                const st = likeState(id);
                return <button type="button" key={id} className={`pill like-${st}`} aria-label={`${l} · 지금 ${['보통', '좋아함', '싫어함'][st]}`} onClick={() => cycleLike(id)}>{['', '♥ ', '✕ '][st]}{l}</button>;
              })}
            </div>
          </AcSection>
          <AcSection busy={busy} n="4" title="경제" onDice={() => dice('economy')}>
            <div className="ac-grid">
              <label>돈 쓰는 성향<select aria-label="경제 성향" value={card.economyType || ''} onChange={(e) => setCard((c) => resolveGoals(applyEconomy(c, e.target.value), c.goalTypes || []))}>
                <option value="">고르기</option>{ECONOMY_TYPES.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</select></label>
              <label>카지노<select aria-label="카지노 성향" value={card.casino} onChange={(e) => set({ casino: e.target.value })}>{Object.entries(CASINO_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label><span className="ac-stat-top"><span>저축</span><b>{card.saving}</b></span><input type="range" aria-label="저축 성향" min={0} max={100} value={card.saving} onChange={(e) => set({ saving: Number(e.target.value) })} /></label>
              <label><span className="ac-stat-top"><span>위험 감수</span><b>{card.risk}</b></span><input type="range" aria-label="위험 감수" min={0} max={100} value={card.risk} onChange={(e) => set({ risk: Number(e.target.value) })} /></label>
            </div>
            <div className="ac-row" role="group" aria-label="큰 구매 우선순위">
              <small className="muted">큰 구매</small>
              {Object.entries(SPENDING_LABEL).map(([id, l]) => <button type="button" key={id} className={`pill${card.spending.includes(id) ? ' on' : ''}`} aria-pressed={card.spending.includes(id)} onClick={() => toggleList('spending', id)}>{l}</button>)}
              <span className="grow" />
              <label className="check"><input type="checkbox" checked={card.loanOk !== false} onChange={(e) => set({ loanOk: e.target.checked })} />대출 허용</label>
            </div>
          </AcSection>
          <AcSection busy={busy} n="5" title={`목표 · ${goalCount} / 3`} onDice={() => dice('goals')}>
            <div className="ac-row" role="group" aria-label="장기 목표 (최대 3개)">
              {GOAL_TYPES.map((g) => <button type="button" key={g.code} className={`pill${(card.goalTypes || []).includes(g.code) ? ' on' : ''}`} aria-pressed={(card.goalTypes || []).includes(g.code)} onClick={() => toggleGoal(g.code)}>{g.label}</button>)}
            </div>
            <div className="ac-grid">
              <label className="span2">첫 단계 목표<input aria-label="첫 단계 목표" value={card.firstGoal} maxLength={40} placeholder="예: 계약금 모으기" onChange={(e) => set({ firstGoal: e.target.value })} /></label>
              <p className="muted span2">긴 목표 문장: {card.wish || '-'}</p>
            </div>
          </AcSection>
          <AcSection busy={busy} n="6" title="행동 프로필" onDice={regenerateProfile} diceLabel={busy === 'profile' ? '만드는 중…' : '다시 만들기'}>
            <p className="muted">{profileText(card.profile)}</p>
          </AcSection>
        </div>

        <aside className="ac-preview" aria-label="미리보기">
          <div className="card ac-profile">
            <span className="avatar xl" aria-hidden="true" style={{ background: card.look.shirt, color: '#171719' }}>{(card.nickname.trim() || '?').slice(0, 1)}</span>
            <b className="ac-name"><img className="ac-flag" src={LOCALE_FLAG[card.locale || 'ko-KR'] || LOCALE_FLAG['ko-KR']} alt={LOCALE_LABEL[card.locale || 'ko-KR'] || ''} />{card.nickname.trim() || '이름 없음'}</b>
            <span className="muted">{[PERSONALITY_TYPES.find((p) => p.code === card.personalityType)?.label, SPEECH_TYPES.find((p) => p.code === card.speechType)?.label].filter(Boolean).join(' · ') || '성격 · 말투를 골라 주세요'}</span>
            {card.likes.length > 0 && <div className="ac-tags">{card.likes.slice(0, 5).map((id) => <span key={id} className="chip">#{CONTENT_LABEL[id] || id}</span>)}</div>}
            <div className="ac-predict">
              <small><b>하루를 이렇게 보낼 거예요</b></small>
              {preview.share.slice(0, 6).map(([k, v]) => <div key={k} className="ac-bar"><span>{k}</span><i style={{ '--v': `${Math.min(100, v * 2)}%` }} /><small>{v}%</small></div>)}
              {preview.notes.length > 0 && <small className="muted">{preview.notes.join(' · ')}</small>}
            </div>
            {(steps.length > 0 || (draft?.issues || []).length > 0) && (
              <ul className="ac-checks">
                {steps.map((st) => <li key={st.label} className={st.ok === false ? 'bad' : ''}>{st.ok === true ? '✓' : st.ok === false ? '✕' : '…'} {st.label}{st.ok === false && st.problems?.length ? ` — ${st.problems.join(', ')}` : ''}</li>)}
                {(draft?.issues || []).map((x) => <li key={x} className="warn">! {x}</li>)}
              </ul>
            )}
            <button type="button" className="ac-save" onClick={save} disabled={!card.nickname.trim()}>저장하기</button>
            <small className="muted">저장하면 15초 안에 섬에 들어와요{draft ? ` · 초안: ${draft.by === 'ai' ? 'AI' : '규칙 생성기'}` : ''}</small>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** 만들기 화면의 번호 붙은 칸 (밖에 둬야 입력 중에 칸이 다시 만들어지지 않는다) */
function AcSection({ n, title, onDice, diceLabel, busy, children }) {
  return (
    <section className="ac-section card">
      <div className="ac-head"><span className="ac-num">{n}</span><h3>{title}</h3>{onDice && <button type="button" className="secondary" onClick={onDice} disabled={!!busy}>{diceLabel || '다시 뽑기'}</button>}</div>
      {children}
    </section>
  );
}

const CREATE_DESC = { life: '낚시 · 농사 · 수다 위주', game: '레이싱 · 배틀 · 미니게임 위주', ai: '한 번에 전부 채우기', blank: '처음부터 직접' };
