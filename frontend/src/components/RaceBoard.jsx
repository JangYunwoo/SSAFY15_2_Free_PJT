import { useEffect, useState } from 'react';
import { raceBoardApi } from '../api/raceBoardApi.js';

// 레이스 랭킹 (17단계 · 회원): 전체 / 친구 / 나 · 페이지 · 동점은 같은 순위. 닉네임 · 기록 · 차량만 보여 줌
//  board = { kind: 'kart', track, mode } | { kind: 'road', course }
const SCOPES = [['all', '전체'], ['friends', '친구'], ['me', '나']];
const RULES = [['STANDARD', '일반 등급'], ['OPEN', '모든 등급']];
const SIZE = 5;

export default function RaceBoard({ board }) {
  const [scope, setScope] = useState('all');
  const [rule, setRule] = useState('STANDARD');
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = board.kind === 'kart' ? `${board.track}:${board.mode}` : board.course;
  useEffect(() => {
    let live = true;
    setError('');
    const req = board.kind === 'kart'
      ? raceBoardApi.kart({ track: board.track, mode: board.mode, scope, page, size: SIZE })
      : raceBoardApi.road({ course: board.course, rule, scope, page, size: SIZE });
    req.then((d) => { if (live) setData(d); }).catch((e) => { if (live) { setData(null); setError(e?.message || '랭킹을 불러오지 못했어요'); } });
    return () => { live = false; };
  }, [key, scope, rule, page, board.kind, board.track, board.mode, board.course]);
  const pages = data ? Math.max(1, Math.ceil(data.total / SIZE)) : 1;
  return (
    <div className="race-board" id="raceBoard">
      <div className="race-board-tabs">
        {SCOPES.map(([id, label]) => <button key={id} type="button" className={`btn small${scope === id ? ' green' : ''}`} aria-pressed={scope === id} onClick={() => { setScope(id); setPage(0); }}>{label}</button>)}
        {board.kind === 'road' && RULES.map(([id, label]) => <button key={id} type="button" className={`btn small${rule === id ? ' green' : ''}`} aria-pressed={rule === id} onClick={() => { setRule(id); setPage(0); }}>{label}</button>)}
      </div>
      {error && <p className="sub">{error}</p>}
      {data && (
        <ol className="race-board-rows">
          {data.rows.length === 0 && <li className="sub">아직 기록이 없어요</li>}
          {data.rows.map((r) => (
            <li key={r.raceId} className={r.me ? 'me' : ''}>
              <b>{r.rank}</b><span>{r.badge ? `${r.badge} ` : ''}{r.nickname}{r.ghost ? ' 👻' : ''}</span><span>{r.time.toFixed(2)}초</span><small>{r.vehicle}</small>
            </li>
          ))}
        </ol>
      )}
      {data && (
        <div className="race-board-foot">
          <button type="button" className="btn small" disabled={page === 0} onClick={() => setPage(page - 1)}>이전</button>
          <span>{page + 1} / {pages}{data.mine ? ` · 내 순위 ${data.mine.rank}위` : ''}</span>
          <button type="button" className="btn small" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>다음</button>
        </div>
      )}
    </div>
  );
}
