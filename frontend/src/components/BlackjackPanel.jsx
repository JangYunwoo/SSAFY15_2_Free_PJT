import '../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { blackjackApi } from '../api/blackjackApi.js';
import { visibleRouletteRooms } from '../game/rouletteLobby.js';
import { requireBlackjackSoloRoom } from '../game/blackjackSoloRoom.js';
import { blackjackRoundMessage, blackjackSeatResult } from '../game/blackjackView.js';
import { newKey } from '../api/v1.js';
import { BLACKJACK_MAX_WAGER, BLACKJACK_MIN_WAGER, blackjackBetError } from './casinoSafety.js';
import '../styles/blackjack.css';
import { CardroomHand, ChipTransfer, VacantSeat, CardroomShowcase, CardroomChip } from './cardroom/LiveCards.jsx';
import { cardroomSeats, leaveCardroom } from './cardroom/motion.js';
import '../styles/casino-obsidian.css';
import '../styles/cardroom.css';
import '../styles/cardroom-premium.css';

const STATUS = { WAITING: '베팅 대기', PLAYING: '선택 중', STAND: '스탠드', BUST: '버스트', BLACKJACK: '블랙잭', FORFEIT: '시간 초과 · 포기', NEXT: '다음 판' };

export default function BlackjackPanel({ engine, onBackToGames }) {
  const [room, setRoom] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [protectedRoom, setProtectedRoom] = useState(false);
  const [createPassword, setCreatePassword] = useState('');
  const [joinRoom, setJoinRoom] = useState(null);
  const [joinPassword, setJoinPassword] = useState('');
  const [search, setSearch] = useState('');
  const [bet, setBet] = useState('100');
  const [helpOpen, setHelpOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const helpButton = useRef(null);
  const helpClose = useRef(null);
  const active = useRef(true);
  const flight = useRef(false);
  const pollFlight = useRef(false);
  const generation = useRef(0);
  const current = useRef(null);
  const closeHelp = () => { setHelpOpen(false); helpButton.current?.focus(); };
  useEffect(() => { if (helpOpen) helpClose.current?.focus(); }, [helpOpen]);

  const accept = (value) => {
    if (!active.current) return;
    current.current = value;
    setRoom(value);
  };
  useEffect(() => {
    active.current = true;
    const windowId = newKey();
    const refresh = async () => {
      if (flight.current || pollFlight.current) return;
      pollFlight.current = true; const owner = generation.current;
      try {
        const value = await blackjackApi.state(windowId);
        if (!active.current || flight.current || owner !== generation.current) return;
        accept(value);
        if (!value) {
          const list = await blackjackApi.rooms();
          if (active.current && !flight.current && owner === generation.current) setRooms(list.items || []);
        }
      } catch (e) { if (active.current && !flight.current && owner === generation.current) setError(e.message); }
      finally { pollFlight.current = false; if (active.current) setLoading(false); }
    };
    void refresh();
    const timer = setInterval(() => { setNow(Date.now()); void refresh(); }, 1000);
    return () => { active.current = false; clearInterval(timer); void blackjackApi.closeWindow(windowId).catch(() => {}); };
  }, []);

  const perform = async (work, leaving = false) => {
    if (flight.current) return;
    flight.current = true; generation.current++; setBusy(true); setError('');
    try {
      const value = await work();
      accept(leaving ? null : value);
      if (leaving) {
        setCreatingRoom(false);
        const list = await blackjackApi.rooms();
        if (active.current) setRooms(list.items || []);
      }
    } catch (e) {
      if (active.current) setError(e.message);
      // Do not replay a wager after a lost response; reconcile from the server.
      try { accept(await blackjackApi.state()); } catch { /* next poll retries */ }
    } finally { flight.current = false; if (active.current) { setBusy(false); setLoading(false); } }
  };
  const createSoloRoom = async () => {
    const value = await blackjackApi.create('', null, true);
    try { return requireBlackjackSoloRoom(value); }
    catch (cause) {
      await blackjackApi.leave().catch(() => {});
      throw cause;
    }
  };
  const backToGames = () => room ? perform(() => leaveCardroom(async () => { await blackjackApi.leave(); accept(null); }, onBackToGames), true) : onBackToGames?.();
  const roundId = `${room?.roomId}:${room?.roundNo}`;
  const act = (kind, amount) => perform(() => blackjackApi.action(kind, amount));
  const remaining = Math.max(0, Math.ceil((Date.parse(room?.deadlineAt || 0) - now) / 1000));
  const legacyRound = room?.currency === 'COIN';
  const unit = legacyRound ? '벨' : '칩';
  const availableBalance = Number(legacyRound ? room?.coinBalance : room?.chipBalance) || 0;
  const betAmount = Number(bet);
  const betError = blackjackBetError(bet, availableBalance, room?.minWager ?? BLACKJACK_MIN_WAGER, room?.maxWager ?? BLACKJACK_MAX_WAGER);
  const validBet = betError === '';
  const canDeal = room?.members.filter((member) => member.playing).every((member) => member.wager != null);
  const mine = room?.members.find((member) => member.playerId === room.turnPlayerId);
  const own = room?.members.find((member) => member.playerId === room?.me);
  const canDouble = room?.myStatus === 'PLAYING' && room.myWager != null
    && availableBalance >= Number(room.myWager) && own?.cardCount === 2 && own?.total < 21;

  if (loading && !room) return <><div id="casinoScrim" aria-hidden="true" /><div className="blackjack-loading casino-enamel-ui" role="status">블랙잭 정보를 불러오는 중...</div></>;
  const visibleRooms = visibleRouletteRooms(rooms, search);
  return <><div id="casinoScrim" aria-hidden="true" /><section className="blackjack-panel casino-enamel-ui cardroom-panel" role="dialog" aria-modal="true" aria-label="크림슨 블랙잭" onKeyDown={(event) => { if (helpOpen && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeHelp(); } }}>
    <header className="blackjack-header"><div><small>CRIMSON CASINO · CARD ROOM</small><h2>크림슨 블랙잭 <span>{room?.solo ? 'SINGLE · AI' : 'SINGLE / 2–6 PLAYERS'}</span></h2></div>
      <div className="blackjack-header-actions"><button ref={helpButton} type="button" className="blackjack-help-toggle" aria-expanded={helpOpen} aria-controls="blackjackHelp" onClick={() => setHelpOpen((open) => !open)}>？ 도움말</button>
        {onBackToGames && <button type="button" className="cardroom-back" disabled={busy} onClick={backToGames}>‹ 게임 목록</button>}<button type="button" className="blackjack-close" onClick={() => engine?.closeCasino()} aria-label="블랙잭 창 닫기">×</button></div></header>
    <p className="blackjack-note">{legacyRound ? '이전 버전에서 시작한 판은 벨로 정산해요 · 다음 판부터 카지노 칩을 사용해요' : '카지노 칩 지갑으로 베팅해요 · AI는 가상 칩으로 플레이해요'}</p>
    {error && <p className="blackjack-error" role="alert">{error}</p>}
    {!room ? <div className="blackjack-lobby">
      <div className="blackjack-intro">
        <CardroomShowcase game="blackjack" /><h3>혼자서도, 친구와도</h3>
        <p>딜러보다 21에 가까운 패를 만들어 보세요.</p>
        <button type="button" className="primary" disabled={busy || loading}
          onClick={() => perform(createSoloRoom)}>AI와 혼자 플레이</button>
        <small>나 + AI 2명 · 바로 시작<br />베팅 30초 · 선택 25초</small>
      </div>
      <div className="blackjack-browser">
        <div className="blackjack-browser-heading"><h3>{creatingRoom ? '방 만들기' : '방 검색'}</h3>
          <button type="button" disabled={busy} onClick={() => setCreatingRoom((value) => !value)}>
            {creatingRoom ? '방 목록' : '방 만들기'}</button></div>
        {creatingRoom ? <form className="blackjack-create" onSubmit={(event) => { event.preventDefault(); perform(() => blackjackApi.create(name, protectedRoom ? createPassword : null)); }}>
          <label htmlFor="blackjack-name">방 이름</label>
          <input id="blackjack-name" maxLength={30} placeholder="친구들과 즐길 블랙잭" value={name} onChange={(e) => setName(e.target.value)} />
          <label className="blackjack-private"><input type="checkbox" checked={protectedRoom}
            onChange={(e) => { setProtectedRoom(e.target.checked); setCreatePassword(''); }} /> 비밀번호 설정</label>
          {protectedRoom && <><label htmlFor="blackjack-create-password">방 비밀번호</label>
            <input id="blackjack-create-password" type="password" minLength={4} maxLength={30} autoComplete="new-password"
              value={createPassword} onChange={(e) => setCreatePassword(e.target.value)} placeholder="4~30자" /></>}
          <button disabled={busy || (protectedRoom && createPassword.length < 4)}>방 만들기</button>
          <small>최대 6명 · 진행 중에 입장하면 다음 판부터 참여해요.</small>
        </form> : <><label htmlFor="blackjack-search">방 제목 검색</label>
          <input id="blackjack-search" type="search" placeholder="방 제목을 입력하세요" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="blackjack-room-list">{visibleRooms.length === 0 && <p>{search ? '검색 결과가 없어요.' : '아직 열린 방이 없어요.'}</p>}
            {visibleRooms.map((entry) => <div className="blackjack-room" key={entry.id}>
              <div><strong>{entry.name}</strong><small>{entry.hasPassword ? '비밀번호 있음' : '공개방'} · {entry.count} / 6명 · {entry.phase === 'BETTING' ? '베팅 중' : entry.phase === 'PLAYING' ? '진행 중' : '입장 가능'}</small></div>
              {joinRoom === entry.id ? <form onSubmit={(event) => { event.preventDefault(); perform(() => blackjackApi.join(entry.id, joinPassword)); }}>
                <input type="password" aria-label={`${entry.name} 비밀번호`} value={joinPassword} onChange={(e) => setJoinPassword(e.target.value)} />
                <button disabled={busy || !joinPassword || Number(entry.count) >= 6}>입장</button></form>
                : <button type="button" disabled={busy || Number(entry.count) >= 6} onClick={() => entry.hasPassword
                  ? (setJoinRoom(entry.id), setJoinPassword('')) : perform(() => blackjackApi.join(entry.id, null))}>{Number(entry.count) >= 6 ? '가득 참' : '참가'}</button>}
            </div>)}</div></>}
      </div>
    </div> : <>
      <div className="blackjack-game-content">
        <div className="blackjack-table-heading"><strong>{room.roomName}</strong><span>HAND {room.roundNo || '—'} · {room.phase === 'START' ? '대기실' : room.phase === 'BETTING' ? '베팅 중' : room.phase === 'PLAYING' ? '진행 중' : '판 종료'}</span></div>
          <div className="blackjack-round-status" role="status" aria-live="polite">
            <strong>{blackjackRoundMessage(room)}</strong>
            {(room.phase === 'BETTING' || room.phase === 'PLAYING') && <span>{room.phase === 'BETTING' ? '베팅 마감' : mine ? `${mine.nickname} 선택` : '딜러 진행'} · {remaining}초</span>}
          </div>
        <div className="cardroom-arena"><div className="blackjack-felt">
          <span className="cardroom-table-brand" aria-hidden="true">CRIMSON CASINO <span>BLACKJACK</span></span>
          <div className="blackjack-dealer"><small>DEALER</small><CardroomHand className="blackjack-hand" cards={room.dealerCards} count={room.dealerCardCount} roundId={roundId} label="딜러 카드" />
            {room.dealerTotal != null && <strong>{room.dealerTotal}</strong>}</div>
          <div className="blackjack-felt-mark">BLACKJACK <span>♠</span> PAYS 3 TO 2</div>
        </div>
        <div className="blackjack-seats">{cardroomSeats(room.members, room.me, 'playerId').map(({ player: seat, position }) => {
          if (!seat) return <VacantSeat key={`empty-${position}`} position={position} />;
          const result = room.phase === 'COMPLETE' ? blackjackSeatResult(seat, unit) : null;
          return <div data-seat={position} className={`blackjack-seat${seat.playerId === room.turnPlayerId ? ' acting' : ''}${seat.playerId === room.me ? ' me' : ''}${result?.kind === 'won' ? ' winner' : ''}`} key={seat.playerId}>
            {result?.kind === 'won' && <div className="blackjack-winner-badge">♛ 승리</div>}
            <div className="blackjack-seat-name"><strong>{seat.nickname}{seat.playerId === room.me ? ' (나)' : ''}</strong>{seat.host && <em>방장</em>}{seat.bot && <em>AI</em>}</div>
            {seat.cardCount > 0 ? <CardroomHand className="blackjack-hand" cards={seat.cards} count={seat.cardCount} roundId={roundId} label={seat.playerId === room.me ? '내 카드' : `${seat.nickname} 카드`} />
              : <div className="blackjack-hidden-hand"><span aria-hidden="true">♠</span><small>{seat.playing ? '카드 대기' : '다음 판부터 참여'}</small></div>}
            <ChipTransfer amount={seat.wager} roundId={roundId} unit={unit} />
            <div className="blackjack-seat-result">{result ? <strong className={result.kind}>{result.label}</strong>
              : <strong>{seat.total != null ? `${seat.total} · ` : ''}{STATUS[seat.status] || seat.status}</strong>}</div>
            <small className="blackjack-seat-bet">{seat.wager != null ? `이번 판 베팅 ${Number(seat.wager).toLocaleString()}${unit}` : '베팅 대기'}</small>
          </div>;
        })}</div>
      </div></div>
      <div className="blackjack-actions">
        <div className="blackjack-balance"><CardroomChip amount={availableBalance} unit={unit} label={legacyRound ? '이전 판 · 벨' : '카지노 칩'} /></div>
        {(room.phase === 'START' || room.phase === 'COMPLETE') && room.host && <button className="primary" disabled={busy} onClick={() => legacyRound ? backToGames() : act('start')}>{legacyRound ? '카지노 칩으로 계속' : room.phase === 'COMPLETE' ? '다음 판 시작' : '게임 시작'}</button>}
        {room.phase === 'BETTING' && room.playing && <div className="blackjack-bet"><label htmlFor="blackjack-bet">베팅 금액</label>
          <input id="blackjack-bet" type="number" min={room.minWager ?? BLACKJACK_MIN_WAGER} max={room.maxWager ?? BLACKJACK_MAX_WAGER} step="1" inputMode="numeric" value={room.myWager == null ? bet : String(room.myWager)}
            disabled={busy || room.myWager != null} onChange={(e) => setBet(e.target.value)} />
          <span>{unit}</span><button className="primary" disabled={busy || room.myWager != null || !validBet} onClick={() => act('bet', betAmount)}>{room.myWager == null ? '베팅' : '베팅 완료'}</button></div>}
        {room.phase === 'BETTING' && room.host && !room.solo && <button disabled={busy || !canDeal} onClick={() => act('deal')}>카드 나누기</button>}
        {room.phase === 'PLAYING' && room.turnPlayerId === room.me && <><button disabled={busy} onClick={() => act('hit')}>히트</button>
          <button className="primary" disabled={busy} onClick={() => act('stand')}>스탠드</button>
          <button disabled={busy || !canDouble} onClick={() => act('double')}>더블</button></>}
        <button className="blackjack-leave" disabled={busy} onClick={() => perform(() => blackjackApi.leave(), true)}>방 나가기</button>
      </div>
      <p className="blackjack-note">선택 시간 초과: 창이 열려 있으면 스탠드 · 닫혀 있으면 포기</p>
    </>}
    {helpOpen && <aside id="blackjackHelp" className="blackjack-help-drawer" aria-label="블랙잭 게임 방법"><header><h3>게임 방법</h3><button ref={helpClose} type="button" onClick={closeHelp} aria-label="도움말 닫기">×</button></header>
      <div className="blackjack-help-body"><p>딜러보다 21에 가까운 패를 만들면 승리해요. 21을 넘으면 버스트로 패배해요.</p>
        <dl><dt>히트</dt><dd>카드 한 장 더 받기</dd><dt>스탠드</dt><dd>현재 패로 승부하기</dd><dt>더블</dt><dd>처음 두 장에서 베팅액을 한 번 더 걸고 한 장만 받기</dd></dl>
        <p>딜러는 17 이상에서 멈춰요. 첫 두 장으로 블랙잭이면 3:2, 일반 승리는 1:1을 지급해요. 무승부는 베팅액을 돌려받아요.</p>
        <p>선택 시간 초과 시 창이 열려 있으면 스탠드, 닫혀 있으면 베팅금을 포기해요. 판이 끝날 때까지 창을 다시 열지 않으면 방에서도 나가요.</p>
        <p>실제 플레이어는 카지노 칩을 베팅하고, AI는 가상 칩으로만 플레이해요. 도움말을 열어도 판과 제한 시간은 계속 진행돼요.</p></div></aside>}
  </section></>;
}
