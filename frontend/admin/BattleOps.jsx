import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../src/api/v1.js';
import {
  BATTLE_REASON_MAX, BATTLE_REFRESH_MS, DURATION_DAYS, battleEndReason, battleOpsApi, clock, durationBars, durationText, endReasonRows, endResultText,
  modeLabel, nodeText, phaseLabel, tickText, zoneText,
} from './battleOps.js';
import Term from './Term.jsx';
import { askConfirm } from './adminDialog.js';

// 배틀 경기 (5번 추가할 일 1장): 진행 중 방 목록(5초마다) · 행 누르면 참가자 · 강제 종료(사유 2~200자 필수, 보상 없음).
// 방 상태 · 관리자 id 는 서버가 정한다. 화면이 보내는 건 방 id 와 사유뿐.

export default function BattleOps() {
  const api = useMemo(() => battleOpsApi(call), []);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api.list().then((r) => { setData(r); setError(''); }).catch((e) => setError(e?.message || '불러오지 못했어요.'));
  }, [api]);
  useEffect(() => {
    load();
    const t = setInterval(load, BATTLE_REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const items = data?.items || [];
  return (
    <section>
      <h3>배틀 경기</h3>
      <p className="muted">진행 중인 배틀로얄 방 (5초마다 새로고침). 강제 종료한 판은 기록 · 경험치가 없어요.</p>
      {data?.nodes?.length > 0 && <p className="muted">노드: {data.nodes.map(nodeText).join(' · ')}</p>}
      {error && <p className="error">{error}</p>}
      {msg && <p className="muted">{msg}</p>}
      {!data ? <p>불러오는 중…</p> : items.length === 0 ? <p>진행 중인 방이 없어요.</p> : (
        <table>
          <thead><tr><th>방</th><th>모드</th><th>단계</th><th>사람/봇 · 생존</th><th>경과</th><th>안전 구역</th><th><Term k="tick" /></th><th /></tr></thead>
          <tbody>
            {items.map((m) => (
              <MatchRow key={m.id} m={m} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)}
                api={api} onEnded={(text) => { setMsg(text); load(); }} />
            ))}
          </tbody>
        </table>
      )}
      <DurationReport api={api} />
    </section>
  );
}

// 한 판 길이 (2장 B-4): 60초 칸 막대 + 목표 8~12분 띠 + p50/p90 + 인원별 · 끝난 이유별 표. 수치는 전부 서버(DB)가 만든다.
function DurationReport({ api }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.durations(DURATION_DAYS).then(setReport).catch((e) => setError(e?.message || '한 판 길이를 불러오지 못했어요.'));
  }, [api]);
  const bars = useMemo(() => durationBars(report), [report]);
  const reasons = useMemo(() => endReasonRows(report?.byEndReason), [report]);
  return (
    <div>
      <h3>한 판 길이 (최근 {report?.days || DURATION_DAYS}일)</h3>
      {error && <p className="error">{error}</p>}
      {!report ? (!error && <p>불러오는 중…</p>) : (
        <>
          <p>
            일반 판 <b>{report.matches}</b>판{report.estimated ? ` (그중 ${report.estimated}판은 예전 기록이라 생존 시간으로 추정)` : ''}
            {' · '}p50 <b>{durationText(report.p50Sec)}</b> · p90 <b>{durationText(report.p90Sec)}</b>
            {' · '}목표 {durationText(report.target?.minSec)}~{durationText(report.target?.maxSec)}
          </p>
          <p className="muted">지금 규칙은 안전 구역이 {durationText(report.zoneCloseSec)}에 다 닫혀 그때가 최대예요. 색칠한 줄이 목표 띠.</p>
          {report.matches === 0 ? <p className="muted">아직 기록이 없어요.</p> : (
            <div className="bars">
              {bars.map((b) => (
                <div key={b.key} className={`bar-row${b.inTarget ? ' target' : ''}`}>
                  <span className="bar-label">{b.label}{b.inTarget ? ' · 목표' : ''}</span>
                  <span className="bar" style={{ width: `${b.widthPct}%` }} />
                  <span className="bar-value">{b.count}판{b.marks.length ? ` · ${b.marks.join('/')}` : ''}</span>
                </div>
              ))}
            </div>
          )}
          <table>
            <thead><tr><th>사람 수</th><th>판</th><th><Term k="p50" /></th></tr></thead>
            <tbody>
              {(report.byHumans || []).map((g) => (
                <tr key={g.group}><td>{g.group}명</td><td>{g.matches}</td><td>{durationText(g.p50Sec)}</td></tr>
              ))}
            </tbody>
          </table>
          <table>
            <thead><tr><th>끝난 이유 (취소 · 중단 포함)</th><th>판</th><th>비율</th></tr></thead>
            <tbody>
              {reasons.length === 0 ? <tr><td colSpan={3}>기록 없음</td></tr> : reasons.map((r) => (
                <tr key={r.reason}><td>{r.label}</td><td>{r.count}</td><td>{r.pct}%</td></tr>
              ))}
            </tbody>
          </table>
          <p className="muted">봇 연습판 {report.practice?.matches ?? 0}판 · p50 {durationText(report.practice?.p50Sec)}</p>
        </>
      )}
    </div>
  );
}

