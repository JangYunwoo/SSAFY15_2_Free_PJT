import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { when, why } from './adminFormat.js';
import NpcVoiceLab from './NpcVoiceLab.jsx';
import { CONTROL_LABEL } from './Switches.jsx';
import Term from './Term.jsx';
import { askText } from './adminDialog.js';

// ---------- 주민 (NPC): 운영 화면 (docs/qa/npc-eval/stage6-*.md · 설계 14-2 11단계) ----------
//  경고 → 운영 모드(LLM · 노트만 · 대화 끔, 사유 필수 · 감사 기록) → 숫자(거르기) → 주민별 → 릴레이 PC → 대사 신고(처리)
//  시스템 프롬프트 · 비밀값 · 플레이어 대화 원문은 서버가 보내지 않는다 (신고 대사 · 사유는 저장할 때 가림)

const pct = (r) => `${Math.round(Number(r ?? 0) * 1000) / 10}%`;
const ms = (v) => (v ? `${(v / 1000).toFixed(1)}초` : '-');
const BREAKER_LABEL = { closed: '정상', open: '멈춤 (잇단 실패)', half_open: '시험 중' };
const LEVEL_CLASS = { critical: 'error', warn: 'warn', info: 'muted' };
const RESOLUTION_LABEL = { fixed: '고침', ignored: '문제 아님', watch: '지켜봄' };

