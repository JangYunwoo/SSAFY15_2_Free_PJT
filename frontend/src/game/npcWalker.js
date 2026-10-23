import { walkingStep, clearSegment } from './navigation.js';

// ============================================================
//  🚶 LLM NPC 걷기 (화면 없이 자리만 계산 → llmNpc.js 의 김싸피가 이 자리로 그려짐)
//  서버가 섬의 모두에게 알린 행동 { act, place, follow, seq } 을 받아 움직임:
//   wave 손 흔들기 · go_to 명소 입구까지 걸어가 잠시 머물기 · follow 그 주민을 잠시 따라가기 · go_home 제자리로
//  모든 화면이 같은 행동을 같은 길찾기로 따라 하므로 서버에 자리를 보내지 않음 (조금 어긋나도 곧 같은 곳에 멈춤)
// ============================================================
export const STAY_SECONDS = 30;    // 명소에 도착한 뒤 머무는 시간
export const STAY_MAX_SECONDS = 180; // 같이 온 주민이 옆에 있으면 이만큼까지 더 머묾 (거기서 이어서 이야기하게)
const STAY_NEAR = 6;               // 같이 온 주민이 이 안에 있으면 머묾
export const RIDE_MAX_SECONDS = 300; // 차에 같이 탄 뒤 이 안에 목적지 근처에 안 가면 제자리로
const RIDE_ARRIVE = 8;             // 차가 목적지에서 이만큼 안에 들어오면 내림
export const FOLLOW_SECONDS = 60;  // 따라가는 시간
export const WAVE_SECONDS = 2.5;
const FOLLOW_GAP = 1.4;            // 따라갈 때 이만큼 떨어져 멈춤
const FOLLOW_RESUME = 2.4;         // 이보다 멀어지면 다시 걸음
const REPLAN_SECONDS = 1.5;        // 따라갈 때 길을 다시 찾는 간격 (곧은 길이 보이면 바로 감)

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class NpcWalker {
  // home: { x, z } 제자리 · speed: 초당 거리
  // canWalk(x, z) · route(canWalk, from, to) → [{x,z}] | null · placeSpot(id) → {x,z} | null · whereIs(residentId) → {x,z} | null
  constructor({ home, speed, canWalk, route, placeSpot, whereIs }) {
    Object.assign(this, { home, speed, canWalk, route, placeSpot, whereIs });
    this.x = home.x; this.z = home.z;
    this.mode = 'home';        // home · goto · stay · follow · return
    this.path = null; this.index = 0;
    this.clock = 0; this.until = 0; this.waveUntil = 0; this.replanAt = 0;
    this.followId = null;
    this.seq = 0;              // 마지막으로 받은 행동 번호 (같은 행동을 두 번 하지 않게)
    this.heading = null;       // 걷는 방향 (멈추면 null)
  }

  get moving() { return !!this.path; }
  get riding() { return this.mode === 'ride'; }
  get waving() { return this.clock < this.waveUntil; }

  // 서버가 알린 행동. 말한 사람 화면은 HTTP 대답과 섬 알림을 둘 다 받으므로 seq 로 한 번만 함
  // from: 행동을 부탁한 주민 (go_to 로 같이 간 사람 — 그 사람이 옆에 있으면 도착한 곳에서 더 머묾)
  command({ act, place, follow, seq, from }) {
    if (seq) { if (seq <= this.seq) return false; this.seq = seq; }
    if (act === 'wave' || act === 'end') { this.waveUntil = this.clock + WAVE_SECONDS; return true; }
    if (act === 'go_home') { this.goHome(); return true; }
    if (act === 'go_to') {
      const spot = this.placeSpot(place);
      if (!spot || !this.walkTo(spot)) return false;
      this.mode = 'goto'; this.companionId = from || null;
      return true;
    }
    if (act === 'ride') {
      const spot = this.placeSpot(place);
      if (!spot || !from) return false;
      this.mode = 'ride'; this.companionId = from; this.rideTo = { x: spot.x, z: spot.z };
      this.path = null; this.until = this.clock + RIDE_MAX_SECONDS;
      return true;
    }
    if (act === 'follow') {
      if (!follow) return false;
      this.mode = 'follow'; this.followId = follow;
      this.until = this.clock + FOLLOW_SECONDS; this.replanAt = 0;
      return true;
    }
    return false;
  }

  goHome() {
    this.followId = null;
    if (dist(this, this.home) < 0.05) { this.mode = 'home'; this.path = null; return; }
    this.mode = this.walkTo(this.home) ? 'return' : 'home';
    if (this.mode === 'home') { this.x = this.home.x; this.z = this.home.z; } // 길이 막혔으면 제자리로 바로 (드묾)
  }

  // 곧은 길이 보이면 그대로, 아니면 길찾기
  walkTo(to) {
    const from = { x: this.x, z: this.z };
    const path = clearSegment(this.canWalk, from, to) ? [{ x: to.x, z: to.z }] : this.route(this.canWalk, from, to);
    if (!path || !path.length) return false;
    this.path = path; this.index = 0;
    return true;
  }

  update(dt) {
    this.clock += dt;
    if (this.mode === 'ride') { this.ride(); this.heading = null; return; }
    if (this.mode === 'follow') this.follow();
    else if (this.mode === 'stay' && this.clock >= this.until) {
      const c = this.companionId && this.whereIs(this.companionId);
      if (c && dist(this, c) <= STAY_NEAR && this.clock < this.arrivedAt + STAY_MAX_SECONDS) this.until = this.clock + 5;
      else this.goHome();
    }
    this.heading = null;
    if (!this.path) return;
    const step = walkingStep(this.path, this, this.index, this.speed * dt);
    this.index = step.index;
    if (step.x || step.z) { this.x += step.x; this.z += step.z; this.heading = Math.atan2(step.x, step.z); }
    if (this.index >= this.path.length) this.arrive();
  }

  follow() {
    const target = this.followId && this.whereIs(this.followId);
    if (!target || this.clock >= this.until) { this.goHome(); return; }
    const d = dist(this, target);
    if (d <= FOLLOW_GAP) { this.path = null; return; }
    if ((!this.path && d > FOLLOW_RESUME) || (this.path && this.clock >= this.replanAt)) {
      this.replanAt = this.clock + REPLAN_SECONDS;
      // 주민 바로 옆이 아니라 FOLLOW_GAP 만큼 떨어진 곳까지
      const k = (d - FOLLOW_GAP) / d;
      if (!this.walkTo({ x: this.x + (target.x - this.x) * k, z: this.z + (target.z - this.z) * k })) this.path = null;
    }
  }

  // 차 안: 같이 탄 주민 자리에 붙어 다니다가 목적지 근처면 그 명소 앞에 내려 머묾 (그 사람이 섬을 떠났거나 너무 오래면 제자리로)
  ride() {
    const c = this.companionId && this.whereIs(this.companionId);
    if (!c || this.clock >= this.until) { this.mode = 'home'; this.x = this.home.x; this.z = this.home.z; return; }
    this.x = c.x; this.z = c.z;
    if (dist(c, this.rideTo) <= RIDE_ARRIVE) {
      this.x = this.rideTo.x; this.z = this.rideTo.z;
      this.mode = 'stay'; this.until = this.clock + STAY_SECONDS; this.arrivedAt = this.clock;
    }
  }

  arrive() {
    this.path = null;
    if (this.mode === 'goto') { this.mode = 'stay'; this.until = this.clock + STAY_SECONDS; this.arrivedAt = this.clock; }
    else if (this.mode === 'return') this.mode = 'home';
  }
}
