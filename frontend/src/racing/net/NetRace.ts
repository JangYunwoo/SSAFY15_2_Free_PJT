import * as THREE from 'three';
import { CHASSIS_GROUPS, PIT_GHOST_GROUPS, type PhysicsWorld } from '../physics/PhysicsWorld';
import { COUNTDOWN, type RaceManager, type Racer } from '../race/RaceManager';
import type { ArcadeAction, CarState, RoomClient, SnapMessage } from './RoomClient';

/** 다른 차는 받은 위치보다 이만큼 과거에 둔다 (두 상태 사이 보간, F1 레포 net/protocol INTERP_DELAY). */
export const INTERP_DELAY = 110;
/** 위치 보고 횟수 (초당). */
export const STATE_HZ = 20;
/** 마지막 상태보다 앞으로는 이만큼까지만 (ms). */
const MAX_EXTRAPOLATION = 300;
/** 차마다 남기는 상태 수 (20Hz ≈ 1.5초). */
const BUFFER = 30;
/** 다른 차가 이만큼(초) 거의 서 있으면(자리 비움 · 결승 뒤) 통과되는 차로: 뒤차가 막혀 못 들어오지 않게. */
const PARKED_S = 3;
/** 거의 서 있음 (m/s). */
const PARKED_SPEED = 1;
/** 이만큼(ms) 새 상태가 없으면 끊긴 차. */
const STALE_MS = 1000;

/** 세션이 네트워크 쪽에 넘기는 것 (레이스 장면이 만들어진 뒤). */
export interface NetView {
  race: RaceManager;
  physics: PhysicsWorld;
  /** 출발 자리 순서 (slot = 인덱스). */
  racers: Racer[];
  /** 서버가 받지 않은 위치 → 마지막으로 받은 자리로 (snap). */
  snap(slot: number, p: [number, number, number], q: [number, number, number, number]): void;
}

interface Remote {
  racer: Racer;
  states: { t: number; s: CarState }[];
  /** 거의 서 있던 시간 (s). */
  parked: number;
}

const _pos = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _fwd = new THREE.Vector3();

/**
 * 서버 방 위의 멀티 레이스 (F1 레포 `net/NetRace` 를 동글스울 방 서버로 옮김):
 *  - 이 브라우저 차(내 차, 방장이면 AI 차도)는 그대로 물리로 달리고 상태를 초당 20번 서버에 보낸다;
 *  - 다른 차는 kinematic 몸체로, 서버가 모아 보낸 상태 둘 사이를 보간해 ~110ms 과거에 둔다
 *    (부드럽게 움직이고 부딪히면 내 차를 민다);
 *  - 출발 신호는 서버 시계(startAt) 기준이라 모두 같은 순간 초록불.
 * 순위 · 완주 판정은 서버가 한다 (화면 순위는 참고).
 */
export class NetRace {
  private view: NetView | null = null;
  private readonly remotes = new Map<number, Remote>();
  private readonly owned: { slot: number; racer: Racer }[] = [];
  private readonly seq = new Map<number, number>();
  private sendClock = 0;

  constructor(
    readonly client: RoomClient,
    /** 이 브라우저가 운전하는 자리. */
    private readonly ownedSlots: ReadonlySet<number>,
  ) {
    client.onStates = (cars) => this.receive(cars);
    client.onSnap = (m) => this.onSnap(m);
  }

  attach(view: NetView): void {
    this.view = view;
    const { rapier } = view.physics;
    view.racers.forEach((racer, slot) => {
      if (this.ownedSlots.has(slot)) {
        this.owned.push({ slot, racer });
        return;
      }
      racer.vehicle.physics.body.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
      this.remotes.set(slot, { racer, states: [], parked: 0 });
    });
  }

  owns(slot: number): boolean {
    return this.ownedSlots.has(slot);
  }

  sendArcade(slot: number, action: ArcadeAction): void {
    this.client.arcade(slot, action);
  }

  onArcade(handler: (slot: number, action: ArcadeAction) => void): () => void {
    this.client.onArcade = handler;
    return () => { if (this.client.onArcade === handler) this.client.onArcade = null; };
  }

  /** 물리 한 걸음 전: 출발 신호를 서버 시계로, 다른 차를 보간 자리로. */
  beforeStep(dt: number): void {
    const view = this.view;
    if (!view) return;
    const now = this.client.serverNow();
    const race = view.race;
    const room = this.client.room;
    if (race.state === 'countdown') {
      const go = room.phase === 'countdown' || room.phase === 'racing' ? room.startAt : 0;
      race.countdown = go ? Math.max(0, Math.min(COUNTDOWN, (go - now) / 1000)) : COUNTDOWN;
    }
    const t = now - INTERP_DELAY;
    for (const remote of this.remotes.values()) this.place(remote, t, dt);
    // 결승을 지난 차 · 오래 선 다른 차는 통과되는 차로 (결승선 바로 뒤에 선 차에 뒤차들이 막혀 미완주가 되던 것)
    for (const remote of this.remotes.values()) {
      const on = remote.racer.finished || remote.parked > PARKED_S;
      // 다시 달리기 시작한 차는 둘레가 비었을 때만 다시 부딪히게 (겹친 채 되돌리면 튕겨 나감)
      if (on || !overlapsAny(remote.racer, view.racers)) ghost(remote.racer, on);
    }
    for (const { racer } of this.owned) if (racer.finished) ghost(racer, true);
  }

