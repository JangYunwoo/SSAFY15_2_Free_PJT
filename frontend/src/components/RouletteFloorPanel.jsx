import { playCasinoSound } from '../game/casinoSounds.js';
import '../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { ROULETTE_MULTIPLIERS } from '../game/rouletteRules.js';
import { rouletteWheelAngle, validWheelWager, wheelCountdown, wheelResultVisible, wheelServerNow, wheelWagerAfterAdding } from '../game/rouletteWheelState.js';
import '../styles/rouletteFloor.css';
import { useI18n } from '../i18n.js';

const SECTOR = 360 / ROULETTE_MULTIPLIERS.length;
const COLORS = { 0: '#62192d', 1: '#23695d', 3: '#276c8d', 5: '#b36f36', 10: '#b13448', 20: '#ddb76b' };
const coordinate = (r, degrees) => [200 + Math.sin(degrees * Math.PI / 180) * r, 200 - Math.cos(degrees * Math.PI / 180) * r];
const amountText = (value) => Number(value ?? 0).toLocaleString('ko-KR');
const netText = (payout, wager) => `${payout - wager > 0 ? '+' : ''}${amountText(payout - wager)}`;

export function SharedRouletteWheel({ state }) {
  const { t } = useI18n();
  const wheel = useRef(null);
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame;
    const render = () => {
      const now = wheelServerNow(state, state.receivedAt);
      if (wheel.current) wheel.current.style.transform = `rotate(${rouletteWheelAngle(state, now, reduced.matches) * 180 / Math.PI}deg)`;
      frame = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frame);
  }, [state]);
  return <div className="floor-wheel" role="img" aria-label={t('rouletteFloorWheelAria')}>
    <span className="floor-wheel-pointer" aria-hidden="true" />
    <svg viewBox="0 0 400 400" aria-hidden="true" ref={wheel}>
      <circle cx="200" cy="200" r="196" fill="#211921" stroke="#d8b26c" strokeWidth="5" />
      <circle cx="200" cy="200" r="187" fill="#a87d3d" />
      {ROULETTE_MULTIPLIERS.map((multiplier, index) => {
        const [ax, ay] = coordinate(180, index * SECTOR - SECTOR / 2 + .1);
        const [bx, by] = coordinate(180, index * SECTOR + SECTOR / 2 - .1);
        const [tx, ty] = coordinate(144, index * SECTOR);
        const [px, py] = coordinate(187, index * SECTOR);
        return <g key={index}>
          <path d={`M200 200 L${ax} ${ay} A180 180 0 0 1 ${bx} ${by} Z`} fill={COLORS[multiplier]} stroke="#d7b168" strokeWidth=".65" />
          <circle cx={px} cy={py} r="2.1" fill="#ffebbc" />
          <text x={tx} y={ty} transform={`rotate(${index * SECTOR},${tx},${ty})`} fill={multiplier === 20 ? '#3a1522' : '#fff2d1'}
            fontSize={multiplier >= 10 ? 13 : 16} fontFamily="var(--font, Jua, sans-serif)" fontWeight="700" textAnchor="middle" dominantBaseline="middle">{multiplier ? `×${multiplier}` : '·'}</text>
        </g>;
      })}
      <circle cx="200" cy="200" r="35" fill="#431426" stroke="#d8b26c" strokeWidth="6" />
      <circle cx="200" cy="200" r="20" fill="#d7ad62" />
      <path d="M200 185 L205 196 L216 200 L205 204 L200 215 L195 204 L184 200 L195 196Z" fill="#562438" />
    </svg>
  </div>;
}

