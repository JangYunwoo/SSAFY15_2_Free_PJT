import { SurvivalClient, survivalSocketUrl } from './survivalClient.js';
import { call } from '../../api/v1.js';

export function unpackBattleArt(value) {
  if (!value?.pixels64) return value;
  const pixels = Array.from(atob(value.pixels64), (c) => c.charCodeAt(0));
  if (pixels.length !== 64 * 40 * 4) return null;
  // The integrated scope is already painted in the body. Zoom is a category rule.
  return { pixels, grip: value.grip, muzzle: value.muzzle, scope: { enabled: false, integrated: true, pixels: new Array(64 * 40 * 4).fill(0) } };
}
export class BattleClient extends SurvivalClient {
  constructor(options = {}) {
    const request = options.request || call;
    super({ ...options, request: (method, path, ...args) => request(method, path.replace(/^\/survival(?=\/)/, '/survival/battle'), ...args),
      url: options.url || ((id) => survivalSocketUrl(id).replace('/ws/survival/', '/ws/battle/')) });
    this.inputSequence = 0;
  }
  accept(message) {
    const players = message.room.players.map((p) => p.art ? { ...p, art: Object.fromEntries(Object.entries(p.art).map(([key, entry]) => [key, { ...entry, art: unpackBattleArt(entry.art) }])) } : p);
    const me = players.find((p) => p.id === message.room.you);
    this.inputSequence = Math.max(this.inputSequence, (me?.ack ?? -1) + 1);
    super.accept({ ...message, room: { ...message.room, players, resultSaved: message.resultSaved ?? message.room.resultSaved } });
  }
  input(input) { const seq = this.inputSequence++; this.send({ t: 'input', ...input, seq }); return seq; }
  action(kind, target = -1, extra = {}) { this.send({ t: 'action', kind, target, ...extra }); }
  artworks() { return this.request('GET', '/survival/artworks'); }
  saveArtwork(category, art, revision) { return this.request('PUT', '/survival/artworks/' + category, { art, revision }); }
  history() { return this.request('GET', '/survival/history'); }
  practice(payload) { return this.enter('/survival/practice', payload); }
}
