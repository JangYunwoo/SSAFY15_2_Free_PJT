import { racingSocketUrl } from '../../api/racingRoomApi.js';

/** 서버 방 보기 (backend RacingRoomMatch.view). */
export interface RoomPlayer {
  key: string;
  id: string | null;
  nickname: string;
  ai: boolean;
  slot: number;
  carId: string | null;
  carKey: string;
  stats: Record<string, number> | null;
  ready: boolean;
  loaded: boolean;
  connected: boolean;
  left: boolean;
  sectors: number;
  lap: number;
  rank: number;
  finished: boolean;
  finishTime: number | null;
  dnf: boolean;
}
export interface RoomResult {
  key: string;
  nickname: string;
  rank: number;
  dnf: boolean;
  finishTime: number | null;
  lapTimes: number[];
  rankChange?: { tierBefore: string; rpBefore: number; tier: string; rp: number; delta: number; event?: string } | null;
}
export interface RoomView {
  id: string;
  code: string;
  name: string;
  kind: 'RANKED' | 'FRIENDLY';
  tier: string;
  mapId: string;
  laps: number;
  players: RoomPlayer[];
  capacity: number;
  aiFill: boolean;
  phase: 'waiting' | 'loading' | 'countdown' | 'racing' | 'finished';
  host: string | null;
  me: string;
  serverTime: number;
  startAt: number;
  minPlayers: number;
  results?: RoomResult[];
}
/** 위치 묶음 한 줄: [slot, x, y, z, qx, qy, qz, qw, vx, vy, vz, steer, 받은 서버 시각 ms]. */
export type CarState = number[];
export interface SnapMessage {
  slot: number;
  placed: boolean;
  p: [number, number, number];
  q: [number, number, number, number];
}

const RECONNECT_MS = 20_000;
/** 서버 시계 추정에 쓰는 표본 수 (≈ 3초). */
const CLOCK_SAMPLES = 60;

/**
 * 방 소켓 /ws/racing/{roomId}: 방 상태 · 위치 묶음(20Hz) · snap 을 콜백으로, 끊기면 20초 안에서 다시 붙는다.
 * 서버 시계 = 내 시계 + offset (받은 위치 묶음의 서버 시각 − 받은 시각 중 큰 값 = 지연이 가장 짧았던 것).
 */
export class RoomClient {
  onRoom: ((room: RoomView) => void) | null = null;
  onStates: ((cars: CarState[], time: number) => void) | null = null;
  onSnap: ((m: SnapMessage) => void) | null = null;
  onError: ((message: string) => void) | null = null;
  onStatus: ((status: 'connecting' | 'online' | 'offline') => void) | null = null;
  room: RoomView;
  private socket: WebSocket | null = null;
  private want = true;
  private seq = 0;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnectedAt: number | null = null;
  private readonly clock: number[] = [];
  private offset = 0;

  private readonly url: (id: string) => string;

  constructor(room: RoomView, url: (id: string) => string = racingSocketUrl) {
    this.room = room;
    this.url = url;
    this.offset = room.serverTime - Date.now();
    this.open();
  }

  get myId(): string {
    return this.room.me;
  }

  get isHost(): boolean {
    return this.room.host === this.room.me;
  }

  /** 지금 서버 시각 (ms). */
  serverNow(): number {
    return Date.now() + this.offset;
  }

  private sample(serverTime: number): void {
    this.clock.push(serverTime - Date.now());
    if (this.clock.length > CLOCK_SAMPLES) this.clock.shift();
    this.offset = Math.max(...this.clock);
  }

  private open(): void {
    if (!this.want) return;
    const seq = ++this.seq;
    const socket = (this.socket = new WebSocket(this.url(this.room.id)));
    this.onStatus?.('connecting');
    socket.onmessage = (event) => {
      if (seq !== this.seq) return;
      let m: { t?: string; room?: RoomView; cars?: CarState[]; time?: number; message?: string } & Partial<SnapMessage>;
      try {
        m = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (m.t === 's' && m.cars && typeof m.time === 'number') {
        this.sample(m.time);
        this.onStates?.(m.cars, m.time);
      } else if (m.t === 'snap') this.onSnap?.(m as SnapMessage);
      else if (m.t === 'denied') this.onError?.(m.message ?? '');
      else if (m.room) {
        this.retry = 0;
        this.disconnectedAt = null;
        this.onStatus?.('online');
        this.room = m.room;
        if (m.t === 'welcome') this.sample(m.room.serverTime);
        this.onRoom?.(m.room);
      }
    };
    socket.onclose = (event) => {
      if (seq !== this.seq || !this.want) return;
      this.socket = null;
      this.onStatus?.('offline');
      if ([4009, 4401, 4403, 1000].includes(event.code)) {
        this.want = false;
        this.onError?.(event.code === 4009 ? '다른 창에서 방에 접속했어요.' : event.reason || '방 연결이 끝났어요.');
        return;
      }
      this.disconnectedAt ??= Date.now();
      if (Date.now() - this.disconnectedAt >= RECONNECT_MS) {
        this.want = false;
        this.onError?.('재접속 시간이 끝났어요.');
        return;
      }
      this.retryTimer = setTimeout(() => this.open(), Math.min(3000, 400 * 2 ** this.retry++));
    };
    socket.onerror = () => {};
  }

  send(message: object): void {
    if (this.want && this.socket?.readyState === 1) this.socket.send(JSON.stringify(message));
  }

  ready(on: boolean): void {
    this.send({ t: 'ready', ready: on });
  }

  start(): void {
    this.send({ t: 'start' });
  }

  loaded(): void {
    this.send({ t: 'loaded' });
  }

  /** 방을 나가고 소켓을 닫는다 (REST 나가기는 부르는 쪽이). */
  close(): void {
    this.want = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.socket?.readyState === 1) this.socket.send(JSON.stringify({ t: 'leave' }));
    this.socket?.close();
    this.socket = null;
    this.seq++;
  }
}
