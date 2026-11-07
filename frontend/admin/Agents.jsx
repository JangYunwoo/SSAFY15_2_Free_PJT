import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { why } from './adminFormat.js';
import { askText } from './adminDialog.js';
import { AgentConsole, CreateAgent, CreateButtons, KOREAN_LEVEL_LABEL, LOCALE_LABEL } from './AgentConsole.jsx';
import AgentUtterances from './AgentUtterances.jsx';
import { fillResultText, populationStatusText } from './agentPopulationStatus.js';
import { WORKFORCE_MODES, validClock, workforceStatus } from './agentAdminUx.js';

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
  }, []);
  useEffect(load, [load]);
  const w = workforceStatus(workforce);
  return (
    <section>
      <h3>AI 에이전트 유저</h3>
      {error && <p className="error" role="alert">{error} <button type="button" className="ghost" onClick={load}>다시 시도</button></p>}
      <div className="player-summary" aria-live="polite">
        <button type="button" onClick={() => onOpenTab?.('agent-workforce')}><b>{workforce ? `${workforce.onDutyNow}/${workforce.agents}` : '…'}</b><span>출근 / 전체</span></button>
        <button type="button" onClick={() => onOpenTab?.('agent-alerts')}><b>{page ? page.total : '…'}</b><span>문제 있는 에이전트</span></button>
        <button type="button" onClick={() => onOpenTab?.('agent-list')}><b>{page ? page.allAgents : '…'}</b><span>에이전트 목록</span></button>
        <div><b>{data ? (data.aiOnline ? '켜짐' : '꺼짐') : '…'}</b><span>판단 AI {data && !data.aiOnline ? '· 규칙으로 동작' : ''}</span></div>
      </div>
      {w && <p>출퇴근: {w.applied} · {w.counts} · <span className={w.delivery.kind === 'error' ? 'error' : 'muted'}>{w.delivery.text}</span></p>}
      <CreateButtons onCreate={onCreate} />
      {page?.agents?.length > 0 && <p>바로 볼 문제: {page.agents.map((a) => `${a.nickname} (${(a.problemLabels || []).slice(0, 2).join(' · ')})`).join(' / ')}</p>}
      {metrics && <p className="muted">최근 {metrics.windowHours}시간 · 일반 유저 {metrics.humanBaseline.activeUsers}명 평균 채팅 {Number(metrics.humanBaseline.avgChats).toFixed(1)}개 · 평균 길이 {Number(metrics.humanBaseline.avgLength).toFixed(1)}자</p>}
      <details><summary>평가 · AI 사용량 · 사회 행동</summary>
        {evaluation && <Evaluation data={evaluation} onSnapshot={async () => {
          const label = await askText('평가 스냅샷 이름 (예: 2단계 전 기준)');
          if (!label) return;
          const reason = await askText('스냅샷을 남기는 이유');
          if (!reason || reason.trim().length < 2) return;
          call('POST', '/admin/agents/evaluation/snapshots', { label: label.trim(), hours: 24, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
        }} />}
        {usage && <AiUsage data={usage} />}
        {social && <SocialMetrics data={social} />}
      </details>
      <details><summary>정체성 · 사람 집단 · 집/차 · 실제 유저 행동패턴</summary>
        {data?.identity && <IdentityMix data={data.identity} />}
        {population && <PopulationPanel data={population} onRefresh={async () => {
          const reason = await askText('사람 집단 패턴을 지금 다시 만드는 이유');
          if (!reason || reason.trim().length < 2) return;
          call('POST', '/admin/agents/population/refresh', { reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
        }} />}
        {homeCar && <HomeCarPanel data={homeCar} />}
        {patterns && <HumanPatterns data={patterns} />}
      </details>
    </section>
  );
}

/** 에이전트 목록: 생성 버튼 → 목록 (서버 페이지네이션) */
export function AgentListPage({ onCreate }) {
  const [error, setError] = useState('');
  return <section>{error && <p className="error" role="alert">{error}</p>}<AgentConsole setError={setError} onCreate={onCreate} /></section>;
}

/** 새 에이전트 만들기: intent 는 다른 화면에서 누른 생성 버튼 (life · game · ai · blank) */
export function AgentCreatePage({ intent, onIntentUsed, onOpenTab }) {
  const [error, setError] = useState('');
  return (
    <section>
      {error && <p className="error" role="alert">{error}</p>}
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
  return <section>{error && <p className="error" role="alert">{error}</p>}<WorkforceBar setError={setError} /></section>;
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
    const reason = await askText(`${label} 이유`);
    if (!reason || reason.trim().length < 2) return;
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
    save({ mode: 'fixed', fixedOn, fixedOff }, `매일 ${fixedOn} 출근 · ${fixedOff} 퇴근으로 고정`);
  };
  if (!w) return <div className="card"><span className="muted">출퇴근 불러오는 중…</span></div>;
  const s = workforceStatus(w);
  return (
    <div className="card workforce-bar">
      <div className="row">
        <b>출퇴근</b>
        <span>지금: {s.mode} · {s.applied} · {s.counts}{w.mode === 'auto' ? ` (목표 ${w.targetOnline}명 · 예상 ${w.expectedOnDuty}명)` : ''}{s.next ? ` · ${s.next}` : ''}</span>
        <span className={s.delivery.kind === 'error' ? 'error' : 'muted'} role="status">{s.delivery.text}</span>
      </div>
      {notice && <p role="status">{notice}</p>}
      {pending && !notice && <p className="muted" role="status">저장했어요. 실행기가 새 설정을 읽는 중… (성공은 실행기 반영 뒤 표시)</p>}
      <div className="row">
        <button type="button" className="ghost" onClick={() => save({ mode: 'auto' }, '자동 교대 (고정 해제)')} disabled={w.mode === 'auto'}>{WORKFORCE_MODES.auto}</button>
        <button type="button" onClick={() => save({ mode: 'all_in' }, '모두 출근')} disabled={w.mode === 'all_in'}>{WORKFORCE_MODES.all_in}</button>
        <button type="button" className="ghost" onClick={() => save({ mode: 'all_out' }, '모두 퇴근')} disabled={w.mode === 'all_out'}>{WORKFORCE_MODES.all_out}</button>
      </div>
      <div className="row" role="group" aria-label="관리자 고정 출퇴근">
        <b>관리자 고정</b>
        <label>매일 출근 <input aria-label="고정 출근 시각" type="time" value={fixedOn} onChange={(e) => setFixedOn(e.target.value)} /></label>
        <label>퇴근 <input aria-label="고정 퇴근 시각" type="time" value={fixedOff} onChange={(e) => setFixedOff(e.target.value)} /></label>
        <button type="button" onClick={saveFixed}>{w.mode === 'fixed' ? '고정 시간 바꾸기' : '이 시간으로 고정'}</button>
        <span className="muted">적용 대상: 켜진 에이전트 {w.enabledAgents ?? w.agents}명 (새로 만든 에이전트도 따름) · 개인 접속 시간대 · 자동 교대보다 우선 · 해제는 [자동 교대]</span>
      </div>
      <div className="row">
        <label>동시 접속 목표 <input aria-label="동시 접속 목표" type="number" min={0} max={500} value={target} onChange={(e) => setTarget(e.target.value)} style={{ width: 72 }} />명</label>
        <label>교대 길이 <input aria-label="교대 길이" type="number" min={1} max={24} value={shift} onChange={(e) => setShift(e.target.value)} style={{ width: 64 }} />시간마다 다시 뽑기</label>
        <label>에이전트 수 <input aria-label="에이전트 수 목표" type="number" min={0} max={200} value={population} onChange={(e) => setPopulation(e.target.value)} style={{ width: 64 }} />명</label>
        <button type="button" className="ghost" onClick={() => save({ targetOnline: Number(target), shiftHours: Number(shift), populationTarget: Number(population) }, '출퇴근 인원 · 교대 길이 · 에이전트 수 변경')}>저장</button>
        <button type="button" className="ghost" onClick={async () => {
          const reason = await askText(`에이전트를 ${w.populationTarget}명까지 지금 채우는 이유`);
          if (!reason || reason.trim().length < 2) return;
          call('POST', '/admin/agents/population-fill', { reason: reason.trim() }, null, 60_000)
            .then((r) => { setError(fillResultText(r)); load(); onChanged?.(); })
            .catch((e) => setError(why(e)));
        }}>지금 채우기</button>
      </div>
      {status && <PopulationStatus status={status} />}
      <p className="muted">자동 교대: 접속 시간대가 맞는 에이전트가 더 자주 출근하고, 출근 시각은 사람마다 어긋나서 한꺼번에 들고 나지 않습니다. 에이전트 수가 모자라면 서버가 10분마다 10명씩 만듭니다.</p>
    </div>
  );
}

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
