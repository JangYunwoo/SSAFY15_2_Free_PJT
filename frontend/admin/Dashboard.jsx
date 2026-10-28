import { useCallback, useEffect, useState } from 'react';
import { dashboardInsights, linePath } from './adminApi.js';

// ============================================================
//  대시보드 (F-6): 지금 접속 · 오늘 · 7일 · 동접 24시간 · 인기 · 서버
//  그래프는 라이브러리 없이 SVG (꺾은선 · 막대)
// ============================================================

const minutes = (sec) => `${Math.round((sec || 0) / 60)}분`;
const pct = (r) => (r == null ? '-' : `${Math.round(Number(r) * 1000) / 10}%`);
const PLACE_LABEL = { WORLD: '섬 바깥', BOAT: '배', TRAIN: '기차', TOUR: '관광', SHOP: '가게', SPACE: '내 공간', MINI: '미니게임', RACE: '레이스', OTHER: '기타' };
const placeName = (key) => {
  const [kind, ...rest] = String(key).split(':');
  return `${PLACE_LABEL[kind] || kind}${rest.length ? ` · ${rest.join(':')}` : ''}`;
};
const bytes = (n) => (n == null ? '재는 중…' : n > 1e6 ? `${(n / 1e6).toFixed(2)}MB/s` : `${(n / 1e3).toFixed(1)}KB/s`);

function Line({ values, labels, height = 120 }) {
  const width = 600;
  if (!values.length) return <p className="muted">아직 기록이 없어요.</p>;
  const max = Math.max(1, ...values);
  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`최대 ${max}`}>
      <path d={linePath(values, width, height, 4)} fill="none" stroke="currentColor" strokeWidth="2" />
      <text x="4" y="12" fontSize="11" fill="currentColor">{max}</text>
      {labels && <text x="4" y={height - 4} fontSize="10" fill="currentColor">{labels[0]}</text>}
      {labels && <text x={width - 4} y={height - 4} fontSize="10" fill="currentColor" textAnchor="end">{labels[labels.length - 1]}</text>}
    </svg>
  );
}