export default function RouletteFloorPanel({ engine, onTutorial }) {
  const { t } = useI18n();
  const state = useUi((s) => s.casino);
  const [now, setNow] = useState(Date.now());
  const [amount, setAmount] = useState('100');
  const dialog = useRef(null);
  const amountInput = useRef(null);
  useEffect(() => {
    if (!state?.floor || state.phase !== 'SPINNING') return undefined;
    const stopSound = playCasinoSound('roulette');
    const remaining = Math.max(0, Date.parse(state.resultAt) - wheelServerNow(state, state.receivedAt));
    const timer = setTimeout(stopSound, remaining);
    return () => { clearTimeout(timer); stopSound(); };
  }, [state?.floor, state?.phase, state?.roundNo]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => { const target = amountInput.current?.disabled ? dialog.current?.querySelector('button:not(:disabled)') : amountInput.current; (target ?? dialog.current)?.focus(); }, [state?.floor, state?.loading]);
  useEffect(() => {
    if (!state?.floor) return undefined;
    const escape = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.repeat) {
        event.preventDefault();
        engine?.standRoulette();
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [engine, state?.floor]);
  if (!state?.floor) return null;
  const serverNow = state.serverNow ? wheelServerNow(state, state.receivedAt, now) : now;
  const countdown = wheelCountdown(state, serverNow);
  const resultVisible = wheelResultVisible(state, serverNow);
  const betting = state.phase === 'BETTING' && countdown > 0;
  const hasBet = state.wager != null && state.wager > 0;
  const connectionFresh = state.receivedAt != null && now - state.receivedAt < 10000;
  const canBet = betting && !state.busy && !hasBet && state.mySeatNo != null && connectionFresh;
  const history = (state.recentResults ?? []).filter((entry) => entry.roundNo !== state.roundNo || resultVisible).slice(0, 5);
  const settlement = state.lastSettlement;
  const bettingSeconds = 15;
  const close = () => engine?.standRoulette();
  const onKeyDown = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    if (event.key !== 'Tab') return;
    const controls = [...dialog.current.querySelectorAll('button:not(:disabled),input:not(:disabled),[tabindex="0"]')];
    const first = controls[0], last = controls.at(-1);
    if (!first) { event.preventDefault(); dialog.current.focus(); return; }
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  };
  return <div className="floor-roulette-overlay">
    <section className="floor-roulette-panel casino-enamel-ui" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="floor-roulette-title" tabIndex={-1} onKeyDown={onKeyDown}>
      <header className="floor-roulette-header">
        <div><span className="floor-roulette-brand">CRIMSON CASINO</span><h2 id="floor-roulette-title">{t('rouletteTitle')}</h2></div>
        <div className="floor-roulette-header-actions">
          {onTutorial && <button type="button" className="floor-roulette-guide" onClick={() => onTutorial('roulette-floor')}>{t('casinoGuide')}</button>}
          <button type="button" className="floor-roulette-leave" disabled={state.busy} onClick={close}><kbd>Esc</kbd> {t('rouletteFloorStand')}</button>
          <div className="floor-roulette-seat">SEAT {String(state.mySeatNo ?? '—').padStart(2, '0')}<small>{t('rouletteFloorShared')}</small></div>
        </div>
        <button type="button" className="floor-roulette-close" disabled={state.busy} onClick={close} aria-label={t('rouletteFloorStand')}>×</button>
      </header>
      {state.loading ? <p role="status">{t('rouletteFloorCheckingSeat')}</p> : <div className="floor-roulette-content">
        <div className="floor-roulette-controls">
          <section className="floor-roulette-round" aria-label={t('rouletteFloorRoundAria')}>
            <span className="floor-roulette-eyebrow">ROUND {String(state.roundNo ?? 1).padStart(3, '0')}</span>
            <div className="floor-roulette-countdown"><span>{betting ? t('rouletteFloorUntilClose') : state.phase === 'SPINNING' && !resultVisible ? t('rouletteFloorSpinning') : state.phase === 'IDLE' ? t('rouletteFloorIdle') : t('rouletteFloorUntilNext')}</span>
              <strong>{String(countdown).padStart(2, '0')}<small>{t('rouletteFloorSecondsUnit')}</small></strong></div>
            <div className="floor-roulette-time-track" role="progressbar" aria-label={t('rouletteFloorTimeLeft')} aria-valuemin={0} aria-valuemax={bettingSeconds} aria-valuenow={betting ? Math.min(countdown, bettingSeconds) : 0}><i style={{ width: `${betting ? Math.min(countdown / bettingSeconds, 1) * 100 : 0}%` }} /></div>
          </section>
          {settlement && <p className="floor-roulette-settlement" role="status">{t('rouletteFloorSettledBet', { round: settlement.roundNo, amount: amountText(settlement.wager) })} · <strong>{t('rouletteFloorPaid', { amount: amountText(settlement.payout) })}</strong><br />{t('rouletteFloorNet', { amount: netText(settlement.payout, settlement.wager) })}</p>}
          <form className="floor-roulette-wager" onSubmit={(event) => { event.preventDefault(); if (canBet && validWheelWager(amount, state.chipBalance, state.maxWager)) engine?.betRouletteChips(Number(amount)); }}>
            <div className="floor-roulette-balance"><span>{t('casinoChipBalance')}</span><strong>{amountText(state.chipBalance)} <small>{t('casinoChipUnit')}</small></strong></div>
            <label htmlFor="floor-roulette-amount">{t('rouletteFloorThisBet')}</label>
            <div className="floor-roulette-amount"><input id="floor-roulette-amount" ref={amountInput} inputMode="numeric" type="number" min="1" step="1" max={Math.min(state.chipBalance ?? 0, state.maxWager ?? Number.MAX_SAFE_INTEGER)}
              value={hasBet ? String(state.wager) : amount} disabled={!canBet} onChange={(event) => setAmount(event.target.value)} /><span>{t('casinoChipUnit')}</span></div>
            <div className="floor-roulette-chip-row" aria-label={t('rouletteFloorAddChips')}>
              {[10, 100, 1000].map((chip) => <button type="button" key={chip}
                disabled={!canBet || wheelWagerAfterAdding(amount, chip, state.chipBalance, state.maxWager) == null}
                aria-label={t('rouletteFloorAddChip', { amount: amountText(chip) })}
                onClick={() => setAmount((current) => String(wheelWagerAfterAdding(current, chip, state.chipBalance, state.maxWager) ?? current))}><span aria-hidden="true">◈</span>+{amountText(chip)}</button>)}
            </div>
            <button className="floor-roulette-bet" type="submit" disabled={!canBet || !validWheelWager(amount, state.chipBalance, state.maxWager)}>{state.busy ? t('rouletteFloorChecking') : hasBet ? t('casinoBetDone') : betting ? t('rouletteFloorBetButton', { amount: validWheelWager(amount, state.chipBalance, state.maxWager) ? amountText(amount) : '0' }) : t('rouletteFloorWaitNext')}</button>
            <p className="floor-roulette-help">{hasBet ? t('rouletteFloorBetFinal') : t('rouletteFloorChipHelp')}</p>
          </form>
          <section className="floor-roulette-history" aria-label={t('rouletteFloorHistory')}><h3>{t('rouletteFloorHistory')} <small>RECENT 5</small></h3>
            <ol>{history.length ? history.map((entry) => <li key={entry.roundNo} title={t('rouletteFloorHistoryTitle', { round: entry.roundNo, result: entry.multiplier ? t('rouletteFloorTimes', { count: entry.multiplier }) : t('rouletteMiss') })} className={entry.multiplier ? 'is-win' : ''}>
              <small>Round {entry.roundNo}</small><strong>{entry.multiplier ? `×${entry.multiplier}` : t('rouletteMiss')}</strong></li>) : <li className="floor-roulette-no-history">{t('rouletteFloorFirstResult')}</li>}</ol>
          </section>
        </div>
        <aside className="floor-roulette-stage">
          <span className="floor-roulette-eyebrow">THE CRIMSON WHEEL</span>
          <SharedRouletteWheel state={state} />
          <div className="floor-roulette-outcome" aria-live="polite" aria-atomic="true">
            {resultVisible ? <><strong>{state.multiplier ? `×${state.multiplier}` : t('rouletteMiss')}</strong><span>{hasBet ? state.payout == null ? t('rouletteFloorSettling') : t('rouletteFloorPaidNet', { amount: amountText(state.payout), net: netText(state.payout, state.wager) }) : t('rouletteFloorSeeYou')}</span></>
              : <><strong>{hasBet ? t('casinoChipAmount', { amount: amountText(state.wager) }) : t('rouletteFloorWaitingLuck')}</strong><span>{state.phase === 'SPINNING' ? t('rouletteFloorAllWatching') : hasBet ? t('rouletteFloorBetAccepted') : t('rouletteFloorEvery15')}</span></>}
          </div>
          <div className="floor-roulette-legend">{[1, 3, 5, 10, 20].map((value) => <span key={value}><i style={{ background: COLORS[value] }} />×{value}</span>)}</div>
        </aside>
      </div>}
      {(state.error || !state.loading && !connectionFresh) && <p className="floor-roulette-error" role="alert">{state.error || t('rouletteFloorReconnecting')}</p>}
    </section>
  </div>;
}
