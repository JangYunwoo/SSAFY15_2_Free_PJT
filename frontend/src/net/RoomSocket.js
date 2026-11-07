// ============================================================
//  게임방 소켓 공통 (서버 다듬기 S7, 설계 D-1) — 축구 · 오리배 · 서바이벌 · 카트 · 레이싱 방이 함께 쓴다 (TS 에서도).
//  - 주소: roomSocketUrl('soccer', id) → ws(s)://<VITE_WS_BASE | VITE_API_BASE | 지금 주소>/ws/soccer/{id}
//    방 입장 응답에 ws 주소가 있으면(S8: /ws/blue/soccer/{id} 처럼 인스턴스 색이 박힘) connect(id, room.ws) 로 그 주소를 그대로 쓴다
//    — 배포 중에도 판이 돌던 프로세스로 다시 붙는다
//  - 다시 붙기: 끊기면 backoff(기본 400ms × 2^n, 최대 3초)로 같은 방 주소에 다시. 재입장 표는 방 번호 + 로그인 쿠키 —
//    서버(RoomHub)가 소속을 다시 붙기 시간(기본 20초) 동안 들고 있어서 같은 자리로 이어진다
//  - 그만 붙는 닫힘: 4009 다른 창 · 4401 로그인 · 4403 소속 아님 · 1000 정상 종료 (메시지는 게임마다)
//  - 버전: current() 가 false 가 되면(로그인 계정이 바뀜 = sessionVersion) 지난 소켓의 메시지를 버리고 닫는다
//  - 지난 소켓(seq 가 다름)에서 늦게 온 메시지 · 닫힘은 무시
// ============================================================

/** 다시 붙지 않는 닫힘 코드 */
export const ROOM_CLOSE_FINAL = Object.freeze([4009, 4401, 4403, 1000]);
export const ROOM_TAKEOVER = 4009;

/** 소켓 서버 바탕 주소 ws(s)://호스트 (끝 / 없음) */
export function roomSocketBase(env = import.meta.env, loc = globalThis.location) {
  const base = env?.VITE_WS_BASE || env?.VITE_API_BASE || `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}`;
  return base.replace(/^http/, 'ws').replace(/\/$/, '');
}

/** 게임방 소켓 주소 (game = 'soccer' · 'duckboat' · 'survival' · 'kart-race' · 'racing') */
export function roomSocketUrl(game, room, env = import.meta.env, loc = globalThis.location) {
  return `${roomSocketBase(env, loc)}/ws/${game}/${encodeURIComponent(room)}`;
}

/** 서버가 준 소켓 경로인지 (/ws/... 만, 글자 · 숫자 · - _ / 만) */
export function isRoomSocketPath(path) {
  return typeof path === 'string' && /^\/ws\/[A-Za-z0-9_\-/]+$/.test(path) && !path.includes('//');
}

export class RoomSocket {
  /**
   * @param {object} o
   * @param {(id: string) => string} o.url 방 번호 → 소켓 주소 (서버가 ws 경로를 주지 않았을 때)
   * @param {() => string} [o.base] 서버가 준 ws 경로 앞에 붙일 바탕 주소 (기본 roomSocketBase())
   * @param {(m: any) => void} o.onMessage JSON 메시지 하나
   * @param {() => boolean} [o.current] 로그인 버전이 그대로인지 (false 면 메시지를 버리고 닫음)
   * @param {(s: 'connecting'|'online'|'offline') => void} [o.onStatus]
   * @param {(message: string, code: number) => void} [o.onEnd] 그만 붙음 (다른 창 · 로그인 · 끝 · 다시 붙기 시간 지남)
   * @param {{ takeover?: string, ended?: (reason: string) => string, timeout?: string }} [o.messages]
   * @param {number} [o.reconnectMs] 끊긴 뒤 다시 붙어 볼 시간 (서버 다시 붙기 시간과 같게)
   * @param {number} [o.backoffMs] 첫 다시 붙기 간격 (2배씩, 최대 maxBackoffMs)
   * @param {number} [o.stateTimeoutMs] 방 상태 수신 기한. 양수면 첫 상태 전에는 전송하지 않음
   */
  constructor({ url, onMessage, current = () => true, onStatus, onEnd, messages = {}, reconnectMs = 20_000, backoffMs = 400, maxBackoffMs = 3000,
    Socket = globalThis.WebSocket, timers = globalThis, now = () => Date.now(), base = () => roomSocketBase(), stateTimeoutMs = 0 }) {
    Object.assign(this, { url, base, onMessage, current, onStatus, onEnd, reconnectMs, backoffMs, maxBackoffMs, Socket, timers, now });
    this.messages = {
      takeover: messages.takeover ?? '다른 창에서 방에 접속했어요.',
      ended: messages.ended ?? ((reason) => reason || '방 연결이 끝났어요.'),
      timeout: messages.timeout ?? '재접속 시간이 끝났어요.',
    };
    this.want = false; this.seq = 0; this.retry = 0; this.socket = null; this.roomId = null; this.path = null; this.disconnectedAt = null; this.retryTimer = null;
    this.stateTimeoutMs = Number.isFinite(stateTimeoutMs) && stateTimeoutMs > 0 ? stateTimeoutMs : 0;
    this.watch = null; this.deadlineTimer = null;
  }

