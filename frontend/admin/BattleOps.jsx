import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../src/api/v1.js';
import {
  BATTLE_REASON_MAX, BATTLE_REFRESH_MS, battleEndReason, battleOpsApi, clock, endResultText, modeLabel, nodeText, phaseLabel, tickText, zoneText,
} from './battleOps.js';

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
          <thead><tr><th>방</th><th>모드</th><th>단계</th><th>사람/봇 · 생존</th><th>경과</th><th>안전 구역</th><th>tick</th><th /></tr></thead>
          <tbody>
            {items.map((m) => (
              <MatchRow key={m.id} m={m} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)}
                api={api} onEnded={(text) => { setMsg(text); load(); }} />
            ))}
          </tbody>
        </table>
      )}
    </section>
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
  const ok = battleEndReason(reason) !== null;
  const submit = (e) => {
    e.preventDefault();
    if (!ok || busy) return;
    if (!window.confirm(`${m.roomName} (${phaseLabel(m.phase)}) 경기를 강제 종료할까요? 기록 · 경험치가 남지 않아요.`)) return;
    setBusy(true);
    api.end(m.id, reason)
      .then((r) => onDone(endResultText(r)))
      .catch((err) => { setError(err?.message || '강제 종료하지 못했어요.'); setBusy(false); });
  };
  return (
    <form onSubmit={submit} onClick={(e) => e.stopPropagation()}>
      <label>
        강제 종료 사유 (2~{BATTLE_REASON_MAX}자, 감사 로그에 남아요)
        <input value={reason} maxLength={BATTLE_REASON_MAX * 2} onChange={(e) => setReason(e.target.value)} autoFocus />
      </label>
      {error && <p className="error">{error}</p>}
      <button type="submit" className="danger" disabled={!ok || busy}>{busy ? '종료하는 중…' : '강제 종료'}</button>
      <button type="button" className="ghost" onClick={onClose} disabled={busy}>취소</button>
    </form>
  );
}
