import { playCasinoSound } from '../../game/casinoSounds.js';
import { useEffect, useRef, useState } from 'react';
import { ObsidianCard } from '../casinoLounge/ObsidianArt.jsx';
import { cardPose, cardSlots, cardTransition, chipDelta } from './motion.js';

const chipArt = `${import.meta.env.BASE_URL}assets/casino-chip-red-45deg.png`;

export function CardroomShowcase({ game }) {
  const cards = game === 'poker' ? [12, 25, 38] : [51, 48];
  return <div className={`cardroom-showcase ${game}`} aria-hidden="true">
    <div className="cardroom-showcase-halo" />
    <div className="cardroom-showcase-cards">{cards.map((value, index) => <div key={value} style={{ '--fan-index': index, '--fan-count': cards.length }}><ObsidianCard value={value} index={index} /></div>)}</div>
    <img className="cardroom-showcase-chip first" src={chipArt} alt="" />
    <img className="cardroom-showcase-chip second" src={chipArt} alt="" />
    <span className="cardroom-showcase-caption">{game === 'poker' ? 'TEXAS HOLD’EM' : 'BLACKJACK · 21'}</span>
  </div>;
}

export function CardroomChip({ amount, label = '카지노 칩', unit = '칩' }) {
  return <span className="cardroom-chip-amount"><img src={chipArt} alt="" /><span><small>{label}</small><strong>{Number(amount ?? 0).toLocaleString()}<small> {unit}</small></strong></span></span>;
}

function LiveCard({ value, index, best, simple }) {
  const previous = useRef(undefined);
  const [pose, setPose] = useState(() => cardPose('deal', value, 0));
  useEffect(() => {
    const mode = cardTransition(previous.current, value);
    previous.current = value;
    if (mode === 'none') {
      setPose(cardPose('none', value, 500));
      return;
    }
    const delay = mode === 'deal' ? index * 80 : 0;
    let stopSound = () => {};
    const soundTimer = setTimeout(() => { stopSound = playCasinoSound('card'); }, delay);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setPose(cardPose('none', value, 500));
      return () => { clearTimeout(soundTimer); stopSound(); };
    }
    let frame;
    const start = performance.now();
    setPose(cardPose(mode, value, 0, delay));
    const tick = now => {
      setPose(cardPose(mode, value, now - start, delay));
      if (now - start < 500 + delay) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); clearTimeout(soundTimer); stopSound(); };
  }, [value, index]);
  return <span className={`cardroom-card${best ? ' best' : ''}`}><ObsidianCard simple={simple} value={value ?? undefined} hidden={value === null} pose={pose} index={index} /></span>;
}

export function CardroomHand({ cards = [], count = cards.length, roundId, bestCards, className = '', label = '카드', simple = false }) {
  return <div className={`cardroom-hand ${className}`} role="group" aria-label={label}>{cardSlots(cards, count).map(({ index, value }) => <LiveCard key={`${roundId}:${index}`} value={value} index={index} simple={simple} best={value !== null && bestCards?.has(value)} />)}</div>;
}

export function BoardSlots({ cards, roundId, bestCards, simple = false }) {
  return <div className="poker-board" aria-label="공유 카드">{Array.from({ length: 5 }, (_, index) => cards[index] == null
    ? <span key={`${roundId}:${index}`} className="cardroom-card-empty" aria-label="공유 카드 대기"><span aria-hidden="true">♠</span></span>
    : <LiveCard simple={simple} key={`${roundId}:${index}`} value={cards[index]} index={index} best={bestCards?.has(cards[index])} />)}</div>;
}

export function VacantSeat({ position }) {
  return <div className="cardroom-vacant" data-seat={position} aria-label={`${position + 1}번 빈 좌석`}><span aria-hidden="true">♧</span><small>빈 좌석</small></div>;
}

export function ChipTransfer({ amount, roundId, unit = '칩' }) {
  const previous = useRef({ roundId, amount: 0 });
  const [transfer, setTransfer] = useState(null);
  useEffect(() => {
    const delta = chipDelta(previous.current.roundId === roundId ? previous.current.amount : 0, amount);
    previous.current = { roundId, amount };
    if (!delta) { setTransfer(null); return; }
    setTransfer({ amount: delta, key: `${roundId}:${amount}` });
    const timer = setTimeout(() => setTransfer(null), 850);
    return () => clearTimeout(timer);
  }, [amount, roundId]);
  return transfer && <span key={transfer.key} className="cardroom-chip-transfer" aria-hidden="true"><img src={chipArt} alt="" /><b>+{transfer.amount.toLocaleString()}{unit}</b></span>;
}
