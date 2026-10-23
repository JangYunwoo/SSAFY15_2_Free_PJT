import { call } from './v1.js';

const path = '/casino/roulette';
export const rouletteApi = {
  rooms: () => call('GET', `${path}/rooms`),
  state: () => call('GET', `${path}/me`),
  create: (name, password) => call('POST', `${path}/rooms`, { name, password }),
  join: (id, password) => call('POST', `${path}/rooms/${id}/join`, { password }),
  leave: () => call('POST', `${path}/leave`),
  action: (kind, key, amount) => call('POST', `${path}/actions`, amount == null ? { kind } : { kind, amount }, key),
};
