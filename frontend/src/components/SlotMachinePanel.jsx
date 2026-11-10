import '../styles/casino-controls.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { slotReelFrame, slotNetPayout } from '../game/casinoSlotMotion.js';
import { slotResultTitle } from './casinoSafety.js';
import '../styles/casinoSlot.css';
import { useI18n } from '../i18n.js';

const DIGITS = Array.from({ length: 10 }, (_, digit) => digit);
const number = (value) => Number(value ?? 0).toLocaleString('ko-KR');

function SlotReel({ state, index, variant, reducedMotion, onSettled }) {
  const drum = useRef(null), angle = useRef(-252), origin = useRef(-252), spin = useRef(null);
  useEffect(() => {
    const element = drum.current;
    if (!element) return undefined;
    if (state.phase !== 'SPINNING') {
      angle.current = -(state.reels?.[index] ?? 7) * 36;
      element.style.transform = `rotateX(${angle.current}deg)`;
      return undefined;
    }
    if (spin.current !== state.spinId) { spin.current = state.spinId; origin.current = angle.current; }
    let frame, complete = false;
    const animate = () => {
      const sampled = slotReelFrame({ elapsed: Date.now() - state.spinStartedAt,
        receivedElapsed: state.resultReceivedAt == null ? null : state.resultReceivedAt - state.spinStartedAt,
        index, digit: state.serverResult?.reels[index] ?? null, from: origin.current, variant, reducedMotion });
      angle.current = sampled.angle;
      element.style.transform = `rotateX(${angle.current}deg)`;
      if (sampled.settled && !complete) { complete = true; onSettled(state.spinId, index); }
      if (!sampled.settled) frame = requestAnimationFrame(animate);
    };
    animate();
    return () => cancelAnimationFrame(frame);
  }, [state.phase, state.spinId, state.spinStartedAt, state.serverResult, state.resultReceivedAt, state.reels, index, variant, reducedMotion, onSettled]);
  return <div className="slot-reel" aria-hidden="true"><div className="slot-drum" ref={drum}>
    {DIGITS.map((digit) => <span className={`slot-digit${digit === 7 ? ' is-seven' : ''}`} key={digit}
      style={{ transform: `rotateX(${digit * 36}deg) translateZ(var(--slot-reel-radius))` }}>{digit}</span>)}
  </div><span className="slot-reel-glass" /></div>;
}

