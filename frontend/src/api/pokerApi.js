import { call } from './v1.js';

const path = '/casino/poker';
export const pokerApi = {
  rooms: () => call('GET', `${path}/rooms`),
  me: () => call('GET', `${path}/me`),
  create: (name, solo = false) => call('POST', `${path}/rooms`, { name, solo }),
  join: (id) => call('POST', `${path}/rooms/${id}/join`),
  state: (id) => call('GET', `${path}/rooms/${id}`),
  action: (id, revision, kind, amount) => call('POST', `${path}/rooms/${id}/actions`, { revision, kind, amount }),
  leave: (id) => call('POST', `${path}/rooms/${id}/leave`),
};
