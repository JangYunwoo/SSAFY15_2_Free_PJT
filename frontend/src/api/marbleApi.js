import { call as request } from './v1.js';
import { observeCasinoWallet } from './casinoWalletEvents.js';

const call = (...args) => observeCasinoWallet(request(...args));

// 동글마블 (냥 · 카지노 칩 지갑)
const path = '/casino/marble';
const windowHeader = (windowId) => (windowId ? { headers: { 'X-Casino-Window': windowId } } : {});
export const marbleApi = {
  rooms: () => call('GET', `${path}/rooms`),
  me: (windowId) => call('GET', `${path}/me`, null, null, 5000, windowHeader(windowId)),
  create: (settings, look) => call('POST', `${path}/rooms`, { ...settings, look }),
  join: (id, look) => call('POST', `${path}/rooms/${id}/join`, { look }),
  state: (id, windowId) => call('GET', `${path}/rooms/${id}`, null, null, 5000, windowHeader(windowId)),
  closeWindow: (id, windowId) => call('POST', `${path}/rooms/${id}/window/close`, { windowId }, null, 5000, { keepalive: true }),
  action: (id, body) => call('POST', `${path}/rooms/${id}/actions`, body),
  leave: (id) => call('POST', `${path}/rooms/${id}/leave`),
};
