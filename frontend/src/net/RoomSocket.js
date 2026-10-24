// ============================================================
//  게임방 소켓 공통 (서버 다듬기 S7, 설계 D-1) — 축구 · 오리배 · 서바이벌 · 카트 · 레이싱 방이 함께 쓴다 (TS 에서도).
//  - 주소: roomSocketUrl('soccer', id) → ws(s)://<VITE_WS_BASE | VITE_API_BASE | 지금 주소>/ws/soccer/{id}
//  - 다시 붙기: 끊기면 backoff(기본 400ms × 2^n, 최대 3초)로 같은 방 주소에 다시. 재입장 표는 방 번호 + 로그인 쿠키 —
//    서버(RoomHub)가 소속을 다시 붙기 시간(기본 20초) 동안 들고 있어서 같은 자리로 이어진다
//  - 그만 붙는 닫힘: 4009 다른 창 · 4401 로그인 · 4403 소속 아님 · 1000 정상 종료 (메시지는 게임마다)
//  - 버전: current() 가 false 가 되면(로그인 계정이 바뀜 = sessionVersion) 지난 소켓의 메시지를 버리고 닫는다
//  - 지난 소켓(seq 가 다름)에서 늦게 온 메시지 · 닫힘은 무시
// ============================================================

/** 다시 붙지 않는 닫힘 코드 */
export const ROOM_CLOSE_FINAL = Object.freeze([4009, 4401, 4403, 1000]);
export const ROOM_TAKEOVER = 4009;

/** 게임방 소켓 주소 (game = 'soccer' · 'duckboat' · 'survival' · 'kart-race' · 'racing') */
export function roomSocketUrl(game, room, env = import.meta.env, loc = globalThis.location) {
  const base = env?.VITE_WS_BASE || env?.VITE_API_BASE || `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}`;
  return `${base.replace(/^http/, 'ws').replace(/\/$/, '')}/ws/${game}/${encodeURIComponent(room)}`;
}

export class RoomSocket {
  /**
   * @param {object} o
   * @param {(id: string) => string} o.url 방 번호 → 소켓 주소
   * @param {(m: any) => void} o.onMessage JSON 메시지 하나
   * @param {() => boolean} [o.current] 로그인 버전이 그대로인지 (false 면 메시지를 버리고 닫음)
   * @param {(s: 'connecting'|'online'|'offline') => void} [o.onStatus]
   * @param {(message: string, code: number) => void} [o.onEnd] 그만 붙음 (다른 창 · 로그인 · 끝 · 다시 붙기 시간 지남)
   * @param {{ takeover?: string, ended?: (reason: string) => string, timeout?: string }} [o.messages]
   * @param {number} [o.reconnectMs] 끊긴 뒤 다시 붙어 볼 시간 (서버 다시 붙기 시간과 같게)
   * @param {number} [o.backoffMs] 첫 다시 붙기 간격 (2배씩, 최대 maxBackoffMs)
   */
  constructor({ url, onMessage, current = () => true, onStatus, onEnd, messages = {}, reconnectMs = 20_000, backoffMs = 400, maxBackoffMs = 3000,
    Socket = globalThis.WebSocket, timers = globalThis, now = () => Date.now() }) {
    Object.assign(this, { url, onMessage, current, onStatus, onEnd, reconnectMs, backoffMs, maxBackoffMs, Socket, timers, now });
    this.messages = {
      takeover: messages.takeover ?? '다른 창에서 방에 접속했어요.',
      ended: messages.ended ?? ((reason) => reason || '방 연결이 끝났어요.'),
      timeout: messages.timeout ?? '재접속 시간이 끝났어요.',
    };
    this.want = false; this.seq = 0; this.retry = 0; this.socket = null; this.roomId = null; this.disconnectedAt = null; this.retryTimer = null;
  }

  /** 이 방에 붙기 시작 (다시 붙기 횟수 · 시간 초기화) */
  connect(roomId) {
    this.roomId = roomId; this.want = true; this.disconnectedAt = null; this.retry = 0;
    this.open();
  }

  open() {
    if (!this.want || !this.current()) return this.close();
    const socket = new this.Socket(this.url(this.roomId)), seq = ++this.seq;
    this.socket = socket;
    this.onStatus?.('connecting');
    socket.onmessage = (event) => {
      if (seq !== this.seq) return;
      if (!this.current()) return this.close();
      let m; try { m = JSON.parse(String(event.data)); } catch { return; }
      this.onMessage?.(m);
    };
    socket.onclose = (event) => {
      if (seq !== this.seq || !this.want) return;
      this.socket = null;
      this.onStatus?.('offline');
      if (ROOM_CLOSE_FINAL.includes(event.code)) {
        this.want = false;
        this.onEnd?.(event.code === ROOM_TAKEOVER ? this.messages.takeover : this.messages.ended(event.reason), event.code);
        return;
      }
      this.disconnectedAt ??= this.now();
      if (this.now() - this.disconnectedAt >= this.reconnectMs) {
        this.want = false;
        this.onEnd?.(this.messages.timeout, event.code);
        return;
      }
      this.retryTimer = this.timers.setTimeout(() => this.open(), Math.min(this.maxBackoffMs, this.backoffMs * 2 ** this.retry++));
    };
    socket.onerror = () => {};
  }

  /** 방 상태를 받음 = 붙어 있음 (다시 붙기 횟수 · 시간 초기화) */
  online() {
    this.retry = 0; this.disconnectedAt = null;
    this.onStatus?.('online');
  }

  get connected() {
    return this.want && this.current() && this.socket?.readyState === 1;
  }

  send(message) {
    if (this.connected) this.socket.send(JSON.stringify(message));
  }

  /** 그만 붙고 닫는다 (다시 붙기 취소) */
  close() {
    this.want = false; this.seq++;
    if (this.retryTimer != null) this.timers.clearTimeout?.(this.retryTimer);
    this.retryTimer = null;
    const s = this.socket; this.socket = null;
    if (s) { s.onclose = null; s.close(); }
  }
}