function MatchRow({ m, open, onToggle, api, onEnded }) {
  const [ending, setEnding] = useState(false);
  return (
    <>
      <tr className={m.adminEnd ? 'warn' : undefined} onClick={onToggle} style={{ cursor: 'pointer' }}>
        <td><code title={m.id}>{m.id.slice(0, 8)}</code> {m.roomName}{m.node ? <small> · {m.node}</small> : null}</td>
        <td>{modeLabel(m)}</td>
        <td>{phaseLabel(m.phase)}{m.adminEnd ? <small> (강제 종료)</small> : null}</td>
        <td>{m.humans}/{m.bots} · 생존 {m.alive} · 연결 {m.connected}{m.left ? ` · 나감 ${m.left}` : ''}</td>
        <td>{clock(m.elapsedSec)} / {clock(m.limitSec)}</td>
        <td><small>{zoneText(m.zone)}</small></td>
        <td><small>{tickText(m.tick)}</small></td>
        <td>
          {m.phase !== 'finished' && (
            <button type="button" className="danger" onClick={(e) => { e.stopPropagation(); setEnding(true); }}>강제 종료</button>
          )}
        </td>
      </tr>
      {open && <tr><td colSpan={8}><MatchDetail id={m.id} api={api} /></td></tr>}
      {ending && <tr><td colSpan={8}><EndForm m={m} api={api} onClose={() => setEnding(false)} onDone={(text) => { setEnding(false); onEnded(text); }} /></td></tr>}
    </>
  );
}

function MatchDetail({ id, api }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.detail(id).then(setDetail).catch((e) => setError(e?.message || '상세를 불러오지 못했어요.'));
  }, [api, id]);
  if (error) return <p className="error">{error}</p>;
  if (!detail) return <p>불러오는 중…</p>;
  return (
    <div>
      {detail.adminEnd && <p className="error">강제 종료: {detail.adminEnd.reason} (이전 단계 {phaseLabel(detail.adminEnd.phaseBefore)})</p>}
      <table>
        <thead><tr><th>이름</th><th>팀</th><th>상태</th><th>체력</th><th>처치/피해</th><th>순위</th><th>마지막 입력</th></tr></thead>
        <tbody>
          {(detail.players || []).map((p) => (
            <tr key={p.playerId}>
              <td>{p.name}{p.bot ? ' (봇)' : ''}</td>
              <td>{p.team || '-'}</td>
              <td>{p.left ? '나감' : !p.alive ? '탈락' : p.connected ? '연결' : `끊김 (${Math.ceil((p.reconnectMs || 0) / 1000)}초 남음)`}{p.ready ? ' · 준비' : ''}</td>
              <td>{Math.round(p.hp)}</td>
              <td>{p.kills}/{p.damage}</td>
              <td>{p.placement || '-'}</td>
              <td>{p.lastInputAgoMs == null ? '-' : `${Math.round(p.lastInputAgoMs / 100) / 10}초 전`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EndForm({ m, api, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // 메모는 선택 (작업지시 6번): 비우면 작업 이름 · 위험한 작업이라 최종 확인은 유지
  const ok = reason.trim() === '' || battleEndReason(reason) !== null;
  const submit = async (e) => {
    e.preventDefault();
    if (!ok || busy) return;
    if (!(await askConfirm(`${m.roomName} (${phaseLabel(m.phase)}) 경기를 강제 종료할까요? 기록 · 경험치가 남지 않아요.`, { danger: true, twice: true, confirmText: '강제 종료' }))) return;
    setBusy(true);
    api.end(m.id, battleEndReason(reason) ?? '관리자 강제 종료')
      .then((r) => onDone(endResultText(r)))
      .catch((err) => { setError(err?.message || '강제 종료하지 못했어요.'); setBusy(false); });
  };
  return (
    <form onSubmit={submit} onClick={(e) => e.stopPropagation()}>
      <label>
        메모 (선택, {BATTLE_REASON_MAX}자까지 · 비우면 '관리자 강제 종료')
        <input value={reason} maxLength={BATTLE_REASON_MAX * 2} onChange={(e) => setReason(e.target.value)} autoFocus />
      </label>
      {error && <p className="error">{error}</p>}
      <button type="submit" className="danger" disabled={!ok || busy}>{busy ? '종료하는 중…' : '강제 종료'}</button>
      <button type="button" className="ghost" onClick={onClose} disabled={busy}>취소</button>
    </form>
  );
}
