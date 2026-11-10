import '../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { blackjackApi } from '../api/blackjackApi.js';
import CasinoExchangeButton from './CasinoExchangeButton.jsx';
import { visibleRouletteRooms } from '../game/rouletteLobby.js';
import { requireBlackjackSoloRoom } from '../game/blackjackSoloRoom.js';
import { blackjackRoundMessage, blackjackSeatResult, blackjackUnit } from '../game/blackjackView.js';
import { newKey } from '../api/v1.js';
import { BLACKJACK_MIN_WAGER, blackjackBetError, casinoErrorText } from './casinoSafety.js';
import { useI18n } from '../i18n.js';
import '../styles/blackjack.css';
import { CardroomHand, ChipTransfer, CardroomShowcase, CardroomChip } from './cardroom/LiveCards.jsx';
import { ringSeats, leaveCardroom } from './cardroom/motion.js';
import '../styles/casino-obsidian.css';
import '../styles/cardroom.css';
import '../styles/cardroom-premium.css';
import '../styles/cardroom-ring.css';

const STATUS = { WAITING: 'blackjackStatusWaiting', PLAYING: 'blackjackStatusPlaying', STAND: 'blackjackStand', BUST: 'blackjackStatusBust', BLACKJACK: 'blackjackStatusBlackjack', FORFEIT: 'blackjackStatusForfeit', NEXT: 'blackjackStatusNext' };

