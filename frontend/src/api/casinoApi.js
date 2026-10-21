import { call } from './v1.js';

export const casinoApi = {
  status: () => call('GET', '/casino'),
  spin: (key) => call('POST', '/casino/spins', null, key),
};
