import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { when, why } from './adminFormat.js';
import { askConfirm, askText } from './adminDialog.js';
import { autoReason } from './adminActions.js';
import { AgentConsole, CreateAgent, CreateButtons, KOREAN_LEVEL_LABEL, LOCALE_LABEL, placeLabel } from './AgentConsole.jsx';
import AgentUtterances from './AgentUtterances.jsx';
import { AgentImport } from './AgentCards.jsx';
import { AgentWorkspace } from './AgentWorkspace.jsx';
import { fillResultText, populationStatusText } from './agentPopulationStatus.js';
import { WORKFORCE_MODES, locationText, movementSummaryText, problemText, progressCell, validClock, workforceStatus } from './agentAdminUx.js';
import { OUTCOME, activityName, engineLabel, excludedRows, headline, motive, scoreRows } from './agentExplanations.js';

// ============================================================
//  에이전트 운영 (2026-11-07 터미널 2 §2): 왼쪽 메뉴 "에이전트 운영" 아래 화면들
//    전체 현황(AgentOverview) · 에이전트 목록(AgentListPage) · 새 에이전트 만들기(AgentCreatePage) · 출퇴근 · 인원(AgentWorkforcePage)
//    경고 · 실패(AgentAlertsPage) · 대화 품질(AgentDialoguePage) · 고급 후보 관리(AgentCandidatesPage)
//  운영자가 3초 안에 보는 것: 지금 몇 명이 출근했고 · 문제는 몇 명인지 · AI 가 켜졌는지. 통계 표는 아래 접기 안에.
// ============================================================

