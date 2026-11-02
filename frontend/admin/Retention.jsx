import { useEffect, useState } from 'react';
import Term from './Term.jsx';
import Ga4Summary from './Ga4Summary.jsx';
import { RETENTION_GOAL, addDays, compare, pct, retentionSummary, verdict } from './retention.js';

// 다시 온 사람 (리텐션): 처음 온 사람이 다음 날 · 7일 뒤에 다시 왔나. 우리 DB(접속 기록) 기준이라 광고 차단기에도 빠지지 않는다.
//  아래 "개선 전 · 후 비교"로 날짜 하나를 기준으로 앞뒤 기간을 나눠 본다 (예: 패치한 날).
const why = (e) => e?.message || '요청에 실패했어요';
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10); // 한국 날짜

export default function Retention({ api }) {
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [pivot, setPivot] = useState(() => addDays(today(), -7));
  const [split, setSplit] = useState(null);

  useEffect(() => {
    const to = addDays(today(), -1);
    setRows(null); setError('');
    api.daily(addDays(to, -(days - 1)), to).then((r) => setRows(r.days)).catch((e) => setError(why(e)));
  }, [api, days]);

  // 기준 날 앞 14일 vs 뒤 14일 (그날 포함은 '뒤')
  const runCompare = (e) => {
    e?.preventDefault();
    setSplit(null);
    const end = addDays(today(), -1);
    Promise.all([api.daily(addDays(pivot, -14), addDays(pivot, -1)), api.daily(pivot, end < addDays(pivot, 13) ? end : addDays(pivot, 13))])
      .then(([a, b]) => setSplit({ before: retentionSummary(a.days), after: retentionSummary(b.days) }))
      .catch((err) => setError(why(err)));
  };

  const sum = rows ? retentionSummary(rows) : null;
  const v1 = verdict(sum?.d1, RETENTION_GOAL.d1), v7 = verdict(sum?.d7, RETENTION_GOAL.d7);
  const diff = split ? compare(split.before, split.after) : null;
  const sign = (n) => (n == null ? '-' : `${n > 0 ? '+' : ''}${n}%p`);
  return (
    <section>
      <p className="muted">처음 들어온 사람이 다음 날(<Term k="D1" />) · 7일 뒤(<Term k="D7" />)에 다시 왔는지 봐요. 게임이 재밌는지 가장 잘 보여 주는 숫자예요.</p>
      <div className="row">
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="기간">
          {[14, 30, 90].map((d) => <option key={d} value={d}>최근 {d}일 가입자</option>)}
        </select>
      </div>
      {error && <p className="error">{error}</p>}
      {!rows && !error && <p className="muted">불러오는 중…</p>}
      {sum && (
        <div className="tiles">
          <div className="tile"><b>{sum.signups.toLocaleString('ko-KR')}</b><span>새로 온 사람</span></div>
          <div className={`tile ${v1.tone}`}><b>{pct(sum.d1)}</b><span>다음 날 다시 온 사람 · 목표 {pct(RETENTION_GOAL.d1)} · {v1.text}</span></div>
          <div className={`tile ${v7.tone}`}><b>{pct(sum.d7)}</b><span>7일 뒤 다시 온 사람 · 목표 {pct(RETENTION_GOAL.d7)} · {v7.text}</span></div>
        </div>
      )}

      <h3>개선 전 · 후 비교</h3>
      <form className="row" onSubmit={runCompare}>
        <label className="check">바꾼 날 <input type="date" value={pivot} onChange={(e) => setPivot(e.target.value)} /></label>
        <button type="submit">앞뒤 14일 비교</button>
      </form>
      {split && (
        <table>
          <thead><tr><th /><th>새로 온 사람</th><th>다음 날 다시 옴</th><th>7일 뒤 다시 옴</th></tr></thead>
          <tbody>
            <tr><td>바꾸기 전 14일</td><td>{split.before.signups}</td><td>{pct(split.before.d1)}</td><td>{pct(split.before.d7)}</td></tr>
            <tr><td>바꾼 뒤</td><td>{split.after.signups}</td><td>{pct(split.after.d1)}</td><td>{pct(split.after.d7)}</td></tr>
            <tr><td><b>차이</b></td><td /><td><b>{sign(diff.d1)}</b></td><td><b>{sign(diff.d7)}</b></td></tr>
          </tbody>
        </table>
      )}

      {rows && rows.length > 0 && (
        <>
          <h3>날짜별</h3>
          <table>
            <thead><tr><th>가입한 날</th><th>새로 온 사람</th><th>다음 날 다시 옴</th><th>7일 뒤 다시 옴</th></tr></thead>
            <tbody>
              {[...rows].reverse().map((d) => (
                <tr key={d.day}><td>{d.day}</td><td>{d.newSignups}</td><td>{pct(d.d1Retention)}</td><td>{pct(d.d7Retention)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="muted">숫자는 매일 00:05 에 어제까지 다시 계산해요. '-' 는 아직 그날이 안 지났거나 가입자가 없는 날이에요.</p>
        </>
      )}
      <Ga4Summary />
    </section>
  );
}
