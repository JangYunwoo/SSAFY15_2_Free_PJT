import { call, sessionVersion } from '../../api/v1.js';
import { RoomSocket, roomSocketUrl } from '../../net/RoomSocket.js';

export function survivalSocketUrl(room, env = import.meta.env, loc = location) {
  return roomSocketUrl('survival', room, env, loc);
}

// 서바이벌 · 축구 · 오리배 방 연결 (REST + 소켓). 소켓 · 다시 붙기 · 4009 는 공통 RoomSocket (S7)
export class SurvivalClient {
  constructor({ onRoom, onStatus, onError, onMessage, request = call, Socket = WebSocket, url = survivalSocketUrl, epoch = sessionVersion, timers = globalThis, now, stateTimeoutMs, basePath = '/survival' }) {
    Object.assign(this, { onRoom, onStatus, onError, onMessage, request, Socket, url, epoch, timers, basePath });
    this.owner = epoch(); this.appearances = new Map(); this.room = null; this.operation = 0;
    this.net = new RoomSocket({
      url: (id) => this.url(id), Socket, timers, now, stateTimeoutMs, current: () => this.current(), reconnectMs: 30_000, backoffMs: 500,
      messages: { takeover: '다른 창에서 게임방에 접속했어요.', ended: () => '게임방 연결이 끝났어요. 방 목록으로 돌아가 주세요.', timeout: '재접속 시간이 끝났어요. 방 목록으로 돌아가 주세요.' },
      onStatus: (s) => this.onStatus?.(s), onEnd: (message) => this.onError?.(message),
      onMessage: (m) => {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'denied') return this.onError?.(m.message);
        if (m.room) {
          if (this.net.stateTimeoutMs && (!['welcome', 'state', 'roster'].includes(m.t) || m.room.id !== this.net.roomId ||
            !Array.isArray(m.room.players) || m.room.players.some(p => !p || typeof p !== 'object' || typeof p.id !== 'string'))) return;
          // 방 단계마다 상태 수신 기한을 바꿀 수 있다 (배틀: 경기 준비 중에는 브라우저가 맵을 읽느라 몇 초 멈춰도 끊지 않게)
          if (this.stateTimeoutFor) this.net.stateTimeoutMs = this.stateTimeoutFor(m.room) || this.net.stateTimeoutMs;
          if (this.net.online()) this.accept(m);
        }
        else this.onMessage?.(m);
      },
    });
  }
  get socket() { return this.net.socket; }
  get want() { return this.net.want; }
  current() { return this.owner === this.epoch(); }
  async list() { return (await this.request('GET', `${this.basePath}/rooms`)).items; }
  async mine() { return this.request('GET', `${this.basePath}/me`); }
  async create(payload) { return this.enter(`${this.basePath}/rooms`, payload); }
  async createSolo(payload) { return this.enter(`${this.basePath}/solo`, payload); }
  async result() { return this.request('POST', `${this.basePath}/rooms/${this.room.id}/result`, {}); }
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
    this.room = room;
    this.net.connect(room.id, room.ws); this.accept({ t: 'welcome', room });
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
  send(message) { this.net.send(message); }
  input(input) { this.send({ t: 'input', ...input }); }
  close() { this.operation++; this.net.close(); }
  async leave() {
    const id = this.room?.id; this.send({ t: 'leave' }); this.close(); this.room = null;
    if (id && this.current()) await this.request('POST', `${this.basePath}/rooms/${id}/leave`, {});
  }
}
