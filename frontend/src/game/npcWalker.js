import { walkingStep, clearSegment } from './navigation.js';

// ============================================================
//  🚶 LLM NPC 걷기 (화면 없이 자리만 계산 → llmNpc.js 의 김싸피가 이 자리로 그려짐)
//  대화창 버튼을 누른 사람 화면에만 오는 행동 { act, place, follow, seq } 을 받아 움직임 (D10 — 다른 화면의 주민은 제자리):
//   end 손 흔들기 · go_to 명소 입구까지 걸어가 잠시 머물기 · ride 내 차에 같이 타기 · follow 그 주민을 잠시 따라가기 · go_home 제자리로
//  같이 다니기가 끝나면(머묾 · 차 · 따라가기 시간이 다 됨) 제자리(home)로 걸어 돌아옴 (4단계부터는 하루 계획표 자리로)
//  같이 다니는 동안(companion)은 섬 알림으로 오는 멈춤(hold, 4단계)을 받지 않음 — 다른 사람이 말을 걸어도 이 화면의 주민은 계속 걸음 (5-5)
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
  // 같이 다니는 중 (명소로 가는 중 · 머묾 · 차 · 따라가기). 돌아오는 길(return)은 아님
  get companion() { return this.mode === 'goto' || this.mode === 'stay' || this.mode === 'ride' || this.mode === 'follow'; }
  get riding() { return this.mode === 'ride'; }
  get waving() { return this.clock < this.waveUntil; }

  // 서버가 알린 행동. 누른 사람 화면은 HTTP 대답과 섬 알림(나에게만)을 둘 다 받으므로 seq 로 한 번만 함
  // from: 행동을 부탁한 주민 (go_to 로 같이 간 사람 — 그 사람이 옆에 있으면 도착한 곳에서 더 머묾)
  // 번호(seq) 없는 섬 전체 알림(대화 멈춤 hold 등, 4단계)은 같이 다니는 동안 받지 않음 (5-5)
  command({ act, place, follow, seq, from }) {
    if (!seq && this.companion) return false;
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

  // 차 안: 같이 탄 주민 자리에 붙어 다니다가 목적지 근처면 그 명소 앞에 내려 머묾 (그 사람이 섬을 떠났거나 너무 오래면 내려서 제자리로 걸어감)
  ride() {
    const c = this.companionId && this.whereIs(this.companionId);
    if (!c || this.clock >= this.until) { this.mode = 'home'; this.goHome(); return; }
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
