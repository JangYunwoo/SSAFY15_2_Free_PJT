import { walkingStep, clearSegment } from './navigation.js';

// ============================================================
//  🚶 LLM NPC 걷기 (화면 없이 자리만 계산 → llmNpc.js 의 김싸피가 이 자리로 그려짐)
//  대화창 버튼을 누른 사람 화면에만 오는 행동 { act, place, follow, seq } 을 받아 움직임 (D10 — 다른 화면의 주민은 제자리):
//   end 손 흔들기 · go_to 명소 입구까지 걸어가 잠시 머물기 · ride 내 차에 같이 타기 · follow 그 주민을 잠시 따라가기 · go_home 제자리로
//  하루 생활 (4단계, 5-4): life() 가 주는 계획표 자리 · 동작을 그대로 따름 (모든 화면이 같은 시각에 같은 자리) — 계획표가 없으면 제자리(home)
//  같이 다니기가 끝나면(머묾 · 차 · 따라가기 시간이 다 됨) 계획표 자리로 따라잡기 걸음 (계획표가 없으면 제자리로)
//  대화 멈춤 hold (5-5): 섬 모두에게 오는 알림 → 그 자리에 멈춰 말 건 사람을 봄 (자는 중이면 일어나 앉음) → 풀리면 계획표 자리로 1.3배 따라잡기
//  같이 다니는 동안(companion)은 hold 를 받지 않음 — 다른 사람이 말을 걸어도 이 화면의 주민은 계속 걸음 (5-5)
//  동행 세션 (6단계, 10-4): 같이 다니는 동안 이 화면의 주민은 공용 주민이 아니라 owner + 일행 화면에만 있는 '분신' (한 화면에 둘을 그리지 않고
//   같은 주민 그림이 분신으로 바뀜 → 공용 주민은 이 화면에서 안 보임). 세션 중간에 일행이 되면(같은 차에 탐, join) owner 옆에서 나타남.
//   서버가 세션을 닫으면(companion:end) 분신이 button.leave 한마디 하고 계획표 자리로 따라잡아 공용 주민과 합류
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
export const CATCHUP_SPEED = 1.3;  // 대화 멈춤 · 같이 다니기 뒤 계획표 자리로 따라잡는 빠르기 (5-5)
export const CATCHUP_MAX_SECONDS = 40; // 이만큼 따라잡아도 못 붙으면 계획표 자리로 바로
const CATCHUP_NEAR = 0.6;          // 계획표 자리에서 이 안이면 합류
const QUIET = { sleep: 'sit', doze: 'sit' }; // 멈춤 중 자거나 졸던 주민은 일어나 앉음

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class NpcWalker {
  // home: { x, z } 제자리 · speed: 초당 거리
  // canWalk(x, z) · route(canWalk, from, to) → [{x,z}] | null · placeSpot(id) → {x,z} | null · whereIs(residentId) → {x,z} | null
  // life() → 계획표 자리 { x, z, heading, moving, anim, entry } | null (npcLife.js, 없으면 예전처럼 제자리)
  constructor({ home, speed, canWalk, route, placeSpot, whereIs, life = () => null }) {
    Object.assign(this, { home, speed, canWalk, route, placeSpot, whereIs, life });
    this.x = home.x; this.z = home.z;
    this.mode = 'home';        // home · life · hold · catchup · goto · stay · ride · follow · return
    this.pose = null;          // 마지막으로 따른 계획표 자리 (동작 · 행동)
    this.holdUntil = 0; this.holdBy = null; this.woke = false; this.catchupUntil = 0;
    this.path = null; this.index = 0;
    this.clock = 0; this.until = 0; this.waveUntil = 0; this.replanAt = 0;
    this.followId = null;
    this.seq = 0;              // 마지막으로 받은 행동 번호 (같은 행동을 두 번 하지 않게)
    this.heading = null;       // 걷는 방향 (멈추면 null)
  }

  get moving() { return !!this.path || (this.mode === 'life' && !!this.pose?.moving); }
  get held() { return this.mode === 'hold'; }
  // 지금 동작 (llmNpc.js 가 앉기 · 쪼그려 앉기 · 졸기 · 자기로 그림): 계획표를 따르는 중이면 그 행동의 동작, 멈춤 중이면 하던 동작 (자던 중이면 앉음)
  get anim() {
    if (this.mode === 'life') return this.pose?.anim || null;
    if (this.mode === 'hold') { const a = this.pose?.anim || null; return this.woke ? (QUIET[a] || a) : a; }
    return null;
  }
  // 같이 다니는 중 (명소로 가는 중 · 머묾 · 차 · 따라가기). 돌아오는 길(return)은 아님
  get companion() { return this.mode === 'goto' || this.mode === 'stay' || this.mode === 'ride' || this.mode === 'follow'; }
  get riding() { return this.mode === 'ride'; }
  get waving() { return this.clock < this.waveUntil; }

  // 서버가 알린 행동. 누른 사람 화면은 HTTP 대답과 섬 알림(나에게만)을 둘 다 받으므로 seq 로 한 번만 함
  // from: 행동을 부탁한 주민 (go_to 로 같이 간 사람 — 그 사람이 옆에 있으면 도착한 곳에서 더 머묾)
  // 번호(seq) 없는 섬 전체 알림(대화 멈춤 hold 등, 4단계)은 같이 다니는 동안 받지 않음 (5-5)
  command({ act, place, follow, seq, from, join = false }) {
    if (!seq && this.companion) return false;
    if (seq) { if (seq <= this.seq) return false; this.seq = seq; }
    if (join && act !== 'ride') { const c = from && this.whereIs(from); if (c) { this.x = c.x; this.z = c.z; this.path = null; } } // 중간 합류: owner 옆에 분신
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

  // 동행 세션 끝 (서버 companion:end, 10-4): 분신이면 계획표 자리로 돌아가며 true (그때만 button.leave 말풍선) · 이미 혼자 돌아왔으면 false
  end(seq) {
    if (seq) { if (seq <= this.seq) return false; this.seq = seq; }
    if (!this.companion) return false;
    this.goHome();
    return true;
  }

  // 대화 멈춤 (섬 알림, 5-5): seconds 동안 그 자리에 멈춤 · by(말 건 사람 id) 쪽을 봄 · wake 자던 중이면 일어나 앉음.
  // seconds ≤ 0 이면 풀림 → 계획표 자리로 따라잡기. 같이 다니는 중이면 받지 않음
  hold(seconds, { by = null, wake = false } = {}) {
    if (this.companion) return false;
    if (!(seconds > 0)) { if (this.mode === 'hold') this.goHome(); return true; }
    if (this.mode !== 'hold') this.woke = false;
    this.mode = 'hold'; this.path = null;
    this.holdUntil = this.clock + seconds; this.holdBy = by;
    this.woke = this.woke || !!wake || this.pose?.anim === 'sleep';
    return true;
  }

  // 같이 다니기 · 멈춤이 끝남 → 계획표가 있으면 그 자리로 따라잡기, 없으면 제자리로
  goHome() {
    this.followId = null; this.holdBy = null;
    const p = this.life();
    if (p) { this.catchUp(p); return; }
    if (dist(this, this.home) < 0.05) { this.mode = 'home'; this.path = null; return; }
    this.mode = this.walkTo(this.home) ? 'return' : 'home';
    if (this.mode === 'home') { this.x = this.home.x; this.z = this.home.z; } // 길이 막혔으면 제자리로 바로 (드묾)
  }

  // 계획표 자리 p 로 1.3배 따라잡기 (이미 가까우면 바로 합류)
  catchUp(p) {
    if (this.mode !== 'catchup') this.catchupUntil = this.clock + CATCHUP_MAX_SECONDS;
    if (dist(this, p) < CATCHUP_NEAR || this.clock >= this.catchupUntil || !this.walkTo(p)) { this.join(p); return; }
    this.mode = 'catchup';
  }

  join(p) { this.mode = 'life'; this.path = null; this.pose = p; this.x = p.x; this.z = p.z; this.heading = p.heading; }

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
    if (this.mode === 'hold') {
      this.heading = null;
      if (this.clock < this.holdUntil) return;
      this.goHome();
    }
    if (this.mode === 'home' || this.mode === 'life') {
      const p = this.life();
      if (p) { this.join(p); return; }
      if (this.mode === 'life') { this.mode = 'home'; this.goHome(); }
    }
    if (this.mode === 'ride') { this.ride(); this.heading = null; return; }
    if (this.mode === 'follow') this.follow();
    else if (this.mode === 'stay' && this.clock >= this.until) {
      const c = this.companionId && this.whereIs(this.companionId);
      if (c && dist(this, c) <= STAY_NEAR && this.clock < this.arrivedAt + STAY_MAX_SECONDS) this.until = this.clock + 5;
      else this.goHome();
    }
    this.heading = null;
    if (!this.path) return;
    const step = walkingStep(this.path, this, this.index, this.speed * (this.mode === 'catchup' ? CATCHUP_SPEED : 1) * dt);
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
    else if (this.mode === 'catchup') { const p = this.life(); if (p) this.catchUp(p); else this.mode = 'home'; } // 계획표 자리가 움직였으면 다시
  }
}
