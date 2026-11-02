import { useCallback, useEffect, useState } from 'react';
import IncomeBalance from './IncomeBalance.jsx';
import EconomyFlows from './EconomyFlows.jsx';
import EconomyAnomalies from './EconomyAnomalies.jsx';
import { adminReason } from './adminApi.js';
import { ECONOMY_TABS, nyang, pct, verdictLabel } from './economyMetrics.js';
import Term from './Term.jsx';

// 경제 지표 탭 (13번 8장): 수입 밸런스 · 흐름 · 분포 · 구매 시간 · 이상 거래.
// 모두 매일 05:10 KST 일 스냅샷(economy_daily_snapshots)을 읽는다. "다시 계산" 은 사유를 남기고 지금 바로 만든다.

function Distribution({ api }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.economyDistribution().then(setD).catch((e) => setError(e?.message || '요청에 실패했어요')); }, [api]);
  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">불러오는 중…</p>;
  if (!d.day) return <p className="muted">아직 스냅샷이 없어요.</p>;
  const rows = [['잔액', d.balance], ['순자산', d.netWorth]];
  return (
    <section>
      <h2>보유 분포 <small className="muted">{d.day} 스냅샷 · 관리자 제외</small></h2>
      <div className="scroll-x"><table className="player-table">
        <thead><tr><th></th><th><Term k="p10" /></th><th><Term k="p50" /></th><th><Term k="p90" /></th><th><Term k="p99" /></th><th>최대</th><th>상위 1%</th><th>상위 10%</th><th><Term k="지니" /></th><th>합계</th><th>사람</th></tr></thead>
        <tbody>{rows.map(([label, m]) => (
          <tr key={label}><td>{label}</td><td>{nyang(m.p10)}</td><td>{nyang(m.p50)}</td><td>{nyang(m.p90)}</td><td>{nyang(m.p99)}</td>
            <td>{nyang(m.max)}</td><td>{pct(m.top1Share)}</td><td>{pct(m.top10Share)}</td><td>{m.gini == null ? '-' : Number(m.gini).toFixed(3)}</td>
            <td>{nyang(m.total)}</td><td>{m.count == null ? '-' : Number(m.count).toLocaleString('ko-KR')}</td></tr>
        ))}</tbody>
      </table></div>
      <h3>전체 통화량 (잔액 합계, 30일)</h3>
      <ul className="plain">{d.supply.map((s) => <li key={s.day}>{s.day} · {nyang(s.total)}</li>)}</ul>
    </section>
  );
}

function PurchaseTimes({ api }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.economyPurchaseTimes().then(setD).catch((e) => setError(e?.message || '요청에 실패했어요')); }, [api]);
  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">불러오는 중…</p>;
  const span = (q, unit) => (q?.p50 == null ? '-' : `${q.p25} / ${q.p50} / ${q.p75}${unit}`);
  return (
    <section>
      <h2>구매 시간 <small className="muted">{d.day ? `${d.day} 스냅샷` : '스냅샷 없음'} · 처음 산 순간까지 플레이 시간 · 활동일 (p25 / p50 / p75)</small></h2>
      <div className="scroll-x"><table className="player-table">
        <thead><tr><th>목표</th><th>사람</th><th>활동 시간</th><th>활동일</th><th>목표 (일반 사용자)</th><th>판정</th></tr></thead>
        <tbody>{d.milestones.map((m) => {
          const [text, cls] = verdictLabel(m.verdict);
          return (
            <tr key={m.key}><td>{m.label}</td><td>{m.count}</td><td>{span(m.hours, '시간')}</td><td>{span(m.days, '일')}</td>
              <td>{m.target.daysMin}~{m.target.daysMax}일차 (±{m.target.tolerance}) · {m.target.hoursMin}~{m.target.hoursMax}시간</td>
              <td><span className={`ops-badge ${cls}`}>{text}</span></td></tr>
          );
        })}</tbody>
      </table></div>
    </section>
  );
}

export default function EconomyMetrics({ api }) {
  const [tab, setTab] = useState('flows');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [version, setVersion] = useState(0); // 다시 계산 뒤 아래 화면을 새로 읽게
  const rebuild = useCallback(() => {
    const r = adminReason(reason);
    if (!r) { setNote('사유를 2~500자로 적어 주세요.'); return; }
    setNote('계산 중…');
    api.rebuildEconomySnapshot(null, r)
      .then((res) => { setNote(`${res.day} 다시 계산 · ${res.rows}행 · 이상 거래 ${res.anomalies}건`); setVersion((v) => v + 1); })
      .catch((e) => setNote(e?.message || '다시 계산에 실패했어요'));
  }, [api, reason]);

  return (
    <div>
      <div className="account-tabs" role="tablist">
        {ECONOMY_TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab !== 'income' && (
        <div className="row">
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="다시 계산 사유 (어제 게임 하루, 감사 로그)" maxLength={500} />
          <button type="button" className="ghost" disabled={!adminReason(reason)} onClick={rebuild}>어제 스냅샷 다시 계산</button>
          {note && <span className="muted">{note}</span>}
        </div>
      )}
      <div key={version}>
        {tab === 'income' && <IncomeBalance api={api} />}
        {tab === 'flows' && <EconomyFlows api={api} />}
        {tab === 'distribution' && <Distribution api={api} />}
        {tab === 'purchase' && <PurchaseTimes api={api} />}
        {tab === 'anomalies' && <EconomyAnomalies api={api} />}
      </div>
    </div>
  );
}