export default function Npc() {
  const [data, setData] = useState(null);
  const [relays, setRelays] = useState(null);
  const [reports, setReports] = useState(null);
  const [filter, setFilter] = useState({ npc: '', mode: '', hours: 24, handled: 'false' });
  const [reportLimit, setReportLimit] = useState(100);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    const q = new URLSearchParams({ hours: String(filter.hours) });
    if (filter.npc) q.set('npc', filter.npc);
    if (filter.mode) q.set('mode', filter.mode);
    call('GET', `/admin/npc/ops?${q}`).then(setData).catch((e) => setError(why(e)));
    call('GET', '/admin/npc/relays').then(setRelays).catch(() => setRelays(null));
    const r = new URLSearchParams({ limit: String(reportLimit) });
    if (filter.npc) r.set('npc', filter.npc);
    if (filter.handled) r.set('handled', filter.handled);
    call('GET', `/admin/npc/reports?${r}`).then((x) => setReports(x.reports)).catch((e) => setError(why(e)));
  }, [filter, reportLimit]);
  useEffect(load, [load]);

  const resolve = async (id, resolution) => {
    const reason = await askText(`'${RESOLUTION_LABEL[resolution]}' 로 처리해요. 메모를 적어 주세요 (감사 기록)`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', `/admin/npc/reports/${id}/resolve`, { resolution, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };

  const ops = data?.ops;
  const t = ops?.filtered || ops?.total;
  const status = data?.status;
  const npcs = ops ? Object.entries(ops.npcs) : [];
  return (
    <section>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="ghost" onClick={load}>새로고침</button>
        <select value={filter.npc} onChange={(e) => setFilter({ ...filter, npc: e.target.value })}>
          <option value="">모든 주민</option>
          {npcs.map(([c]) => <option key={c} value={c}>{c}</option>)}
          {filter.npc && !npcs.some(([c]) => c === filter.npc) && <option value={filter.npc}>{filter.npc}</option>}
        </select>
        <select value={filter.mode} onChange={(e) => setFilter({ ...filter, mode: e.target.value })}>
          <option value="">모든 모드</option><option value="llm">LLM</option><option value="notes">노트</option>
          <option value="fallback">fallback</option><option value="error">실패</option>
        </select>
        <select value={filter.hours} onChange={(e) => setFilter({ ...filter, hours: Number(e.target.value) })}>
          {[1, 6, 24].map((h) => <option key={h} value={h}>최근 {h}시간</option>)}
        </select>
        <span className="muted">서버 메모리 집계 (다시 켜면 0 부터) · 첫 답변 = 전체 응답 (스트리밍 없음)</span>
      </div>

      {data?.alerts?.length > 0 && (
        <>
          <h3>경고</h3>
          <ul>{data.alerts.map((a) => <li key={a.code} className={LEVEL_CLASS[a.level]}><b>{a.code}</b> {a.message}</li>)}</ul>
        </>
      )}

      {status && (
        <>
          <h3>운영 모드</h3>
          <p>지금: <b>{CONTROL_LABEL[status.control]}</b> · LLM 차단기 {BREAKER_LABEL[status.breaker] || status.breaker}
            {status.breakerDetail?.lastOkAt && <> · 마지막 정상 LLM {when(status.breakerDetail.lastOkAt)}</>}
            {status.breakerDetail?.lastFailAt && <> · 마지막 실패 {when(status.breakerDetail.lastFailAt)} ({status.breakerDetail.lastReason})</>}</p>
          <p className="muted">대화 모드 바꾸기는 '기능 스위치' 탭에 있어요.</p>
          <p className="muted">모델 <code>{status.model}</code> · 대화 자리 {status.used} / {status.capacity ?? '∞'} · 줄 {status.waiting}
            {status.relayMode && <> · 릴레이 {status.relayCount}대 · 작업 줄 {status.queue} / {status.queueMax}</>}</p>
        </>
      )}

      {!t ? <p className="muted">불러오는 중…</p> : (
        <>
          <h3>숫자{ops.filtered ? ` (${filter.mode} 만)` : ''}</h3>
          <table>
            <thead><tr><th>말</th><th><Term k="LLM" /></th><th>노트</th><th><Term k="fallback" /></th><th><Term k="timeout" /></th><th>실패</th><th>성공률</th><th>실패율</th><th>첫 답변 <Term k="p50" /></th><th>첫 답변 <Term k="p95" /></th><th>전체 <Term k="p95" /></th><th><Term k="LLM" /> <Term k="p95" /></th></tr></thead>
            <tbody>
              <tr><td>{t.turns}</td><td>{t.llm}</td><td>{t.notes}</td><td>{t.fallback}</td><td>{t.timeouts}</td><td>{t.errors}</td>
                <td>{pct(t.successRate)}</td><td>{pct(t.failRate)}</td><td>{ms(t.firstP50)}</td><td>{ms(t.firstP95)}</td><td>{ms(t.totalP95)}</td><td>{ms(t.llmP95)}</td></tr>
            </tbody>
          </table>
          <p className="muted">LLM 대신 노트: {Object.entries(t.llmFallback).map(([k, v]) => `${k} ${v}`).join(' · ') || '없음'}
            {' '}· 실패 코드: {Object.entries(ops.errorCodes).map(([k, v]) => `${k} ${v}`).join(' · ') || '없음'}
            {' '}· 최근 1시간 fallback {pct(ops.lastHour.fallbackRate)} · 마지막 LLM 대답 {when(ops.lastLlmAt)}
            {' '}· 중복 보상 {data.duplicateRewards}건</p>
          <h3>주민별</h3>
          <table>
            <thead><tr><th>주민</th><th>말</th><th><Term k="LLM" /></th><th>노트</th><th><Term k="fallback" /></th><th>실패율</th><th><Term k="p95" /></th><th>신고</th></tr></thead>
            <tbody>
              {npcs.sort((a, b) => b[1].failRate - a[1].failRate || b[1].fallbackRate - a[1].fallbackRate).map(([c, v]) => (
                <tr key={c} className={v.failRate > 0.05 ? 'warn' : ''}>
                  <td><button type="button" className="link" onClick={() => setFilter({ ...filter, npc: c })}>{c}</button></td>
                  <td>{v.turns}</td><td>{v.llm}</td><td>{v.notes}</td><td>{v.fallback}</td><td>{pct(v.failRate)}</td><td>{ms(v.firstP95)}</td>
                  <td>{data.reports?.[c] ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {relays?.relays?.length > 0 && (
        <>
          <h3>릴레이 PC</h3>
          <table>
            <thead><tr><th>PC</th><th>하는 일</th><th>모델 (실제 판)</th><th>GPU · 메모리</th><th>자리 (대화 · 목소리)</th><th>최근 대답 · 목소리</th><th>상태</th></tr></thead>
            <tbody>
              {relays.relays.map((r) => (
                <tr key={r.name}>
                  <td><code>{r.name}</code></td><td>{r.kinds.join(' · ')}</td>
                  <td>{r.model ? <code title={r.model}>{r.model.split(':').pop()}</code> : <span className="muted">서버 기본</span>}</td>
                  <td>{r.gpu || '-'}{r.vramTotalMb ? ` · ${r.vramUsedMb}/${r.vramTotalMb}MB` : ''}</td>
                  <td>{r.slots} · {r.voiceSlots}</td>
                  <td>{r.chatMs != null ? `${(r.chatMs / 1000).toFixed(1)}초` : '-'} · {r.voiceMs != null ? `${(r.voiceMs / 1000).toFixed(1)}초` : '-'}</td>
                  <td>{r.healthy ? '좋음' : '버거움'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h3>대사 신고 (최근 {reportLimit})</h3>
      <div className="row">
        <select value={filter.handled} onChange={(e) => setFilter({ ...filter, handled: e.target.value })}>
          <option value="false">안 본 것</option><option value="true">처리한 것</option><option value="">모두</option>
        </select>
      </div>
      {!reports ? <p className="muted">불러오는 중…</p> : reports.length === 0 ? <p className="muted">신고가 없어요.</p> : (
        <table>
          <thead><tr><th>시각</th><th>주민</th><th>모드</th><th>대사</th><th>노트</th><th>신고한 사람 · 까닭</th><th>처리</th></tr></thead>
          <tbody>
            {reports.map((r) => (
              <tr key={r.id}>
                <td>{when(r.at)}</td><td>{r.name}</td><td>{r.mode === 'rest' ? '쉬는 모드' : '대화 모드'}</td><td>{r.speech}</td>
                <td>{r.noteId ? <code>{r.noteId}</code> : '-'}</td><td>{r.nickname}{r.reason ? <><br /><small>{r.reason}</small></> : null}</td>
                <td>{r.handledAt ? `${RESOLUTION_LABEL[r.resolution] || r.resolution} · ${when(r.handledAt)}` : (
                  <span className="row">{Object.entries(RESOLUTION_LABEL).map(([k, v]) => (
                    <button key={k} type="button" className="ghost" onClick={() => resolve(r.id, k)}>{v}</button>
                  ))}</span>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {reports && reports.length >= reportLimit && reportLimit < 500 && (
        <button type="button" className="ghost more" onClick={() => setReportLimit((l) => Math.min(500, l + 100))}>더 보기</button>
      )}

      <NpcBrainLog />
      <AgentUsersLog />
      <NpcVoiceLab />
    </section>
  );
}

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
  const [error, setError] = useState('');
  // 세 요청은 따로따로: 통계(30일 패턴 · 24시간 지표)가 느려도 에이전트 목록은 보이게. 기본 5초로는 운영 데이터에서 끊겨서 20초
  const load = useCallback(() => {
    setError('');
    const slow = 20_000;
    call('GET', '/admin/agents?limit=20', null, null, slow).then(setData).catch((e) => setError(why(e)));
    call('GET', '/admin/agents/metrics?hours=24', null, null, slow).then(setMetrics).catch((e) => setError((prev) => prev || `지표: ${why(e)}`));
    call('GET', '/admin/agents/human-patterns?days=30', null, null, slow).then(setPatterns).catch((e) => setError((prev) => prev || `행동패턴: ${why(e)}`));
  }, []);
  useEffect(load, [load]);
  const force = async (agent, activity) => {
    const reason = await askText(`${agent.nickname}에게 ${activity} 행동을 지시하는 이유`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', `/admin/agents/${agent.playerId}/control`, { activity, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };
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
  return (
    <>
      <h3>AI 에이전트 유저</h3>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="ghost" onClick={load}>새로고침</button>
        {data && <span className="muted">판단 AI {data.aiOnline ? '켜짐' : '꺼짐 · 규칙으로 동작'}</span>}
      </div>
      {metrics && <p className="muted">최근 {metrics.windowHours}시간 · 일반 유저 {metrics.humanBaseline.activeUsers}명 평균 채팅 {Number(metrics.humanBaseline.avgChats).toFixed(1)}개 · 평균 길이 {Number(metrics.humanBaseline.avgLength).toFixed(1)}자</p>}
      {patterns && <HumanPatterns data={patterns} />}
      {!data ? <p className="muted">불러오는 중…</p> : data.agents.length === 0 ? <p className="muted">설정된 에이전트 계정이 없어요.</p> : data.agents.map((agent) => (
        <div key={agent.playerId} className="card">
          <h4>{agent.nickname} <small className="muted">{agent.coins ?? 0}냥 · 사람다움 {metrics?.agents?.find((x) => x.playerId === agent.playerId)?.humanLikeScore ?? '-'}점</small></h4>
          <p><b>꿈:</b> {agent.wish || '아직 모름'} · <b>지금 하는 일:</b> {nowDoing(agent)}</p>
          <p><b>출퇴근:</b> {(() => { const c = agent.control?.settings?.commute; return !c || c.mode === 'random' ? '랜덤 (카드 기본값)' : c.mode === 'off' ? '안 나감' : `매시 ${c.minute}분 → ${c.backMinutes ?? 1}분 뒤 복귀`; })()}
            {' '}<button type="button" className="ghost" onClick={() => commute(agent)}>출퇴근 바꾸기</button>
            {' · '}<b>상태:</b> {agent.control?.settings?.enabled === false ? '꺼짐' : '켜짐'}
            {' '}<button type="button" className="ghost" onClick={() => saveSettings(agent, { enabled: agent.control?.settings?.enabled === false })}>{agent.control?.settings?.enabled === false ? '켜기' : '끄기'}</button>
          </p>
          <p><b>성향:</b> {Object.entries(agent.control?.stats || {}).map(([k, v]) => `${PATTERN_LABEL[k] || k} ${v}`).join(' · ') || '카드 기본값'}</p>
          <div className="row"><span className="muted">행동 지시:</span>{['fishing', 'farming', 'minigame', 'explore', 'chat', 'home'].map((x) => (
            <button type="button" className="ghost" key={x} onClick={() => force(agent, x)}>{x}</button>
          ))}<button type="button" className="ghost" onClick={() => tune(agent)}>성향 조정</button></div>
          <table>
            <thead><tr><th>시각</th><th>고른 것</th><th>이유</th><th>누가</th><th>결과</th></tr></thead>
            <tbody>{(agent.decisions || []).slice(0, 8).map((d) => (
              <tr key={d.id}><td>{when(d.at)}</td><td><code>{d.picked}</code></td><td>{d.reason}</td><td>{d.by === 'ai' ? 'AI' : '규칙'}</td><td>{d.result || '진행 중'}</td></tr>
            ))}</tbody>
          </table>
          <p className="muted">최근 일기: {(agent.journal || []).slice(0, 5).map((j) => j.summary).join(' · ') || '없음'}</p>
          <p className="muted">7일 활동: {(agent.stats || []).map((s) => `${s.activity} ${s.times}번`).join(' · ') || '없음'}</p>
        </div>
      ))}
    </>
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

// 주민 생각 일지 (설계 ai-npc-world 8-5, S8): AI 가 주민마다 다음 할 일을 고른 기록 — 후보 · 고른 것 · 이유 · 서버 심판 결과
//  applied 계획표에 들어감 · kept 원래 것 그대로 고름 · rejected:* 심판이 막음 (후보 밖 · 같은 일 몰림) · error:* AI 실패 → 모두 알고리즘 계획표 그대로
const BRAIN_LABEL = { applied: '바꿈', kept: '그대로 고름', 'rejected:not_a_candidate': '막음 · 후보 밖', 'rejected:crowd': '막음 · 같은 일 몰림' };
function NpcBrainLog() {
  const [brain, setBrain] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    call('GET', '/admin/npc/brain').then(setBrain).catch((e) => setError(why(e)));
  }, []);
  useEffect(load, [load]);
  const toggle = async () => {
    const next = !brain?.enabled;
    const reason = await askText(`주민 생각을 ${next ? '켜요' : '꺼요 (알고리즘 계획표만)'}. 사유를 적어 주세요 (감사 기록)`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', '/admin/npc/brain', { enabled: next, reason: reason.trim() }).then(setBrain).catch((e) => setError(why(e)));
  };
  return (
    <>
      <h3>주민 생각 일지</h3>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="ghost" onClick={load}>새로고침</button>
        {brain && <button type="button" className="ghost" onClick={toggle}>{brain.enabled ? '주민 생각 끄기' : '주민 생각 켜기'}</button>}
        {brain && <span className="muted">{brain.enabled ? '켜짐' : '꺼짐'} · {brain.idle ? 'AI 한가함 (생각함)' : 'AI 없음 · 바쁨 (생각 안 함)'}</span>}
      </div>
      {!brain ? <p className="muted">불러오는 중…</p> : brain.log.length === 0 ? <p className="muted">아직 기록이 없어요.</p> : (
        <table>
          <thead><tr><th>시각</th><th>주민</th><th>섬 시각</th><th>원래</th><th>고른 것</th><th>이유</th><th>결과</th><th>후보</th></tr></thead>
          <tbody>
            {brain.log.map((r, i) => (
              <tr key={`${r.at}:${r.npc}:${i}`}>
                <td>{when(r.at)}</td><td>{r.npc}</td>
                <td>{String(Math.floor(r.start / 60)).padStart(2, '0')}:{String(r.start % 60).padStart(2, '0')}</td>
                <td><code>{r.was}</code></td><td>{r.pick ? <code>{r.pick}</code> : '-'}</td><td>{r.why || '-'}</td>
                <td className={r.result === 'applied' ? '' : 'muted'}>{BRAIN_LABEL[r.result] || r.result}</td>
                <td><small>{(r.candidates || []).join(' · ')}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
