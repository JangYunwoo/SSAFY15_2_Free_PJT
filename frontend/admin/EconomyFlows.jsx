import { useCallback, useEffect, useState } from 'react';
import { DAY_CHOICES, groupLabel, nyang, ratioLevel } from './economyMetrics.js';

// 경제 흐름 (13번 8장): 게임 하루(05:00 KST)별 생성 · 소각 · 순증, 생성/소각 7일 이동 비율, 사유별 합계, 수입원별 합계.
// 플레이어 간 이동(마켓 · 디자인)은 생성이 아니라 차액(수수료)만 소각. 카지노는 수입이 아니라 따로 보여 준다.

export default function EconomyFlows({ api }) {
  const [days, setDays] = useState(14);
  const [source, setSource] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.economyFlows(days, source || undefined)
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(e?.message || '요청에 실패했어요'));
  }, [api, days, source]);
  useEffect(load, [load]);

  const series = data?.series || [];
  const max = Math.max(1, ...series.map((r) => Math.max(r.created, r.burned)));
  return (
    <section>
      <div className="player-heading">
        <div><h2>경제 흐름</h2><small>{data?.to ? `${data.from} ~ ${data.to} (일 스냅샷)` : '스냅샷 없음'} · 관리자 계정 제외</small></div>
        <label>기간 <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {DAY_CHOICES.map((d) => <option key={d} value={d}>{d}일</option>)}
        </select></label>
        <label>사유 · 수입원 <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">전체</option>
          {(data?.reasons || []).map((r) => <option key={r.reason} value={r.reason}>{r.reason}</option>)}
          {(data?.sources || []).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select></label>
        <button type="button" className="ghost refresh" onClick={load}>새로고침</button>
      </div>
      {error && <p className="error">{error}</p>}
      {data && !data.to && <p className="muted">아직 스냅샷이 없어요. 매일 05:10 에 만들어져요 (위 "다시 계산" 으로 지금 만들 수 있어요).</p>}
      {series.length > 0 && <>
        <div className="scroll-x"><table className="player-table">
          <thead><tr>
            <th>날</th><th>생성</th><th>소각</th><th>순증</th><th>수입원 합계</th><th>이동 수수료</th><th>카지노 순</th><th>생성/소각 7일</th>
            {source && <><th>{source} +</th><th>{source} −</th></>}
          </tr></thead>
          <tbody>
            {series.map((r) => (
              <tr key={r.day}>
                <td>{r.day}</td>
                <td><span className="bar" style={{ display: 'inline-block', width: `${(r.created / max) * 80}px`, height: 6, background: 'var(--good)' }} /> {nyang(r.created)}</td>
                <td><span className="bar" style={{ display: 'inline-block', width: `${(r.burned / max) * 80}px`, height: 6, background: 'var(--bad)' }} /> {nyang(r.burned)}</td>
                <td>{nyang(r.net)}</td><td>{nyang(r.income)}</td><td>{nyang(r.transferFee)}</td><td>{nyang(r.casinoNet)}</td>
                <td><span className={`ops-badge ${ratioLevel(r.ratio7)}`}>{r.ratio7 ?? '-'}</span></td>
                {source && <><td>{nyang(r.sourceIn)}</td><td>{nyang(r.sourceOut)}</td></>}
              </tr>
            ))}
          </tbody>
        </table></div>
        <div className="split">
          <div className="scroll-x"><h3>사유별 합계</h3><table className="player-table">
            <thead><tr><th>사유</th><th>구분</th><th>+</th><th>−</th><th>순</th></tr></thead>
            <tbody>{data.reasons.map((r) => (
              <tr key={r.reason}><td>{r.reason}</td><td>{groupLabel(r.group)}</td><td>{nyang(r.in)}</td><td>{nyang(r.out)}</td><td>{nyang(r.net)}</td></tr>
            ))}</tbody>
          </table></div>
          <div className="scroll-x"><h3>수입원별 합계 (income_events)</h3><table className="player-table">
            <thead><tr><th>수입원</th><th>지급</th><th>비고</th></tr></thead>
            <tbody>{data.sources.map((s) => (
              <tr key={s.key}><td>{s.label}</td><td>{nyang(s.paid)}</td><td>{s.countsAsIncome ? '' : '수입 아님 (합계에서 뺌)'}</td></tr>
            ))}</tbody>
          </table></div>
        </div>
      </>}
    </section>
  );
}
