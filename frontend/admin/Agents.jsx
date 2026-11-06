import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { when, why } from './adminFormat.js';
import { askText } from './adminDialog.js';

/** 지금 하는 일: 가장 최근 판단이 아직 끝나지 않았으면 그것, 끝났으면 쉬는 중 */
function nowDoing(agent) {
  const d = (agent.decisions || [])[0];
  if (!d) return '아직 없음';
  if (d.result) return `쉬는 중 (방금 ${d.picked} 끝냄)`;
  return `${d.picked} — ${d.reason} (${when(d.at)}부터)`;
}

function AgentUsersLog() {
  const [data, setData] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [patterns, setPatterns] = useState(null);
  const [evaluation, setEvaluation] = useState(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState({ nickname: '', gender: 'm', personality: 'steady' });
  const [selected, setSelected] = useState(() => new Set());
  // 세 요청은 따로따로: 통계(30일 패턴 · 24시간 지표)가 느려도 에이전트 목록은 보이게. 기본 5초로는 운영 데이터에서 끊겨서 20초
  const load = useCallback(() => {
    setError('');
    const slow = 20_000;
    call('GET', '/admin/agents?limit=20', null, null, slow).then(setData).catch((e) => setError(why(e)));
    call('GET', '/admin/agents/metrics?hours=24', null, null, slow).then(setMetrics).catch((e) => setError((prev) => prev || `지표: ${why(e)}`));
    call('GET', '/admin/agents/human-patterns?days=30', null, null, slow).then(setPatterns).catch((e) => setError((prev) => prev || `행동패턴: ${why(e)}`));
    call('GET', '/admin/agents/evaluation?hours=24', null, null, slow).then(setEvaluation).catch((e) => setError((prev) => prev || `평가: ${why(e)}`));
  }, []);
  useEffect(load, [load]);
  const createAgent = async () => {
    const nickname = draft.nickname.trim();
    if (!nickname || [...nickname].length > 8) { setError('닉네임은 1~8글자입니다.'); return; }
    const reason = await askText(`${nickname} 에이전트를 추가하는 이유`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', '/admin/agents', { ...draft, nickname, reason: reason.trim() })
      .then(() => { setDraft({ ...draft, nickname: '' }); load(); })
      .catch((e) => setError(why(e)));
  };
  const force = async (agent, activity) => {
    const reason = await askText(`${agent.nickname}에게 ${activity} 행동을 지시하는 이유`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', `/admin/agents/${agent.playerId}/control`, { activity, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };
  const forcePlace = async (agent) => {
    const place = await askText(`${agent.nickname}이 이동할 장소 ID (예: coex, noryangjin, gyeongbok)`);
    if (!place) return;
    const reason = await askText(`${agent.nickname}을 ${place.trim()}로 보내는 이유`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', `/admin/agents/${agent.playerId}/control`, { place: place.trim(), reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };
  const selectedIds = [...selected];
  const bulk = async (payload) => {
    if (!selectedIds.length) { setError('에이전트를 한 명 이상 선택해 주세요.'); return; }
    const reason = await askText(`선택한 ${selectedIds.length}명에게 지시하는 이유`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', '/admin/agents/control', { playerIds: selectedIds, ...payload, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };
  const bulkPlace = async () => {
    const place = await askText('선택한 에이전트가 이동할 장소 ID (예: coex, noryangjin, gyeongbok)');
    if (place) bulk({ place: place.trim() });
  };
  const naturalCommand = async () => {
    if (!selectedIds.length) { setError('에이전트를 한 명 이상 선택해 주세요.'); return; }
    const text = await askText('자연어로 지시하세요. 예: 모두 코엑스로 가서 구경해');
    if (!text) return;
    const reason = await askText('이 명령을 내리는 이유');
    if (!reason || reason.trim().length < 2) return;
    call('POST', '/admin/agents/command', { playerIds: selectedIds, text: text.trim(), reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };
  const toggle = (id) => setSelected((before) => {
    const next = new Set(before);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const COMMUTE_MODE = { random: '랜덤 (가끔 집에 감)', fixed: '매시 정한 분에 나갔다 돌아옴', off: '안 나감' };
  const saveSettings = async (agent, settings) => {
    const reason = await askText(`${agent.nickname} 설정을 바꾸는 이유`);
    if (!reason || reason.trim().length < 2) return;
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
    const stats = Object.fromEntries(raw.split(',').map((x) => x.trim().split('=')).filter(([k, v]) => PATTERN_LABEL[k] && /^\d+$/.test(v)).map(([k, v]) => [k, Number(v)]));
    if (Object.keys(stats).length !== 5 || Object.values(stats).some((v) => v < 0 || v > 100)) { setError('성향 5개를 0~100으로 입력해 주세요.'); return; }
    const reason = await askText(`${agent.nickname}의 성향을 조정하는 이유`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', `/admin/agents/${agent.playerId}/control`, { activity: 'auto', stats, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };
  const rateChat = async (agent, text, positive) => {
    const reason = await askText(`${agent.nickname}의 이 말을 ${positive ? '좋아요' : '싫어요'}로 평가하는 이유`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', `/admin/agents/${agent.playerId}/chat-feedback`, { text, positive, reason: reason.trim() })
      .then(load).catch((e) => setError(why(e)));
  };
  return (
    <>
      <h3>AI 에이전트 유저</h3>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="ghost" onClick={load}>새로고침</button>
        {data && <span className="muted">판단 AI {data.aiOnline ? '켜짐' : '꺼짐 · 규칙으로 동작'}</span>}
      </div>
      <div className="card">
        <h3>에이전트 추가</h3>
        <div className="row">
          <input aria-label="새 에이전트 닉네임" value={draft.nickname} maxLength={8} placeholder="닉네임 1~8글자" onChange={(e) => setDraft({ ...draft, nickname: e.target.value })} />
          <select aria-label="성별" value={draft.gender} onChange={(e) => setDraft({ ...draft, gender: e.target.value })}><option value="m">남자</option><option value="f">여자</option></select>
          <select aria-label="성격" value={draft.personality} onChange={(e) => setDraft({ ...draft, personality: e.target.value })}>
            <option value="steady">차분한 생활인</option><option value="lively">활발한 수다쟁이</option><option value="racer">승부형 레이서</option>
          </select>
          <button type="button" onClick={createAgent} disabled={!draft.nickname.trim()}>추가</button>
        </div>
        <p className="muted">추가하면 실행기가 15초 안에 카드를 읽고 같은 공통 비밀번호로 계정을 만든 뒤 입장합니다.</p>
      </div>
      {data?.agents?.length > 0 && <div className="row">
        <button type="button" className="ghost" onClick={() => setSelected(new Set(data.agents.map((x) => x.playerId)))}>전체 선택</button>
        <button type="button" className="ghost" onClick={() => setSelected(new Set())}>선택 해제</button>
        <span className="muted">{selectedIds.length}명 선택</span>
        {['fishing', 'farming', 'minigame', 'explore', 'chat', 'home'].map((activity) => <button type="button" className="ghost" key={activity} onClick={() => bulk({ activity })}>{activity}</button>)}
        <button type="button" className="ghost" onClick={bulkPlace}>장소로 이동</button>
        <button type="button" onClick={naturalCommand}>자연어 지시</button>
      </div>}
      {metrics && <p className="muted">최근 {metrics.windowHours}시간 · 일반 유저 {metrics.humanBaseline.activeUsers}명 평균 채팅 {Number(metrics.humanBaseline.avgChats).toFixed(1)}개 · 평균 길이 {Number(metrics.humanBaseline.avgLength).toFixed(1)}자</p>}
      {evaluation && <Evaluation data={evaluation} onSnapshot={async () => {
        const label = await askText('평가 스냅샷 이름 (예: 2단계 전 기준)');
        if (!label) return;
        const reason = await askText('스냅샷을 남기는 이유');
        if (!reason || reason.trim().length < 2) return;
        call('POST', '/admin/agents/evaluation/snapshots', { label: label.trim(), hours: 24, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
      }} />}
      {patterns && <HumanPatterns data={patterns} />}
      {!data ? <p className="muted">불러오는 중…</p> : data.agents.length === 0 ? <p className="muted">설정된 에이전트 계정이 없어요.</p> : data.agents.map((agent) => (
        <div key={agent.playerId} className="card">
          <h4><input type="checkbox" aria-label={`${agent.nickname} 선택`} checked={selected.has(agent.playerId)} onChange={() => toggle(agent.playerId)} /> {agent.nickname} <small className="muted">{agent.coins ?? 0}냥 · 사람다움 {metrics?.agents?.find((x) => x.playerId === agent.playerId)?.humanLikeScore ?? '-'}점</small></h4>
          <p><b>꿈:</b> {agent.wish || '아직 모름'} · <b>지금 하는 일:</b> {nowDoing(agent)}</p>
          <p><b>출퇴근:</b> {(() => { const c = agent.control?.settings?.commute; return !c || c.mode === 'random' ? '랜덤 (카드 기본값)' : c.mode === 'off' ? '안 나감' : `매시 ${c.minute}분 → ${c.backMinutes ?? 1}분 뒤 복귀`; })()}
            {' '}<button type="button" className="ghost" onClick={() => commute(agent)}>출퇴근 바꾸기</button>
            {' · '}<b>상태:</b> {agent.control?.settings?.enabled === false ? '꺼짐' : '켜짐'}
            {' '}<button type="button" className="ghost" onClick={() => saveSettings(agent, { enabled: agent.control?.settings?.enabled === false })}>{agent.control?.settings?.enabled === false ? '켜기' : '끄기'}</button>
          </p>
          <p><b>성향:</b> {Object.entries(agent.control?.stats || {}).map(([k, v]) => `${PATTERN_LABEL[k] || k} ${v}`).join(' · ') || '카드 기본값'}</p>
          <div className="row"><span className="muted">행동 지시:</span>{['fishing', 'farming', 'minigame', 'explore', 'chat', 'home'].map((x) => (
            <button type="button" className="ghost" key={x} onClick={() => force(agent, x)}>{x}</button>
          ))}<button type="button" className="ghost" onClick={() => forcePlace(agent)}>장소로 이동</button><button type="button" className="ghost" onClick={() => tune(agent)}>성향 조정</button></div>
          <table>
            <thead><tr><th>시각</th><th>고른 것</th><th>이유</th><th>누가</th><th>결과</th></tr></thead>
            <tbody>{(agent.decisions || []).slice(0, 8).map((d) => (
              <tr key={d.id}><td>{when(d.at)}</td><td><code>{d.picked}</code></td><td>{d.reason}</td><td>{d.by === 'ai' ? 'AI' : '규칙'}</td><td>{d.result || '진행 중'}</td></tr>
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
          <p className="muted">7일 활동: {(agent.stats || []).map((s) => `${s.activity} ${s.times}번`).join(' · ') || '없음'}</p>
          <StoryPanel agent={agent} onError={setError} />
        </div>
      ))}
    </>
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
    const reason = await askText(`${agent.nickname} 스토리: ${label} 하는 이유`);
    if (!reason || reason.trim().length < 2) return;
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
        기준: {sample.minimumSessions ?? 2}회 이상, 총 {sample.minimumMinutes ?? 10}분 이상 · 관리자 포함 · 에이전트/실험 봇 제외 · 닉네임/ID/채팅 원문 미사용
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

export default function Agents() {
  return <section><AgentUsersLog /></section>;
}
