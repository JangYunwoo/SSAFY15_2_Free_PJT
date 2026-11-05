const SEATS = { 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 5], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] };

export function cardroomSeats(players, me, idKey = 'id') {
  const own = players.findIndex(player => player[idKey] === me);
  const ordered = own < 0 ? players : [...players.slice(own), ...players.slice(0, own)];
  const positions = SEATS[ordered.length] || [];
  return Array.from({ length: 6 }, (_, position) => ({ position, player: ordered[positions.indexOf(position)] || null }));
}

// 앉은 사람 수만큼 테이블 둘레에 고르게 놓는다. 나는 항상 아래(0번), 나머지는 시계 방향.
// x · y 는 -1~1 단위원 좌표라 CSS 가 화면 크기에 맞는 반지름을 곱한다. 2명이면 위 · 아래로 마주 본다.
export function ringSeats(players, me, idKey = 'id') {
  const own = players.findIndex(player => player[idKey] === me);
  const ordered = own < 0 ? players : [...players.slice(own), ...players.slice(0, own)];
  const round = value => Math.round(value * 1000) / 1000 || 0;
  return ordered.map((player, index) => {
    const angle = Math.PI / 2 + (index * 2 * Math.PI) / ordered.length;
    return { player, index, x: round(Math.cos(angle)), y: round(Math.sin(angle)) };
  });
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
