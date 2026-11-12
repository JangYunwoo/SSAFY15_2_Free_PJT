import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n.js';

export function pokerWinners(awards = []) {
  const winners = new Map();
  for (const award of awards) if (award.winner && award.prize > 0) {
    const existing = winners.get(award.id);
    winners.set(award.id, { ...award, prize: (existing?.prize || 0) + award.prize });
  }
  return [...winners.values()];
}

export default function PokerWinner({ room }) {
  const { t } = useI18n();
  const [result, setResult] = useState(null), [position, setPosition] = useState(null);
  const last = useRef(null), element = useRef(null);
  const key = room.phase === 'showdown' && room.awards?.some(award => award.winner && award.prize > 0) ? `${room.id}:${room.hand}` : null;
  useEffect(() => {
    if (!key) { setResult(null); return; }
    if (last.current === key) return;
    last.current = key; setPosition(null); setResult({ key, winners: pokerWinners(room.awards) });
    const timer = setTimeout(() => setResult(null), 2200);
    return () => clearTimeout(timer);
  }, [key]);
  useLayoutEffect(() => {
    if (!result || !element.current) return;
    const arena = element.current.parentElement;
    const board = arena.querySelector('.poker-board'), topSeat = arena.querySelector('[data-seat="3"]'), left = arena.querySelector('[data-seat="1"]'), right = arena.querySelector('[data-seat="5"]');
    const fit = () => {
      if (!board || !topSeat || !left || !right) return;
      const a = arena.getBoundingClientRect(), b = board.getBoundingClientRect(), t = topSeat.getBoundingClientRect(), l = left.getBoundingClientRect(), r = right.getBoundingClientRect();
      const zoom = a.width / arena.offsetWidth || 1;
      const mobile = arena.offsetWidth <= 650;
      const top = mobile ? Math.max(l.top + l.height / 2, r.top + r.height / 2) - 40 : t.bottom + 7;
      const bottom = mobile ? top + 80 : b.top - 7;
      const width = mobile ? Math.max(70, r.left - l.right - 12) : Math.min(355, b.width + 24), height = Math.min(90, bottom - top);
      setPosition({ left: (b.left + b.width / 2 - a.left - width / 2) / zoom, top: (top - a.top + (bottom - top - height) / 2) / zoom, width: width / zoom, height: height / zoom, visibility: height >= 28 ? 'visible' : 'hidden' });
    };
    fit();
    const observer = new ResizeObserver(fit);
    for (const node of [arena, board, topSeat, left, right]) observer.observe(node);
    return () => observer.disconnect();
  }, [result?.key]);
  if (!result || result.key !== key) return null;
  const unit = t((room.handCurrency || room.currency) === 'LOUNGE_CHIP' ? 'casinoChipUnit' : 'currencyNyang');
  const { winners } = result, names = winners.map(winner => winner.name).join(' · '), total = winners.reduce((sum, winner) => sum + winner.prize, 0);
  return <aside ref={element} key={result.key} className={`poker-winner-flash${position?.height < 70 ? ' compact' : ''}`} style={position || { visibility: 'hidden' }} role="status" aria-label={winners.map(winner => t('casinoFriendsWinnerAria', { v0: winner.name, v1: winner.hand || '', v2: winner.prize.toLocaleString(), unit })).join('. ')}>
    <span className="poker-victory">♛ {winners.length > 1 ? 'WINNERS' : 'WINNER'}</span><strong className="poker-winner-name" title={names}>{names}</strong><span className="poker-winner-prize">{winners.length > 1 ? t('casinoFriendsTotal') : '+'}{total.toLocaleString()}{unit}{winners.length === 1 && <small>{winners[0].hand}</small>}</span>
  </aside>;
}
