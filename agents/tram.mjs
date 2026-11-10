// ============================================================
//  지하철(2호선 트램) 진짜로 타기 (작업지시 1번 "역까지 이동 · 승차 · 이동 · 하차 · 최종 목적지가 상태로 확인")
//
//  서버(IslandTram)가 열차를 움직이고 타고 내릴 사람을 정한다. 에이전트도 브라우저와 같은 말을 쓴다:
//    → { t:'tram.wait', from, to }   승강장에서 기다림       ← { t:'tram.board', train }  내가 탐
//    → { t:'tram.cancel' }            기다리기 그만         ← { t:'tram.alight', train } 목적지에 섬
//    ← { t:'tram', tr: [[d, v, 서 있는 역 | null], …] }  모든 열차 자리 (0.2초마다)
//  타고 있는 동안 내 자리는 열차 칸 가운데 (선로 거리 d → x,z 는 data/tramtrack.json). 서버는 타는 동안 이동 판정을 하지 않는다.
//  단계: waiting → riding → arrived (또는 timeout · cancelled). 서버가 열차를 안 돌리면(옛 서버) 기다리다 timeout → 부른 쪽이 예전 방식으로.
// ============================================================
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

export class TramTrack {
  constructor(data) {
    this.step = data.step; this.len = data.len; this.carGap = data.carGap ?? 3.1; this.pts = data.pts;
  }

  static load(file = join(HERE, 'data', 'tramtrack.json')) {
    return existsSync(file) ? new TramTrack(JSON.parse(readFileSync(file, 'utf8'))) : null;
  }

  wrap(d) { return ((d % this.len) + this.len) % this.len; }

  /** 선로 거리 d 의 자리 { x, z, h, yaw } */
  at(d) {
    const n = this.pts.length, f = this.wrap(d) / this.step, i = Math.floor(f) % n, j = (i + 1) % n, u = f - Math.floor(f);
    const [ax, az, ah] = this.pts[i], [bx, bz, bh] = this.pts[j];
    return { x: ax + (bx - ax) * u, z: az + (bz - az) * u, h: ah + (bh - ah) * u, yaw: Math.atan2(bx - ax, bz - az) };
  }

  /** 맨 앞 칸 거리 head 인 열차의 가운데 칸 (탄 사람이 서는 곳) */
  car(head) { return this.at(head - this.carGap); }
}

export class TramRider {
  /** send(msg) — 섬 웹소켓으로 보내기 */
  constructor({ send, track = TramTrack.load(), now = Date.now }) {
    Object.assign(this, { send, track, now });
    this.trains = null;     // 마지막으로 받은 [[d, v, at]]
    this.trainsAt = 0;
    this.ride = null;       // { phase: 'waiting' | 'riding' | 'arrived', from, to, train, waitedAt, boardedAt }
    this.waiters = [];
  }

  /** 섬 메시지 (runner ws.onmessage 가 넘김) */
  onMessage(m) {
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'tram' && Array.isArray(m.tr)) { this.trains = m.tr; this.trainsAt = this.now(); }
    else if (m.t === 'tram.board' && this.ride?.phase === 'waiting') {
      Object.assign(this.ride, { phase: 'riding', train: Number(m.train), boardedAt: this.now() });
      this.wake();
    } else if (m.t === 'tram.alight' && this.ride?.phase === 'riding' && Number(m.train) === this.ride.train) {
      this.ride.phase = 'arrived';
      this.wake();
    }
  }

  wake() { for (const w of this.waiters.splice(0)) w(); }

  /** 지금 타고 있으면 내 자리 (열차 칸 가운데), 아니면 null */
  position() {
    const r = this.ride;
    if (r?.phase !== 'riding' || !this.track || !this.trains?.[r.train]) return null;
    const [d, v, at] = this.trains[r.train];
    const late = Math.min(0.4, (this.now() - this.trainsAt) / 1000);
    return this.track.car(at ? d : d + v * late);
  }

  get phase() { return this.ride?.phase ?? null; }

  /**
   * from 역에서 기다렸다 타고 to 역에서 내릴 때까지. 돌려주는 값 { ok, phase, waitedMs, rideMs, reason? }
   * sleep(ms) · stop() · onPhase(phase) — 단계가 바뀔 때 (life 가 이동 관측 단계로 씀)
   */
  async go({ from, to, sleep, stop = () => false, onPhase = () => {}, boardTimeoutMs = 120_000, rideTimeoutMs = 300_000 }) {
    if (!from || !to || from === to) return { ok: false, phase: null, reason: 'bad_station' };
    this.ride = { phase: 'waiting', from, to, train: -1, waitedAt: this.now(), boardedAt: 0 };
    onPhase('waiting');
    this.send({ t: 'tram.wait', from, to });
    const until = (ms) => this.now() + ms;
    const waitFor = async (phase, deadline) => {
      while (this.ride && this.ride.phase === phase && this.now() < deadline && !stop()) {
        await Promise.race([sleep(500), new Promise((res) => this.waiters.push(res))]);
      }
    };
    await waitFor('waiting', until(boardTimeoutMs));
    if (!this.ride) return { ok: false, phase: 'waiting', reason: 'reset' };
    if (this.ride.phase === 'waiting') {
      this.send({ t: 'tram.cancel' });
      const waited = this.now() - this.ride.waitedAt;
      this.ride = null;
      return { ok: false, phase: 'waiting', waitedMs: waited, reason: stop() ? 'cancelled' : 'no_train' };
    }
    onPhase('riding');
    await waitFor('riding', until(rideTimeoutMs));
    const r = this.ride;
    this.ride = null;
    if (r?.phase !== 'arrived') return { ok: false, phase: 'riding', waitedMs: r.boardedAt - r.waitedAt, rideMs: this.now() - r.boardedAt, reason: 'no_alight' };
    onPhase('arrived');
    return { ok: true, phase: 'arrived', waitedMs: r.boardedAt - r.waitedAt, rideMs: this.now() - r.boardedAt };
  }

  /** 섬에 다시 붙음: 서버가 나를 잊었을 수 있으니 기다림 · 탄 것을 다시 알림 (브라우저 railway.syncRide 와 같음) */
  resync() {
    const r = this.ride;
    if (r?.phase === 'waiting') this.send({ t: 'tram.wait', from: r.from, to: r.to });
    else if (r?.phase === 'riding') this.send({ t: 'tram.ride', train: r.train, to: r.to });
  }

  /** 섬에서 나감 (퇴근 · 멈춤): 기다림 · 탄 것을 정리 */
  reset() {
    if (this.ride) { this.ride = null; this.wake(); }
  }
}
