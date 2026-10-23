import { call } from './v1.js';

const path = '/casino/roulette';
export const rouletteApi = {
  state: () => call('GET', path),
  join: () => call('POST', `${path}/join`),
  leave: () => call('POST', `${path}/leave`),
  action: (kind, key, amount) => call('POST', `${path}/actions`, amount == null ? { kind } : { kind, amount }, key),
};
