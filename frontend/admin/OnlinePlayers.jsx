import { useCallback, useEffect, useState } from 'react';
import { placeName } from './adminWords.js';
import { KIND_LABEL, activityLabel, filterOnline, kindOf, onlineSummary, stateLabel } from './onlinePlayers.js';

// 접속 중: 지금 섬에 들어와 있는 사람 (섬 메모리 기준 · 손님 포함). 5초마다 갱신, 회원을 누르면 유저 화면에서 열기.
// 같은 회원의 여러 연결은 서버가 한 명으로 묶고, 사용자 · AI 에이전트 · 손님 구분도 서버 원장으로 정해 보낸다.
// 위 숫자 칸을 누르면 그 구분만 본다
const since = (iso) => {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}초`;
  if (s < 3600) return `${Math.floor(s / 60)}분`;
  return `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분`;
};

export default function OnlinePlayers({ api, onOpenPlayer }) {
  const [data, setData] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState('all');
  const load = useCallback(() => {
    api.online()
      .then((d) => { setData(d); setUpdatedAt(Date.now()); setError(''); })
      .catch((e) => setError(e?.message || '요청에 실패했어요'));
  }, [api]);
  useEffect(() => {
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 5_000);
    return () => window.clearInterval(timer);
  }, [load]);
  const sum = onlineSummary(data);
  const shown = filterOnline(data?.players, view);
  const tab = (code) => ({ type: 'button', className: view === code ? 'on' : '', 'aria-pressed': view === code, onClick: () => setView(code) });
  return (
    <section>
      <div className="player-heading">
        <div><h2>접속 중</h2><small>{updatedAt ? `${new Date(updatedAt).toLocaleTimeString('ko-KR')} 기준 · 5초마다 갱신` : '불러오는 중'}</small></div>
        <button type="button" className="ghost refresh" onClick={load}>새로고침</button>
      </div>
      {error && <p className="error">{error}</p>}
      {data && <div className="player-summary" style={{ gridTemplateColumns: 'repeat(3, minmax(100px, 1fr))' }} aria-live="polite">
        <button {...tab('all')}><b>{sum.total}</b><span>전체 접속자 <small>정원 {sum.max}{sum.connections > sum.total ? ` · 연결 ${sum.connections}개` : ''}</small></span></button>
        <button {...tab('human')}><b>{sum.humans}</b><span>실제 사용자 <small>회원 {sum.members} · 손님 {sum.guests}</small></span></button>
        <button {...tab('agent')}><b>{sum.agents}</b><span>AI 에이전트</span></button>
      </div>}
      {data && (shown.length === 0 ? <p>{view === 'all' ? '지금 섬에 아무도 없어요.' : '이 구분에 해당하는 접속자가 없어요.'}</p> : (
        <div className="scroll-x"><table className="player-table">
          <thead><tr><th>닉네임</th><th>구분</th><th>있는 곳</th><th>접속 시간</th><th>상태</th></tr></thead>
          <tbody>
            {shown.map((p) => {
              const kind = kindOf(p);
              return (
                <tr key={p.playerId || p.publicId} className={p.member ? 'clickable' : ''} onClick={() => p.member && onOpenPlayer(p.playerId)}
                  title={p.member ? '유저 화면에서 열기' : '손님은 계정이 없어요'}>
                  <td>{p.name || '(이름 없음)'}{p.connections > 1 && <small className="muted"> · 연결 {p.connections}개</small>}</td>
                  <td><span className={`kind-badge kind-${kind}`}>{KIND_LABEL[kind]}</span></td>
                  <td>{placeName(p.place)}</td>
                  <td>{since(p.joinedAt)}</td>
                  <td>{stateLabel(p)}{p.activity && <small className="muted"> · {activityLabel(p.activity)}</small>}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      ))}
    </section>
  );
}
