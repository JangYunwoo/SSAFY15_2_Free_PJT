import { useCallback, useEffect, useState } from 'react';
import { adminReason } from './adminApi.js';
import { evidenceText, nyang } from './economyMetrics.js';

// 이상 거래 (13번 8장): 일 배치 결과 목록 + "확인함" (사유 2~500자, 감사 로그) + 원장 불일치 목록.

export default function EconomyAnomalies({ api }) {
  const [days, setDays] = useState(7);
  const [rule, setRule] = useState('');
  const [status, setStatus] = useState('open');
  const [data, setData] = useState(null);
  const [ledger, setLedger] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => {
    Promise.all([api.economyAnomalies({ days, rule: rule || undefined, status, limit: 200 }), api.economyLedgerCheck(100)])
      .then(([a, l]) => { setData(a); setLedger(l); setError(''); })
      .catch((e) => setError(e?.message || '요청에 실패했어요'));
  }, [api, days, rule, status]);
  useEffect(load, [load]);

  const ack = (id) => {
    const r = adminReason(reason);
    if (!r) { setError('확인 사유를 2~500자로 적어 주세요.'); return; }
    api.ackEconomyAnomaly(id, r).then(load).catch((e) => setError(e?.message || '확인에 실패했어요'));
  };

  return (
    <section>
      <div className="player-heading">
        <div><h2>이상 거래</h2><small>매일 05:10 배치 · 관리자 계정 제외 (원장 불일치는 모든 계정)</small></div>
        <label>기간 <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d}일</option>)}
        </select></label>
        <label>규칙 <select value={rule} onChange={(e) => setRule(e.target.value)}>
          <option value="">전체</option>
          {(data?.rules || []).map((r) => <option key={r.rule} value={r.rule}>{r.label}</option>)}
        </select></label>
        <label>상태 <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">확인 안 함</option><option value="all">전체</option>
        </select></label>
        <button type="button" className="ghost refresh" onClick={load}>새로고침</button>
      </div>
      {error && <p className="error">{error}</p>}
      {data && <>
        <p className="muted">
          확인 안 한 건: {Object.keys(data.openCounts).length === 0 ? '없음' : Object.entries(data.openCounts).map(([k, v]) => `${(data.rules.find((r) => r.rule === k) || {}).label || k} ${v}`).join(' · ')}
        </p>
        <div className="row"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="확인 사유 (예: 테스트 계정, 정상 플레이 확인)" maxLength={500} /></div>
        <div className="scroll-x"><table className="player-table">
          <thead><tr><th>날</th><th>규칙</th><th>계정</th><th>금액</th><th>근거</th><th>확인</th></tr></thead>
          <tbody>
            {data.items.length === 0 && <tr><td colSpan={6} className="muted">걸린 거래가 없어요.</td></tr>}
            {data.items.map((a) => (
              <tr key={a.id} className={a.acknowledgedAt ? '' : 'warn'}>
                <td>{a.day}</td><td>{a.ruleLabel}</td><td>{a.nickname} <small className="muted">{a.playerId.slice(0, 8)}</small></td>
                <td>{nyang(a.amount)}</td><td>{evidenceText(a.rule, a.evidence)}</td>
                <td>{a.acknowledgedAt ? <small className="muted">확인함 · {a.ackNote}</small>
                  : <button type="button" className="ghost" disabled={!adminReason(reason)} onClick={() => ack(a.id)}>확인함</button>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </>}
      {ledger && <>
        <h3>원장 불일치 (coin_balance ≠ Σ원장) {ledger.day ? `· ${ledger.day} 스냅샷` : ''}</h3>
        <p className={ledger.count > 0 ? 'error' : 'muted'}>{ledger.count > 0 ? `⚠ ${ledger.count}개 계정이 맞지 않아요.` : '모든 계정이 원장과 맞아요.'}</p>
        {ledger.items.length > 0 && <div className="scroll-x"><table className="player-table">
          <thead><tr><th>계정</th><th>잔액 − 원장</th><th>지금 잔액</th></tr></thead>
          <tbody>{ledger.items.map((r) => (
            <tr key={r.playerId}><td>{r.nickname} <small className="muted">{r.playerId.slice(0, 8)}</small></td><td>{nyang(r.gap)}</td><td>{nyang(r.balanceNow)}</td></tr>
          ))}</tbody>
        </table></div>}
      </>}
    </section>
  );
}
