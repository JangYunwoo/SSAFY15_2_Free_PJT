import { playCasinoSound } from '../game/casinoSounds.js';
import '../styles/casino-controls.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { ROULETTE_MULTIPLIERS } from '../game/rouletteRules.js';
import { visibleRouletteResults } from '../game/roulettePresentation.js';
import { visibleRouletteRooms } from '../game/rouletteLobby.js';
import '../styles/roulette.css';
import { useI18n } from '../i18n.js';

const STEP = 360 / ROULETTE_MULTIPLIERS.length;
const MAX_PLAYERS = 8;
const colors = { 0: ['#671b2b', '#7c2536'], 1: ['#218276'], 3: ['#397fb7'], 5: ['#d88543'], 10: ['#c6434b'], 20: ['#efc36b'] };
const point = (radius, degrees) => {
  const radians = degrees * Math.PI / 180;
  return [180 + Math.sin(radians) * radius, 180 - Math.cos(radians) * radius];
};
const wedge = (index) => {
  const a = point(164, index * STEP - STEP / 2 + .1);
  const b = point(164, index * STEP + STEP / 2 - .1);
  return `M180 180 L${a[0]} ${a[1]} A164 164 0 0 1 ${b[0]} ${b[1]} Z`;
};

function RouletteWheel({ phase, segment, spunAt, spinKey, revealed, onSettled }) {
  const { t } = useI18n();
  const wheel = useRef(null);
  const pointer = useRef(null);
  const angle = useRef(0);
  const previous = useRef(null);
  useEffect(() => {
    const old = previous.current;
    previous.current = { phase, spunAt };
    const target = Number.isInteger(segment) ? -segment * STEP : 0;
    const animate = old?.phase === 'BETTING' && phase === 'COMPLETE' && old.spunAt !== spunAt
      && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate) {
      angle.current = target;
      if (wheel.current) wheel.current.style.transform = `rotate(${target}deg)`;
      if (pointer.current) pointer.current.style.transform = 'rotate(0deg)';
      if (phase === 'COMPLETE' && spinKey) onSettled(spinKey);
      return undefined;
    }
    const from = angle.current;
    const delta = ((from - target) % 360 + 360) % 360;
    const to = from - 360 * 6 - delta;
    const stopSound = playCasinoSound('roulette');
    let frame;
    let pointerAngle = 0;
    let pointerVelocity = 0;
    let last = performance.now();
    const begin = last;
    const move = (now) => {
      const dt = Math.min((now - last) / 1000, .05);
      last = now;
      const progress = Math.min((now - begin) / 5200, 1);
      const eased = 1 - (1 - progress) ** 3;
      const next = from + (to - from) * eased;
      const pegs = Math.max(0, Math.floor(-next / STEP) - Math.floor(-angle.current / STEP));
      // Spring–damper pointer: every passing rim peg gives it a small impulse.
      pointerVelocity += Math.min(pegs, 4) * Math.min(95, Math.abs(next - angle.current) * 3.2);
      pointerVelocity += (-145 * pointerAngle - 20 * pointerVelocity) * dt;
      pointerAngle = Math.max(-17, Math.min(17, pointerAngle + pointerVelocity * dt));
      angle.current = next;
      if (wheel.current) wheel.current.style.transform = `rotate(${next}deg)`;
      if (pointer.current) pointer.current.style.transform = `rotate(${pointerAngle}deg)`;
      if (now - begin < 6100) frame = requestAnimationFrame(move);
      else {
        if (pointer.current) pointer.current.style.transform = 'rotate(0deg)';
        stopSound();
        onSettled(spinKey);
      }
    };
    frame = requestAnimationFrame(move);
    return () => { cancelAnimationFrame(frame); stopSound(); };
  }, [phase, segment, spunAt, spinKey, onSettled]);

  return <div className="roulette-wheel-shell" role="img"
    aria-label={revealed && phase === 'COMPLETE' && segment != null ? t('rouletteResultAria', { result: ROULETTE_MULTIPLIERS[segment] ? `x${ROULETTE_MULTIPLIERS[segment]}` : t('rouletteMiss') }) : t('rouletteWheelAria')}>
    <div className="roulette-pointer" ref={pointer} aria-hidden="true" />
    <div className="roulette-wheel-viewport">
    <svg className="roulette-wheel" viewBox="0 0 360 360" ref={wheel} aria-hidden="true">
      <circle cx="180" cy="180" r="177" fill="#2b1921" stroke="#e8b75c" strokeWidth="5" />
      {ROULETTE_MULTIPLIERS.map((multiplier, index) => {
        const color = colors[multiplier][index % colors[multiplier].length];
        const [x, y] = point(135, index * STEP);
        return <g key={index}>
          <path d={wedge(index)} fill={color} stroke="#dbac63" strokeWidth=".55" />
          {multiplier > 0 && <text x={x} y={y} transform={`rotate(${index * STEP}, ${x}, ${y})`}
            textAnchor="middle" dominantBaseline="middle" fill={multiplier === 20 ? '#431322' : '#fff9df'}
            stroke={multiplier === 20 ? '#fff2bd' : '#38101d'} strokeWidth="2.2" paintOrder="stroke"
            fontSize={multiplier >= 10 ? '13' : '16'} fontWeight="900">{`×${multiplier}`}</text>}
        </g>;
      })}
      <circle cx="180" cy="180" r="176" fill="none" stroke="#f6d989" strokeWidth="4" />
      {ROULETTE_MULTIPLIERS.map((_, index) => {
        const [x, y] = point(173, index * STEP);
        return <circle key={index} cx={x} cy={y} r="2.1" fill="#fff2bf" />;
      })}
      <circle cx="180" cy="180" r="31" fill="#581526" stroke="#e8b75c" strokeWidth="6" />
      <circle cx="180" cy="180" r="15" fill="#dfb365" />
    </svg>
    </div>
  </div>;
}

