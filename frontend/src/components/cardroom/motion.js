const SEATS = { 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 5], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] };

export function cardroomSeats(players, me, idKey = 'id') {
  const own = players.findIndex(player => player[idKey] === me);
  const ordered = own < 0 ? players : [...players.slice(own), ...players.slice(0, own)];
  const positions = SEATS[ordered.length] || [];
  return Array.from({ length: 6 }, (_, position) => ({ position, player: ordered[positions.indexOf(position)] || null }));
}

export function cardSlots(cards = [], count = cards.length) {
  return Array.from({ length: Math.max(cards.length, count) }, (_, index) => ({ index, value: cards[index] ?? null }));
}

export function cardTransition(previous, next) {
  if (previous === undefined) return 'deal';
  if (previous === null && next !== null) return 'reveal';
  return 'none';
}

export function cardPose(mode, value, elapsed, delay = 0) {
  const ease = (duration, offset = 0) => {
    const progress = Math.min(1, Math.max(0, (elapsed - delay - offset) / duration));
    return 1 - (1 - progress) ** 3;
  };
  return {
    deal: mode === 'deal' ? ease(280) : 1,
    flip: value === null ? 0 : mode === 'none' ? 1 : mode === 'deal' ? ease(220, 280) : ease(300),
  };
}

export function chipDelta(previous, next) {
  return Math.max(0, Number(next || 0) - Number(previous || 0));
}

export async function leaveCardroom(leave, navigate) {
  await leave();
  navigate();
}
