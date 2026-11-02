import { observeCasinoWallet } from './casinoWalletEvents.js';
import { call as request, newKey } from './v1.js';

const call = (...args) => observeCasinoWallet(request(...args));

const path = '/casino/blackjack';
export const blackjackApi = {
  rooms: () => call('GET', `${path}/rooms`),
  state: (windowId) => call('GET', `${path}/me`, null, null, 5000, windowId ? { headers: { 'X-Casino-Window': windowId } } : {}),
  closeWindow: (windowId) => call('POST', `${path}/window/close`, { windowId }, null, 5000, { keepalive: true }),
  create: (name, password, solo = false) => call('POST', `${path}/rooms`, { name, password, solo }),
  join: (id, password) => call('POST', `${path}/rooms/${id}/join`, { password }),
  leave: () => call('POST', `${path}/leave`),
  action: (kind, amount) => call('POST', `${path}/actions`, amount == null ? { kind } : { kind, amount },
    kind === 'bet' || kind === 'double' ? newKey() : undefined),
};
