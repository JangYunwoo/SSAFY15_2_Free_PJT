import '../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { pokerApi } from '../api/pokerApi.js';
import { pokerSeatView } from '../game/pokerSeatView.js';
import { newKey } from '../api/v1.js';
import '../styles/poker.css';
import { BoardSlots, CardroomHand, ChipTransfer, VacantSeat, CardroomShowcase, CardroomChip } from './cardroom/LiveCards.jsx';
import { cardroomSeats, leaveCardroom } from './cardroom/motion.js';
import PokerRoomChat from './PokerRoomChat.jsx';
import '../styles/casino-obsidian.css';
import '../styles/cardroom.css';
import '../styles/cardroom-premium.css';

const STREETS = { preflop: '프리플롭', flop: '플롭', turn: '턴', river: '리버' };
export default function PokerPanel({ engine, onBackToGames }) {
  const [room, setRoom] = useState(null), [rooms, setRooms] = useState([]);
  const [name, setName] = useState(''), [amount, setAmount] = useState('40');
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);
  const helpButton = useRef(null), helpClose = useRef(null);
  const closeHelp = () => { setHelpOpen(false); helpButton.current?.focus(); };
  useEffect(() => { if (helpOpen) helpClose.current?.focus(); }, [helpOpen]);
  const flight = useRef(false), pollFlight = useRef(false), active = useRef(true), current = useRef(null), generation = useRef(0), pollError = useRef(false);
  const accept = (value) => {
    if (!active.current) return;
    if (value && current.current?.id === value.id && value.revision < current.current.revision) return;
    current.current = value; setRoom(value);
  };
  useEffect(() => {
    active.current = true;
    const windowId = newKey();
    const refresh = async () => {
      if (flight.current || pollFlight.current) return;
      pollFlight.current = true; const owner = generation.current;
      try {
        const value = current.current ? await pokerApi.state(current.current.id, windowId) : await pokerApi.me(windowId);
        if (!active.current || owner !== generation.current) return;
        accept(value);
        if (!value) { const list = await pokerApi.rooms(); if (active.current && owner === generation.current) setRooms(list.items); }
        if (active.current && owner === generation.current && pollError.current) { pollError.current = false; setError(''); }
      } catch (e) {
        if (active.current && owner === generation.current) { pollError.current = true; setError(e.message); if (e.status === 404 || e.code === 'POKER_INVALID_ACTION') accept(null); }
      } finally { pollFlight.current = false; if (active.current) setLoading(false); }
    };
    refresh(); const timer = setInterval(refresh, 750);
    return () => { active.current = false; clearInterval(timer); if (current.current) void pokerApi.closeWindow(current.current.id, windowId).catch(() => {}); };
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
  const backToGames = () => room ? perform(() => leaveCardroom(async () => { await pokerApi.leave(room.id); accept(null); }, onBackToGames), true) : onBackToGames?.();
  const roundId = `${room?.id}:${room?.hand}`;
  const act = (kind) => perform(() => pokerApi.action(room.id, room.revision, kind, kind === 'raise' ? Number(amount) : undefined));
  const actions = room?.actions;
  const myHand = room?.myHand, mine = room?.players.find(p => p.id === room.me);
  const bestCards = new Set(myHand?.complete ? myHand.cards : []);
  const funded = room?.players.filter(p => !p.left && p.chips > 0).length || 0;
  const soloFinished = room?.solo && room.phase !== 'playing' && (mine?.chips === 0 || funded < 2);
  const opponent = room?.players.find(p => p.id === room.turn);
  const roundAwards = new Map((room?.phase === 'showdown' ? room.awards : []).map(a => [a.id, a]));
  const winners = [...roundAwards.values()].filter(a => a.winner);
  const raiseTarget = Number(amount), validRaise = Number.isSafeInteger(raiseTarget) && raiseTarget <= actions?.max && (raiseTarget >= actions?.min || raiseTarget === actions?.max);
  return <><div id="casinoScrim" aria-hidden="true" /><section className="poker-panel casino-enamel-ui cardroom-panel" role="dialog" aria-modal="true" aria-label="크림슨 텍사스 홀덤" onKeyDown={e => { if (helpOpen && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeHelp(); } }}>
    <header className="poker-header"><div><small>CRIMSON CASINO · CARD ROOM</small><h2>텍사스 홀덤 <span>{room?.solo ? 'SINGLE · AI' : 'SINGLE / 2–6 PLAYERS'}</span></h2></div>
      <div className="poker-header-buttons"><button ref={helpButton} type="button" className="poker-help-toggle" aria-expanded={helpOpen} aria-controls="pokerHelp" onClick={() => setHelpOpen(open => !open)}>？ 도움말</button>{onBackToGames && <button type="button" className="cardroom-back" disabled={busy} onClick={backToGames}>‹ 게임 목록</button>}<button type="button" className="poker-close" onClick={() => engine?.closeCasino()} aria-label="포커 창 닫기">×</button></div></header>
    <p className="poker-note">카지노 칩 지갑에서 참가 칩을 가져와요 · 남은 테이블 칩은 방을 나가면 지갑으로 돌아가요{room?.chipBalance != null ? ` · 지갑 ${Number(room.chipBalance).toLocaleString()}칩` : ''}</p>
    {error && <p className="poker-error" role="alert">{error}</p>}
    {!room ? <div className="poker-lobby">
      <div className="poker-intro"><CardroomShowcase game="poker" /><h3>혼자서도, 친구와도</h3><p>내 카드 2장과 공유 카드 5장으로<br />가장 강한 5장 조합을 만들어 보세요.</p><button type="button" className="primary poker-solo-start" disabled={busy || loading} onClick={() => perform(() => pokerApi.create('', true))}>혼자 플레이</button><small>나 + AI 2명 · 바로 시작<br />블라인드 10 / 20 · 차례당 30초</small></div>
      <div className="poker-room-list"><h3>열린 테이블</h3><form onSubmit={e => { e.preventDefault(); perform(() => pokerApi.create(name)); }}>
        <input aria-label="포커 방 이름" placeholder="테이블 이름" maxLength={30} value={name} onChange={e => setName(e.target.value)} />
        <button disabled={busy || loading}>방 만들기</button></form>
        {loading && <p>테이블을 불러오는 중…</p>}
        {!loading && !rooms.length && <p className="poker-muted">아직 열린 방이 없어요. 첫 테이블을 만들어 보세요.</p>}
        {rooms.map(r => <div className="poker-room" key={r.id}><div><b>{r.name}</b><small>{r.count} / 6명 · {r.phase === 'playing' ? '게임 중' : '참가 가능'}</small></div><button disabled={busy || r.phase === 'playing' || r.count >= 6} onClick={() => perform(() => pokerApi.join(r.id))}>참가</button></div>)}
      </div>
    </div> : <>
      <div className="poker-game-content">
      <div className="poker-table-heading"><b>{room.name}</b><span>HAND {room.hand || '—'} · {room.phase === 'waiting' ? '대기실' : room.phase === 'showdown' ? '판 종료' : STREETS[room.street]}</span></div>
        <div className="poker-round-status">
        {myHand && <div className={`poker-current-hand${mine?.folded ? ' folded' : ''}`} role="status" aria-live="polite">
          <small>{mine?.folded ? '폴드한 내 패 · 참고용' : '현재 내 패'}</small>
          <strong>{myHand.name}<span> · {myHand.detail}</span></strong>
          <span className="poker-hand-hint">{myHand.complete ? '공유 카드 + 내 카드 중 최선의 5장 · 금색 테두리' : '공유 카드가 나오기 전 시작 패예요'}</span>
        </div>}
        {winners.length > 0 ? <div className="poker-winner-banner" role="status"><span aria-hidden="true">♛</span><div><small>{winners.length === 1 ? '이번 판 승자' : '이번 판 승리 결과'}</small><strong>{winners.map(a => `${a.name}${a.id === room.me ? ' (나)' : ''}`).join(' · ')}</strong></div></div> : <p className="poker-message" aria-live="polite">{room.message}</p>}
        {room.phase === 'playing' && <div className={`poker-turn${actions.own ? ' mine' : ''}`} role="status">{actions.own ? '내 차례' : opponent?.bot ? `${opponent.name} 생각 중…` : `${opponent?.name || ''}님의 차례`} · {room.seconds}초</div>}
        {room.phase === 'showdown' && <div className="poker-awards">{room.awards.map(a => <p key={a.id} className={a.winner ? 'won' : 'returned'}><strong>{a.winner ? '♛ ' : ''}{a.name} {a.winner ? `+${a.prize.toLocaleString()}칩` : a.winner === false ? `${a.refund.toLocaleString()}칩 반환` : `+${a.amount.toLocaleString()}칩`}</strong><span>{a.winner ? a.pots.join(' · ') : a.winner === false ? '미콜 베팅 반환' : a.hand}</span>{a.winner && <span>{a.hand}{a.refund > 0 ? ` · 미콜 ${a.refund.toLocaleString()}칩 별도 반환` : ''}</span>}</p>)}</div>}
        </div>
      <div className="cardroom-arena"><div className="poker-felt">
        <span className="cardroom-table-brand" aria-hidden="true">CRIMSON CASINO <span>♠ TEXAS HOLD’EM ♠</span></span>
        <div className="poker-pot"><CardroomChip amount={room.pot} label="이번 판 팟" /></div>
        <BoardSlots cards={room.board} roundId={roundId} bestCards={bestCards} />

      </div>
      <div className="poker-seats">{cardroomSeats(room.players, room.me).map(({ player: p, position }) => { if (!p) return <VacantSeat key={`empty-${position}`} position={position} />; const award = roundAwards.get(p.id), seat = pokerSeatView(p, room); return <div key={p.id} data-seat={position} className={`poker-seat${p.id === room.turn ? ' acting' : ''}${p.folded || p.left ? ' folded' : ''}${p.id === room.me ? ' me' : ''}${award?.winner ? ' winner' : ''}`}>
        {award?.winner && <div className="poker-winner-badge">♛ {award.pots.some(pot => pot.includes('공동')) ? '공동 승리' : '승리'}</div>}
        <div className="poker-seat-name"><b>{p.name}{p.id === room.me ? ' (나)' : ''}</b>{p.bot && <em className="poker-ai-badge">AI</em>}{p.dealer && <span title="딜러">D</span>}</div>
        {p.cards.length > 0 || p.inHand ? <CardroomHand className="poker-hole" cards={seat.showCards ? p.cards : []} count={seat.showCards ? p.cards.length : 2} roundId={roundId} bestCards={p.id === room.me ? bestCards : undefined} label={p.id === room.me ? '내 카드' : `${p.name} 카드`} /> : <div className="poker-hidden-hand"><small>다음 패 대기</small></div>}
        {!seat.showCards && <small className="cardroom-private-status">{seat.thinking ? p.bot ? '생각 중…' : '선택 중…' : p.folded ? '이번 판 포기' : '패 비공개'}</small>}
        <ChipTransfer amount={p.bet} roundId={roundId} />
        <div className="poker-seat-result">
        {!p.showdownHand && <div className={`poker-seat-action ${seat.kind}`} title="최근 행동" aria-label={`${p.name} 최근 행동 ${seat.label}`}>{seat.label}</div>}
        {p.showdownHand && <div className="poker-showdown-hand"><b>{p.showdownHand.name}</b><span>{p.showdownHand.detail}</span></div>}
        {award?.winner && <div className="poker-seat-prize">+{award.prize.toLocaleString()}칩</div>}
        </div>
        <CardroomChip amount={p.chips} label="테이블 칩" /><small className="poker-seat-bet">{p.bet > 0 ? `이번 라운드 베팅 ${p.bet.toLocaleString()}칩` : '\u00a0'}</small>
      </div>; })}</div>
      </div></div>
      <div className="poker-actions">
        <CardroomChip amount={room.chipBalance} />
        {room.phase === 'playing' ? <>
          <button disabled={busy || !actions.own} onClick={() => act('fold')}>폴드</button>
          <button className="primary" disabled={busy || !actions.own} onClick={() => act(actions.check ? 'check' : 'call')}>{actions.check ? '체크' : `콜 ${actions.call}`}</button>
          <label>총 베팅<input type="number" aria-label="레이즈 후 이번 라운드 총 베팅 칩" min={Math.min(actions.min, actions.max)} max={actions.max} step="1" disabled={busy || !actions.canRaise} value={amount} onChange={e => setAmount(e.target.value)} /></label>
          <button disabled={busy || !actions.canRaise || !validRaise} onClick={() => act('raise')}>레이즈</button>
          <button className="allin" disabled={busy || !actions.allin} onClick={() => act('allin')}>올인</button>
        </> : <><p>{soloFinished ? mine?.chips > 0 ? 'AI의 칩을 모두 획득했어요! 새로운 게임에 도전해 보세요.' : '칩을 모두 사용했어요. 새 게임으로 다시 도전해 보세요.' : room.solo ? '준비되면 AI와 다음 판을 시작해 보세요.' : room.host === room.me ? '두 명 이상 참가하면 다음 판을 시작할 수 있어요.' : '방장이 게임을 시작할 때까지 기다려 주세요.'}</p>{soloFinished ? <button className="primary" disabled={busy} onClick={() => perform(async () => { await pokerApi.leave(room.id); return pokerApi.create('', true); })}>새 싱글 게임</button> : room.host === room.me && <button className="primary" disabled={busy || funded < 2} onClick={() => act('start')}>{room.hand ? '다음 판 시작' : '게임 시작'}</button>}</>}
        <button className="poker-leave" disabled={busy} onClick={() => perform(() => pokerApi.leave(room.id), true)}>방 나가기</button>
      </div>
      <p className="poker-note">창을 닫아도 판은 진행돼요 · 시간 초과 시 체크 또는 폴드 · 판이 끝날 때까지 다시 열지 않으면 자동 퇴장</p>
    </>}
    {helpOpen && <aside id="pokerHelp" className="poker-help-drawer" aria-label="포커 게임 방법과 족보"><header><h3>게임 방법 · 족보</h3><button ref={helpClose} type="button" onClick={closeHelp} aria-label="도움말 닫기">×</button></header><div className="poker-help-body"><h4>게임 방법</h4><p>내 카드 2장과 공유 카드 5장 중 가장 강한 5장을 사용해요.</p><dl><dt>체크</dt><dd>추가 베팅 없이 넘기기</dd><dt>콜</dt><dd>현재 베팅에 맞추기</dd><dt>레이즈</dt><dd>이번 라운드 총 베팅액 올리기</dd><dt>폴드</dt><dd>이번 판 포기</dd><dt>올인</dt><dd>남은 칩 전부 베팅하기</dd></dl><h4>족보 · 높은 순서</h4><ol><li>스트레이트 플러시</li><li>포카드</li><li>풀 하우스</li><li>플러시</li><li>스트레이트</li><li>트리플</li><li>투 페어</li><li>원 페어</li><li>하이 카드</li></ol><p>같은 족보는 조합의 숫자와 나머지 카드(키커)를 비교해요. 최선의 5장이 같으면 팟을 나눠요.</p><p>올인 금액이 다르면 사이드 팟을 계산해요. 도움말을 열어도 게임과 턴 제한은 계속 진행돼요.</p><p>카지노 칩 지갑에서 1,000칩을 테이블로 가져와요. 게임 뒤 방을 나가면 남은 테이블 칩을 같은 지갑으로 정산해요.</p></div></aside>}
  </section>{room && <PokerRoomChat key={room.id} room={room} />}</>;
}
