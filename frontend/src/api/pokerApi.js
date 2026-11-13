import { observeCasinoWallet } from './casinoWalletEvents.js';
import { call as request } from './v1.js';

const call = (...args) => observeCasinoWallet(request(...args));

const path = '/casino/poker';
export const pokerApi = {
  rooms: () => call('GET', `${path}/rooms`),
  me: (windowId) => call('GET', `${path}/me`, null, null, 5000, windowId ? { headers: { 'X-Casino-Window': windowId } } : {}),
  create: (name, rounds = 3, buyIn = 200, currency = 'COIN') => call('POST', `${path}/rooms`, { name, rounds, buyIn, currency }),
  join: (id) => call('POST', `${path}/rooms/${id}/join`),
  spectate: (id) => call('POST', `${path}/rooms/${id}/spectate`),
  settings: (id, settings) => call('POST', `${path}/rooms/${id}/settings`, settings),
  state: (id, windowId) => call('GET', `${path}/rooms/${id}`, null, null, 5000, windowId ? { headers: { 'X-Casino-Window': windowId } } : {}),
  closeWindow: (id, windowId) => call('POST', `${path}/rooms/${id}/window/close`, { windowId }, null, 5000, { keepalive: true }),
  action: (id, revision, kind, amount) => call('POST', `${path}/rooms/${id}/actions`, { revision, kind, amount }),
  chat: (id, text) => call('POST', `${path}/rooms/${id}/chat`, { text }),
  leave: (id) => call('POST', `${path}/rooms/${id}/leave`),
};
