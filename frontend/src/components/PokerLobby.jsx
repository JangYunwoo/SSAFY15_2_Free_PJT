import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { pokerApi } from '../api/pokerApi.js';

export function filterPokerRooms(rooms, chips, rounds) {
  return rooms.filter(room => (!chips || (room.buyIn || 100) === chips) && (!rounds || (room.rounds || 3) === rounds));
}

export default function PokerLobby({ rooms, name, setName, rounds, setRounds, buyIn, setBuyIn, busy, loading, error, perform }) {
  const [chipsFilter, setChipsFilter] = useState(0), [roundsFilter, setRoundsFilter] = useState(0), [creating, setCreating] = useState(false);
  const dialog = useRef(null), trigger = useRef(null);
  useEffect(() => {
    if (!creating) return;
    const element = dialog.current;
    element.showModal(); element.querySelector('input')?.focus();
    return () => element.close();
  }, [creating]);
  const close = () => { if (!busy) { dialog.current?.close(); setCreating(false); trigger.current?.focus(); } };
  const reset = () => { setChipsFilter(0); setRoundsFilter(0); };
  const visible = filterPokerRooms(rooms, chipsFilter, roundsFilter);
  return <div className="poker-friends-lobby">
    <section className="poker-lobby-list" aria-label="대기실 목록">
      <header><h3>대기실 목록</h3><span>{visible.length}개</span></header>
      <div className="poker-lobby-columns" aria-hidden="true"><span>방 이름</span><span>인원</span><span>배팅 칩</span><span>라운드</span><span /></div>
      <div className="poker-lobby-rooms" aria-busy={loading}>
        {loading ? <p className="poker-lobby-empty" role="status">방을 불러오는 중…</p> : visible.length ? visible.map(item => {
          const full = item.count >= (item.capacity || 6), playing = item.canJoin === false || item.phase === 'playing';
          const status = full ? '인원 마감' : playing ? '세트 진행 중' : '대기 중';
          return <article className="poker-lobby-room" key={item.id}>
            <div className="poker-lobby-room-name"><b title={item.name}>{item.name}</b><small className={full || playing ? 'unavailable' : ''}>{status}</small></div>
            <span className="poker-lobby-count">{item.count}<small> / {item.capacity || 6}</small><i aria-hidden="true"><em style={{ width: `${Math.min(100, item.count / (item.capacity || 6) * 100)}%` }} /></i></span>
            <span className="poker-lobby-chips">{(item.buyIn || 100).toLocaleString()}<small> 칩</small></span>
            <span className="poker-lobby-rounds">{item.rounds || 3}<small> 라운드</small></span>
            <button type="button" disabled={busy || full || playing} aria-label={`${item.name} ${full ? '마감' : playing ? '진행 중' : '입장'}`} onClick={() => perform(() => pokerApi.join(item.id))}>{full ? '마감' : playing ? '진행 중' : '입장'}</button>
          </article>;
        }) : <div className="poker-lobby-empty"><p>{rooms.length ? '조건에 맞는 방이 없어요' : '열린 방이 없어요'}</p><small>{rooms.length ? '필터를 바꾸거나 새 방을 만들어 보세요.' : '방을 만들고 친구들을 초대해 보세요.'}</small>{rooms.length > 0 && <button type="button" onClick={reset}>필터 초기화</button>}</div>}
      </div>
      <footer><span>목록은 자동으로 갱신돼요</span><span>최대 6명</span></footer>
    </section>
    <aside className="poker-lobby-side">
      <div><button ref={trigger} type="button" className="poker-create-trigger" disabled={busy || loading} onClick={() => setCreating(true)}>＋ 방 만들기</button><p>친구들과 새 테이블 시작하기</p></div>
      <section className="poker-room-filters" aria-label="방 필터"><header><h3>방 필터</h3><button type="button" onClick={reset}>초기화 ↺</button></header>
        <fieldset><legend>배팅 칩</legend><div className="poker-filter-chips">{[0, 100, 200, 500, 1000].map(value => <button key={value} type="button" aria-pressed={chipsFilter === value} onClick={() => setChipsFilter(value)}>{value ? value.toLocaleString() : '전체'}</button>)}</div></fieldset>
        <fieldset><legend>라운드 수</legend><div>{[0, 1, 3, 5].map(value => <button key={value} type="button" aria-pressed={roundsFilter === value} onClick={() => setRoundsFilter(value)}>{value || '전체'}</button>)}</div></fieldset>
        <small>고른 조건에 맞는 방만 표시해요.</small>
      </section>
    </aside>
    {creating && createPortal(<dialog ref={dialog} className="poker-create-dialog" aria-labelledby="pokerCreateTitle" onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); close(); } }} onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <header><h2 id="pokerCreateTitle">방 만들기</h2><button type="button" disabled={busy} onClick={close} aria-label="방 만들기 닫기">×</button></header>
      <form onSubmit={event => { event.preventDefault(); perform(() => pokerApi.create(name, rounds, buyIn)); }}>
        <label>방 이름<input placeholder="친구들이 알아볼 이름" maxLength={30} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
        <fieldset><legend>배팅 칩</legend><div>{[100, 200, 500, 1000].map(value => <button key={value} type="button" disabled={busy} aria-pressed={buyIn === value} onClick={() => setBuyIn(value)}>{value.toLocaleString()}</button>)}</div></fieldset>
        <fieldset><legend>라운드 수</legend><div>{[1, 3, 5].map(value => <button key={value} type="button" disabled={busy} aria-pressed={rounds === value} onClick={() => setRounds(value)}>{value} 라운드</button>)}</div></fieldset>
        <small>세트 시작 시 예치 · 종료 후 정산</small>
        {error && <p className="poker-error" role="alert">{error}</p>}
        <footer><button type="button" disabled={busy} onClick={close}>취소</button><button className="primary" disabled={busy || loading}>{busy ? '방을 만드는 중…' : `${buyIn.toLocaleString()}칩으로 만들기`}</button></footer>
      </form>
    </dialog>, document.body)}
  </div>;
}
