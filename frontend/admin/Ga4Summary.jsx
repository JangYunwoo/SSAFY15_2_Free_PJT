import { useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';

// 구글 애널리틱스(GA4) 숫자를 관리자 화면에서 바로: 방문 · 신규 · 다시 온 사람 · 세션 · 체류.
//  광고 차단기를 쓰는 사람은 빠져서 우리 DB 숫자보다 조금 적게 나와요. 연결 전이면 안내만 보인다.
const pct = (r) => (r == null ? '-' : `${Math.round(Number(r) * 1000) / 10}%`);
const minSec = (s) => (s == null ? '-' : `${Math.floor(s / 60)}분 ${String(Math.round(s % 60)).padStart(2, '0')}초`);

export default function Ga4Summary() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setData(null); setError('');
    call('GET', `/admin/ga4/summary?days=${days}`).then(setData).catch((e) => setError(e?.message || '불러오지 못했어요'));
  }, [days]);
  const t = data?.totals;
  return (
    <div className="card inner">
      <div className="row">
        <h3 style={{ margin: 0 }}>구글 애널리틱스</h3>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="기간">
          {[7, 30, 90].map((d) => <option key={d} value={d}>최근 {d}일</option>)}
        </select>
        <small className="muted">광고 차단기를 쓰는 사람은 빠져요 · 10분마다 새로</small>
      </div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">불러오는 중…</p>}
      {data && !data.enabled && <p className="muted">{data.message}</p>}
      {t && (
        <>
          <div className="tiles">
            <div className="tile"><b>{t.activeUsers.toLocaleString('ko-KR')}</b><span>방문한 사람</span></div>
            <div className="tile"><b>{t.newUsers.toLocaleString('ko-KR')}</b><span>처음 온 사람</span></div>
            <div className="tile"><b>{t.returningUsers.toLocaleString('ko-KR')}</b><span>다시 온 사람 ({pct(t.returningRate)})</span></div>
            <div className="tile"><b>{minSec(t.avgSessionSec)}</b><span>한 번 들어와서 머문 시간</span></div>
          </div>
          <table>
            <thead><tr><th>날짜</th><th>방문</th><th>처음 옴</th><th>다시 옴</th><th>세션</th><th>머문 시간</th></tr></thead>
            <tbody>
              {[...data.days].reverse().map((d) => (
                <tr key={d.day}><td>{d.day}</td><td>{d.activeUsers}</td><td>{d.newUsers}</td><td>{d.returningUsers}</td><td>{d.sessions}</td><td>{minSec(d.avgSessionSec)}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
