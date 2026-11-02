import { useCallback, useEffect, useState } from 'react';
import Term from './Term.jsx';

// 경제 밸런스 (문종빈/1031 2번 작업 4단계): 콘텐츠별 수입원 표(설계 목표)와 실제 시간당 순수입 p50 · p90.
// 한 콘텐츠의 p50 이 전체 p50 중앙값의 2배를 넘으면 조정 대상으로 표시한다. 카지노는 수입원이 아니다.
const num = (v) => (v == null ? '-' : Number(v).toLocaleString());

export default function IncomeBalance({ api }) {
  const [days, setDays] = useState(14);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.economyIncome(days)
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(e?.message || '요청에 실패했어요'));
  }, [api, days]);
  useEffect(load, [load]);

  return (
    <section>
      <div className="player-heading">
        <div><h2>경제 밸런스</h2><small>콘텐츠별 시간당 순수입 (플레이어 · 1시간 칸 합계, 관리자 제외)</small></div>
        <label>기간 <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[1, 7, 14, 30].map((d) => <option key={d} value={d}>{d}일</option>)}
        </select></label>
        <button type="button" className="ghost refresh" onClick={load}>새로고침</button>
      </div>
      {error && <p className="error">{error}</p>}
      {data && <>
        <p className="muted">전체 p50 중앙값: {num(data.medianP50)}냥 · 2배({num(data.medianP50 == null ? null : data.medianP50 * 2)}냥) 초과면 조정</p>
        <div className="scroll-x"><table className="player-table">
          <thead><tr>
            <th>수입원</th><th>구간</th><th>목표 순수입/시간</th><th>실제 <Term k="p50" /></th><th>실제 <Term k="p90" /></th><th>표본(시간 · 명)</th>
            <th>평균 지급률</th><th>하루 한도</th><th>반복 감소</th><th>판정</th>
          </tr></thead>
          <tbody>
            {data.sources.map((s) => (
              <tr key={s.key}>
                <td>{s.label}</td><td>{s.stage}</td><td>{s.countsAsIncome ? num(s.targetHourlyNet) : '수입 아님'}</td>
                <td>{num(s.observed?.p50)}</td><td>{num(s.observed?.p90)}</td>
                <td>{s.observed ? `${s.observed.hours} · ${s.observed.players}` : '-'}</td>
                <td>{s.observed ? `${s.observed.avgFatiguePct}%` : '-'}</td>
                <td>{s.dailyCap}</td><td>{s.fatigue ? '적용' : '-'}</td>
                <td>{s.overMedian ? '⚠ 중앙값 2배 초과' : s.observed ? '정상' : '데이터 없음'}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </>}
    </section>
  );
}
