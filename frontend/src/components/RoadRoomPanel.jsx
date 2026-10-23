import { useUi } from '../game/ui.js';

// 서울섬 도로 레이스 "같이 달리기" 방 (같은 지도에서 방 사람끼리만 보이는 레이스 공간)
//  출발 깃발 근처(차를 탄 채)에 버튼 → 대기실(방 목록 · 순위전/친선전 만들기 · 들어가기) → 방(준비 · 출발 · 나가기) → 경주 HUD → 결과
const sec = (v) => (v == null ? '-' : `${Number(v).toFixed(2)}초`);

export default function RoadRoomPanel({ engine }) {
  const near = useUi((s) => s.roadRoomNear);
  const v = useUi((s) => s.roadRoom);
  const room = engine?.roadRoom;
  if (!room) return null;

  if (!v) {
    if (!near) return null;
    return (
      <button type="button" className="btn green road-room-open" id="roadRoomOpen" onClick={() => room.openLobby(near.id)}>
        👥 {near.name} 같이 달리기
      </button>
    );
  }

  if (v.state === 'lobby') {
    return (
      <div className="road-room panel" id="roadRoom" data-state="lobby" role="dialog" aria-label={`${v.name} 같이 달리기`}>
        <h3>👥 {v.name} 같이 달리기</h3>
        <p className="sub">출발하면 같은 지도에서 방 사람들만 보여요. 다른 섬 주민에게는 레이스가 보이지 않아요.</p>
        {v.error && <p className="road-room-error" role="alert">{v.error}</p>}
        <div className="btn-row">
          <button type="button" className="btn small green" onClick={() => room.create('RANKED')}>순위전 방 만들기</button>
          <button type="button" className="btn small" onClick={() => room.create('FRIENDLY')}>친선전 방 만들기</button>
          <button type="button" className="btn small" onClick={() => room.refresh()}>새로고침</button>
        </div>
        <small className="sub">순위전: 모두 같은 성능 · 완주 순위 보상 / 친선전: 내 차 성능 그대로 · 보상 없음</small>
        <ul className="road-room-list">
          {v.list.length === 0 && <li className="sub">열린 방이 없어요. 방을 만들어 친구를 불러 보세요</li>}
          {v.list.map((it) => (
            <li key={it.id}>
              <span>{it.name} · {it.kindName} · {it.players}/{it.capacity} · {it.phaseName}</span>
              <button type="button" className="btn small" disabled={it.phase !== 'waiting'} onClick={() => room.join(it.id)}>들어가기</button>
            </li>
          ))}
        </ul>
        <div className="btn-row"><button type="button" className="btn small" onClick={() => room.close()}>닫기</button></div>
      </div>
    );
  }

  const me = v.me;
  if (v.phase === 'countdown' || (v.phase === 'racing' && me && !me.finished && !me.dnf)) {
    const meRow = v.players.find((p) => p.me);
    return (
      <div className="road-race-hud road-room-hud" id="roadRoomHud" data-phase={v.phase}>
        <b>👥 {v.name} · {v.kindName}</b>
        <span>{meRow?.rank || '-'}위 / {v.players.length}명</span>
        <span>체크포인트 {me?.checkpoints ?? 0}/{v.cps} · ⏱ {v.elapsed.toFixed(1)}초</span>
        {v.phase === 'countdown' && <div className="road-race-cd">{v.countdown || '출발!'}</div>}
        {v.offline && <div className="road-race-warn bad">다시 연결 중… (20초 안에 돌아오면 이어서 달려요)</div>}
      </div>
    );
  }

  return (
    <div className="road-room panel" id="roadRoom" data-state={v.phase} role="dialog" aria-label={`${v.title}`}>
      <h3>👥 {v.title}</h3>
      <p className="sub">{v.name} · {v.kindName} · {v.phaseName}{v.offline ? ' · 다시 연결 중…' : ''}</p>
      {v.error && <p className="road-room-error" role="alert">{v.error}</p>}
      <ol className="road-room-players">
        {v.players.map((p) => (
          <li key={p.id} data-me={p.me || undefined}>
            {v.phase === 'waiting'
              ? <>{p.host ? '👑 ' : ''}{p.nickname}{p.me ? ' (나)' : ''} · {p.ready ? '준비 완료' : '준비 전'}{p.connected ? '' : ' · 연결 끊김'}</>
              : <>{p.rank || '-'}위 {p.nickname}{p.me ? ' (나)' : ''} · {p.finished ? sec(p.finishTime) : p.dnf ? 'DNF' : `체크포인트 ${p.checkpoints}/${v.cps}`}</>}
          </li>
        ))}
      </ol>
      {v.phase === 'waiting' && <p className="sub">2명 이상 모두 준비하면 방장이 출발할 수 있어요.</p>}
      {v.phase === 'finished' && v.kind === 'RANKED' && me?.finished && <p className="earn">완주 순위 보상은 서버가 한 번만 줘요.</p>}
      <div className="btn-row">
        {v.phase === 'waiting' && me && !me.spectator && (
          <button type="button" className={`btn small${me.ready ? '' : ' green'}`} onClick={() => room.ready(!me.ready)}>{me.ready ? '준비 취소' : '준비'}</button>
        )}
        {v.phase === 'waiting' && v.host && <button type="button" className="btn small green" onClick={() => room.start()}>출발</button>}
        <button type="button" className="btn small" onClick={() => room.leave()}>{v.phase === 'finished' || me?.finished || me?.dnf ? '섬으로 돌아가기' : '방 나가기'}</button>
      </div>
    </div>
  );
}