  /**
   * 이 방에 붙기 시작 (다시 붙기 횟수 · 시간 초기화).
   * @param {string} roomId
   * @param {string} [path] 방 입장 응답의 ws 경로 (예: /ws/blue/soccer/{id}). 있으면 그대로, 없으면 url(roomId)
   */
  connect(roomId, path) {
    this.close();
    this.roomId = roomId; this.path = isRoomSocketPath(path) ? path : null; this.want = true;
    this.disconnectedAt = this.stateTimeoutMs ? this.now() : null; this.retry = 0;
    this.open();
  }

  /** 지금 붙을 주소 */
  address() {
    return this.path ? this.base() + this.path : this.url(this.roomId);
  }

  open() {
    if (!this.active()) return;
    const socket = new this.Socket(this.address()), seq = ++this.seq;
    this.socket = socket;
    if (this.stateTimeoutMs) this.watch = { kind: 'awaiting', dueAt: this.now() + this.stateTimeoutMs };
    socket.onmessage = (event) => {
      if (!this.active(seq)) return;
      let m; try { m = JSON.parse(String(event.data)); } catch { return; }
      this.onMessage?.(m);
    };
    socket.onclose = (event) => {
      if (seq !== this.seq || !this.want) return;
      if (!this.current()) return this.close();
      if (!ROOM_CLOSE_FINAL.includes(event.code) && !this.active(seq)) return;
      this.lost(event.code, event.reason);
    };
    socket.onopen = socket.onerror = () => { this.active(seq); };
    this.scheduleDeadline();
    this.onStatus?.('connecting');
  }

  active(seq = this.seq) {
    if (!this.want || seq !== this.seq) return false;
    if (!this.current()) { this.close(); return false; }
    if (this.stateTimeoutMs) {
      const now = this.now();
      if (this.disconnectedAt != null && now >= this.disconnectedAt + this.reconnectMs) {
        this.finish(this.messages.timeout, 1006); return false;
      }
      if (this.watch && now >= this.watch.dueAt) {
        this.lost(1006, '', this.watch.dueAt); return false;
      }
    }
    return true;
  }

  scheduleDeadline() {
    if (this.deadlineTimer != null) this.timers.clearTimeout?.(this.deadlineTimer);
    this.deadlineTimer = null;
    if (!this.stateTimeoutMs || !this.want) return;
    const dueAt = Math.min(this.watch?.dueAt ?? Infinity, this.disconnectedAt == null ? Infinity : this.disconnectedAt + this.reconnectMs);
    if (!Number.isFinite(dueAt)) return;
    const seq = this.seq, timer = this.timers.setTimeout(() => {
      if (seq !== this.seq || this.deadlineTimer !== timer) return;
      this.deadlineTimer = null;
      if (this.active(seq)) this.scheduleDeadline();
    }, Math.max(0, dueAt - this.now()));
    this.deadlineTimer = timer;
  }

  lost(code = 1006, reason = '', at = this.now()) {
    if (ROOM_CLOSE_FINAL.includes(code)) {
      this.finish(code === ROOM_TAKEOVER ? this.messages.takeover : this.messages.ended(reason), code); return;
    }
    this.discardSocket();
    this.disconnectedAt ??= at;
    const seq = this.seq;
    this.onStatus?.('offline');
    if (!this.want || seq !== this.seq) return;
    if (this.now() >= this.disconnectedAt + this.reconnectMs) {
      this.finish(this.messages.timeout, code); return;
    }
    const timer = this.timers.setTimeout(() => {
      if (seq !== this.seq || this.retryTimer !== timer) return;
      this.retryTimer = null; this.open();
    }, Math.min(this.maxBackoffMs, this.backoffMs * 2 ** this.retry++));
    this.retryTimer = timer;
    this.scheduleDeadline();
  }

  finish(message, code) {
    const hadSocket = !!this.socket;
    this.close();
    if (hadSocket) this.onStatus?.('offline');
    this.onEnd?.(message, code);
  }

  /** 방 상태를 받음 = 붙어 있음 (다시 붙기 횟수 · 시간 초기화) */
  online() {
    if (!this.active() || !this.socket) return false;
    if (this.stateTimeoutMs) {
      if (this.socket.readyState !== 1) return false;
      this.watch = { kind: 'confirmed', dueAt: this.now() + this.stateTimeoutMs };
    }
    this.retry = 0; this.disconnectedAt = null;
    this.scheduleDeadline();
    this.onStatus?.('online');
    return true;
  }

  get connected() {
    return this.active() && this.socket?.readyState === 1 && (!this.stateTimeoutMs || this.watch?.kind === 'confirmed');
  }

  send(message) {
    if (this.connected) this.socket.send(JSON.stringify(message));
  }

  /** 그만 붙고 닫는다 (다시 붙기 취소) */
  close() {
    this.want = false;
    if (this.retryTimer != null) this.timers.clearTimeout?.(this.retryTimer);
    this.retryTimer = null;
    this.disconnectedAt = null;
    this.discardSocket();
  }

  discardSocket() {
    this.seq++;
    if (this.deadlineTimer != null) this.timers.clearTimeout?.(this.deadlineTimer);
    this.deadlineTimer = null; this.watch = null;
    const s = this.socket; this.socket = null;
    if (s) { s.onopen = s.onmessage = s.onclose = s.onerror = null; s.close(); }
  }
}
