// ============================================================
//  멀티플레이 게임방 연결 (/ws/v1/rooms/{roomId}, 로그인 세션 쿠키)
//  - 서버가 보내는 방 상태를 그대로 따라감 (점수·시간·결과는 서버 값만)
//  - 보내는 것은 망치질 { t:'whack', hole } 하나뿐
//  - 연결이 끊기면 방이 끝날 때까지 다시 붙음 → 서버가 같은 판 상태(welcome)를 다시 보내 줌
// ============================================================

const ACTIVE = new Set(['WAITING', 'READY', 'PLAYING']);

export function roomSocketUrl(roomId, loc = globalThis.location, base = import.meta.env?.VITE_API_BASE) {
  if (base) return `${base.replace(/^http/, 'ws').replace(/\/$/, '')}/ws/v1/rooms/${roomId}`;
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws/v1/rooms/${roomId}`;
}

// 서버 메시지 하나를 방 상태에 반영 (순수 함수 · 테스트용)
export function applyRoomMessage(room, m) {
  switch (m?.t) {
    case 'welcome': case 'room': case 'start': case 'end': case 'cancelled':
      return m.room ? { ...m.room, receivedAt: Date.now() } : room;
    case 'hit': case 'miss': {
      if (!room || !m.scores) return room;
      const players = room.players.map((p) => (p.playerId in m.scores ? { ...p, score: m.scores[p.playerId] } : p));
      return { ...room, players };
    }
    default:
      return room;
  }
}

export const roomActive = (room) => !!room && ACTIVE.has(room.status);

export class RoomClient {
  /**
   * @param roomId 방
   * @param on { room(room), message(m), closed(reason) }
   * @param deps 테스트용: { WebSocket, setTimeout, clearTimeout, url }
   */
  constructor(roomId, on = {}, deps = {}) {
    this.roomId = roomId; this.on = on;
    this.WS = deps.WebSocket || globalThis.WebSocket;
    this.setTimeout = deps.setTimeout || globalThis.setTimeout.bind(globalThis);
    this.clearTimeout = deps.clearTimeout || globalThis.clearTimeout.bind(globalThis);
    this.url = deps.url || roomSocketUrl(roomId);
    this.room = null; this.me = null; this.ws = null; this.want = true; this.retries = 0; this.timer = null;
    this.offset = 0; // 서버 시각 - 내 시각
    this.connect();
  }

  get connected() { return this.ws?.readyState === 1 && !!this.me; }
  serverNow() { return Date.now() + this.offset; }

  connect() {
    if (!this.want) return;
    let ws;
    try { ws = new this.WS(this.url); } catch { this.later(); return; }
    this.ws = ws;
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.receive(m); };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null; this.me = null;
      this.later();
    };
  }

  // 끊기면 1·2·4…최대 8초 뒤 다시. 방이 끝났거나 서버가 내보냈으면 그만
  later() {
    if (!this.want || (this.room && !roomActive(this.room))) return;
    const wait = Math.min(8000, 1000 * 2 ** this.retries++);
    this.timer = this.setTimeout(() => { this.timer = null; this.connect(); }, wait);
  }

  receive(m) {
    if (m.t === 'bye') { this.stop(); this.on.closed?.(m.reason, m.message); return; }
    if (m.t === 'welcome') { this.me = m.you; this.retries = 0; }
    if (m.room?.serverNow) this.offset = m.room.serverNow - Date.now();
    const next = applyRoomMessage(this.room, m);
    if (next !== this.room) { this.room = next; this.on.room?.(next); }
    this.on.message?.(m);
  }

  whack(hole) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'whack', hole }));
  }

  stop() {
    this.want = false;
    if (this.timer) this.clearTimeout(this.timer);
    this.timer = null;
    const ws = this.ws; this.ws = null; this.me = null;
    if (ws) { ws.onclose = null; ws.close(); }
  }
}
