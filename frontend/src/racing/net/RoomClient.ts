import { racingSocketUrl } from '../../api/racingRoomApi.js';
import { RoomSocket } from '../../net/RoomSocket.js';

/** 서버 방 보기 (backend RacingRoomMatch.view). */
export interface RoomPlayer {
  key: string;
  id: string | null;
  nickname: string;
  ai: boolean;
  slot: number;
  carId: string | null;
  carKey: string;
  /** 그 사람 디자인 색 · 무늬 (서버 검사, 없으면 기본 색). */
  livery?: { color: number; accent?: number; pattern?: { kind: string; color: number; scale?: number } | null } | null;
  stats: Record<string, number> | null;
  /** 섬 캐릭터 외형 (운전석 얼굴 · 옷, 서버 CustomizationService.lookOf). 없으면 빈 운전석. */
  look?: unknown;
  /** 그린 차에서 얼굴 숨기기 (그 사람 설정). */
  hideDriver?: boolean;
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
  xp?: { points: number; xpBefore: number; xp: number; levelBefore: number; level: number; nextLevelAt: number } | null;
}
export interface RoomCompanion { id: string; nickname: string; }
export interface RoomView {
  id: string;
  /** 소켓 경로 (S8: 인스턴스 색이 박힘, 예 /ws/blue/racing/{id}). 없으면 /ws/racing/{id} */
  ws?: string;
  code: string;
  name: string;
  kind: 'RANKED' | 'ARCADE';
  tier: string;
  mapId: string;
  laps: number;
  players: RoomPlayer[];
  /** The host's active follow companion, visible in the lobby before the race grid is generated. */
  companions?: RoomCompanion[];
  /** 방장이 대기실에서 부른 AI 주민 (출발 인원에 셈, 출발하면 먼저 앉음). */
  invited?: RoomCompanion[];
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

type Message = { t?: string; room?: RoomView; cars?: CarState[]; time?: number; message?: string } & Partial<SnapMessage>;
export type ArcadeAction = 'booster' | 'shield' | 'spike' | 'missile' | 'mortar' | 'repair';

/**
 * 방 소켓 /ws/racing/{roomId}: 방 상태 · 위치 묶음(20Hz) · snap 을 콜백으로, 끊기면 20초 안에서 다시 붙는다 (공통 RoomSocket, S7).
 * 서버 시계 = 내 시계 + offset (받은 위치 묶음의 서버 시각 − 받은 시각 중 큰 값 = 지연이 가장 짧았던 것).
 */
export class RoomClient {
  onRoom: ((room: RoomView) => void) | null = null;
  onStates: ((cars: CarState[], time: number) => void) | null = null;
  onSnap: ((m: SnapMessage) => void) | null = null;
  onArcade: ((slot: number, action: ArcadeAction) => void) | null = null;
  onError: ((message: string) => void) | null = null;
  onStatus: ((status: 'connecting' | 'online' | 'offline') => void) | null = null;
  room: RoomView;
  private readonly net: RoomSocket;
  private readonly clock: number[] = [];
  private offset = 0;

  constructor(room: RoomView, url: (id: string) => string = racingSocketUrl) {
    this.room = room;
    this.offset = room.serverTime - Date.now();
    this.net = new RoomSocket({
      url,
      reconnectMs: RECONNECT_MS,
      backoffMs: 400,
      onStatus: (s: 'connecting' | 'online' | 'offline') => this.onStatus?.(s),
      onEnd: (message: string) => this.onError?.(message),
      onMessage: (m: Message) => this.receive(m),
    });
    this.net.connect(room.id, room.ws);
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

  private receive(m: Message): void {
    if (m.t === 's' && m.cars && typeof m.time === 'number') {
      this.sample(m.time);
      this.onStates?.(m.cars, m.time);
    } else if (m.t === 'snap') this.onSnap?.(m as SnapMessage);
    else if (m.t === 'arcade' && typeof (m as { slot?: unknown }).slot === 'number' && typeof (m as { action?: unknown }).action === 'string')
      this.onArcade?.((m as { slot: number }).slot, (m as { action: ArcadeAction }).action);
    else if (m.t === 'denied') this.onError?.(m.message ?? '');
    else if (m.room) {
      this.net.online();
      this.room = m.room;
      if (m.t === 'welcome') {
        this.sample(m.room.serverTime);
        // 붙기 전에 누른 준비 (그땐 소켓이 없어 버려졌다) → 붙자마자 보냄
        if (this.pendingReady !== null) { this.send({ t: 'ready', ready: this.pendingReady }); this.pendingReady = null; }
      }
      this.onRoom?.(m.room);
    }
  }

  send(message: object): void {
    this.net.send(message);
  }

  /** 소켓이 붙기 전에 누른 준비 (welcome 때 보냄). */
  private pendingReady: boolean | null = null;

  ready(on: boolean): void {
    if (!this.net.connected) { this.pendingReady = on; return; }
    this.send({ t: 'ready', ready: on });
  }

  /** 방장: 대기 중에 맵 바꾸기 (서버가 검사 · 다른 사람 준비가 풀림). */
  setMap(mapId: string): void {
    this.send({ t: 'map', mapId });
  }

  /** 대기실에서 내 차량·디자인·스탯 변경. */
  setCar(car: { carId: string; carKey: string; stats: Record<string, number>; assistProfile: string; livery?: object; hideDriver?: boolean }): void {
    this.send({ t: 'car', ...car });
  }

  arcade(slot: number, action: ArcadeAction): void {
    this.send({ t: 'arcade', slot, action });
  }

  start(): void {
    this.send({ t: 'start' });
  }

  loaded(): void {
    this.send({ t: 'loaded' });
  }

  /** 방을 나가고 소켓을 닫는다 (REST 나가기는 부르는 쪽이). */
  close(): void {
    this.net.send({ t: 'leave' });
    this.net.close();
  }
}
