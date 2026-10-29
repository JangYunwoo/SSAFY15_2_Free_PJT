import { call } from './v1.js';

export const casinoChipApi = {
  balance: () => call('GET', '/casino/chips'),
  exchange: (direction, quantity, key) => call('POST', '/casino/chips/exchange', { direction, quantity }, key),
};