export function SlotMachineView({ state, engine, onTutorial, variant = 'A', embedded = false, silent = false }) {
  const { t } = useI18n();
  const panel = useRef(null), start = useRef(null), completed = useRef(new Set()), completionId = useRef(null);
  const [motionOff, setMotionOff] = useState(false);
  const [systemReduced, setSystemReduced] = useState(() => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const reducedMotion = motionOff || systemReduced;
  const spinning = state.phase === 'SPINNING';
  const canSpin = !state.loading && !spinning && (state.recoverable || state.balanceVerified && state.chipBalance >= state.wager);
  const result = state.phase === 'RESULT' ? state.result : null;
  const net = result ? slotNetPayout(result) : 0;
  useEffect(() => {
    if (embedded) return undefined;
    (start.current?.disabled ? panel.current : start.current)?.focus();
    const escape = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !spinning) { event.preventDefault(); engine?.closeCasino(); }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [embedded, engine, spinning]);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setSystemReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const settled = useCallback((id, index) => {
    if (completionId.current !== id) { completionId.current = id; completed.current = new Set(); }
    if (completed.current.has(index)) return;
    completed.current.add(index);
    if (!silent) engine?.settleCasinoReel?.(index);
    if (completed.current.size === 3) engine?.revealCasinoSpin(id);
  }, [engine, reducedMotion, silent]);
  const keyDown = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!spinning) engine?.closeCasino(); }
    if (event.key !== 'Tab' || embedded) return;
    const elements = [...panel.current.querySelectorAll('button:not(:disabled),input:not(:disabled),[tabindex="0"]')];
    const first = elements[0], last = elements.at(-1);
    if (!first) { event.preventDefault(); panel.current.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  const id = `slot-title-${variant}${embedded ? '-demo' : ''}`;
  const card = <section className={`slot-panel casino-enamel-ui slot-variant-${variant}`} ref={panel} role={embedded ? 'region' : 'dialog'}
    aria-modal={embedded ? undefined : true} aria-labelledby={id} tabIndex={-1} onKeyDown={keyDown}>
    <header className="slot-header"><div><span>CRIMSON CASINO</span><h2 id={id}>{t('slotTitle')}</h2></div>
      {!embedded && <button type="button" className="slot-close" disabled={spinning} aria-label={t('slotCloseAria')} onClick={() => engine?.closeCasino()}>×</button>}</header>
    <div className="slot-content">
      <div className="slot-cabinet"><div className="slot-cabinet-top"><span aria-hidden="true">✦</span><strong>TRIPLE SEVEN</strong><span aria-hidden="true">✦</span></div>
        <div className="slot-reel-window" role="img" aria-label={spinning ? reducedMotion ? t('slotCheckingAria') : t('slotStoppingAria') : t('slotNumbersAria', { numbers: (state.reels ?? [7, 7, 7]).join(' ') })}>
          {[0, 1, 2].map((index) => <SlotReel key={index} state={state} index={index} variant={variant} reducedMotion={reducedMotion} onSettled={settled} />)}
          <i className="slot-payline" aria-hidden="true" /><span className="slot-payline-tip left" aria-hidden="true">▸</span><span className="slot-payline-tip right" aria-hidden="true">◂</span>
        </div>
        <div className="slot-cabinet-bottom"><span aria-hidden="true">◈</span><span>7 · 7 · 7 <b>{t('slotJackpotChips', { amount: number(state.jackpot ?? 1000) })}</b></span><span aria-hidden="true">◈</span></div>
        <div className="slot-coin-slot" aria-hidden="true" />
      </div>
      <div className="slot-controls">
        <div className="slot-balance"><span>{t('casinoChipBalance')}</span><strong>{!spinning && state.balanceVerified ? number(state.chipBalance) : t('slotChecking')} <small>{t('casinoChipUnit')}</small></strong></div>
        <div className="slot-cost"><span>{t('slotPerSpin')}</span><strong>{number(state.wager ?? 10)} <small>{t('casinoChipUnit')}</small></strong></div>
        <div className={`slot-result${result?.payout > 0 ? ' is-win' : ''}`} role="status" aria-live="polite" aria-atomic="true">
          <strong>{state.loading ? t('slotPreparing') : spinning ? reducedMotion ? t('slotCheckingResult') : t('slotReelsSpinning') : state.phase === 'ERROR' ? t('slotNeedsCheck') : result ? slotResultTitle(result, state.jackpot) : t('slotTryLuck')}</strong>
          <span>{spinning ? t('slotStopsInTurn') : result ? t('slotUsedPaid', { wager: number(result.wager), payout: number(result.payout) }) : t('slotPaytable', { jackpot: number(state.jackpot ?? 1000), triple: number(state.paytable?.triple ?? 380), two: number(state.paytable?.twoSevens ?? 50), one: number(state.paytable?.oneSeven ?? 10) })}</span>
          {!result && !spinning && <small>{t('slotRtpNotice')}</small>}
          {result && <small>{t('slotNet', { amount: `${net > 0 ? '+' : ''}${number(net)}` })}</small>}
        </div>
        <button type="button" className="slot-spin" ref={start} disabled={!canSpin} onClick={() => engine?.spinCasino()}
          aria-label={state.recoverable ? t('slotRecheckAria') : t('slotSpinAria', { amount: number(state.wager ?? 10) })}>{state.loading ? t('slotPreparingShort') : spinning ? t('slotSpinning') : state.recoverable ? t('slotCheckResult') : t('slotSpinButton', { amount: number(state.wager ?? 10) })}</button>
        {state.error && <p className="slot-error" role="alert">{state.error}</p>}
        {state.balanceError && <p className="slot-error" role="alert">{state.balanceError}</p>}
        {(!state.balanceVerified || state.phase === 'ERROR' && !state.recoverable) && !spinning && !state.loading && <button type="button" className="slot-reload" onClick={() => engine?.refreshCasinoSlot()}>{t('slotReload')}</button>}
        <p className="slot-help">{t('slotHelp')}</p>
      </div>
    </div>
    <footer className="slot-footer"><label><input type="checkbox" checked={motionOff || systemReduced} disabled={systemReduced} onChange={(event) => setMotionOff(event.target.checked)} />{t('slotMotionOff')}{systemReduced ? t('slotSystemSetting') : ''}</label>
      {onTutorial && <button type="button" onClick={() => onTutorial('slot')}>{t('casinoGuide')}</button>}
      {!embedded && <span><kbd>Esc</kbd> {t('close')}</span>}</footer>
  </section>;
  return embedded ? card : <div className="slot-overlay">{card}</div>;
}

export default function SlotMachinePanel(props) {
  const state = useUi((value) => value.casino);
  return state?.kind === 'slot' ? <SlotMachineView {...props} state={state} /> : null;
}
