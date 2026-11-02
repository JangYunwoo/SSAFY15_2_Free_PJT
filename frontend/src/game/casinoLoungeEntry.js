// The centered runner is 4.2 m wide; lounge entry starts at its right edge.
export const CASINO_LOUNGE_AREA = Object.freeze({ x0: 4.2 / 2, x1: 21.5, z0: -9.5, z1: 15.5 });
export const CASINO_LOUNGE_INTERACTION = Object.freeze({ kind: 'casino-lounge', label: '카지노 라운지 · 6종 게임 선택' });

const PRIORITY_KINDS = new Set(['exit', 'casino-cashier', 'roulette-seat', 'casino-sofa', 'slot', 'roulette']);

export function casinoLoungeInteraction({ x, z, nearest = null, busy = false, seated = false }) {
  if (busy || seated) return null;
  if (nearest && PRIORITY_KINDS.has(nearest.kind)) return nearest;
  const { x0, x1, z0, z1 } = CASINO_LOUNGE_AREA;
  return x >= x0 && x <= x1 && z >= z0 && z <= z1 ? CASINO_LOUNGE_INTERACTION : nearest;
}

export function canChooseLoungeGame({ busy = false, pending = null, activeRound = null }) {
  return !busy && !pending && !activeRound;
}

export function loungeRoundAfterCommand(snapshot, { method, startAtLobby = false } = {}) {
  if (snapshot.activeRound) return snapshot.activeRound;
  if (startAtLobby && method === 'enter') return null;
  return snapshot.lastRound || null;
}
