import { call, sessionVersion } from '../../api/v1.js';

export function survivalSocketUrl(room, env = import.meta.env, loc = location) {
  const base = env?.VITE_WS_BASE || env?.VITE_API_BASE || `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}`;
  return `${base.replace(/^http/, 'ws').replace(/\/$/, '')}/ws/survival/${encodeURIComponent(room)}`;
}

export class SurvivalClient {
  constructor({ onRoom, onStatus, onError, request = call, Socket = WebSocket, url = survivalSocketUrl, epoch = sessionVersion, timers = globalThis, basePath = '/survival' }) {
    Object.assign(this, { onRoom, onStatus, onError, request, Socket, url, epoch, timers, basePath });
    this.owner = epoch(); this.appearances = new Map(); this.want = false; this.room = null; this.seq = 0; this.operation = 0;
  }
  current() { return this.owner === this.epoch(); }
  async list() { return (await this.request('GET', `${this.basePath}/rooms`)).items; }
  async mine() { return this.request('GET', `${this.basePath}/me`); }
  async create(payload) { return this.enter(`${this.basePath}/rooms`, payload); }
  async join(id, payload) { return this.enter(`${this.basePath}/rooms/${id}/join`, payload); }
  async enter(path, payload) {
    const operation = this.operation, room = await this.request('POST', path, payload);
    if (operation !== this.operation || !this.current()) {
      if (this.current()) await this.request('POST', `${this.basePath}/rooms/${room.id}/leave`, {});
      return null;
    }
    this.connect(room); return room;
  }
  connect(room) {
    if (!this.current()) return;
    this.room = room; this.want = true; this.disconnectedAt = 0; this.retry = 0;
    this.accept({ t: 'welcome', room }); this.open();
  }
  open() {
    if (!this.want || !this.current()) return this.close();
    const socket = new this.Socket(this.url(this.room.id)), seq = ++this.seq; this.socket = socket;
    this.onStatus?.('connecting');
    socket.onmessage = (event) => {
      if (seq !== this.seq) return;
      if (!this.current()) return this.close();
      let m; try { m = JSON.parse(event.data); } catch { return; }
      if (m.t === 'denied') return this.onError?.(m.message);
      if (m.room) { this.retry = 0; this.disconnectedAt = 0; this.onStatus?.('online'); this.accept(m); }
    };
    socket.onclose = (event) => {
      if (seq !== this.seq || !this.want) return;
      this.socket = null; this.onStatus?.('offline');
      if ([4009, 4401, 4403, 1000].includes(event.code)) { this.want = false; this.onError?.(event.code === 4009 ? '다른 창에서 게임방에 접속했어요.' : '게임방 연결이 끝났어요. 방 목록으로 돌아가 주세요.'); return; }
      this.disconnectedAt ||= Date.now();
      if (Date.now() - this.disconnectedAt >= 30000) { this.want = false; return this.onError?.('재접속 시간이 끝났어요. 방 목록으로 돌아가 주세요.'); }
      this.retryTimer = this.timers.setTimeout(() => this.open(), Math.min(3000, 500 * 2 ** this.retry++));
    };
    socket.onerror = () => {};
  }
  accept(message) {
    const room = message.room;
    if (message.t !== 'state') {
      for (const p of room.players || []) if (p.art || p.look) this.appearances.set(p.id, { art: p.art, look: p.look });
      this.rosterVersion = room.rosterVersion; this.rosterPending = false;
    } else if (this.rosterVersion !== room.rosterVersion && !this.rosterPending) { this.rosterPending = true; this.send({ t: 'roster' }); }
    this.room = { ...room, players: (room.players || []).map((p) => ({ ...this.appearances.get(p.id), ...p })) };
    this.onRoom?.(this.room);
  }
  send(message) { if (this.want && this.current() && this.socket?.readyState === 1) this.socket.send(JSON.stringify(message)); }
  input(input) { this.send({ t: 'input', ...input }); }
  close() { this.want = false; this.seq++; this.operation++; this.timers.clearTimeout(this.retryTimer); const socket = this.socket; this.socket = null; if (socket) { socket.onclose = null; socket.close(); } }
  async leave() {
    const id = this.room?.id; this.send({ t: 'leave' }); this.close(); this.room = null;
    if (id && this.current()) await this.request('POST', `${this.basePath}/rooms/${id}/leave`, {});
  }
}
