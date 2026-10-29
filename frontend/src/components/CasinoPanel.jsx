import { useEffect, useRef } from 'react';
import { useUi } from '../game/ui.js';
import PokerPanel from './PokerPanel.jsx';
import RoulettePanel from './RoulettePanel.jsx';
import BlackjackPanel from './BlackjackPanel.jsx';

const REEL_DIGITS = Array.from({ length: 10 }, (_, digit) => digit);

function CasinoReel({ digit, spinning, index }) {
  const drum = useRef(null);
  const angle = useRef(-7 * 36);
  const frame = useRef(null);
  const hasSpun = useRef(false);

  useEffect(() => {
    const element = drum.current;
    if (!element) return undefined;
    cancelAnimationFrame(frame.current);
    const shownDigit = Number.isInteger(Number(digit)) ? Number(digit) : 7;
    const setAngle = (value) => { angle.current = value; element.style.transform = `rotateX(${value}deg)`; };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setAngle(-shownDigit * 36);
      return undefined;
    }

    if (spinning) {
      hasSpun.current = true;
      let last = performance.now();
      const roll = (now) => {
        setAngle(angle.current - Math.min(now - last, 50) * (0.62 + index * 0.07));
        last = now;
        frame.current = requestAnimationFrame(roll);
      };
      frame.current = requestAnimationFrame(roll);
    } else if (hasSpun.current) {
      const from = angle.current;
      const desired = -shownDigit * 36;
      const remainder = ((from - desired) % 360 + 360) % 360;
      const to = from - 360 - remainder;
      const start = performance.now();
      const settle = (now) => {
        const progress = Math.min((now - start) / 760, 1);
        const easeOut = 1 - (1 - progress) ** 3;
        setAngle(from + (to - from) * easeOut);
        if (progress < 1) frame.current = requestAnimationFrame(settle);
        else hasSpun.current = false;
      };
      frame.current = requestAnimationFrame(settle);
    } else {
      setAngle(-shownDigit * 36);
    }
    return () => cancelAnimationFrame(frame.current);
  }, [digit, spinning, index]);

  return <div className={`casino-reel${spinning ? ' is-spinning' : ''}`} aria-hidden="true">
    <div className="casino-reel-drum" ref={drum}>
      {REEL_DIGITS.map((number) => <span className="casino-reel-face" key={number}
        style={{ transform: `rotateX(${number * 36}deg) translateZ(83px)` }}>{number}</span>)}
    </div>
  </div>;
}

export default function CasinoPanel({ engine, onTutorial }) {
  const state = useUi((s) => s.casino);
  const coins = useUi((s) => s.player?.coins ?? 0);
  if (!state) return null;
  if (state.kind === 'poker') return <PokerPanel engine={engine} />;
  if (state.kind === 'roulette') return <RoulettePanel engine={engine} onTutorial={onTutorial} />;
  if (state.kind === 'blackjack') return <BlackjackPanel engine={engine} />;
  const reels = state.reels || ['7', '7', '7'];
  const spinning = state.spinning || [false, false, false];
  const hasRules = Number.isFinite(state.wager);
  const canSpin = hasRules && !state.busy && coins >= state.wager;

  return <><div id="casinoScrim" aria-hidden="true" /><div className="casino-slot-frame">
    <button type="button" className="casino-tutorial-launch" onClick={() => onTutorial?.('slot')}>튜토리얼</button>
    <section id="casinoPanel" role="dialog" aria-modal="true" aria-label="크림슨 카지노 777 슬롯머신">
    <button type="button" className="casino-close" disabled={state.busy} onClick={() => engine?.closeCasino()} aria-label="카지노 닫기">×</button>
    <div className="casino-marquee" aria-hidden="true"><span>✦ ✦ ✦ ✦</span><strong>★</strong><span>✦ ✦ ✦ ✦</span></div>
    <div className="casino-brand">CRIMSON CASINO</div>
    <div className="casino-cabinet">
      <div className="casino-crown"><span>✦</span><strong>777 SLOT</strong><span>✦</span></div>
      <div className="casino-reel-frame" role="img" aria-label={state.busy ? '세 릴이 순서대로 회전 중' : `슬롯 결과 ${reels.join(' ')}`}>
        <span className="casino-payline" aria-hidden="true" />
        {reels.map((digit, index) => <CasinoReel key={index} digit={digit} spinning={spinning[index]} index={index} />)}
      </div>
      <div className="casino-controls">
        <span className="casino-jewel" aria-hidden="true" />
        <button type="button" className="casino-start" disabled={!canSpin} onClick={() => engine?.spinCasino()}
          aria-label={state.busy ? '릴이 돌아가는 중' : hasRules ? `${state.wager.toLocaleString()}냥으로 슬롯 돌리기` : '슬롯 준비 중'}>
          <span aria-hidden="true" />
        </button>
        <span className="casino-jewel" aria-hidden="true" />
      </div>
      <div className="casino-start-label">{state.busy ? '릴 회전 중…' : hasRules ? `${state.wager.toLocaleString()}냥 · 버튼을 눌러 돌리기` : '게임 준비 중…'}</div>
      <div className="casino-payout-slot" aria-hidden="true" />
    </div>
    <div className="casino-footer">
      <p className={`casino-result${state.error ? ' is-error' : ''}`} role={state.error ? 'alert' : undefined}
        aria-live={state.error ? undefined : 'polite'} title={state.error || undefined}>{state.error || (state.busy ? '첫째, 둘째, 셋째 릴이 차례로 멈춥니다…'
        : state.payout == null ? '777을 맞혀 보세요!'
          : state.payout > 0 ? `잭팟! +${state.payout.toLocaleString()}냥` : '이번에는 당첨되지 않았어요')}</p>
      {hasRules && <p className="casino-rules">1회 {state.wager.toLocaleString()}냥 · 7-7-7 당첨 {state.jackpot.toLocaleString()}냥 · 보유 {coins.toLocaleString()}냥</p>}
      {state.loading && <p className="casino-rules">게임 규칙을 불러오는 중…</p>}
    </div>
    </section>
  </div></>;
}
