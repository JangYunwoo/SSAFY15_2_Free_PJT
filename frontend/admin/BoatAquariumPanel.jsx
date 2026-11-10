import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { BOAT_AQUARIUM_ACTION, BOAT_AQUARIUM_STATS, eventRows } from './boatAquariumAdmin.js';

// 보트 · 수족관 관측 (읽기 전용): 만든 보트 · 띄운 보트 · 놓인 수족관 · 수족관 물고기 · 24시간 실패/중복 요청 · 최근 기록
//  GET /api/v1/admin/fishing/boat-aquarium (BoatAquariumAdminController)
export default function BoatAquariumPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    call('GET', '/admin/fishing/boat-aquarium').then((d) => { setData(d); setError(''); }).catch((e) => setError(e?.message || '불러오지 못했어요'));
  }, []);
  useEffect(load, [load]);

  return (
    <>
      <h3>보트 · 수족관 <button type="button" className="ghost refresh" onClick={load}>새로고침</button></h3>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">불러오는 중…</p>}
      {data && (
        <>
          <div className="scroll-x"><table className="player-table">
            <tbody>{BOAT_AQUARIUM_STATS.map(([k, label]) => <tr key={k}><th>{label}</th><td>{Number(data[k] ?? 0).toLocaleString()}</td></tr>)}</tbody>
          </table></div>
          <h4>24시간 실패 · 중복 요청</h4>
          {data.events24h?.length ? (
            <div className="scroll-x"><table className="player-table">
              <thead><tr><th>동작</th><th>결과</th><th>사유</th><th>횟수</th></tr></thead>
              <tbody>{eventRows(data.events24h).map((r) => <tr key={`${r.action}-${r.outcome}-${r.code}`}><td>{r.actionLabel}</td><td>{r.outcomeLabel}</td><td>{r.code || '-'}</td><td>{r.count}</td></tr>)}</tbody>
            </table></div>
          ) : <p className="muted">24시간 동안 실패 · 중복 요청이 없어요.</p>}
          {data.recent?.length > 0 && (
            <details><summary>최근 기록 {data.recent.length}건</summary>
              <ul className="muted">{data.recent.map((r, i) => <li key={i}>{new Date(r.at).toLocaleString()} · {r.nickname || '?'} · {BOAT_AQUARIUM_ACTION[r.action] || r.action} · {r.outcome === 'DUPLICATE' ? '중복' : '실패'}{r.code ? ` (${r.code})` : ''}</li>)}</ul>
            </details>
          )}
        </>
      )}
    </>
  );
}
