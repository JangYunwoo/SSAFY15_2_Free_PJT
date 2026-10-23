import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { COUNTDOWN, type RaceManager, type Racer } from '../race/RaceManager';
import type { CarState, RoomClient, SnapMessage } from './RoomClient';

/** 다른 차는 받은 위치보다 이만큼 과거에 둔다 (두 상태 사이 보간, F1 레포 net/protocol INTERP_DELAY). */
export const INTERP_DELAY = 110;
/** 위치 보고 횟수 (초당). */
export const STATE_HZ = 20;
/** 마지막 상태보다 앞으로는 이만큼까지만 (ms). */
const MAX_EXTRAPOLATION = 300;
/** 차마다 남기는 상태 수 (20Hz ≈ 1.5초). */
const BUFFER = 30;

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
}

const _pos = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _fwd = new THREE.Vector3();

/**
 * 서버 방 위의 멀티 레이스 (F1 레포 `net/NetRace` 를 서울섬 방 서버로 옮김):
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
      this.remotes.set(slot, { racer, states: [] });
    });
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
    const config = v.config;
    v.physics.wheels.forEach((w, i) => {
      w.grounded = true;
      w.suspensionLength = config.suspensionRestLength * 0.75;
      w.steerAngle = config.wheels[i].steerable ? sb[11] : 0;
      w.spin += (forward * dt) / config.wheelRadius;
    });
  }
}
