import { call, sessionVersion } from '../api/v1.js';
import { RoomSocket, roomSocketUrl } from '../net/RoomSocket.js';

// ============================================================
//  섬 도로 레이스 "같이 달리기" 방 연결 (옛 카트 멀티 18단계에서 옮김 — 레이싱 리그 7단계): REST(방 목록·만들기·참가·나가기) + WebSocket /ws/kart-race/{roomId}
//  - 서버 상태(state 10Hz)·snap·denied 를 콜백으로. 끊기면 재접속 시간(20초) 안에서 다시 붙음 (공통 RoomSocket, S7)
//  - 로그인 계정이 바뀌면(sessionVersion) 지난 연결은 버림
// ============================================================

// 방 서버와 맞춘 값: 위치 보고 15Hz · 끊긴 뒤 재접속 20초 (백엔드 racing/multi)
export const MULTI = Object.freeze({ updateHz: 15, reconnectSeconds: 20 });

export function kartSocketUrl(room, env = import.meta.env, loc = globalThis.location) {
  return roomSocketUrl('kart-race', room, env, loc);
}

// 소켓 · 다시 붙기(20초) · 4009 는 공통 RoomSocket (S7)
export class KartRoomClient {
  constructor({ onRoom, onSnap, onStatus, onError, request = call, Socket = globalThis.WebSocket, url = kartSocketUrl, epoch = sessionVersion, timers = globalThis, now = () => Date.now() }) {
    Object.assign(this, { onRoom, onSnap, onStatus, onError, request, Socket, url, epoch, timers, now });
    this.owner = epoch(); this.room = null;
    this.net = new RoomSocket({
      url: (id) => this.url(id), Socket, timers, now, current: () => this.current(), reconnectMs: MULTI.reconnectSeconds * 1000, backoffMs: 400,
      onStatus: (s) => this.onStatus?.(s), onEnd: (message) => this.onError?.(message),
      onMessage: (m) => {
        if (m.t === 'denied') return this.onError?.(m.message);
        if (m.t === 'snap') return this.onSnap?.(m);
        if (m.room) { this.net.online(); this.room = m.room; this.onRoom?.(m.room); }
      },
    });
  }
  get socket() { return this.net.socket; }
  get want() { return this.net.want; }
  current() { return this.owner === this.epoch(); }
  // track 이 있으면 그 트랙 · 도로 코스 방만 (같이 달리기)
  async list(track = null) { return (await this.request('GET', track ? `/kart-rooms?track=${encodeURIComponent(track)}` : '/kart-rooms')).items; }
  async mine() { return this.request('GET', '/kart-rooms/me'); }
  async create(payload) { return this.enter('/kart-rooms', payload); }
  async join(id, payload = {}) { return this.enter(`/kart-rooms/${id}/join`, payload); }
  async enter(path, payload) {
    const room = await this.request('POST', path, payload);
    if (!this.current()) return null;
    this.connect(room);
    return room;
  }
  connect(room) {
    this.room = room;
    this.onRoom?.(room); this.net.connect(room.id, room.ws);
  }
  send(message) { this.net.send(message); }
  ready(on) { this.send({ t: 'ready', ready: !!on }); }
  start() { this.send({ t: 'start' }); }
  useItem() { this.send({ t: 'item' }); } // 19단계 아이템전: 효과는 서버 이벤트로 돌아옴
  position(msg) { this.send(msg); }
  close() { this.net.close(); }
  async leave() {
    const id = this.room?.id; this.send({ t: 'leave' }); this.close(); this.room = null;
    if (id && this.current()) { try { await this.request('POST', `/kart-rooms/${id}/leave`, {}); } catch { /* 이미 나감 */ } }
  }
}