export default function BlackjackPanel({ engine, onBackToGames }) {
  const { t } = useI18n();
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
  const [bet, setBet] = useState('10');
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
      } catch (e) { if (active.current && !flight.current && owner === generation.current) setError(casinoErrorText(e, t)); }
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
      if (active.current) setError(casinoErrorText(e, t));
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
  const unit = blackjackUnit(room?.currency);
  const availableBalance = Number(legacyRound ? room?.coinBalance : room?.chipBalance) || 0;
  const betAmount = Number(bet);
  const betError = blackjackBetError(bet, availableBalance, room?.minWager ?? BLACKJACK_MIN_WAGER);
  const validBet = betError === '';
  const canDeal = room?.members.filter((member) => member.playing).every((member) => member.wager != null);
  const mine = room?.members.find((member) => member.playerId === room.turnPlayerId);
  const own = room?.members.find((member) => member.playerId === room?.me);
  const canDouble = room?.myStatus === 'PLAYING' && room.myWager != null
    && availableBalance >= Number(room.myWager) && own?.cardCount === 2 && own?.total < 21;

  if (loading && !room) return <><div id="casinoScrim" aria-hidden="true" /><div className="blackjack-loading casino-enamel-ui" role="status">{t('blackjackLoading')}</div></>;
  const visibleRooms = visibleRouletteRooms(rooms, search);
  return <><div id="casinoScrim" aria-hidden="true" /><section className="blackjack-panel casino-enamel-ui cardroom-panel" role="dialog" aria-modal="true" aria-label={t('blackjackTitle')} onKeyDown={(event) => { if (helpOpen && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeHelp(); } }}>
    <header className="blackjack-header"><div><small>CRIMSON CASINO · CARD ROOM</small><h2>{t('blackjackTitle')} <span>{room?.solo ? 'SINGLE · AI' : 'SINGLE / 2–6 PLAYERS'}</span></h2></div>
      <div className="blackjack-header-actions"><CasinoExchangeButton engine={engine} /><button ref={helpButton} type="button" className="blackjack-help-toggle" aria-expanded={helpOpen} aria-controls="blackjackHelp" onClick={() => setHelpOpen((open) => !open)}>{t('casinoHelp')}</button>
        {onBackToGames && <button type="button" className="cardroom-back" disabled={busy} onClick={backToGames}>{t('casinoBackToGames')}</button>}<button type="button" className="blackjack-close" onClick={() => engine?.closeCasino()} aria-label={t('blackjackCloseAria')}>×</button></div></header>
    <p className="blackjack-note">{legacyRound ? t('blackjackLegacyNote') : t('blackjackChipNote')}</p>
    {error && <p className="blackjack-error" role="alert">{error}</p>}
    {!room ? <div className="blackjack-lobby">
      <div className="blackjack-intro">
        <CardroomShowcase game="blackjack" /><h3>{t('casinoSoloOrFriends')}</h3>
        <p>{t('blackjackIntro')}</p>
        <button type="button" className="primary" disabled={busy || loading}
          onClick={() => perform(createSoloRoom)}>{t('blackjackPlaySolo')}</button>
        <small>{t('casinoSoloLineup')}<br />{t('blackjackSoloTimes')}</small>
      </div>
      <div className="blackjack-browser">
        <div className="blackjack-browser-heading"><h3>{creatingRoom ? t('casinoCreateRoom') : t('casinoSearchRooms')}</h3>
          <button type="button" disabled={busy} onClick={() => setCreatingRoom((value) => !value)}>
            {creatingRoom ? t('casinoRoomList') : t('casinoCreateRoom')}</button></div>
        {creatingRoom ? <form className="blackjack-create" onSubmit={(event) => { event.preventDefault(); perform(() => blackjackApi.create(name, protectedRoom ? createPassword : null)); }}>
          <label htmlFor="blackjack-name">{t('casinoRoomName')}</label>
          <input id="blackjack-name" maxLength={30} placeholder={t('blackjackRoomPlaceholder')} value={name} onChange={(e) => setName(e.target.value)} />
          <label className="blackjack-private"><input type="checkbox" checked={protectedRoom}
            onChange={(e) => { setProtectedRoom(e.target.checked); setCreatePassword(''); }} /> {t('casinoSetPassword')}</label>
          {protectedRoom && <><label htmlFor="blackjack-create-password">{t('casinoRoomPassword')}</label>
            <input id="blackjack-create-password" type="password" minLength={4} maxLength={30} autoComplete="new-password"
              value={createPassword} onChange={(e) => setCreatePassword(e.target.value)} placeholder={t('casinoPasswordLength')} /></>}
          <button disabled={busy || (protectedRoom && createPassword.length < 4)}>{t('casinoCreateRoom')}</button>
          <small>{t('blackjackRoomRule')}</small>
        </form> : <><label htmlFor="blackjack-search">{t('casinoSearchTitle')}</label>
          <input id="blackjack-search" type="search" placeholder={t('casinoSearchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="blackjack-room-list">{visibleRooms.length === 0 && <p>{search ? t('casinoNoSearchResults') : t('blackjackNoRooms')}</p>}
            {visibleRooms.map((entry) => <div className="blackjack-room" key={entry.id}>
              <div><strong>{entry.name}</strong><small>{entry.hasPassword ? t('casinoHasPassword') : t('casinoPublicRoom')} · {t('casinoSeatCount', { count: entry.count, max: 6 })} · {entry.phase === 'BETTING' ? t('casinoPhaseBetting') : entry.phase === 'PLAYING' ? t('casinoPhasePlaying') : t('casinoPhaseOpen')}</small></div>
              {joinRoom === entry.id ? <form onSubmit={(event) => { event.preventDefault(); perform(() => blackjackApi.join(entry.id, joinPassword)); }}>
                <input type="password" aria-label={t('casinoRoomPasswordAria', { name: entry.name })} value={joinPassword} onChange={(e) => setJoinPassword(e.target.value)} />
                <button disabled={busy || !joinPassword || Number(entry.count) >= 6}>{t('casinoEnter')}</button></form>
                : <button type="button" disabled={busy || Number(entry.count) >= 6} onClick={() => entry.hasPassword
                  ? (setJoinRoom(entry.id), setJoinPassword('')) : perform(() => blackjackApi.join(entry.id, null))}>{Number(entry.count) >= 6 ? t('casinoFull') : t('casinoJoin')}</button>}
            </div>)}</div></>}
      </div>
    </div> : <>
      <div className="blackjack-game-content">
        <div className="blackjack-table-heading"><strong>{room.roomName}</strong><span>HAND {room.roundNo || '—'} · {room.phase === 'START' ? t('casinoPhaseLobby') : room.phase === 'BETTING' ? t('casinoPhaseBetting') : room.phase === 'PLAYING' ? t('casinoPhasePlaying') : t('casinoPhaseOver')}</span></div>
          <div className="blackjack-round-status" role="status" aria-live="polite">
            <strong>{blackjackRoundMessage(room)}</strong>
            {(room.phase === 'BETTING' || room.phase === 'PLAYING') && <span>{room.phase === 'BETTING' ? t('blackjackBetDeadline') : mine ? t('blackjackChoosing', { name: mine.nickname }) : t('blackjackDealerTurn')} · {t('casinoSeconds', { count: remaining })}</span>}
          </div>
        <div className="cardroom-ring" data-seats={room.members.length}>
          <div className="cardroom-ring-felt" aria-hidden="true" />
          <div className="cardroom-ring-center">
            <div className="cardroom-ring-label"><small>{t('blackjackDealer')}</small><b>{room.dealerTotal ?? '—'}</b></div>
            <CardroomHand className="cardroom-ring-hand" cards={room.dealerCards} count={room.dealerCardCount} roundId={roundId} label={t('blackjackDealerCards')} />
            <span className="cardroom-ring-mark" aria-hidden="true">BLACKJACK <span>♠</span> PAYS 3 TO 2</span>
          </div>
          {ringSeats(room.members, room.me, 'playerId').map(({ player: seat, index, x, y }) => {
            const result = room.phase === 'COMPLETE' ? blackjackSeatResult(seat, unit) : null;
            const isMe = seat.playerId === room.me;
            return <div data-ring-seat={index} style={{ '--x': x, '--y': y, '--chip-x': `${-x * 110}px`, '--chip-y': `${-y * 90}px` }}
              className={`cardroom-ring-seat${seat.playerId === room.turnPlayerId ? ' acting' : ''}${isMe ? ' is-me' : ''}${result ? ` result-${result.kind}` : ''}`} key={seat.playerId}>
              <div className="cardroom-ring-label"><strong>{seat.nickname}{isMe ? t('casinoMeSuffix') : ''}</strong>{seat.host && <em>{t('casinoHost')}</em>}{seat.bot && <em>AI</em>}<b>{seat.total ?? '—'}</b></div>
              {seat.cardCount > 0 ? <CardroomHand className="cardroom-ring-hand" cards={seat.cards} count={seat.cardCount} roundId={roundId} label={isMe ? t('casinoMyCards') : t('casinoPlayerCards', { name: seat.nickname })} />
                : <div className="cardroom-ring-empty"><small>{seat.playing ? t('blackjackWaitingCards') : t('blackjackJoinsNext')}</small></div>}
              <div className="blackjack-seat-result cardroom-ring-status">{result ? <strong className={result.kind}>{result.kind === 'won' ? '♛ ' : ''}{result.label}</strong>
                : <strong>{room.phase === 'BETTING' && seat.playing ? (seat.wager != null ? t('casinoBetDone') : t('blackjackStatusWaiting')) : STATUS[seat.status] ? t(STATUS[seat.status]) : seat.status}</strong>}
                {seat.wager != null && <small className="blackjack-seat-bet">● {Number(seat.wager).toLocaleString()}{unit}</small>}</div>
              <ChipTransfer amount={seat.wager} roundId={roundId} unit={unit} />
            </div>;
          })}
        </div>
      </div>
      <div className="blackjack-actions">
        <div className="blackjack-balance"><CardroomChip amount={availableBalance} unit={unit} label={legacyRound ? t('blackjackLegacyWallet') : t('casinoChips')} /></div>
        {(room.phase === 'START' || room.phase === 'COMPLETE') && room.host && <button className="primary" disabled={busy} onClick={() => legacyRound ? backToGames() : act('start')}>{legacyRound ? t('blackjackContinueChips') : room.phase === 'COMPLETE' ? t('casinoNextHand') : t('casinoStartGame')}</button>}
        {room.phase === 'BETTING' && room.playing && <div className="blackjack-bet"><label htmlFor="blackjack-bet">{t('casinoBetAmount')}</label>
          <input id="blackjack-bet" type="number" min={room.minWager ?? BLACKJACK_MIN_WAGER} step="1" inputMode="numeric" value={room.myWager == null ? bet : String(room.myWager)}
            disabled={busy || room.myWager != null} onChange={(e) => setBet(e.target.value)} />
          <span>{unit}</span><button className="primary" disabled={busy || room.myWager != null || !validBet} onClick={() => act('bet', betAmount)}>{room.myWager == null ? t('casinoBet') : t('casinoBetDone')}</button></div>}
        {room.phase === 'BETTING' && room.host && !room.solo && <button disabled={busy || !canDeal} onClick={() => act('deal')}>{t('blackjackDeal')}</button>}
        {room.phase === 'PLAYING' && room.turnPlayerId === room.me && <><button disabled={busy} onClick={() => act('hit')}>{t('blackjackHit')}</button>
          <button className="primary" disabled={busy} onClick={() => act('stand')}>{t('blackjackStand')}</button>
          <button disabled={busy || !canDouble} onClick={() => act('double')}>{t('blackjackDouble')}</button></>}
        <button className="blackjack-leave" disabled={busy} onClick={() => perform(() => blackjackApi.leave(), true)}>{t('casinoLeaveRoom')}</button>
      </div>
      <p className="blackjack-note">{t('blackjackTimeoutNote')}</p>
    </>}
    {helpOpen && <aside id="blackjackHelp" className="blackjack-help-drawer" aria-label={t('blackjackHelpAria')}><header><h3>{t('casinoHowToPlay')}</h3><button ref={helpClose} type="button" onClick={closeHelp} aria-label={t('casinoCloseHelp')}>×</button></header>
      <div className="blackjack-help-body"><p>{t('blackjackHelpGoal')}</p>
        <dl><dt>{t('blackjackHit')}</dt><dd>{t('blackjackHelpHit')}</dd><dt>{t('blackjackStand')}</dt><dd>{t('blackjackHelpStand')}</dd><dt>{t('blackjackDouble')}</dt><dd>{t('blackjackHelpDouble')}</dd></dl>
        <p>{t('blackjackHelpPayout')}</p>
        <p>{t('blackjackHelpTimeout')}</p>
        <p>{t('blackjackHelpChips')}</p></div></aside>}
  </section></>;
}
