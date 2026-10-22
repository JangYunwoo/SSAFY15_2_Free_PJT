import { useEffect, useRef, useState } from 'react';
import { pokerApi } from '../api/pokerApi.js';
import '../styles/poker.css';

const STREETS = { preflop: '프리플롭', flop: '플롭', turn: '턴', river: '리버' };
const SUITS = ['♣', '♦', '♥', '♠'];
function Card({ value, back = false }) {
  const rank = value == null ? '' : ['2','3','4','5','6','7','8','9','10','J','Q','K','A'][value % 13];
  const suit = value == null ? '' : SUITS[Math.floor(value / 13)];
  return <span className={`poker-card${back ? ' back' : ''}${suit === '♦' || suit === '♥' ? ' red' : ''}${value == null && !back ? ' empty' : ''}`} aria-label={back ? '비공개 카드' : value == null ? '공유 카드 대기' : `${suit} ${rank}`}>
    {back ? <span>✦</span> : <><b>{rank}</b><span>{suit}</span></>}
  </span>;
}

export default function PokerPanel({ engine }) {
  const [room, setRoom] = useState(null), [rooms, setRooms] = useState([]);
  const [name, setName] = useState(''), [amount, setAmount] = useState('40');
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const flight = useRef(false), pollFlight = useRef(false), active = useRef(true), current = useRef(null), generation = useRef(0), pollError = useRef(false);
  const accept = (value) => {
    if (!active.current) return;
    if (value && current.current?.id === value.id && value.revision < current.current.revision) return;
    current.current = value; setRoom(value);
  };
  useEffect(() => {
    active.current = true;
    const refresh = async () => {
      if (flight.current || pollFlight.current) return;
      pollFlight.current = true; const owner = generation.current;
      try {
        const value = current.current ? await pokerApi.state(current.current.id) : await pokerApi.me();
        if (!active.current || owner !== generation.current) return;
        accept(value);
        if (!value) { const list = await pokerApi.rooms(); if (active.current && owner === generation.current) setRooms(list.items); }
        if (active.current && owner === generation.current && pollError.current) { pollError.current = false; setError(''); }
      } catch (e) {
        if (active.current && owner === generation.current) { pollError.current = true; setError(e.message); if (e.status === 404 || e.code === 'POKER_INVALID_ACTION') accept(null); }
      } finally { pollFlight.current = false; if (active.current) setLoading(false); }
    };
    refresh(); const timer = setInterval(refresh, 750);
    return () => { active.current = false; clearInterval(timer); };
  }, []);
  useEffect(() => { if (room?.actions) setAmount(String(Math.min(room.actions.min, room.actions.max))); }, [room?.revision, room?.id]);
  const perform = async (work, leave = false) => {
    if (flight.current) return;
    flight.current = true; generation.current++; pollError.current = false; setBusy(true); setError('');
    try { const value = await work(); accept(leave ? null : value); }
    catch (e) {
      if (active.current) setError(e.message);
      // A lost action response is reconciled from server state, never replayed as a new bet.
      if (current.current) { try { accept(await pokerApi.state(current.current.id)); } catch { /* next poll retries */ } }
    } finally { flight.current = false; if (active.current) setBusy(false); }
  };
  const act = (kind) => perform(() => pokerApi.action(room.id, room.revision, kind, kind === 'raise' ? Number(amount) : undefined));
  const actions = room?.actions;
  const raiseTarget = Number(amount), validRaise = Number.isSafeInteger(raiseTarget) && raiseTarget <= actions?.max && (raiseTarget >= actions?.min || raiseTarget === actions?.max);
  return <><div id="casinoScrim" aria-hidden="true" /><section className="poker-panel" role="dialog" aria-modal="true" aria-label="강원 아일랜드 멀티 포커">
    <header className="poker-header"><div><small>GANGWON ISLAND · CARD ROOM</small><h2>텍사스 홀덤 <span>2–6 PLAYERS</span></h2></div>
      <button type="button" className="poker-close" onClick={() => engine?.closeCasino()} aria-label="포커 창 닫기">×</button></header>
    <p className="poker-note">게임용 칩 1,000개로 시작해요 · 벨과 별도 · 방을 나가면 칩은 초기화돼요</p>
    {error && <p className="poker-error" role="alert">{error}</p>}
    {!room ? <div className="poker-lobby">
      <div className="poker-intro"><div className="poker-emblem">♠</div><h3>친구와 한 테이블에서</h3><p>내 카드 2장과 공유 카드 5장으로<br />가장 강한 5장 조합을 만들어 보세요.</p><small>블라인드 10 / 20 · 차례당 30초</small></div>
      <div className="poker-room-list"><h3>열린 테이블</h3><form onSubmit={e => { e.preventDefault(); perform(() => pokerApi.create(name)); }}>
        <input aria-label="포커 방 이름" placeholder="테이블 이름" maxLength={30} value={name} onChange={e => setName(e.target.value)} />
        <button disabled={busy || loading}>방 만들기</button></form>
        {loading && <p>테이블을 불러오는 중…</p>}
        {!loading && !rooms.length && <p className="poker-muted">아직 열린 방이 없어요. 첫 테이블을 만들어 보세요.</p>}
        {rooms.map(r => <div className="poker-room" key={r.id}><div><b>{r.name}</b><small>{r.count} / 6명 · {r.phase === 'playing' ? '게임 중' : '참가 가능'}</small></div><button disabled={busy || r.phase === 'playing' || r.count >= 6} onClick={() => perform(() => pokerApi.join(r.id))}>참가</button></div>)}
      </div>
    </div> : <>
      <div className="poker-table-heading"><b>{room.name}</b><span>HAND {room.hand || '—'} · {room.phase === 'waiting' ? '대기실' : room.phase === 'showdown' ? '판 종료' : STREETS[room.street]}</span></div>
      <div className="poker-felt">
        <div className="poker-pot"><small>TABLE POT</small><strong>{room.pot.toLocaleString()} <span>칩</span></strong></div>
        <div className="poker-board">{Array.from({ length: 5 }, (_, i) => <Card key={i} value={room.board[i]} />)}</div>
        <p className="poker-message" aria-live="polite">{room.message}</p>
        {room.phase === 'playing' && <div className={`poker-turn${actions.own ? ' mine' : ''}`} role="status">{actions.own ? '내 차례' : `${room.players.find(p => p.id === room.turn)?.name || ''}님의 차례`} · {room.seconds}초</div>}
        {room.phase === 'showdown' && <div className="poker-awards">{room.awards.map(a => <p key={a.id}><strong>{a.name} +{a.amount.toLocaleString()}</strong><span>{a.hand}</span></p>)}</div>}
      </div>
      <div className="poker-seats">{room.players.map(p => <div key={p.id} className={`poker-seat${p.id === room.turn ? ' acting' : ''}${p.folded || p.left ? ' folded' : ''}${p.id === room.me ? ' me' : ''}`}>
        <div className="poker-seat-name"><b>{p.name}{p.id === room.me ? ' (나)' : ''}</b>{p.dealer && <span title="딜러">D</span>}</div>
        <div className="poker-hole">{Array.from({ length: p.cardCount }, (_, i) => <Card key={i} value={p.cards[i]} back={p.cards[i] == null} />)}</div>
        <strong>{p.chips.toLocaleString()} <small>칩</small></strong><small>{p.left ? '퇴장' : p.folded && p.inHand ? '폴드' : p.chips === 0 && p.inHand ? '올인' : p.bet ? `베팅 ${p.bet}` : p.chips === 0 ? '칩 소진' : '대기'}</small>
      </div>)}</div>
      <div className="poker-actions">
        {room.phase === 'playing' ? <>
          <button disabled={busy || !actions.own} onClick={() => act('fold')}>폴드</button>
          <button className="primary" disabled={busy || !actions.own} onClick={() => act(actions.check ? 'check' : 'call')}>{actions.check ? '체크' : `콜 ${actions.call}`}</button>
          <label>총 베팅<input type="number" aria-label="레이즈 후 이번 라운드 총 베팅 칩" min={Math.min(actions.min, actions.max)} max={actions.max} step="1" disabled={busy || !actions.canRaise} value={amount} onChange={e => setAmount(e.target.value)} /></label>
          <button disabled={busy || !actions.canRaise || !validRaise} onClick={() => act('raise')}>레이즈</button>
          <button className="allin" disabled={busy || !actions.allin} onClick={() => act('allin')}>올인</button>
        </> : <><p>{room.host === room.me ? '두 명 이상 참가하면 다음 판을 시작할 수 있어요.' : '방장이 게임을 시작할 때까지 기다려 주세요.'}</p>{room.host === room.me && <button className="primary" disabled={busy || room.players.filter(p => !p.left && p.chips > 0).length < 2} onClick={() => act('start')}>{room.hand ? '다음 판 시작' : '게임 시작'}</button>}</>}
        <button className="poker-leave" disabled={busy} onClick={() => perform(() => pokerApi.leave(room.id), true)}>방 나가기</button>
      </div>
      <p className="poker-note">창을 닫아도 판은 진행돼요 · 시간 초과 시 체크 또는 폴드 · 접속이 2분 끊기면 자동 퇴장</p>
    </>}
    <details className="poker-help"><summary>게임 방법 · 족보</summary><p>체크: 추가 베팅 없이 넘기기 · 콜: 현재 베팅 맞추기 · 레이즈: 총 베팅 올리기 · 폴드: 이번 판 포기 · 올인: 남은 칩 전부 베팅</p><p>높은 순서: 스트레이트 플러시 → 포카드 → 풀 하우스 → 플러시 → 스트레이트 → 트리플 → 투 페어 → 원 페어 → 하이 카드</p><p>동점은 팟을 나누며, 올인 금액이 다르면 사이드 팟을 계산해요. 서버 재시작 시 방과 칩은 초기화돼요.</p></details>
  </section></>;
}
