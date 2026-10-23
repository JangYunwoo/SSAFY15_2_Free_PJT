import { SurvivalClient } from './survivalClient.js';

export function soccerSocketUrl(room, env = import.meta.env, loc = location) {
  const base = env?.VITE_WS_BASE || env?.VITE_API_BASE || `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}`;
  return `${base.replace(/^http/, 'ws').replace(/\/$/, '')}/ws/soccer/${encodeURIComponent(room)}`;
}
export class SoccerClient extends SurvivalClient {
  constructor(options) { super({ ...options, basePath: '/soccer', url: options.url || soccerSocketUrl }); }
  input(input) { this.send({ t: 'input', ...input, seq: this.inputSequence = (this.inputSequence || 0) + 1 }); }
}
