import { useCallback, useEffect, useState } from 'react';
import { placeName } from './adminWords.js';

// 접속 중: 지금 섬에 들어와 있는 사람 (섬 메모리 기준 · 손님 포함). 5초마다 갱신, 회원을 누르면 유저 화면에서 열기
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
  const players = data?.players || [];
  const members = players.filter((p) => p.member).length;
  return (
    <section>
      <div className="player-heading">
        <div><h2>접속 중</h2><small>{updatedAt ? `${new Date(updatedAt).toLocaleTimeString('ko-KR')} 기준 · 5초마다 갱신` : '불러오는 중'}</small></div>
        <button type="button" className="ghost refresh" onClick={load}>새로고침</button>
      </div>
      {error && <p className="error">{error}</p>}
      {data && <div className="player-summary" aria-live="polite">
        <div><b>{data.count}</b><span>지금 섬 <small>정원 {data.max}</small></span></div>
        <div><b>{members}</b><span>회원</span></div>
        <div><b>{data.count - members}</b><span>손님</span></div>
      </div>}
      {data && (players.length === 0 ? <p>지금 섬에 아무도 없어요.</p> : (
        <div className="scroll-x"><table className="player-table">
          <thead><tr><th>닉네임</th><th>구분</th><th>있는 곳</th><th>접속 시간</th><th>상태</th></tr></thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.publicId} className={p.member ? 'clickable' : ''} onClick={() => p.member && onOpenPlayer(p.playerId)}
                title={p.member ? '유저 화면에서 열기' : '손님은 계정이 없어요'}>
                <td>{p.name || '(이름 없음)'}</td><td>{p.member ? '회원' : '손님'}</td><td>{placeName(p.place)}</td>
                <td>{since(p.joinedAt)}</td><td>{p.reconnecting ? '다시 연결 중' : p.away ? '💤 자리 비움' : '🟢'}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ))}
    </section>
  );
}