function Bars({ rows, value, label, unit = '' }) {
  if (!rows.length) return <p className="muted">아직 기록이 없어요.</p>;
  const max = Math.max(1, ...rows.map((r) => Number(r[value]) || 0));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div key={r.key} className="bar-row">
          <span className="bar-label">{label(r)}</span>
          <span className="bar" style={{ width: `${Math.max(2, ((Number(r[value]) || 0) / max) * 100)}%` }} />
          <span className="bar-value">{Number(r[value]).toLocaleString('ko-KR')}{unit}</span>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard({ api, onOpenTab }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    api.dashboard().then(setD).catch((e) => setError(e?.message || '불러오지 못했어요'));
  }, [api]);
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">불러오는 중…</p>;
  const t = d.today;
  const s = d.server || {};
  const days = d.days || [];
  const insights = dashboardInsights(d);
  return (
    <section>
      <div className="row"><button type="button" className="ghost" onClick={load}>새로고침</button><span className="muted">30초마다 저절로 · {new Date(d.checkedAt).toLocaleTimeString('ko-KR')}</span></div>
      <div className="operator-head">
        <div><h2>지금 확인할 것</h2><p className="muted">숫자 뜻과 다음 행동을 한곳에서 확인해요.</p></div>
        <div className="quick-actions" aria-label="빠른 작업">
          <button type="button" onClick={() => onOpenTab('players')}>유저 찾고 보상 지급</button>
          <button type="button" onClick={() => onOpenTab('campaigns')}>여러 명 보상</button>
          <button type="button" className="ghost" onClick={() => onOpenTab('reports')}>신고 처리</button>
          <button type="button" className="ghost" onClick={() => onOpenTab('qa')}>버그·의견</button>
        </div>
      </div>
      <div className="insight-grid">
        {insights.map((item, index) => (
          <article className={`insight ${item.tone}`} key={`${item.title}-${index}`}>
            <strong>{item.title}</strong><span>{item.detail}</span>
            {item.tab && <button type="button" className="link" onClick={() => onOpenTab(item.tab)}>{item.action}</button>}
          </article>
        ))}
      </div>

      <h2>오늘 핵심 숫자</h2>
      <div className="tiles">
        <div className="tile"><b>{d.live.online}</b><span>지금 접속 (회원 {d.live.members} · 손님 {d.live.guests})</span></div>
        <div className="tile"><b>{t.dauMembers}</b><span>오늘 DAU 회원 (손님 약 {t.dauGuests})</span></div>
        <div className="tile"><b>{t.newSignups}</b><span>오늘 가입</span></div>
        <div className="tile"><b>{minutes(t.avgSessionSec)}</b><span>평균 체류 (중앙 {minutes(t.medianSessionSec)})</span></div>
        <div className="tile"><b>{d.open.playerReports}</b><span>열린 신고</span></div>
        <div className="tile"><b>{d.open.tickets}</b><span>처리 중 버그 · 의견</span></div>
      </div>

      <h3>동시 접속 (24시간, 10분 최대)</h3>
      <Line values={d.ccu24h.map((x) => x.online)} labels={d.ccu24h.map((x) => new Date(x.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))} />

      <h3>최근 7일</h3>
      <table>
        <thead><tr><th>날짜</th><th>DAU 회원</th><th>손님</th><th>가입</th><th>최대 동접</th><th>세션</th><th>평균 체류</th><th>D1</th><th>D7</th></tr></thead>
        <tbody>
          {days.map((x) => (
            <tr key={x.day}><td>{x.day}</td><td>{x.dauMembers}</td><td>{x.dauGuests}</td><td>{x.newSignups}</td><td>{x.peakCcu}</td><td>{x.sessions}</td><td>{minutes(x.avgSessionSec)}</td><td>{pct(x.d1Retention)}</td><td>{pct(x.d7Retention)}</td></tr>
          ))}
        </tbody>
      </table>
      <Line values={days.map((x) => x.dauMembers)} labels={days.map((x) => x.day.slice(5))} height={80} />

      <div className="split">
        <div>
          <h3>장소 인기 (7일 체류 분)</h3>
          <Bars rows={d.popularity.places} value="minutes" unit="분" label={(r) => placeName(r.key)} />
        </div>
        <div>
          <h3>미니게임 인기 (7일 판 수)</h3>
          <Bars rows={d.popularity.minigames} value="runs" unit="판" label={(r) => r.key} />
        </div>
      </div>

      <h3>지금 어디에</h3>
      <p className="muted">{Object.entries(d.live.byPlace || {}).map(([k, n]) => `${placeName(k)} ${n}`).join(' · ') || '아무도 없어요'}</p>

      <details className="server-details">
        <summary>서버 상세 수치 보기</summary>
        <table>
        <tbody>
          <tr><td>게임 처리 지연 (상위 1%)</td><td>{Object.entries(s.tickLagP99Ms || {}).map(([g, ms]) => `${g} ${ms}ms`).join(' · ') || '-'}</td></tr>
          <tr><td>서버가 끊은 접속 (켜진 뒤 누적)</td><td>{Object.entries(s.wsServerClosed || {}).map(([r, n]) => `${r} ${n}`).join(' · ') || '없음'}</td></tr>
          <tr><td>초당 전송량</td><td>{bytes(s.bytesPerSec)}</td></tr>
          <tr><td>차량 생성 대기열</td><td>{s.generationQueue ? `대기 ${s.generationQueue.queued} · 실행 ${s.generationQueue.running} · 오래 대기 ${s.generationQueue.staleQueued} · 멈춤 ${s.generationQueue.stuckRunning}` : '-'}</td></tr>
          <tr><td>AI 주민 답변 (24시간)</td><td>{s.npcMode ? `AI 답변 ${s.npcMode.talk} · 고정 답변 ${s.npcMode.rest} (AI ${pct(s.npcMode.talkRatio)})` : '-'}</td></tr>
          <tr><td>거절된 점수 제출</td><td>{Object.entries(s.submitRejected || {}).map(([r, n]) => `${r} ${n}`).join(' · ') || '없음'}</td></tr>
        </tbody>
        </table>
      </details>
    </section>
  );
}
