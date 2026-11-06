import '../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { pokerApi } from '../api/pokerApi.js';
import { pokerSeatView, pokerSplitWin } from '../game/pokerSeatView.js';
import { useI18n } from '../i18n.js';
import { casinoErrorText } from './casinoSafety.js';
import { newKey } from '../api/v1.js';
import { POKER_RANK_EXAMPLES, pokerRankCardsText } from '../game/pokerRankExamples.js';
import '../styles/poker.css';
import { BoardSlots, CardroomHand, ChipTransfer, VacantSeat, CardroomShowcase, CardroomChip } from './cardroom/LiveCards.jsx';
import { cardroomSeats, leaveCardroom } from './cardroom/motion.js';
import PokerRoomChat from './PokerRoomChat.jsx';
import '../styles/casino-obsidian.css';
import '../styles/cardroom.css';
import '../styles/cardroom-premium.css';

const STREETS = { preflop: 'pokerPreflop', flop: 'pokerFlop', turn: 'pokerTurn', river: 'pokerRiver' };
export default function PokerPanel({ engine, onBackToGames }) {
  const { t } = useI18n();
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
        if (active.current && owner === generation.current) { pollError.current = true; setError(casinoErrorText(e, t)); if (e.status === 404 || e.code === 'POKER_INVALID_ACTION') accept(null); }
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
      if (active.current) setError(casinoErrorText(e, t));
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
  return <><div id="casinoScrim" aria-hidden="true" /><section className="poker-panel casino-enamel-ui cardroom-panel" role="dialog" aria-modal="true" aria-label={t('pokerAria')} onKeyDown={e => { if (helpOpen && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeHelp(); } }}>
    <header className="poker-header"><div><small>CRIMSON CASINO · CARD ROOM</small><h2>{t('pokerTitle')} <span>{room?.solo ? 'SINGLE · AI' : 'SINGLE / 2–6 PLAYERS'}</span></h2></div>
      <div className="poker-header-buttons"><button ref={helpButton} type="button" className="poker-help-toggle" aria-expanded={helpOpen} aria-controls="pokerHelp" onClick={() => setHelpOpen(open => !open)}>{t('casinoHelp')}</button>{onBackToGames && <button type="button" className="cardroom-back" disabled={busy} onClick={backToGames}>{t('casinoBackToGames')}</button>}<button type="button" className="poker-close" onClick={() => engine?.closeCasino()} aria-label={t('pokerCloseAria')}>×</button></div></header>
    <p className="poker-note">{t('pokerNote')}{room?.chipBalance != null ? t('pokerWalletSuffix', { amount: Number(room.chipBalance).toLocaleString() }) : ''}</p>
    {error && <p className="poker-error" role="alert">{error}</p>}
    {!room ? <div className="poker-lobby">
      <div className="poker-intro"><CardroomShowcase game="poker" /><h3>{t('casinoSoloOrFriends')}</h3><p>{t('pokerIntro1')}<br />{t('pokerIntro2')}</p><button type="button" className="primary poker-solo-start" disabled={busy || loading} onClick={() => perform(() => pokerApi.create('', true))}>{t('pokerPlaySolo')}</button><small>{t('casinoSoloLineup')}<br />{t('pokerSoloRules')}</small></div>
      <div className="poker-room-list"><h3>{t('pokerOpenTables')}</h3><form onSubmit={e => { e.preventDefault(); perform(() => pokerApi.create(name)); }}>
        <input aria-label={t('pokerRoomNameAria')} placeholder={t('pokerTableName')} maxLength={30} value={name} onChange={e => setName(e.target.value)} />
        <button disabled={busy || loading}>{t('casinoCreateRoom')}</button></form>
        {loading && <p>{t('pokerLoadingTables')}</p>}
        {!loading && !rooms.length && <p className="poker-muted">{t('pokerNoRooms')}</p>}
        {rooms.map(r => <div className="poker-room" key={r.id}><div><b>{r.name}</b><small>{t('casinoSeatCount', { count: r.count, max: 6 })} · {r.phase === 'playing' ? t('pokerInGame') : t('pokerJoinable')}</small></div><button disabled={busy || r.phase === 'playing' || r.count >= 6} onClick={() => perform(() => pokerApi.join(r.id))}>{t('casinoJoin')}</button></div>)}
      </div>
    </div> : <>
      <div className="poker-game-content">
      <div className="poker-table-heading"><b>{room.name}</b><span>HAND {room.hand || '—'} · {room.phase === 'waiting' ? t('casinoPhaseLobby') : room.phase === 'showdown' ? t('casinoPhaseOver') : STREETS[room.street] ? t(STREETS[room.street]) : room.street}</span></div>
        <div className="poker-round-status">
        {myHand && <div className={`poker-current-hand${mine?.folded ? ' folded' : ''}`} role="status" aria-live="polite">
          <small>{mine?.folded ? t('pokerFoldedHand') : t('pokerCurrentHand')}</small>
          <strong>{myHand.name}<span> · {myHand.detail}</span></strong>
          <span className="poker-hand-hint">{myHand.complete ? t('pokerBestFive') : t('pokerStartingHand')}</span>
        </div>}
        {winners.length > 0 ? <div className="poker-winner-banner" role="status"><span aria-hidden="true">♛</span><div><small>{winners.length === 1 ? t('pokerWinner') : t('pokerWinners')}</small><strong>{winners.map(a => `${a.name}${a.id === room.me ? t('casinoMeSuffix') : ''}`).join(' · ')}</strong></div></div> : <p className="poker-message" aria-live="polite">{room.message}</p>}
        {room.phase === 'playing' && <div className={`poker-turn${actions.own ? ' mine' : ''}`} role="status">{actions.own ? t('pokerMyTurn') : opponent?.bot ? t('blackjackBotThinking', { name: opponent.name }) : t('blackjackPlayerTurn', { name: opponent?.name || '' })} · {t('casinoSeconds', { count: room.seconds })}</div>}
        {room.phase === 'showdown' && <div className="poker-awards">{room.awards.map(a => <p key={a.id} className={a.winner ? 'won' : 'returned'}><strong>{a.winner ? '♛ ' : ''}{a.name} {a.winner ? t('pokerPlusChips', { amount: a.prize.toLocaleString() }) : a.winner === false ? t('pokerRefund', { amount: a.refund.toLocaleString() }) : t('pokerPlusChips', { amount: a.amount.toLocaleString() })}</strong><span>{a.winner ? a.pots.join(' · ') : a.winner === false ? t('pokerUncalledReturned') : a.hand}</span>{a.winner && <span>{a.hand}{a.refund > 0 ? t('pokerUncalledExtra', { amount: a.refund.toLocaleString() }) : ''}</span>}</p>)}</div>}
        </div>
      <div className="cardroom-arena"><div className="poker-felt">
        <span className="cardroom-table-brand" aria-hidden="true">CRIMSON CASINO <span>♠ TEXAS HOLD’EM ♠</span></span>
        <div className="poker-pot"><CardroomChip amount={room.pot} label={t('pokerPot')} /></div>
        <BoardSlots cards={room.board} roundId={roundId} bestCards={bestCards} />

      </div>
      <div className="poker-seats">{cardroomSeats(room.players, room.me).map(({ player: p, position }) => { if (!p) return <VacantSeat key={`empty-${position}`} position={position} />; const award = roundAwards.get(p.id), seat = pokerSeatView(p, room); return <div key={p.id} data-seat={position} className={`poker-seat${p.id === room.turn ? ' acting' : ''}${p.folded || p.left ? ' folded' : ''}${p.id === room.me ? ' me' : ''}${award?.winner ? ' winner' : ''}`}>
        {award?.winner && <div className="poker-winner-badge">♛ {pokerSplitWin(award) ? t('pokerSplitWin') : t('pokerWin')}</div>}
        <div className="poker-seat-name"><b>{p.name}{p.id === room.me ? t('casinoMeSuffix') : ''}</b>{p.bot && <em className="poker-ai-badge">AI</em>}{p.dealer && <span title={t('blackjackDealer')}>D</span>}</div>
        {p.cards.length > 0 || p.inHand ? <CardroomHand className="poker-hole" cards={seat.showCards ? p.cards : []} count={seat.showCards ? p.cards.length : 2} roundId={roundId} bestCards={p.id === room.me ? bestCards : undefined} label={p.id === room.me ? t('casinoMyCards') : t('casinoPlayerCards', { name: p.name })} /> : <div className="poker-hidden-hand"><small>{t('pokerWaitNextHand')}</small></div>}
        {!seat.showCards && <small className="cardroom-private-status">{seat.thinking ? p.bot ? t('pokerThinking') : t('pokerChoosing') : p.folded ? t('pokerFoldedRound') : t('pokerHidden')}</small>}
        <ChipTransfer amount={p.bet} roundId={roundId} />
        <div className="poker-seat-result">
        {!p.showdownHand && <div className={`poker-seat-action ${seat.kind}`} title={t('pokerLastAction')} aria-label={t('pokerLastActionAria', { name: p.name, action: seat.label })}>{seat.label}</div>}
        {p.showdownHand && <div className="poker-showdown-hand"><b>{p.showdownHand.name}</b><span>{p.showdownHand.detail}</span></div>}
        {award?.winner && <div className="poker-seat-prize">{t('pokerPlusChips', { amount: award.prize.toLocaleString() })}</div>}
        </div>
        <CardroomChip amount={p.chips} label={t('pokerTableChips')} /><small className="poker-seat-bet">{p.bet > 0 ? t('pokerRoundBet', { amount: p.bet.toLocaleString() }) : '\u00a0'}</small>
      </div>; })}</div>
      </div></div>
      <div className="poker-actions">
        <CardroomChip amount={room.chipBalance} />
        {room.phase === 'playing' ? <>
          <button disabled={busy || !actions.own} onClick={() => act('fold')}>{t('pokerFold')}</button>
          <button className="primary" disabled={busy || !actions.own} onClick={() => act(actions.check ? 'check' : 'call')}>{actions.check ? t('pokerCheck') : t('pokerSeatCall', { amount: actions.call })}</button>
          <label>{t('pokerTotalBet')}<input type="number" aria-label={t('pokerRaiseAria')} min={Math.min(actions.min, actions.max)} max={actions.max} step="1" disabled={busy || !actions.canRaise} value={amount} onChange={e => setAmount(e.target.value)} /></label>
          <button disabled={busy || !actions.canRaise || !validRaise} onClick={() => act('raise')}>{t('pokerRaise')}</button>
          <button className="allin" disabled={busy || !actions.allin} onClick={() => act('allin')}>{t('pokerAllIn')}</button>
        </> : <><p>{soloFinished ? mine?.chips > 0 ? t('pokerSoloWon') : t('pokerSoloBroke') : room.solo ? t('pokerSoloNext') : room.host === room.me ? t('pokerNeedTwo') : t('blackjackWaitHost')}</p>{soloFinished ? <button className="primary" disabled={busy} onClick={() => perform(async () => { await pokerApi.leave(room.id); return pokerApi.create('', true); })}>{t('pokerNewSolo')}</button> : room.host === room.me && <button className="primary" disabled={busy || funded < 2} onClick={() => act('start')}>{room.hand ? t('casinoNextHand') : t('casinoStartGame')}</button>}</>}
        <button className="poker-leave" disabled={busy} onClick={() => perform(() => pokerApi.leave(room.id), true)}>{t('casinoLeaveRoom')}</button>
      </div>
      <p className="poker-note">{t('pokerWindowNote')}</p>
    </>}
    {helpOpen && <aside id="pokerHelp" className="poker-help-drawer" aria-label={t('pokerHelpAria')}><header><h3>{t('pokerHelpTitle')}</h3><button ref={helpClose} type="button" onClick={closeHelp} aria-label={t('casinoCloseHelp')}>×</button></header><div className="poker-help-body"><h4>{t('casinoHowToPlay')}</h4><p>{t('pokerHelpGoal')}</p><dl><dt>{t('pokerCheck')}</dt><dd>{t('pokerHelpCheck')}</dd><dt>{t('pokerCall')}</dt><dd>{t('pokerHelpCall')}</dd><dt>{t('pokerRaise')}</dt><dd>{t('pokerHelpRaise')}</dd><dt>{t('pokerFold')}</dt><dd>{t('pokerFoldedRound')}</dd><dt>{t('pokerAllIn')}</dt><dd>{t('pokerHelpAllIn')}</dd></dl><h4>{t('pokerRankingTitle')}</h4><ol className="poker-rank-list">{POKER_RANK_EXAMPLES.map(({ key, cards }) => <li key={key}><span className="poker-rank-name">{t(key)}</span><span className="poker-rank-cards" role="img" aria-label={t('pokerRankExampleAria', { cards: pokerRankCardsText(cards) })}>{cards.map((card, index) => <span key={index} className={`poker-rank-card${card.red ? ' red' : ''}${card.made ? '' : ' kicker'}`} aria-hidden="true">{card.rank}<small>{card.suit}</small></span>)}</span></li>)}</ol><p className="poker-rank-note">{t('pokerRankKickerNote')}</p><p>{t('pokerHelpTies')}</p><p>{t('pokerHelpSidePot')}</p><p>{t('pokerHelpWallet')}</p></div></aside>}
  </section>{room && <PokerRoomChat key={room.id} room={room} />}</>;
}