/** 전체 현황: 맨 위 숫자 칸 → 출퇴근 한 줄 → 생성 버튼 → (접기) 평가 · AI 사용량 · 사회 행동 · 정체성 · 사람 집단 · 집/차 · 실제 유저 패턴 */
export function AgentOverview({ onOpenTab, onCreate }) {
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [page, setPage] = useState(null);
  const [workforce, setWorkforce] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [patterns, setPatterns] = useState(null);
  const [evaluation, setEvaluation] = useState(null);
  const [usage, setUsage] = useState(null);
  const [social, setSocial] = useState(null);
  const [population, setPopulation] = useState(null);
  const [homeCar, setHomeCar] = useState(null);
  const [licenses, setLicenses] = useState(null);
  const [arena, setArena] = useState(null);
  const [movement, setMovement] = useState(null);
  // 요청은 따로따로: 통계(30일 패턴 · 24시간 지표)가 느려도 숫자 칸은 보이게. 기본 5초로는 운영 데이터에서 끊겨서 20초
  const load = useCallback(() => {
    setError('');
    const slow = 20_000;
    call('GET', '/admin/agents/board/page?size=5&problem=any', null, null, 30_000).then(setPage).catch((e) => setError(why(e)));
    call('GET', '/admin/agents/workforce', null, null, slow).then(setWorkforce).catch(() => {});
    call('GET', '/admin/agents?limit=20', null, null, slow).then(setData).catch(() => {});
    call('GET', '/admin/agents/metrics?hours=24', null, null, slow).then(setMetrics).catch(() => {});
    call('GET', '/admin/agents/human-patterns?days=30', null, null, slow).then(setPatterns).catch(() => {});
    call('GET', '/admin/agents/evaluation?hours=24', null, null, slow).then(setEvaluation).catch(() => {});
    call('GET', '/admin/agents/ai-usage?hours=24', null, null, slow).then(setUsage).catch(() => {});
    call('GET', '/admin/agents/social-metrics?hours=24', null, null, slow).then(setSocial).catch(() => {});
    call('GET', '/admin/agents/population', null, null, slow).then(setPopulation).catch(() => {});
    call('GET', '/admin/agents/home-car', null, null, slow).then(setHomeCar).catch(() => {});
    call('GET', '/admin/agents/licenses', null, null, slow).then(setLicenses).catch(() => {});
    call('GET', '/survival/battle/agent/admin', null, null, slow).then(setArena).catch(() => setArena(null)); // 배틀 서버(ARENA)가 없으면 없음
    call('GET', '/admin/agents/movement', null, null, slow).then(setMovement).catch(() => {});
  }, []);
  useEffect(load, [load]);
  const w = workforceStatus(workforce);
  const COMMUTE_MODE = { random: '랜덤 (가끔 집에 감)', fixed: '매시 정한 분에 나갔다 돌아옴', off: '안 나감' };
  const saveSettings = async (agent, settings) => {
    const reason = autoReason(`${agent.nickname} 설정을 바꾸는 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    call('POST', `/admin/agents/${agent.playerId}/control`, { settings, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };
  const commute = async (agent) => {
    const cur = agent.control?.settings?.commute || { mode: 'random' };
    const raw = await askText(`출퇴근: random | fixed 분 복귀분 | off\n예) fixed 30 1 → 매시 30분에 나갔다 1분 뒤 복귀\n현재: ${cur.mode}${cur.mode === 'fixed' ? ` ${cur.minute} ${cur.backMinutes ?? 1}` : ''}`);
    if (!raw) return;
    const [mode, minute, back] = raw.trim().split(/\s+/);
    if (!COMMUTE_MODE[mode]) { setError('random · fixed · off 중 하나로 적어 주세요.'); return; }
    const settings = { commute: mode === 'fixed' ? { mode, minute: Number(minute), backMinutes: Number(back) || 1 } : { mode } };
    if (mode === 'fixed' && !(Number.isInteger(settings.commute.minute) && settings.commute.minute >= 0 && settings.commute.minute <= 59)) { setError('분은 0~59 로 적어 주세요.'); return; }
    saveSettings(agent, settings);
  };
  const tune = async (agent) => {
    const defaults = Object.fromEntries((patterns?.learnedStats || []).map((x) => [x.key, x.average]));
    const current = { ...defaults, ...(agent.control?.stats || {}) };
    const raw = await askText(`성향을 쉼표로 입력하세요. 예: life=31,story=45,minigame=31,social=37,explore=47\n현재: ${Object.entries(current).map(([k, v]) => `${k}=${v}`).join(',')}`);
    if (!raw) return;
    const stats = Object.fromEntries(raw.split(',').map((x) => x.trim().split('=')).filter(([k, v]) => STAT_LABEL[k] && /^\d+$/.test(v)).map(([k, v]) => [k, Number(v)]));
    if (Object.keys(stats).length !== 5 || Object.values(stats).some((v) => v < 0 || v > 100)) { setError('성향 5개를 0~100으로 입력해 주세요.'); return; }
    const reason = autoReason(`${agent.nickname}의 성향을 조정하는 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    call('POST', `/admin/agents/${agent.playerId}/control`, { activity: 'auto', stats, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };
  const rateChat = async (agent, text, positive) => {
    const reason = autoReason(`${agent.nickname}의 이 말을 ${positive ? '좋아요' : '싫어요'}로 평가하는 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    call('POST', `/admin/agents/${agent.playerId}/chat-feedback`, { text, positive, reason: reason.trim() })
      .then(load).catch((e) => setError(why(e)));
  };
  /** 상세 패널 아래: 꿈 · 지금 하는 일 · 출퇴근 · 켜기/끄기 · 성향 · 판단 · 최근 일기 · 말투 평가 · 메인스토리 */
  const extras = (row) => {
    const agent = data?.agents?.find((x) => x.playerId === row.playerId) || row;
    return (
      <div>
        <p><b>꿈:</b> {agent.wish || '아직 모름'} · <b>지금 하는 일:</b> {nowDoing(agent)} · 사람다움 {metrics?.agents?.find((x) => x.playerId === agent.playerId)?.humanLikeScore ?? '-'}점</p>
        <p><b>출퇴근:</b> {(() => { const c = agent.control?.settings?.commute; return !c || c.mode === 'random' ? '랜덤 (카드 기본값)' : c.mode === 'off' ? '안 나감' : `매시 ${c.minute}분 → ${c.backMinutes ?? 1}분 뒤 복귀`; })()}
          {' '}<button type="button" className="ghost" onClick={() => commute(agent)}>출퇴근 바꾸기</button>
          {' · '}<b>상태:</b> {agent.control?.settings?.enabled === false ? '꺼짐' : '켜짐'}
          {' '}<button type="button" className="ghost" onClick={() => saveSettings(agent, { enabled: agent.control?.settings?.enabled === false })}>{agent.control?.settings?.enabled === false ? '켜기' : '끄기'}</button>
        </p>
        <p><b>성향:</b> {Object.entries(agent.control?.stats || {}).map(([k, v]) => `${STAT_LABEL[k] || k} ${v}`).join(' · ') || '카드 기본값'}
          {' '}<button type="button" className="ghost" onClick={() => tune(agent)}>성향 조정</button></p>
        <table>
          <thead><tr><th>시각</th><th>고른 이유</th><th>누가</th><th>결과</th></tr></thead>
          <tbody>{(agent.decisions || []).slice(0, 6).map((d) => (
            <tr key={d.id}><td>{when(d.at)}</td><td>{d.reason}</td><td>{d.by === 'ai' ? 'AI' : '규칙'}</td><td>{d.result || '진행 중'}</td></tr>
          ))}</tbody>
        </table>
        <p className="muted">최근 일기: {(agent.journal || []).slice(0, 5).map((j) => j.summary).join(' · ') || '없음'}</p>
        {(agent.journal || []).filter((j) => j.kind === 'chat').slice(0, 5).map((j) => (
          <div className="row" key={j.id}>
            <span className="muted">{j.summary}</span>
            <button type="button" className="ghost" aria-label={`${j.summary} 좋아요`} onClick={() => rateChat(agent, j.summary, true)}>👍</button>
            <button type="button" className="ghost" aria-label={`${j.summary} 싫어요`} onClick={() => rateChat(agent, j.summary, false)}>👎</button>
          </div>
        ))}
        <DecisionPanel agent={agent} onError={setError} />
        <StoryPanel agent={agent} onError={setError} />
      </div>
    );
  };
  return (
    <section>
      <h3>AI 에이전트 유저</h3>
      {error && <p className="error" role="alert">{error} <button type="button" className="ghost" onClick={load}>다시 시도</button></p>}
      <div className="player-summary" aria-live="polite">
        <button type="button" onClick={() => onOpenTab?.('agent-workforce')}><b>{workforce ? `${workforce.onDutyNow}/${workforce.agents}` : '…'}</b><span>출근 / 전체</span></button>
        <button type="button" onClick={() => onOpenTab?.('agent-alerts')}><b>{page ? page.total : '…'}</b><span>문제 있는 에이전트</span></button>
        <button type="button" onClick={() => onOpenTab?.('agent-list')}><b>{page ? page.allAgents : '…'}</b><span>에이전트 목록</span></button>
        <div><b>{movementSummaryText(movement)}</b><span>접속 {movement?.online ?? '…'}명 중 (10초 넘게 막힘 {movement?.stuckLong ?? '…'})</span></div>
        <div><b>{data ? (data.aiOnline ? '켜짐' : '꺼짐') : '…'}</b><span>판단 AI {data && !data.aiOnline ? '· 규칙으로 동작' : ''}</span></div>
      </div>
      {w && <p>출퇴근: {w.applied} · {w.counts} · <span className={w.delivery.kind === 'error' ? 'error' : 'muted'}>{w.delivery.text}</span></p>}
      <CreateButtons onCreate={onCreate} />
      {page?.agents?.length > 0 && <p>바로 볼 문제: {page.agents.map((a) => `${a.nickname} (${(a.problemLabels || []).slice(0, 2).join(' · ')})`).join(' / ')}</p>}
      {movement && <MovementPanel data={movement} />}
      {metrics && <p className="muted">최근 {metrics.windowHours}시간 · 일반 유저 {metrics.humanBaseline.activeUsers}명 평균 채팅 {Number(metrics.humanBaseline.avgChats).toFixed(1)}개 · 평균 길이 {Number(metrics.humanBaseline.avgLength).toFixed(1)}자</p>}
      <details><summary>평가 · AI 사용량 · 사회 행동</summary>
        {evaluation && <Evaluation data={evaluation} onSnapshot={async () => {
          const label = await askText('평가 스냅샷 이름 (예: 2단계 전 기준)');
          if (!label) return;
          const reason = autoReason('스냅샷을 남기는 이유'); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
          call('POST', '/admin/agents/evaluation/snapshots', { label: label.trim(), hours: 24, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
        }} />}
        {usage && <AiUsage data={usage} />}
        {social && <SocialMetrics data={social} />}
      </details>
      {licenses && <LicensePanel data={licenses} />}
      {arena && <ArenaPanel data={arena} />}
      <details><summary>정체성 · 사람 집단 · 집/차 · 실제 유저 행동패턴</summary>
        {data?.identity && <IdentityMix data={data.identity} />}
        <IdentityTargets onError={setError} />
        {population && <PopulationPanel data={population} onRefresh={async () => {
          const reason = autoReason('사람 집단 패턴을 지금 다시 만드는 이유'); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
          call('POST', '/admin/agents/population/refresh', { reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
        }} />}
        {homeCar && <HomeCarPanel data={homeCar} />}
        {patterns && <HumanPatterns data={patterns} />}
      </details>
    </section>
  );
}

/** 에이전트 목록 (2026-11-09): 이름만 빠르게 → 이름을 누르면 상세(지금 상태 · 카드 수정 · 삭제). 문제 많은 표는 [경고 · 실패] 화면 */
export function AgentListPage({ onCreate }) {
  const [error, setError] = useState('');
  return <section>{error && <p className="error" role="alert">{error} <button type="button" className="ghost" onClick={() => setError('')}>닫기</button></p>}<AgentWorkspace setError={setError} onCreate={onCreate} /></section>;
}

/** 새 에이전트 만들기: intent 는 다른 화면에서 누른 생성 버튼 (life · game · ai · blank) */
export function AgentCreatePage({ intent, onIntentUsed, onOpenTab }) {
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  return (
    <section className="agent-create-page">
      {error && <p className="error" role="alert">{error} <button type="button" className="ghost" onClick={() => setError('')}>닫기</button></p>}
      <div className="ac-top"><h2>어떻게 만들까요?</h2><span className="grow" />
        <button type="button" className="secondary" aria-expanded={importing} onClick={() => setImporting((v) => !v)}>{importing ? '가져오기 닫기' : 'JSON으로 여러 명 가져오기'}</button></div>
      {importing && <AgentImport setError={setError} onCreated={() => onOpenTab?.('agent-list')} />}
      <CreateAgent setError={setError} intent={intent} onIntentUsed={onIntentUsed} onCreated={() => onOpenTab?.('agent-list')} />
    </section>
  );
}

/** 경고 · 실패: 문제 있는 에이전트만 (심각한 순) + 에이전트 수 채우기 실패 */
export function AgentAlertsPage() {
  const [error, setError] = useState('');
  const [status, setStatus] = useState(null);
  useEffect(() => { call('GET', '/admin/agents/population-status', null, null, 20_000).then(setStatus).catch((e) => setStatus({ error: why(e) })); }, []);
  return (
    <section>
      {error && <p className="error" role="alert">{error}</p>}
      {status && <PopulationStatus status={status} />}
      <AgentConsole setError={setError} fixed={{ problem: 'any', sort: 'problems' }} title="문제 있는 에이전트" />
    </section>
  );
}

/** 대화 품질: 반복률 · 무응답 · 최근 답 · 선택 재현 · 말 평가 */
export function AgentDialoguePage() {
  const [error, setError] = useState('');
  const agents = useAgentNames(setError);
  return <section>{error && <p className="error" role="alert">{error}</p>}<AgentUtterances view="quality" agents={agents} setError={setError} /></section>;
}

/** 고급 후보 관리 (일반 생성 화면에서 분리): 후보 수 · 부족 · 생성 배치 · 검토 · 승인 · 비활성 · 벡터 상태 */
export function AgentCandidatesPage() {
  const [error, setError] = useState('');
  return <section>{error && <p className="error" role="alert">{error}</p>}<AgentUtterances view="candidates" agents={[]} setError={setError} /></section>;
}

/** 대화 품질 화면의 에이전트 이름 목록 (목록 API 한 쪽, 100명) */
function useAgentNames(setError) {
  const [agents, setAgents] = useState([]);
  useEffect(() => {
    call('GET', '/admin/agents/board/page?size=100&sort=name', null, null, 30_000)
      .then((r) => setAgents((r.agents || []).map((a) => ({ playerId: a.playerId, nickname: a.nickname })))).catch((e) => setError(why(e)));
  }, [setError]);
  return agents;
}

/** 출퇴근 · 인원 */
export function AgentWorkforcePage() {
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  return <section className="workforce-page">
    {error && <p className="error" role="alert">{error} <button type="button" className="ghost" onClick={() => setError('')}>닫기</button></p>}
    <WorkforceBar setError={setError} onChanged={() => setTick((n) => n + 1)} />
    <OnDutyTable setError={setError} refreshKey={tick} />
  </section>;
}

/** 지금 출근 중 (재설계 ④): 6칸만 — 이름 · 하는 일 · 위치 · 목표 진행 · 마지막 활동 · 퇴근. 10초마다 갱신 */
function OnDutyTable({ setError, refreshKey }) {
  const [data, setData] = useState(null);
  const load = useCallback(() => {
    call('GET', '/admin/agents/board/page?status=duty&size=100&sort=name', null, null, 30_000).then(setData).catch((e) => setError(why(e)));
  }, [setError]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 10_000); return () => clearInterval(t); }, [load, refreshKey]);
  const off = (a) => call('POST', '/admin/agents/duty', { playerIds: [a.playerId], onDuty: false, reason: autoReason(`${a.nickname} 한 명 퇴근`) }).then(load).catch((e) => setError(why(e)));
  const allOff = async () => {
    const ids = (data?.agents || []).map((a) => a.playerId);
    if (!ids.length || !(await askConfirm(`지금 출근 중인 ${ids.length}명을 모두 퇴근시킬까요? (이 사람들만 퇴근 고정이 돼요. 근무 방식은 그대로)`, { title: '출근 중 모두 퇴근' }))) return;
    call('POST', '/admin/agents/duty', { playerIds: ids, onDuty: false, reason: autoReason(`출근 중 ${ids.length}명 퇴근`) }).then(load).catch((e) => setError(why(e)));
  };
  const rows = data?.agents || [];
  return (
    <div className="card">
      <div className="wf-title"><h2>지금 출근 중</h2><span className="muted">{data ? `${rows.length}명` : '불러오는 중…'}</span><span className="grow" />
        {rows.length > 0 && <button type="button" className="secondary" onClick={allOff}>모두 퇴근</button>}</div>
      {data && rows.length === 0 && <p className="muted">지금 출근한 에이전트가 없어요.</p>}
      {rows.length > 0 && <div className="scroll-x"><table className="duty-table">
        <thead><tr><th>이름</th><th>하는 일</th><th>위치</th><th>목표 진행</th><th>마지막 활동</th><th aria-label="퇴근" /></tr></thead>
        <tbody>{rows.map((a) => {
          const p = problemText(a);
          return (
            <tr key={a.playerId}>
              <td><b>{a.nickname}</b>{p.severity !== 'none' && <> <span className="chip bad" title={(a.problemLabels || []).join(' · ')}>{p.text}</span></>}</td>
              <td>{a.doing || '-'}</td>
              <td className="muted">{locationText(a, placeLabel)}</td>
              <td>{progressCell(a)}</td>
              <td className="muted">{a.lastActivityAt || a.lastSeenAt ? when(a.lastActivityAt || a.lastSeenAt) : '-'}</td>
              <td className="right"><button type="button" className="secondary" aria-label={`${a.nickname} 퇴근`} onClick={() => off(a)}>퇴근</button></td>
            </tr>
          );
        })}</tbody>
      </table></div>}
    </div>
  );
}


const STYLE_NAME = { korean_name: '한국어 이름형', korean_game: '한국어 게임형', latin_name: '라틴 이름형', latin_game: '라틴 게임형', mixed: '섞음' };
const mix = (m, label = {}) => Object.entries(m || {}).map(([k, v]) => `${label[k] || k} ${v}`).join(' · ') || '-';

const ACT_NAME = { fishing: '낚시', farming: '농사', minigame: '미니게임', chat: '대화', explore: '구경', story: '스토리', casino: '카지노', shopping: '쇼핑' };
const share = (m) => Object.entries(m || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${ACT_NAME[k] || k} ${Math.round(Number(v) * 100)}%`).join(' · ') || '-';

/** 사람 집단 vs 에이전트 (15단계): 활동 분포 비교 · 7일 콘텐츠 다양성 · 실제 유저와 지나치게 같은 프로필 경고. 개인 정보는 없음 */
function PopulationPanel({ data, onRefresh }) {
  const pop = data.population || {};
  return (
    <div className="card">
      <h4>사람 집단 패턴과 비교 <small className="muted">{pop.usable ? `${pop.weekStart} 주 · 사람 ${pop.eligibleUsers}명 익명 집계` : pop.reason}</small>
        <button type="button" className="ghost" onClick={onRefresh}>패턴 다시 만들기</button></h4>
      <p>사람 활동 분포: {share(pop.activityMix)}</p>
      <p>에이전트 활동 분포(7일): {share(data.agentMix)} {data.distance != null && <span className="muted">· 차이 {Math.round(data.distance * 100)}%</span>}</p>
      <table><thead><tr><th>이름</th><th>7일 콘텐츠 다양성</th><th>한 활동 쏠림</th><th>경고</th></tr></thead>
        <tbody>{(data.agents || []).map((a) => <tr key={a.playerId}><td>{a.nickname}</td><td>{a.diversity7d}가지</td><td>{a.topShare}%</td>
          <td>{a.similarHumans > 0 ? <span className="error">실제 유저 {a.similarHumans}명과 지나치게 같은 행동</span> : a.topShare >= 70 ? <span className="error">한 활동에 쏠림</span> : ''}</td></tr>)}</tbody></table>
    </div>
  );
}

const TIER_NAME = { starter: '첫 집', mid: '중간', premium: '고급' };
const CAR_NAME = { none: '없음', practical: '실용', sporty: '스포티', super: '슈퍼카' };

/** 집 · 차 목표 (15단계): 목표 · 저축 · 예상 달성 · 막힌 이유 · 산 차를 안 쓰는 경고 */
function HomeCarPanel({ data }) {
  return (
    <div className="card">
      <h4>집 · 차 목표</h4>
      <table><thead><tr><th>이름</th><th>집 목표</th><th>차 목표</th><th>지금 냥</th><th>하루 벌이</th><th>목표 가격</th><th>예상 달성</th><th>가진 것</th><th>경고</th></tr></thead>
        <tbody>{(data.agents || []).map((a) => <tr key={a.playerId}><td>{a.nickname}</td>
          <td>{a.homeGoal ? `${TIER_NAME[a.homeGoal.tier] || a.homeGoal.tier}` : '-'}</td>
          <td>{a.carGoal ? `${CAR_NAME[a.carGoal.final] || a.carGoal.final}${a.carGoal.intermediate ? ' (중간 차 먼저)' : ''}` : '-'}</td>
          <td>{Number(a.coins).toLocaleString('ko-KR')}</td><td>{a.dailyIncome}</td><td>{a.targetPrice ?? '-'}</td>
          <td>{a.etaDays == null ? '알 수 없음' : a.etaDays === 0 ? '지금 가능' : `${a.etaDays}일`}</td>
          <td>{[...(a.homes || []).map((h) => h.name), ...(a.cars || [])].join(' · ') || '-'}</td>
          <td className="error">{(a.warnings || []).join(' / ')}</td></tr>)}</tbody></table>
      <p className="muted">차종별 보유: {Object.entries(data.carCounts || {}).map(([k, v]) => `${k} ${v}`).join(' · ') || '없음'}</p>
    </div>
  );
}

/** 정체성 분포 (15단계): 언어권 · 닉네임 유형 · 접속 시간대 · 한국어 수준 */
function IdentityMix({ data }) {
  return (
    <div className="card">
      <h4>정체성 분포</h4>
      <p>언어권: {mix(data.locales, LOCALE_LABEL)}</p>
      <p>닉네임 유형: {mix(data.nicknameStyles, STYLE_NAME)}</p>
      <p>접속 시간대: {mix(data.timezones)} · 한국어 수준: {mix(data.koreanLevels, KOREAN_LEVEL_LABEL)}</p>
    </div>
  );
}

/** 사회 행동 (14단계): 약속 수락 · 거절 · 실패 · 활동 전환 · 안 옴, 감정표현 빈도 · 반응률 · 연쇄 · 반복, 목적 없는 멈춤, 자리 사용 */
function SocialMetrics({ data }) {
  const p = data.plans || {}, e = data.emotes || {};
  return (
    <div className="card">
      <h4>사회 행동 <small className="muted">최근 24시간</small></h4>
      <p>약속 {p.proposals ?? 0}개 · 수락 {pct(p.acceptRate)} · 거절 {pct(p.declineRate)} · 실패 {pct(p.failRate)} · 실제 활동 전환 {pct(p.toActivityRate)} · 안 옴 {pct(p.noShowRate)}</p>
      <p>스스로 한 감정표현 시간당 {e.spontaneousPerHour ?? 0}개(에이전트당) · 반응률 {pct(e.reactionRate)} · 같은 표현 반복 {pct(e.repeatRate)} · 연쇄 {e.chains ?? 0}번 · 목적 없는 멈춤 {data.idleMinutes ?? 0}분</p>
      <p className="muted">자리 사용: {(data.spots || []).map((s) => `${s.activity} ${s.used}/${s.total}`).join(' · ') || '없음'}</p>
    </div>
  );
}

/** 대규모 실행 (10단계): 에이전트별 AI 비용 · 지연 · 캐시 · 건너뜀 */
function AiUsage({ data }) {
  return (
    <div className="card">
      <h4>AI 사용량 <small className="muted">최근 {data.windowHours}시간 · 지금 기다리는 요청 {data.waitingNow}</small></h4>
      <table>
        <thead><tr><th>이름</th><th>호출</th><th>캐시</th><th>건너뜀(규칙)</th><th>오류</th><th>글자 수(비용)</th><th>평균 / p95</th></tr></thead>
        <tbody>{(data.agents || []).map((a) => (
          <tr key={a.playerId ?? 'admin'}><td>{a.nickname}</td><td>{a.calls}</td><td>{a.cacheHits}</td><td>{a.skipped}</td><td>{a.errors}</td>
            <td>{Number(a.promptChars).toLocaleString('ko-KR')}</td><td>{a.avgLatencyMs}ms / {a.p95LatencyMs}ms</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

/**
 * 판단 설명 (2026-11-07): 지금 무엇을 왜 골랐나 — 목표 · 성격 · 후보별 점수 · 빠진 행동과 이유 · 규칙/LLM · 결과.
 * 서버는 구조화된 값만 보낸다 (LLM 문장 · 프롬프트 · 채팅 없음). 7일 · 에이전트당 300개까지 보관, 20개씩 더 보기.
 */
function DecisionPanel({ agent, onError }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  const load = (before = null) => call('GET', `/admin/agents/${agent.playerId}/explanations?limit=20${before ? `&before=${before}` : ''}`)
    .then((r) => setData((prev) => (before && prev ? { ...r, items: [...prev.items, ...r.items] } : r))).catch((e) => onError(why(e)));
  if (!data) return <div className="row"><button type="button" className="ghost" onClick={() => load()}>판단 이유 보기</button></div>;
  const focus = open ?? data.current ?? data.items[0] ?? null;
  const m = motive(focus);
  return (
    <div className="card decision-panel">
      <h4>판단 이유 <small className="muted">{data.current ? '지금 하는 일' : '가장 최근 판단'} · 보관 {data.keepDays}일 · 최대 {data.keepPerAgent}개</small></h4>
      <p><b>{headline(focus)}</b></p>
      {focus?.kind === 'activity' && <>
        <p><b>목표:</b> {m.goal}</p>
        <p><b>성격:</b> {m.personality}</p>
        <table aria-label="후보별 점수">
          <thead><tr><th>후보</th><th>뽑힐 확률</th><th>점수</th><th>점수에 곱한 값 (1배 제외)</th></tr></thead>
          <tbody>{scoreRows(focus).map((r) => (
            <tr key={r.id} className={r.picked ? 'on' : ''}><td>{r.name}{r.picked ? ' ← 고름' : ''}</td>
              <td>{r.percent == null ? '-' : <><span className="bar" style={{ width: `${Math.min(100, r.percent)}%` }} /> {r.percent}%</>}</td>
              <td>{r.score ?? '-'}</td><td className="muted">{r.factors.join(' · ') || '-'}</td></tr>
          ))}</tbody>
        </table>
        <p className="muted">빠진 행동: {excludedRows(focus, data.excludeReasons).join(' / ') || '없음'}</p>
      </>}
      <table aria-label="최근 판단">
        <thead><tr><th>시각</th><th>고른 것</th><th>누가</th><th>결과</th></tr></thead>
        <tbody>{data.items.map((x) => (
          <tr key={x.id} className={`clickable${focus?.id === x.id ? ' on' : ''}`} onClick={() => setOpen(x)}>
            <td>{when(x.at)}</td><td>{x.kind === 'chat' ? '대화 답장' : activityName(x.picked)}</td>
            <td>{engineLabel(x.engine)}{x.llmStatus === 'silent_unavailable' ? ' · 침묵' : ''}</td>
            <td>{x.outcome ? OUTCOME[x.outcome] : x.kind === 'chat' ? '-' : '진행 중'}</td></tr>
        ))}</tbody>
      </table>
      <div className="row">
        {data.next && <button type="button" className="ghost" onClick={() => load(data.next)}>더 보기</button>}
        <button type="button" className="ghost" onClick={() => { setOpen(null); load(); }}>새로고침</button>
      </div>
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
function StoryPanel({ agent, onError }) {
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
      <p className="muted">완료 증거: {o?.evidence || '-'} · 대안: {(story.alternatives || []).map((x) => x.title).join(' · ') || '없음'}</p>
      <p><b>실행:</b> {ex ? `${ex.status}${ex.paused ? ' (일시 정지)' : ''} · 시도 ${ex.attempts}번 · 막힌 이유 ${ex.blockerCode || '-'} · 마지막 시도 ${when(ex.lastActionAt)} · 다음 재시도 ${ex.nextRetryAt ? when(ex.nextRetryAt) : '-'}` : '아직 없음'}</p>
      {(story.passedObjectives || []).length > 0 && <p className="muted">건너뛴 단계 (완료 아님): {story.passedObjectives.map((b) => `${b.title} (${STORY_KIND[b.kind] || b.kind} · ${b.code === 'AGENT_UNSUPPORTED' ? '실행기가 아직 못 함' : '여러 번 실패 · 6시간 뒤 다시'})`).join(' · ')}</p>}
      {(story.blockers || []).length > 0 && <p className="error">막힌 단계: {story.blockers.map((b) => `${b.title} (${STORY_KIND[b.kind] || b.kind} · ${b.code === 'UNSUPPORTED_OBJECTIVE' ? '실행기가 아직 못 함' : '증거 확인 불가'})`).join(' · ')}</p>}
      <table>
        <thead><tr><th>시각</th><th>목표</th><th>단계</th><th>주민</th><th>결과</th></tr></thead>
        <tbody>{(story.recentEvents || []).slice(0, 10).map((e, i) => (
          <tr key={`${e.correlationId}-${e.type}-${i}`}><td>{when(e.at)}</td><td>{e.objective}</td><td>{e.type}</td><td>{e.npc || '-'}</td><td>{e.result}</td></tr>
        ))}</tbody>
      </table>
      <div className="row">
        <button type="button" className="ghost" onClick={() => command('retry_once', '한 번 재시도')}>한 번 재시도</button>
        <button type="button" className="ghost" onClick={() => command(ex?.paused ? 'resume' : 'pause', ex?.paused ? '자동 진행 다시 켜기' : '자동 진행 일시 중지')}>{ex?.paused ? '자동 진행 다시 켜기' : '자동 진행 일시 중지'}</button>
        <button type="button" className="ghost" onClick={() => command('recompute', '원인 다시 계산')}>원인 다시 계산</button>
        <button type="button" className="ghost" onClick={load}>새로고침</button>
      </div>
    </div>
  );
}

const pct = (v) => (v == null ? '-' : `${Math.round(Number(v) * 100)}%`);

/** 평가기 (로드맵 1단계): 에이전트별 목표 달성 · 잘못 고름 · 중복 · 멈춤 · 반복 실패 · 정상 활동 · 기억 오류 · AI 호출 */
function Evaluation({ data, onSnapshot }) {
  return (
    <div className="card">
      <h4>에이전트 평가 <small className="muted">최근 {data.windowHours}시간 · 전체 성공률 {pct(data.totals?.successRate)} · 멈춤 {data.totals?.stalls ?? 0} · 반복 실패 {data.totals?.loops ?? 0}</small></h4>
      <table>
        <thead><tr><th>이름</th><th>행동 (끝/실패/취소)</th><th>목표 달성</th><th>잘못 고름</th><th>중복 실행</th><th>멈춤</th><th>반복 실패</th><th>스스로 활동</th><th>기억 오류</th><th>AI 호출 (실패)</th></tr></thead>
        <tbody>{(data.agents || []).map((a) => (
          <tr key={a.playerId}>
            <td>{a.nickname}</td>
            <td>{a.actions?.done ?? 0}/{a.actions?.failed ?? 0}/{a.actions?.cancelled ?? 0} · 재시도 {a.actions?.retries ?? 0}</td>
            <td>{pct(a.goalSuccessRate)}</td>
            <td>{pct(a.wrongChoiceRate)}</td>
            <td>{pct(a.duplicateRate)}</td>
            <td>{(a.stalls || []).length}</td>
            <td>{(a.loops || []).map((l) => `${l.activity} ${l.times}번`).join(', ') || 0}</td>
            <td>{a.autonomousMinutes ?? 0}분</td>
            <td>{pct(a.memory?.errorRate)}</td>
            <td>{a.ai?.calls ?? 0} ({pct(a.ai?.failureRate)}, 평균 {a.ai?.avgLatencyMs ?? 0}ms)</td>
          </tr>
        ))}</tbody>
      </table>
      <div className="row"><button type="button" className="ghost" onClick={onSnapshot}>지금 평가를 스냅샷으로 남기기</button><span className="muted">단계 변경 전후를 같은 평가기로 비교합니다.</span></div>
    </div>
  );
}

const PATTERN_LABEL = {
  morning: '아침형', daytime: '낮형', evening: '저녁형', night: '밤형',
  minigame: '미니게임형', social: '사교형', explorer: '탐험형', long_session: '장시간형', casual: '가벼운 접속',
  life: '생활', story: '스토리', explore: '탐험·꾸미기',
};

function HumanPatterns({ data }) {
  const sample = data.sample || {};
  return (
    <div className="card">
      <h4>실제 유저 행동패턴 <small className="muted">최근 {data.windowDays}일</small></h4>
      <p>
        분석 가능 <b>{sample.eligibleUsers ?? 0}명</b> / 활동 유저 {sample.activeUsers ?? 0}명
        {' · '}{sample.sessions ?? 0}회 접속 · {sample.observedMinutes ?? 0}분 관찰
      </p>
      <p className="muted">
        기준: {sample.minimumSessions ?? 2}회 이상, 총 {sample.minimumMinutes ?? 10}분 이상 · 실제 유저만 (관리자 · 에이전트 · 시험 봇 제외, 계정 유형 기준) · 닉네임/ID/채팅 원문 미사용
      </p>
      <p><b>학습 스탯:</b> {(data.learnedStats || []).map((x) => `${PATTERN_LABEL[x.key] || x.key} ${x.average} (${x.randomMin}~${x.randomMax})`).join(' · ') || '자료 없음'}</p>
      <p className="muted">플레이 상위 {sample.highPlayUsers ?? 0}명(총 {sample.highPlayCutoffMinutes ?? 0}분 이상)은 {sample.highPlayWeight ?? 3}배 반영 · 괄호는 새 에이전트 랜덤 범위</p>
      <p><b>접속 시간:</b> {(data.schedules || []).map((x) => `${PATTERN_LABEL[x.key] || x.key} ${x.users}명`).join(' · ') || '자료 없음'}</p>
      <p><b>행동 유형:</b> {(data.behaviorSignals || []).map((x) => `${PATTERN_LABEL[x.key] || x.key} ${x.users}명`).join(' · ') || '자료 없음'}</p>
      <p><b>자주 간 곳:</b> {(data.favoritePlaces || []).slice(0, 5).map((x) => `${x.place} ${x.users}명/${x.minutes}분`).join(' · ') || '자료 없음'}</p>
      <p><b>미니게임:</b> {(data.minigames || []).slice(0, 5).map((x) => `${x.game} ${x.count}판`).join(' · ') || '자료 없음'}</p>
    </div>
  );
}

/**
 * 출퇴근 · 인원 (2026-11-07 터미널 2 §5): 자동 교대 · 모두 출근 · 모두 퇴근 · 관리자 고정(매일 같은 시각)을 구분해 보여 준다.
 * 고정은 개인 행동 프로필 · 자동 교대보다 우선하고 DB 에 남는다 (새 에이전트도 따른다). 해제는 [자동 교대].
 * 저장 뒤 성공 표시는 실행기가 새 설정 버전을 읽었을 때만 (delivery.confirmed). 아직이면 "반영 중", 2분 넘게 못 읽으면 "전달 실패".
 */
export function WorkforceBar({ setError, onChanged }) {
  const [w, setW] = useState(null);
  const [target, setTarget] = useState('');
  const [shift, setShift] = useState('');
  const [population, setPopulation] = useState('');
  const [fixedOn, setFixedOn] = useState('09:00');
  const [fixedOff, setFixedOff] = useState('22:00');
  const [status, setStatus] = useState(null); // 에이전트 수 채우기 상태 (목표 · 카드 · 접속 · 최근 성공/실패 · 마지막 실패)
  const [pending, setPending] = useState(null); // 방금 저장한 설정 버전 — 실행기가 읽을 때까지 다시 읽는다
  const [notice, setNotice] = useState('');
  const [showFixed, setShowFixed] = useState(false);
  const load = useCallback(() => {
    call('GET', '/admin/agents/population-status', null, null, 20_000).then(setStatus).catch((e) => setStatus({ error: why(e) }));
    return call('GET', '/admin/agents/workforce', null, null, 20_000).then((r) => {
      setW(r); setTarget(String(r.targetOnline)); setShift(String(r.shiftHours)); setPopulation(String(r.populationTarget ?? ''));
      if (r.fixedOn) setFixedOn(r.fixedOn);
      if (r.fixedOff) setFixedOff(r.fixedOff);
      return r;
    }).catch((e) => setError(`출퇴근: ${why(e)}`));
  }, [setError]);
  useEffect(() => { load(); }, [load]);
  // 저장한 버전이 실행기에 닿을 때까지 5초마다 다시 읽는다 (최대 2분). 닿으면 그때 "반영됨"
  useEffect(() => {
    if (!pending) return undefined;
    const started = Date.now();
    const timer = setInterval(() => {
      load().then((r) => {
        const s = workforceStatus(r);
        if (s?.canToast) { setNotice(`반영됨: ${s.applied} · ${s.delivery.text}`); setPending(null); }
        else if (Date.now() - started > 125_000 || s?.delivery.kind === 'error') { setNotice(''); setPending(null); }
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [pending, load]);
  const save = async (patch, label) => {
    const reason = autoReason(`${label} 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
    setNotice('');
    call('PUT', '/admin/agents/workforce', { ...patch, reason: reason.trim() }).then((r) => {
      setW(r); onChanged?.();
      const s = workforceStatus(r);
      if (s.canToast) setNotice(`반영됨: ${s.applied}`); else setPending(r.version);
    }).catch((e) => setError(why(e)));
  };
  const saveFixed = () => {
    if (!validClock(fixedOn) || !validClock(fixedOff)) { setError('출근 · 퇴근 시각은 00:00~23:59 로 적어 주세요.'); return; }
    if (fixedOn === fixedOff) { setError('출근 시각과 퇴근 시각이 같아요.'); return; }
    setShowFixed(false);
    save({ mode: 'fixed', fixedOn, fixedOff }, `매일 ${fixedOn} 출근 · ${fixedOff} 퇴근으로 고정`);
  };
  if (!w) return <div className="card"><span className="muted">근무 설정 불러오는 중…</span></div>;
  const s = workforceStatus(w);
  const pickMode = async (mode) => {
    if (mode === w.mode && mode !== 'fixed') return;
    if (mode === 'fixed') { setShowFixed(true); return; }
    setShowFixed(false);
    if (mode !== 'auto' && !(await askConfirm(`${WORKFORCE_MODES[mode]}: 켜진 에이전트 ${w.enabledAgents ?? w.agents}명 모두에게 적용하고, 한 명씩 정한 근무는 풀어요. 바꿀까요?`, { title: '근무 방식 바꾸기' }))) return;
    save({ mode }, WORKFORCE_MODES[mode]);
  };
  return (
    <>
      <div className="card workforce-bar">
        <h2 className="wf-title">근무 방식 <small className="muted">하나만 골라요 · 모든 에이전트에 적용</small></h2>
        <div className="mode-cards" role="radiogroup" aria-label="근무 방식">
          {WF_CARDS.map(([mode, desc]) => (
            <button key={mode} type="button" role="radio" aria-checked={w.mode === mode} className={`mode-card${w.mode === mode ? ' on' : ''}${showFixed && mode === 'fixed' && w.mode !== 'fixed' ? ' open' : ''}`} onClick={() => pickMode(mode)}>
              <b>{WF_NAME[mode]}{w.mode === mode && <span className="now"> · 지금</span>}</b>
              <span className="muted">{mode === 'fixed' && w.mode === 'fixed' ? `매일 ${w.fixedOn} ~ ${w.fixedOff}` : desc}</span>
              {w.mode === mode && <i className="check" aria-hidden="true">✓</i>}
            </button>
          ))}
        </div>
        {(showFixed || w.mode === 'fixed') && (
          <div className="wf-fixed" role="group" aria-label="정해진 시간">
            <span>매일</span>
            <label className="inline"><span className="sr-only">출근 시각</span><input aria-label="고정 출근 시각" type="time" value={fixedOn} onChange={(e) => setFixedOn(e.target.value)} /></label>
            <span>출근 ·</span>
            <label className="inline"><span className="sr-only">퇴근 시각</span><input aria-label="고정 퇴근 시각" type="time" value={fixedOff} onChange={(e) => setFixedOff(e.target.value)} /></label>
            <span>퇴근</span>
            <button type="button" onClick={saveFixed}>{w.mode === 'fixed' ? '시간 바꾸기' : '이 시간으로 정하기'}</button>
            {w.mode !== 'fixed' && <button type="button" className="ghost" onClick={() => setShowFixed(false)}>취소</button>}
            <small className="muted">새로 만든 에이전트도 따라요</small>
          </div>
        )}
        <div className="wf-sentence" role="group" aria-label="인원">
          <span>섬에 동시에</span>
          <input aria-label="동시 접속 목표" type="number" min={0} max={500} value={target} onChange={(e) => setTarget(e.target.value)} />
          <span>명 ·</span>
          <input aria-label="교대 길이" type="number" min={1} max={24} value={shift} onChange={(e) => setShift(e.target.value)} />
          <span>시간마다 교대 · 전체</span>
          <input aria-label="에이전트 수 목표" type="number" min={0} max={w?.populationMax ?? 150} value={population} onChange={(e) => setPopulation(e.target.value)} />
          <span>명 유지</span>
          <span className="grow" />
          <button type="button" onClick={() => save({ targetOnline: Number(target), shiftHours: Number(shift), populationTarget: Number(population) }, '출퇴근 인원 · 교대 길이 · 에이전트 수 변경')}>저장</button>
          <button type="button" className="secondary" onClick={async () => {
            const reason = autoReason(`에이전트를 ${w.populationTarget}명까지 지금 채우는 이유`); // 이유 입력 없음 (작업지시 6번): 작업 이름이 감사 기록에 남는다
            call('POST', '/admin/agents/population-fill', { reason: reason.trim() }, null, 60_000)
              .then((r) => { setNotice(fillResultText(r)); load(); onChanged?.(); })
              .catch((e) => setError(why(e)));
          }}>지금 채우기</button>
        </div>
        {notice && <p className="ad-note" role="status">{notice}</p>}
        {pending && !notice && <p className="muted" role="status">저장했어요. 실행기가 새 설정을 읽는 중… (성공은 실행기 반영 뒤 표시)</p>}
        <small className="muted">한 명만 바꾸려면 에이전트 목록에서 그 사람을 골라 근무를 바꾸세요. 그 사람만 이 설정보다 먼저 적용돼요.</small>
      </div>
      <div className="wf-now">
        <div className="tile"><span>섬에 나와 있음</span><b>{w.onDutyNow ?? '-'}<small className="muted"> / 목표 {w.targetOnline}</small></b><small className="muted">{s.next || s.counts}</small></div>
        <div className={`tile ${s.delivery.kind === 'error' ? 'warn' : s.delivery.kind === 'ok' ? 'good' : ''}`}><span>명령 전달</span><b>{s.delivery.kind === 'ok' ? '정상' : s.delivery.kind === 'error' ? `${w.delivery?.failed ?? 0}명 실패` : '반영 중'}</b><small className="muted">{s.delivery.text}</small></div>
        <div className="tile"><span>에이전트 수</span><b>{w.agents ?? '-'}<small className="muted"> / 유지 {w.populationTarget ?? '-'}</small></b>{status && <PopulationStatus status={status} />}</div>
      </div>
    </>
  );
}

const WF_NAME = { auto: '자동 교대', fixed: '정해진 시간', all_in: '모두 출근', all_out: '모두 퇴근' };
const WF_CARDS = [['auto', '사람이 많은 시간에 더 나와요 (추천)'], ['fixed', '매일 같은 시각에 출근 · 퇴근'], ['all_in', '테스트용 · 전원 섬에 나와요'], ['all_out', '점검할 때 · 전원 집에 가요']];

/** 에이전트 수 채우기 상태 줄: 목표 · 카드 · 접속 · 최근 24시간 성공/실패 · 마지막 실패 이유 */
function PopulationStatus({ status }) {
  const t = populationStatusText(status);
  return (
    <div className="population-status" aria-live="polite">
      <span>{t.summary}</span>
      <span className={t.failedRecently ? 'error' : 'muted'}>{t.recent}</span>
      {t.lastFailure && <span className="error">{t.lastFailure}</span>}
    </div>
  );
}

export default function Agents({ onOpenTab, onCreate }) {
  return <AgentOverview onOpenTab={onOpenTab} onCreate={onCreate} />;
}

/** 이동 관측 (작업지시 1번): 수단별 수 · 막힌 에이전트(오래된 순) · 붐비는 10m 칸. 막힘이 없으면 한 줄만 */
export function MovementPanel({ data }) {
  const modes = Object.entries(data.byMode || {}).map(([k, v]) => `${k} ${v}`).join(' · ') || '없음';
  const stuck = data.stuck || [];
  const crowded = data.crowded || [];
  return (
    <div className="card">
      <p><b>이동:</b> {modes} · 서 있음 {data.resting ?? 0}명 {stuck.length === 0 ? <span className="muted">· 막힌 에이전트 없음</span> : null}</p>
      {stuck.length > 0 && <table>
        <thead><tr><th>막힌 에이전트</th><th>이유</th><th>시간</th><th>목적지</th><th>자리</th></tr></thead>
        <tbody>{stuck.slice(0, 10).map((s) => (
          <tr key={s.playerId}><td>{s.nickname}</td><td>{s.reason}</td><td>{s.seconds}초</td><td>{s.destination || '-'}</td>
            <td>{s.x != null ? `${Math.round(s.x)}, ${Math.round(s.z)}` : '-'}</td></tr>
        ))}</tbody>
      </table>}
      {crowded.length > 0 && <p className="muted">붐비는 곳 ({data.cellMeters}m 칸): {crowded.slice(0, 5).map((c) => `(${Math.round(c.x)}, ${Math.round(c.z)}) ${c.agents}명${c.stuck ? ` · 막힘 ${c.stuck}` : ''}`).join(' / ')}</p>}
    </div>
  );
}

/** 운전면허 진행 (작업지시 4번): 단계별 수 · 진행 중 · 불합격 사유 · 재시도 수 · 합격 */
export function LicensePanel({ data }) {
  const label = { DONE: '합격', TESTING: '시험 중', RETRY: '재도전 중', FAILED: '불합격', TRAINING: '교육 · 이동 중', NONE: '아직' };
  const rows = (data.agents || []).filter((a) => a.stage !== 'DONE' && a.stage !== 'NONE').slice(0, 12);
  return (
    <details open={rows.length > 0}><summary>운전면허 진행 · {Object.entries(data.byStage || {}).map(([k, n]) => `${label[k] || k} ${n}`).join(' · ') || '없음'}</summary>
      {rows.length === 0 ? <p className="muted">지금 면허를 진행 중이거나 떨어진 에이전트가 없어요.</p> : <table>
        <thead><tr><th>에이전트</th><th>단계</th><th>시도</th><th>재시도</th><th>불합격 사유</th><th>마지막 시도</th></tr></thead>
        <tbody>{rows.map((a) => (
          <tr key={a.playerId}><td>{a.nickname}</td><td>{a.stageLabel || label[a.stage] || a.stage}</td><td>{a.attempts}</td><td>{a.retries}</td>
            <td>{a.lastFailure || '-'}</td><td>{a.lastAttemptAt ? new Date(a.lastAttemptAt).toLocaleString('ko-KR') : '-'}</td></tr>
        ))}</tbody>
      </table>}
    </details>
  );
}

/**
 * 정체성 목표 (작업지시 5번): 외국인 비율 · 목표 30% · 다음 생성 확률, 숫자 꼬리 닉네임 정리 (미리보기 → 확인 → 적용).
 * 적용은 닉네임만 바꾼다 (내부 id · 로그인 id 그대로) · 여러 명을 한꺼번에 바꾸므로 최종 확인만 받는다
 */
export function IdentityTargets({ onError }) {
  const [id, setId] = useState(null);
  const [plan, setPlan] = useState(null);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => { call('GET', '/admin/agents/identity').then(setId).catch((e) => onError?.(why(e))); }, [onError]);
  useEffect(load, [load]);
  const preview = () => call('GET', '/admin/agents/nicknames/digit-tail').then(setPlan).catch((e) => onError?.(why(e)));
  const apply = async () => {
    const n = (plan?.items || []).filter((x) => x.proposed).length;
    if (!n || !(await askConfirm(`숫자 꼬리 닉네임 ${n}명의 이름을 미리보기대로 바꿀까요? (로그인 아이디 · 기록은 그대로)`, { title: '닉네임 정리', danger: true }))) return;
    call('POST', '/admin/agents/nicknames/digit-tail/apply', { seed: plan.seed }).then((r) => { setMsg(`${r.renamed}명 이름을 바꿨어요.`); setPlan(null); load(); })
      .catch((e) => onError?.(why(e)));
  };
  if (!id) return null;
  const pct = (x) => `${Math.round((Number(x) || 0) * 100)}%`;
  const RULE = { strip: '숫자만 뗌', new: '새 이름', skip: '직접 정해 주세요' };
  return (
    <div className="card inner">
      <p><b>외국인 비율</b> {pct(id.foreignShare)} ({id.foreign}/{id.cards}명) · 목표 {pct(id.foreignTarget)} (약 {id.foreignTargetCount}명) · 다음 생성 때 외국인 확률 {pct(id.nextForeignChance)}
        <small className="muted"> — 있는 에이전트는 지우지 않고 새로 만드는 쪽으로 맞춰요</small></p>
      <p><b>숫자 꼬리 닉네임</b> {id.digitTail}명 {id.digitTail > 0 && <button type="button" className="ghost" onClick={preview}>정리 미리보기</button>} {msg && <span className="muted">{msg}</span>}</p>
      {plan && <>
        <table><thead><tr><th>지금 이름</th><th>바뀔 이름</th><th>규칙</th></tr></thead>
          <tbody>{plan.items.map((x) => <tr key={x.playerId}><td>{x.nickname}</td><td>{x.proposed || '-'}</td><td>{RULE[x.rule] || x.rule}</td></tr>)}</tbody></table>
        <button type="button" onClick={apply} disabled={!plan.items.some((x) => x.proposed)}>미리보기대로 적용</button>
      </>}
    </div>
  );
}

/** 배틀로얄 상주 · 실력 (작업지시 3번): 상주 방 단계 · 사람/에이전트 수, 에이전트 숙련도 · 구간 · 최근 성장 (무시한 판과 이유) */
export function ArenaPanel({ data }) {
  const PHASE = { waiting: '대기 중', countdown: '매칭 · 곧 시작', playing: '경기 중', finished: '끝' };
  const TIER = { beginner: '초급', intermediate: '중급', advanced: '고급' };
  const IGN = { LEFT_EARLY: '일찍 나감', NO_ENGAGEMENT: '교전 없음 (잠수 의심)', DAY_CAP: '하루 성장 상한' };
  const rooms = data.rooms || [], skill = data.skill || {};
  return (
    <details open={rooms.length > 0}><summary>배틀로얄 상주 방 {rooms.length}개 · 실력 기록 {(skill.agents || []).length}명</summary>
      {rooms.length === 0 ? <p className="muted">지금 상주 방이 없어요.</p> : <table>
        <thead><tr><th>방</th><th>단계</th><th>사람</th><th>에이전트</th><th>앉은 에이전트</th></tr></thead>
        <tbody>{rooms.map((r) => <tr key={r.roomId}><td>{String(r.roomId).slice(0, 8)}</td><td>{PHASE[r.phase] || r.phase}</td><td>{r.humans}</td><td>{r.agents}</td><td>{(r.agentNames || []).join(', ')}</td></tr>)}</tbody>
      </table>}
      {(skill.agents || []).length > 0 && <table>
        <thead><tr><th>에이전트</th><th>구간</th><th>실력</th><th>상한</th><th>판 수</th></tr></thead>
        <tbody>{skill.agents.slice(0, 15).map((a) => <tr key={a.playerId}><td>{a.nickname}</td><td>{TIER[a.tier] || a.tier}</td><td>{a.level}</td><td>{a.cap}</td><td>{a.samples}</td></tr>)}</tbody>
      </table>}
      {(skill.recent || []).length > 0 && <p className="muted">최근 성장: {skill.recent.slice(0, 8).map((h) => `${h.nickname} ${h.before}→${h.after}${h.ignored ? ` (${IGN[h.ignored] || h.ignored})` : ` · ${h.metrics?.placement}등`}`).join(' / ')}</p>}
    </details>
  );
}
