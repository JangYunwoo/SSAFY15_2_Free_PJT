import { playCasinoSound } from '../game/casinoSounds.js';
import '../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { ROULETTE_MULTIPLIERS } from '../game/rouletteRules.js';
import { rouletteWheelAngle, validWheelWager, wheelCountdown, wheelResultVisible, wheelServerNow, wheelWagerAfterAdding } from '../game/rouletteWheelState.js';
import '../styles/rouletteFloor.css';

const SECTOR = 360 / ROULETTE_MULTIPLIERS.length;
const COLORS = { 0: '#62192d', 1: '#23695d', 3: '#276c8d', 5: '#b36f36', 10: '#b13448', 20: '#ddb76b' };
const coordinate = (r, degrees) => [200 + Math.sin(degrees * Math.PI / 180) * r, 200 - Math.cos(degrees * Math.PI / 180) * r];
const amountText = (value) => Number(value ?? 0).toLocaleString('ko-KR');
const netText = (payout, wager) => `${payout - wager > 0 ? '+' : ''}${amountText(payout - wager)}`;

export function SharedRouletteWheel({ state }) {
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
  return <div className="floor-wheel" role="img" aria-label="카지노의 모든 주민과 함께 돌아가는 30칸 룰렛">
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
        <div><span className="floor-roulette-brand">CRIMSON CASINO</span><h2 id="floor-roulette-title">크림슨 룰렛</h2></div>
        <div className="floor-roulette-header-actions">
          {onTutorial && <button type="button" className="floor-roulette-guide" onClick={() => onTutorial('roulette-floor')}>이용 안내</button>}
          <button type="button" className="floor-roulette-leave" disabled={state.busy} onClick={close}><kbd>Esc</kbd> 자리에서 일어나기</button>
          <div className="floor-roulette-seat">SEAT {String(state.mySeatNo ?? '—').padStart(2, '0')}<small>함께 보는 하나의 룰렛</small></div>
        </div>
        <button type="button" className="floor-roulette-close" disabled={state.busy} onClick={close} aria-label="자리에서 일어나기">×</button>
      </header>
      {state.loading ? <p role="status">좌석을 확인하고 있어요…</p> : <div className="floor-roulette-content">
        <div className="floor-roulette-controls">
          <section className="floor-roulette-round" aria-label="현재 라운드">
            <span className="floor-roulette-eyebrow">ROUND {String(state.roundNo ?? 1).padStart(3, '0')}</span>
            <div className="floor-roulette-countdown"><span>{betting ? '베팅 마감까지' : state.phase === 'SPINNING' && !resultVisible ? '룰렛 회전 중' : state.phase === 'IDLE' ? '주민을 기다리는 중' : '다음 라운드까지'}</span>
              <strong>{String(countdown).padStart(2, '0')}<small>초</small></strong></div>
            <div className="floor-roulette-time-track" role="progressbar" aria-label="베팅 남은 시간" aria-valuemin={0} aria-valuemax={bettingSeconds} aria-valuenow={betting ? Math.min(countdown, bettingSeconds) : 0}><i style={{ width: `${betting ? Math.min(countdown / bettingSeconds, 1) * 100 : 0}%` }} /></div>
          </section>
          {settlement && <p className="floor-roulette-settlement" role="status">Round {settlement.roundNo} · {amountText(settlement.wager)}칩 베팅 · <strong>{amountText(settlement.payout)}칩 지급</strong><br />순이익 {netText(settlement.payout, settlement.wager)}칩</p>}
          <form className="floor-roulette-wager" onSubmit={(event) => { event.preventDefault(); if (canBet && validWheelWager(amount, state.chipBalance, state.maxWager)) engine?.betRouletteChips(Number(amount)); }}>
            <div className="floor-roulette-balance"><span>보유 칩</span><strong>{amountText(state.chipBalance)} <small>칩</small></strong></div>
            <label htmlFor="floor-roulette-amount">이번 판 베팅</label>
            <div className="floor-roulette-amount"><input id="floor-roulette-amount" ref={amountInput} inputMode="numeric" type="number" min="1" step="1" max={Math.min(state.chipBalance ?? 0, state.maxWager ?? Number.MAX_SAFE_INTEGER)}
              value={hasBet ? String(state.wager) : amount} disabled={!canBet} onChange={(event) => setAmount(event.target.value)} /><span>칩</span></div>
            <div className="floor-roulette-chip-row" aria-label="칩 금액 추가">
              {[10, 100, 1000].map((chip) => <button type="button" key={chip}
                disabled={!canBet || wheelWagerAfterAdding(amount, chip, state.chipBalance, state.maxWager) == null}
                aria-label={`${amountText(chip)}칩 추가`}
                onClick={() => setAmount((current) => String(wheelWagerAfterAdding(current, chip, state.chipBalance, state.maxWager) ?? current))}><span aria-hidden="true">◈</span>+{amountText(chip)}</button>)}
            </div>
            <button className="floor-roulette-bet" type="submit" disabled={!canBet || !validWheelWager(amount, state.chipBalance, state.maxWager)}>{state.busy ? '확인 중…' : hasBet ? '베팅 완료' : betting ? `${validWheelWager(amount, state.chipBalance, state.maxWager) ? amountText(amount) : '0'}칩 베팅하기` : '다음 판을 기다려 주세요'}</button>
            <p className="floor-roulette-help">{hasBet ? '베팅한 칩은 취소되지 않아요. 일어나도 결과는 지급돼요.' : '칩 버튼을 누르면 입력 금액에 더해져요. 베팅 없이 구경해도 좋아요.'}</p>
          </form>
          <section className="floor-roulette-history" aria-label="지난 결과"><h3>지난 결과 <small>RECENT 5</small></h3>
            <ol>{history.length ? history.map((entry) => <li key={entry.roundNo} title={`Round ${entry.roundNo} ${entry.multiplier ? `${entry.multiplier}배` : '꽝'}`} className={entry.multiplier ? 'is-win' : ''}>
              <small>Round {entry.roundNo}</small><strong>{entry.multiplier ? `×${entry.multiplier}` : '꽝'}</strong></li>) : <li className="floor-roulette-no-history">첫 결과를 기다리고 있어요.</li>}</ol>
          </section>
        </div>
        <aside className="floor-roulette-stage">
          <span className="floor-roulette-eyebrow">THE CRIMSON WHEEL</span>
          <SharedRouletteWheel state={state} />
          <div className="floor-roulette-outcome" aria-live="polite" aria-atomic="true">
            {resultVisible ? <><strong>{state.multiplier ? `×${state.multiplier}` : '꽝'}</strong><span>{hasBet ? state.payout == null ? '칩을 정산하고 있어요' : `${amountText(state.payout)}칩 지급 · 순이익 ${netText(state.payout, state.wager)}칩` : '다음 판에도 함께해요'}</span></>
              : <><strong>{hasBet ? `${amountText(state.wager)}칩` : '행운을 기다리며'}</strong><span>{state.phase === 'SPINNING' ? '모든 주민이 같은 원판을 보고 있어요' : hasBet ? '베팅이 접수되었어요' : '15초마다 새로운 라운드'}</span></>}
          </div>
          <div className="floor-roulette-legend">{[1, 3, 5, 10, 20].map((value) => <span key={value}><i style={{ background: COLORS[value] }} />×{value}</span>)}</div>
        </aside>
      </div>}
      {(state.error || !state.loading && !connectionFresh) && <p className="floor-roulette-error" role="alert">{state.error || '연결을 다시 확인하고 있어요. 상태가 갱신되면 베팅할 수 있어요.'}</p>}
    </section>
  </div>;
}
