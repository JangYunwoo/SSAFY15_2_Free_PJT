import { observeCasinoWallet } from './casinoWalletEvents.js';
import { call as request } from './v1.js';

const call = (...args) => observeCasinoWallet(request(...args));

const base = '/casino/lounge';
export const casinoLoungeApi = {
  identify: async () => (await call('GET', '/me')).player.id,
  forPlayer: (playerId) => {
    const post = (path, body, key) => call('POST', base + path, body, key, 5000, { headers: { 'X-Lounge-Player-ID': playerId } });
    return {
      enter: (key) => post('/enter', {}, key),
      state: () => call('GET', `${base}/state`),
      daily: (key) => post('/daily', {}, key),
      start: (body, key) => post('/rounds', body, key),
      action: (id, body, key) => post(`/rounds/${id}/actions`, body, key),
      leave: (key) => post('/leave', {}, key),
    };
  },
};
