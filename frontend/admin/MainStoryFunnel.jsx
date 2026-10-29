import { useCallback, useEffect, useState } from 'react';

// 메인 스토리 이탈 퍼널: 최근 N일 시작자(관리자 제외)가 단계마다 몇 명 끝냈고, 지금 어디에 몇 명 머무는지.
// 완료 단계 코드와 현재 단계 코드는 이름이 다를 수 있어 표를 둘로 나눈다 (docs/designs/main-story-v2.md 0-9 S0)
const minutes = (m) => (m >= 120 ? `${(m / 60).toFixed(1)}시간` : `${m}분`);

export default function MainStoryFunnel({ api }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.mainStoryFunnel(days)
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(e?.message || '요청에 실패했어요'));
  }, [api, days]);
  useEffect(load, [load]);

  const total = data?.players.total || 0;
  const share = (n) => (total ? `${Math.round((n / total) * 100)}%` : '-');
  return (
    <section>
      <div className="player-heading">
        <div><h2>메인 스토리 퍼널</h2><small>최근 {days}일 안에 스토리를 시작한 유저 (관리자 제외)</small></div>
        <label>기간 <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d}일</option>)}
        </select></label>
        <button type="button" className="ghost refresh" onClick={load}>새로고침</button>
      </div>
      {error && <p className="error">{error}</p>}
      {data && <div className="player-summary" aria-live="polite">
        <div><b>{total}</b><span>시작</span></div>
        <div><b>{data.players.active}</b><span>진행 중</span></div>
        <div><b>{data.players.paused}</b><span>쉬는 중</span></div>
        <div><b>{data.players.completed}</b><span>완료 <small>{share(data.players.completed)}</small></span></div>
      </div>}
      {data && <>
        <h3>단계별 완료</h3>
        {data.steps.length === 0 ? <p>완료 기록이 없어요.</p> : (
          <div className="scroll-x"><table className="player-table">
            <thead><tr><th>장</th><th>단계</th><th>완료</th><th>시작 대비</th><th>걸린 시간 (중앙값)</th></tr></thead>
            <tbody>
              {data.steps.map((s) => (
                <tr key={`${s.chapter}-${s.stepCode}`}>
                  <td>{s.chapter}</td><td><code>{s.stepCode}</code></td><td>{s.players}</td>
                  <td>{share(s.players)}</td><td>{minutes(s.medianMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <h3>지금 머문 단계</h3>
        {data.waiting.length === 0 ? <p>모두 완료했어요.</p> : (
          <div className="scroll-x"><table className="player-table">
            <thead><tr><th>장</th><th>단계</th><th>인원</th><th>마지막 진행 후 (중앙값)</th></tr></thead>
            <tbody>
              {data.waiting.map((s) => (
                <tr key={`${s.chapter}-${s.stepCode}`}>
                  <td>{s.chapter}</td><td><code>{s.stepCode}</code></td><td>{s.players}</td><td>{minutes(s.medianIdleMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </>}
    </section>
  );
}
