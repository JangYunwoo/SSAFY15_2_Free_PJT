import { useState } from 'react';
import { useUi } from '../game/ui.js';

const STATUS = { WAITING: '모집 중', READY: '곧 시작', PLAYING: '게임 중', FINISHED: '끝남', CANCELLED: '취소됨' };

// 🎮 여럿이 벌레 잡기: 방 목록 · 만들기 · 참가 · 준비 · 나가기 (시작은 전원 준비 뒤 서버가 정함)
export default function RoomPanel({ engine }) {
  const st = useUi((s) => s.rooms);
  const [name, setName] = useState('');
  if (!st || !engine) return null;
  const room = st.view === 'room' ? st.room : null;
  const me = room?.players?.find((p) => p.playerId === st.me);
  const startIn = room?.status === 'READY' && room.startAt ? Math.max(0, Math.ceil((room.startAt - room.serverNow) / 1000)) : null;

  return (
    <div id="roomPanel" className="panel" role="dialog" aria-label="게임방">
      <h2>🎮 여럿이 벌레 잡기</h2>
      {st.error && <p className="room-error" role="alert">{st.error}</p>}
      {!room && (
        <>
          <p className="room-help">2~4명이 같은 밭에서 벌레를 잡아요. 같은 벌레는 먼저 친 사람 점수! 점수와 보상은 서버가 정해요.</p>
          <form className="room-create" onSubmit={(e) => { e.preventDefault(); engine.roomCreate(name.trim() || undefined); }}>
            <input value={name} maxLength={20} placeholder="방 이름 (비워 두면 자동)" onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn green" disabled={st.busy}>방 만들기</button>
          </form>
          <ul className="room-list">
            {st.list.length === 0 && <li className="empty">열린 방이 없어요. 새로 만들어 보세요!</li>}
            {st.list.map((r) => (
              <li key={r.roomId}>
                <b>{r.name}</b>
                <span>{r.hostNickname} · {r.playerCount}/{r.maxPlayers}명 · {STATUS[r.status]}</span>
                <button type="button" className="btn" disabled={st.busy || r.status !== 'WAITING' || r.playerCount >= r.maxPlayers} onClick={() => engine.roomJoin(r.roomId)}>참가</button>
              </li>
            ))}
          </ul>
          <div className="btn-row">
            <button type="button" className="btn" disabled={st.busy} onClick={() => engine.roomRefresh()}>새로고침</button>
            <button type="button" className="btn" onClick={() => engine.closeRooms()}>닫기</button>
          </div>
        </>
      )}
      {room && (
        <>
          <p className="room-help"><b>{room.name}</b> · {STATUS[room.status]}{startIn != null ? ` · ${startIn}초 뒤 시작` : ''}
            {room.status === 'WAITING' && ` · ${room.minPlayers}명 이상 모두 준비하면 시작해요`}</p>
          <ul className="room-list">
            {room.players.map((p) => (
              <li key={p.playerId} className={p.playerId === st.me ? 'me' : ''}>
                <b>{p.host ? '👑 ' : ''}{p.nickname}{p.playerId === st.me && <small> (나)</small>}</b>
                <span>{p.left ? '나감' : !p.connected ? '연결 끊김' : p.ready ? '✅ 준비 완료' : '준비 중'}</span>
              </li>
            ))}
          </ul>
          <div className="btn-row">
            {(room.status === 'WAITING' || room.status === 'READY') && (
              <button type="button" className={`btn${me?.ready ? '' : ' green'}`} disabled={st.busy} onClick={() => engine.roomReady(!me?.ready)}>
                {me?.ready ? '준비 취소' : '준비 완료'}
              </button>
            )}
            <button type="button" className="btn" disabled={st.busy} onClick={() => engine.roomLeave()}>방 나가기</button>
            <button type="button" className="btn" onClick={() => engine.closeRooms()}>창 닫기</button>
          </div>
        </>
      )}
    </div>
  );
}
