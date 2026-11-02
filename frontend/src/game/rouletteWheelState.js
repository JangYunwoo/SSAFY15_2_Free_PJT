export const WHEEL_SECTOR_COUNT = 30;
const FULL_TURN = Math.PI * 2;
const SECTOR = FULL_TURN / WHEEL_SECTOR_COUNT;

export function wheelServerNow(snapshot, receivedAt, now = Date.now()) {
  return Date.parse(snapshot.serverNow) + Math.max(0, now - receivedAt);
}

export function wheelCountdown(snapshot, serverNow) {
  const deadline = snapshot.phase === 'BETTING' ? snapshot.bettingClosesAt
    : snapshot.phase === 'SPINNING' ? snapshot.resultAt : snapshot.nextRoundAt;
  return Math.max(0, Math.ceil((Date.parse(deadline) - serverNow) / 1000)) || 0;
}

export function wheelResultVisible(snapshot, serverNow) {
  return snapshot.phase === 'RESULT' || snapshot.phase === 'SPINNING' && serverNow >= Date.parse(snapshot.resultAt);
}

export function rouletteWheelAngle(snapshot, serverNow, reducedMotion = false) {
  const previous = snapshot?.recentResults?.find((entry) => entry.roundNo !== snapshot.roundNo);
  const from = Number.isInteger(previous?.segment) ? -previous.segment * SECTOR : 0;
  if (!Number.isInteger(snapshot?.segment)) return from;
  const target = -snapshot.segment * SECTOR;
  if (snapshot.phase !== 'SPINNING') return target;
  const start = Date.parse(snapshot.spinStartedAt), end = Date.parse(snapshot.resultAt);
  const progress = Math.max(0, Math.min(1, (serverNow - start) / Math.max(1, end - start)));
  if (reducedMotion) return progress >= 1 ? target : from;
  const delta = ((from - target) % FULL_TURN + FULL_TURN) % FULL_TURN;
  const to = from - FULL_TURN * 6 - delta;
  return from + (to - from) * (1 - (1 - progress) ** 3);
}

export function validWheelWager(value, balance, maximum = Number.MAX_SAFE_INTEGER) {
  const amount = Number(value);
  return String(value).trim() !== '' && Number.isSafeInteger(amount) && amount >= 1 && amount <= balance && amount <= maximum;
}

export function wheelWagerAfterAdding(value, increment, balance, maximum = Number.MAX_SAFE_INTEGER) {
  const current = Number(value);
  const base = Number.isSafeInteger(current) && current >= 0 ? current : 0;
  const total = base + increment;
  return validWheelWager(total, balance, maximum) ? total : null;
}

export function wheelBetKey(roundId) {
  return `roulette-wheel-bet-${roundId}`;
}
