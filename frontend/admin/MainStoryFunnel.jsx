import { useCallback, useEffect, useState } from 'react';
import Term from './Term.jsx';
import { placeName, storyStep } from './adminWords.js';

// 메인 스토리 이탈 퍼널: 최근 N일 시작자(관리자 제외)가 단계마다 몇 명 끝냈고, 지금 어디에 몇 명 머무는지.
// 완료 단계 코드와 현재 단계 코드는 이름이 다를 수 있어 표를 둘로 나눈다 (docs/designs/main-story-v2.md 0-9 S0)
const minutes = (m) => (m == null ? '-' : m >= 120 ? `${(m / 60).toFixed(1)}시간` : `${m}분`);
const pct = (r) => (r == null ? '-' : `${Math.round(r * 1000) / 10}%`);
const SEGMENTS = [['all', '전체'], ['new', '신규 계정'], ['existing', '기존 계정']];

// 기준선 지표 ↔ 운영 목표 (문종빈/1031 2번 작업 1단계). ok: 목표 충족 여부, 값이 없으면 판단 보류
function baselineRows(b, t) {
  if (!b || !t) return [];
  const within = (v, ok) => (v == null ? null : ok(v));
  return [
    ['프롤로그(1장) 완료 시간 중앙값', minutes(b.prologueMedianMinutes), `${t.prologueMaxMinutes}분 이하`,
      within(b.prologueMedianMinutes, (v) => v <= t.prologueMaxMinutes)],
    ['첫날 1막(2장) 진입률', pct(b.firstDayAct1Rate), `${pct(t.firstDayAct1Rate)} 이상`,
      within(b.firstDayAct1Rate, (v) => v >= t.firstDayAct1Rate)],
    ['본편 완료 기간 중앙값', b.completionMedianDays == null ? '-' : `${b.completionMedianDays}일`,
      `${t.completionMedianDaysMin}~${t.completionMedianDaysMax}일`,
      within(b.completionMedianDays, (v) => v >= t.completionMedianDaysMin && v <= t.completionMedianDaysMax)],
    ['14일 이전 완료 비율 (완료자 중)', pct(b.completedBefore14DaysRate), `${pct(t.completedBefore14DaysMaxRate)} 이하`,
      within(b.completedBefore14DaysRate, (v) => v <= t.completedBefore14DaysMaxRate)],
    ['하루 안에 완료한 비율 (시작자 중)', pct(b.completedWithinDayRate), '0%', within(b.completedWithinDayRate, (v) => v === 0)],
  ];
}

// 첫 세션 이탈: 스토리 시작 뒤 첫 접속이 끝날 때 마지막으로 끝낸 단계 · 마지막 장소 · 다시 왔는지
function FirstSessionExit({ fs }) {
  const back = (r) => (r.players ? `${Math.round((r.returned / r.players) * 100)}%` : '-');
  return <>
    <h3>첫 접속에서 어디까지 하고 나갔나요?</h3>
    <p className="muted">스토리를 시작한 뒤 처음 끝난 접속 {fs.players}명 · 접속 시간 중앙값 {minutes(fs.medianMinutes)} · 다시 접속 {back(fs)}</p>
    {fs.byLastStep.length === 0 ? <p>끝난 첫 접속이 아직 없어요.</p> : (
      <div className="scroll-x"><table className="player-table">
        <thead><tr><th>마지막으로 끝낸 단계</th><th>인원</th><th>비율</th><th>첫 접속 시간 (중앙값)</th><th>다시 접속</th></tr></thead>
        <tbody>
          {fs.byLastStep.map((s) => (
            <tr key={`${s.chapter}-${s.stepCode}`}>
              <td>{s.stepCode ? <>{s.chapter}장 · {storyStep(s.stepCode)} <code>{s.stepCode}</code></> : '첫 단계도 못 끝냄'}</td>
              <td>{s.players}</td><td>{fs.players ? `${Math.round((s.players / fs.players) * 100)}%` : '-'}</td>
              <td>{minutes(s.medianMinutes)}</td><td>{back(s)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    )}
    {fs.byLastPlace.length > 0 && <div className="scroll-x"><table className="player-table">
      <thead><tr><th>나가기 직전 장소</th><th>인원</th><th>다시 접속</th></tr></thead>
      <tbody>
        {fs.byLastPlace.map((p) => (
          <tr key={p.place || '-'}><td>{p.place ? placeName(p.place) : '기록 없음'}</td><td>{p.players}</td><td>{back(p)}</td></tr>
        ))}
      </tbody>
    </table></div>}
  </>;
}

export default function MainStoryFunnel({ api }) {
  const [days, setDays] = useState(30);
  const [segment, setSegment] = useState('all');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.mainStoryFunnel(days, segment)
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(e?.message || '요청에 실패했어요'));
  }, [api, days, segment]);
  useEffect(load, [load]);

  const total = data?.players.total || 0;
  const share = (n) => (total ? `${Math.round((n / total) * 100)}%` : '-');
  return (
    <section>
      <div className="player-heading">
        <div><h2>어디서 그만두나요? <small className="muted">메인 스토리 <Term k="퍼널" /></small></h2><small>최근 {days}일 안에 스토리를 시작한 유저 (관리자 제외)</small></div>
        <label>기간 <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d}일</option>)}
        </select></label>
        <label>계정 <select value={segment} onChange={(e) => setSegment(e.target.value)}>
          {SEGMENTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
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
        <h3>기준선 · 목표</h3>
        <div className="scroll-x"><table className="player-table">
          <thead><tr><th>지표</th><th>현재</th><th>목표</th><th>판정</th></tr></thead>
          <tbody>
            {baselineRows(data.baseline, data.targets).map(([label, now, goal, ok]) => (
              <tr key={label}><td>{label}</td><td>{now}</td><td>{goal}</td>
                <td>{ok == null ? '데이터 없음' : ok ? '충족' : '미달'}</td></tr>
            ))}
          </tbody>
        </table></div>
        {data.firstSession && <FirstSessionExit fs={data.firstSession} />}
        <h3>장별 요약</h3>
        <div className="scroll-x"><table className="player-table">
          <thead><tr><th>장</th><th>도달</th><th>완료</th><th>완료율</th><th>시작→장 완료 (중앙값)</th><th>머묾</th><th>7일+ 멈춤</th><th>머문 사람 보유 냥 (중앙값)</th></tr></thead>
          <tbody>
            {(data.chapters || []).map((c) => (
              <tr key={c.chapter}>
                <td>{c.chapter}</td><td>{c.reached}</td><td>{c.completed}</td>
                <td>{c.reached ? `${Math.round((c.completed / c.reached) * 100)}%` : '-'}</td>
                <td>{minutes(c.medianMinutesFromStart)}</td><td>{c.waiting}</td><td>{c.stalled}</td>
                <td>{c.medianBalance == null ? '-' : c.medianBalance.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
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