export default function RoulettePanel({ engine, onTutorial }) {
  const { t } = useI18n();
  const state = useUi((s) => s.casino);
  const [now, setNow] = useState(Date.now());
  const [betInput, setBetInput] = useState('100');
  const [roomName, setRoomName] = useState('');
  const [passwordProtected, setPasswordProtected] = useState(false);
  const [createPassword, setCreatePassword] = useState('');
  const [roomSearch, setRoomSearch] = useState('');
  const [passwordRoom, setPasswordRoom] = useState(null);
  const [joinPassword, setJoinPassword] = useState('');
  const [revealedSpinKey, setRevealedSpinKey] = useState(null);
  const handleWheelSettled = useCallback((settledKey) => {
    setRevealedSpinKey(settledKey);
    engine?.revealRouletteResult(settledKey);
  }, [engine]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (state?.roundId) setBetInput(String(state.betAmount ?? 100));
  }, [state?.roundId]);
  if (state?.kind !== 'roulette') return null;
  if (state.loading) return <><div id="casinoScrim" aria-hidden="true" />
    <div className="roulette-loading casino-enamel-ui" role="status">{t('rouletteLoading')}</div>
  </>;
  if (state.lobby) {
    const rooms = visibleRouletteRooms(state.rooms, roomSearch);
    return <><div id="casinoScrim" aria-hidden="true" /><div className="casino-enamel-ui roulette-panel-frame roulette-lobby-frame">
      <button type="button" className="casino-tutorial-launch" onClick={() => onTutorial?.('roulette')}>{t('casinoTutorialButton')}</button>
      <section className="casino-enamel-ui roulette-panel roulette-lobby-panel" role="dialog" aria-modal="true" aria-label={t('rouletteLobbyAria')}>
        <header className="roulette-header">
          <div><small>CRIMSON CASINO · MULTIPLAYER</small><h2>{t('rouletteTitle')}</h2></div>
          <button type="button" className="roulette-close" onClick={() => engine?.closeCasino()} aria-label={t('rouletteCloseAria')}>×</button>
        </header>
        {state.error && <p className="roulette-error" role="alert">{state.error}</p>}
        {state.blockedUntil && <p className="roulette-error" role="alert">{t('rouletteBlocked', { time: new Date(state.blockedUntil).toLocaleTimeString() })}</p>}
        <div className="roulette-lobby-grid">
          <form className="roulette-create-room" onSubmit={(event) => {
            event.preventDefault();
            if (passwordProtected && createPassword.length < 4) return;
            engine?.createRouletteRoom(roomName, passwordProtected ? createPassword : null);
          }}>
            <h3>{t('casinoCreateRoom')}</h3>
            <label htmlFor="roulette-room-name">{t('casinoRoomName')}</label>
            <input id="roulette-room-name" maxLength={30} placeholder={t('rouletteRoomPlaceholder')} value={roomName}
              onChange={(event) => setRoomName(event.target.value)} />
            <label className="roulette-room-private-option" htmlFor="roulette-room-private">
              <input id="roulette-room-private" type="checkbox" checked={passwordProtected}
                onChange={(event) => { setPasswordProtected(event.target.checked); setCreatePassword(''); }} />
              {t('casinoSetPassword')}
            </label>
            {passwordProtected && <><label htmlFor="roulette-room-password">{t('casinoRoomPassword')}</label>
              <input id="roulette-room-password" type="password" autoComplete="new-password" minLength={4} maxLength={30}
                placeholder={t('casinoPasswordLength')} value={createPassword} onChange={(event) => setCreatePassword(event.target.value)} /></>}
            <button type="submit" disabled={state.busy || !!state.blockedUntil || (passwordProtected && createPassword.length < 4)}>{t('casinoCreateRoom')}</button>
            <p>{t('rouletteRoomRule', { max: MAX_PLAYERS })}</p>
          </form>
          <div className="roulette-room-browser">
            <h3>{t('casinoRoomList')}</h3>
            <label htmlFor="roulette-room-search">{t('casinoSearchTitle')}</label>
            <input id="roulette-room-search" type="search" placeholder={t('casinoSearchPlaceholder')} value={roomSearch}
              onChange={(event) => setRoomSearch(event.target.value)} />
            <div className="roulette-room-list">
              {rooms.length === 0 && <p className="roulette-empty-rooms">{roomSearch.trim() ? t('casinoNoSearchResults') : t('rouletteNoRooms')}</p>}
              {rooms.map((room) => <div className="roulette-room-row" key={room.id}>
                <div className="roulette-room-details"><strong>{room.name}</strong>
                  <small>{room.hasPassword ? t('casinoHasPassword') : t('casinoPublicRoom')} · {t('casinoSeatCount', { count: room.count, max: MAX_PLAYERS })} · {room.phase === 'BETTING' ? t('casinoPhaseBetting') : room.phase === 'COMPLETE' ? t('roulettePhaseChecking') : t('roulettePhaseReady')} · ROUND {room.roundNo}</small></div>
                {passwordRoom === room.id ? <form className="roulette-join-password" onSubmit={(event) => {
                  event.preventDefault();
                  if (joinPassword) engine?.joinRoulette(room.id, joinPassword);
                }}>
                  <input type="password" aria-label={t('casinoRoomPasswordAria', { name: room.name })} autoComplete="off" placeholder={t('roulettePassword')} value={joinPassword}
                    onChange={(event) => setJoinPassword(event.target.value)} />
                  <button type="submit" disabled={state.busy || !!state.blockedUntil || Number(room.count) >= MAX_PLAYERS || !joinPassword}>{t('casinoEnter')}</button>
                </form> : <button type="button" disabled={state.busy || !!state.blockedUntil || Number(room.count) >= MAX_PLAYERS}
                  onClick={() => room.hasPassword ? (setPasswordRoom(room.id), setJoinPassword('')) : engine?.joinRoulette(room.id, null)}>
                  {Number(room.count) >= MAX_PLAYERS ? t('casinoFull') : t('casinoJoin')}</button>}
              </div>)}
            </div>
          </div>
        </div>
      </section></div>
    </>;
  }
  if (!state.phase) return <><div id="casinoScrim" aria-hidden="true" /><div className="casino-enamel-ui roulette-panel-frame">
    <button type="button" className="casino-tutorial-launch" onClick={() => onTutorial?.('roulette')}>{t('casinoTutorialButton')}</button>
    <section className="casino-enamel-ui roulette-panel" role="dialog" aria-modal="true" aria-label={t('rouletteTitle')}>
      <header className="roulette-header">
        <div><small>CRIMSON CASINO · {state.roomName || 'MULTIPLAYER'}</small><h2>{t('rouletteTitle')}</h2></div>
        <div className="roulette-header-actions"><button type="button" className="roulette-leave-room" disabled={state.busy}
          onClick={() => engine?.leaveRouletteRoom()}>{t('casinoLeaveRoom')}</button>
          <button type="button" className="roulette-close" onClick={() => engine?.closeCasino()} aria-label={t('rouletteCloseAria')}>×</button></div>
      </header>
      <p role="alert">{state.error || t('rouletteLoadFailed')}</p>
    </section></div>
  </>;
  const { phase, members = [], host, joined, playing, wager, betReady, deadlineAt } = state;
  const spinKey = phase === 'COMPLETE' ? `${state.roundId}:${state.spunAt}` : null;
  const spinPending = phase === 'COMPLETE' && !!spinKey && revealedSpinKey !== spinKey;
  const seconds = Math.max(0, Math.ceil((Date.parse(deadlineAt || 0) - now) / 1000));
  const othersReady = members.filter((seat) => !seat.host && (phase !== 'BETTING' || seat.playing))
    .every((seat) => seat.ready);
  const canAct = joined && !state.busy && !state.loading;
  const betAmount = Number(betInput);
  const validBet = betInput.trim() !== '' && Number.isSafeInteger(betAmount)
    && betAmount >= Number(state.minBet ?? 1)
    && betAmount <= Number(state.coinBalance ?? 0);
  const visibleRecentResults = visibleRouletteResults(state.recentResults, state.roundNo, spinPending);
  return <><div id="casinoScrim" aria-hidden="true" /><div className="casino-enamel-ui roulette-panel-frame">
    <button type="button" className="casino-tutorial-launch" onClick={() => onTutorial?.('roulette')}>{t('casinoTutorialButton')}</button>
    <section className="casino-enamel-ui roulette-panel" role="dialog" aria-modal="true" aria-label={t('rouletteTitle')}>
      <header className="roulette-header">
        <div><small>CRIMSON CASINO</small><h2>{t('rouletteTitle')}</h2></div>
        <button type="button" className="roulette-close" onClick={() => engine?.closeCasino()} aria-label={t('rouletteLeaveAria')}>×</button>
      </header>
      <div className="roulette-main">
        <RouletteWheel phase={phase} segment={state.segment} spunAt={state.spunAt}
          spinKey={spinKey} revealed={!spinPending} onSettled={handleWheelSettled} />
        <aside className="roulette-info">
          <div className="roulette-phase">
            <small>ROUND {state.roundNo ?? 0}</small>
            <strong>{phase === 'START' ? t('roulettePhaseReady') : phase === 'BETTING' ? t('casinoPhaseBetting') : phase === 'COMPLETE' ? spinPending ? t('roulettePhaseSpinning') : t('roulettePhaseResult') : t('roulettePhaseJoining')}</strong>
            {phase === 'BETTING' && <b className="roulette-timer">{t('casinoSeconds', { count: seconds })}</b>}
          </div>
          <section className="roulette-history" aria-label={t('rouletteRecent')}>
            <h3>{t('rouletteRecent')}</h3>
            {visibleRecentResults === null ? <p role="status">{t('rouletteRecentFailed')}</p> : visibleRecentResults.length ? <ol>
              {visibleRecentResults.map((entry, index) => <li key={entry.roundNo ?? index}>
                <span>#{entry.roundNo}</span>
                <strong className={Number(entry.multiplier) === 0 ? 'roulette-history-miss' : ''}>
                  {Number(entry.multiplier) === 0 ? t('rouletteMiss') : `×${entry.multiplier}`}
                </strong>
              </li>)}
            </ol> : <p>{spinPending ? t('rouletteWheelSpinning') : t('rouletteNoResults')}</p>}
          </section>
          <section className="roulette-participants" aria-label={t('rouletteParticipantsAria')}>
            <h3>{t('rouletteParticipants')}</h3>
            <div className="roulette-seats">
              {members.map((seat, index) => <div className="roulette-seat" key={seat.playerId ?? index}>
                  <span>{index + 1}</span>
                  <div className="roulette-seat-name">
                    <strong>{seat.nickname}</strong>
                    {seat.host && <em>{t('casinoHost')}</em>}
                  </div>
                  {seat.wager != null && <small className="roulette-seat-wager">{t('rouletteSeatWager', { amount: Number(seat.wager).toLocaleString() })}</small>}
                  {!seat.host && <small>{seat.ready ? t('rouletteReady') : seat.playing || phase === 'START' ? t('rouletteWaiting') : t('blackjackStatusNext')}</small>}
                </div>)}
            </div>
          </section>
          {state.warningCount > 0 && <p className="roulette-warning">{t('rouletteWarnings', { count: state.warningCount })}</p>}
          {phase === 'BETTING' && !playing && <p className="roulette-help">{t('rouletteJoinedMidRound')}</p>}
          {phase === 'BETTING' && playing && <p className="roulette-help">{wager ? t('rouletteBetKept') : t('rouletteBetWarning')}</p>}
          {state.blockedUntil ? <p className="roulette-error" role="alert">{t('rouletteBlocked', { time: new Date(state.blockedUntil).toLocaleTimeString() })}</p>
            : state.error && <p className="roulette-error" role="alert">{state.error}</p>}
          <div className="roulette-actions">
            {phase === 'START' && joined && (host
              ? <button type="button" disabled={!canAct || !othersReady} onClick={() => engine?.rouletteAction('start')}>{t('rouletteStart')}</button>
              : <button type="button" disabled={!canAct || state.myReady} onClick={() => engine?.rouletteAction('ready')}>{t('rouletteReadyButton')}</button>)}
            {phase === 'BETTING' && playing && <>
              <div className="roulette-bet-entry">
                <label htmlFor="roulette-bet-amount">{t('casinoBetAmount')}</label>
                <input id="roulette-bet-amount" type="number" min={1} step="1" inputMode="numeric"
                  value={wager == null ? betInput : String(wager)} onChange={(event) => setBetInput(event.target.value)}
                  disabled={!canAct || wager != null} />
                <span>{t('currency')}</span>
                <button type="button" disabled={!canAct || wager != null || !validBet}
                  onClick={() => engine?.rouletteAction('bet', betAmount)}>{wager == null ? t('casinoBet') : t('casinoBetDone')}</button>
              </div>
              {host
                ? <button type="button" disabled={!canAct || !wager || !othersReady} onClick={() => engine?.rouletteAction('spin')}>{t('rouletteSpin')}</button>
                : <button type="button" disabled={!canAct || !wager || betReady} onClick={() => engine?.rouletteAction('bet-ready')}>{t('casinoBetDone')}</button>}
            </>}
          </div>
        </aside>
      </div>
    </section></div>
  </>;
}
