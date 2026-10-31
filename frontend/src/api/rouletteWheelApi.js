import { call } from './v1.js';

const path = '/casino/roulette/wheel';
export const rouletteWheelApi = {
  state: () => call('GET', path),
  presence: () => call('POST', `${path}/presence`),
  leave: () => call('POST', `${path}/leave`, null, null, 5000, { keepalive: true }),
  seat: (seatNo) => call('POST', `${path}/seat`, { seatNo }),
  bet: (roundId, amount, key) => call('POST', `${path}/bets`, { roundId, amount }, key),
};