  /** 물리 한 걸음 뒤: 이 브라우저 차 상태를 보냄 (초당 20번). */
  afterStep(dt: number): void {
    if (!this.view || this.view.race.state === 'countdown') return;
    this.sendClock += dt;
    if (this.sendClock < 1 / STATE_HZ) return;
    this.sendClock %= 1 / STATE_HZ;
    for (const { slot, racer } of this.owned) {
      const v = racer.vehicle;
      const p = v.position;
      const q = v.quaternion;
      const lv = v.physics.body.linvel();
      const wheel = v.physics.wheels.find((w) => w.steerAngle !== 0) ?? v.physics.wheels[0];
      const seq = (this.seq.get(slot) ?? 0) + 1;
      this.seq.set(slot, seq);
      this.client.send({ t: 'pos', slot, seq, p: [p.x, p.y, p.z], q: [q.x, q.y, q.z, q.w], v: [lv.x, lv.y, lv.z], s: wheel?.steerAngle ?? 0 });
    }
  }

  dispose(): void {
    this.client.onStates = null;
    this.client.onSnap = null;
    this.client.onArcade = null;
    this.view = null;
  }

  // ------------------------------------------------------------------------

  private receive(cars: CarState[]): void {
    for (const s of cars) {
      const remote = this.remotes.get(s[0]);
      if (!remote) continue;
      const buf = remote.states;
      const t = s[12];
      if (buf.length && t <= buf[buf.length - 1].t) continue; // 같은 상태가 다음 묶음에도 옴
      buf.push({ t, s });
      if (buf.length > BUFFER) buf.shift();
    }
  }

  private onSnap(m: SnapMessage): void {
    if (!m.placed || !this.ownedSlots.has(m.slot)) return;
    this.view?.snap(m.slot, m.p, m.q);
  }

  /** 서버 시각 t 의 보간(잠깐은 외삽) 자리 → kinematic 목표, 바퀴. */
  private place(remote: Remote, t: number, dt: number): void {
    const buf = remote.states;
    if (!buf.length) return;
    let a = buf[0];
    let b = buf[0];
    for (let i = buf.length - 1; i >= 0; i--) {
      if (buf[i].t <= t) {
        a = buf[i];
        b = buf[Math.min(i + 1, buf.length - 1)];
        break;
      }
    }
    while (buf.length > 2 && buf[1].t < t - 1000) buf.shift();
    const sa = a.s;
    const sb = b.s;
    if (a !== b) {
      const k = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
      _pos.set(sa[1] + (sb[1] - sa[1]) * k, sa[2] + (sb[2] - sa[2]) * k, sa[3] + (sb[3] - sa[3]) * k);
      _q.set(sa[4], sa[5], sa[6], sa[7]).slerp(_qb.set(sb[4], sb[5], sb[6], sb[7]), k);
    } else {
      const ahead = Math.max(0, Math.min(MAX_EXTRAPOLATION, t - a.t)) / 1000;
      _pos.set(sa[1] + sa[8] * ahead, sa[2] + sa[9] * ahead, sa[3] + sa[10] * ahead);
      _q.set(sa[4], sa[5], sa[6], sa[7]);
    }
    const v = remote.racer.vehicle;
    const body = v.physics.body;
    body.setNextKinematicTranslation(_pos);
    body.setNextKinematicRotation(_q);
    // 바퀴: 조향은 상태에서, 굴림은 차 방향 속도로.
    _fwd.set(0, 0, -1).applyQuaternion(_q);
    const forward = sb[8] * _fwd.x + sb[9] * _fwd.y + sb[10] * _fwd.z;
    // 거의 섰거나 위치가 끊긴 차(1초 넘게 새 상태 없음: 연결 끊김 · 서버가 안 받음)는 서 있는 셈
    const stale = t - buf[buf.length - 1].t > STALE_MS;
    remote.parked = stale || Math.hypot(sb[8], sb[10]) < PARKED_SPEED ? remote.parked + dt : 0;
    const config = v.config;
    v.physics.wheels.forEach((w, i) => {
      w.grounded = true;
      w.suspensionLength = config.suspensionRestLength * 0.75;
      w.steerAngle = config.wheels[i].steerable ? sb[11] : 0;
      w.spin += (forward * dt) / config.wheelRadius;
    });
  }
}

/** 차끼리 부딪히지 않는 차로 / 되돌림 (피트 레인 고스트와 같은 충돌 그룹, AI 도 이 차를 피하지 않음). */
function ghost(racer: Racer, on: boolean): void {
  const collider = racer.vehicle.physics.collider;
  const groups = on ? PIT_GHOST_GROUPS : CHASSIS_GROUPS;
  if (collider.collisionGroups() !== groups) collider.setCollisionGroups(groups);
}

/** 다른 차와 겹칠 만큼 가까움 (m). */
function overlapsAny(racer: Racer, all: readonly Racer[]): boolean {
  const p = racer.vehicle.position;
  return all.some((o) => o !== racer && o.vehicle.position.distanceTo(p) < 5);
}
