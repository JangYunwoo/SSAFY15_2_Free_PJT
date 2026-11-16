// 발표 시연 5단계: "같이 타자" 없이 유저가 운전하면 동행 주민이 자기 차(4단계에서 고른 사람들이 만든 차)를 타고 뒤따라온다 (내 화면 연출).
//  - 유저 차가 지나온 길(trail)을 그대로 따라온다 → 유저가 달린 땅 위만 지나감 (물을 가로지르지 않음)
//  - 뒤에서 CAR_FOLLOW_GAP 만큼 떨어져 오고, 서거나 후진해 다가오면 기다렸다가 비켜섬 (겹치지 않게), 한 번에 크게 튀지 않음
//  - 유저가 내리면 차를 치우고 실제 주민이 다시 걸어서 따라온다 (1단계 동행)
//  - "같이 타자" 로 실제 동승 중이면(기존 좌석 처리) 이 연출은 쓰지 않는다 → 따라오는 차와 동승한 주민이 둘로 보이지 않음

export const CAR_FOLLOW_GAP = 7;
const TRAIL_STEP = 0.8, TRAIL_MAX = 160, MAX_SPEED = 40;

/**
 * 한 걸음 (three 없이). me = { x, z, h, v } | null · user = { x, z, h, speed } · trail = 유저 차 지나온 점들
 * 처음엔 유저 차 바로 뒤(지나온 길 위, 없으면 뒤쪽)에서 시작한다.
 */
export function carFollowStep(me, user, trail, dt) {
  const last = trail.at(-1);
  if (!last || Math.hypot(user.x - last.x, user.z - last.z) >= TRAIL_STEP) { trail.push({ x: user.x, z: user.z }); if (trail.length > TRAIL_MAX) trail.shift(); }
  if (!me) return { x: user.x - Math.sin(user.h) * CAR_FOLLOW_GAP, z: user.z - Math.cos(user.h) * CAR_FOLLOW_GAP, h: user.h, v: 0 };
  // 유저 차에서 지나온 길을 거꾸로 GAP 만큼 간 자리
  let goal = null, left = CAR_FOLLOW_GAP;
  for (let i = trail.length - 1; i > 0; i--) {
    const a = trail[i], b = trail[i - 1], d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d >= left) { const k = left / d; goal = { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }; break; }
    left -= d;
  }
  const toUser = Math.hypot(user.x - me.x, user.z - me.z);
  // 유저가 서거나 후진해 가까워짐: 기다림 (너무 가까우면 내 뒤쪽으로 조금 물러남)
  if (!goal || toUser < CAR_FOLLOW_GAP * 0.75) {
    if (toUser < CAR_FOLLOW_GAP * 0.45) {
      const back = Math.min(3 * dt, CAR_FOLLOW_GAP * 0.45 - toUser);
      return { x: me.x - Math.sin(me.h) * back, z: me.z - Math.cos(me.h) * back, h: me.h, v: -back / Math.max(dt, 1e-3) };
    }
    return { ...me, v: me.v * Math.exp(-dt * 4) };
  }
  const dx = goal.x - me.x, dz = goal.z - me.z, dist = Math.hypot(dx, dz);
  if (dist < 0.2) return { ...me, v: 0 };
  const speed = Math.min(MAX_SPEED, Math.max(Math.abs(user.speed ?? 0), 4) * (dist > 2 ? 1.25 : 1), dist / Math.max(dt, 1e-3));
  const step = Math.min(dist, speed * dt);
  const want = Math.atan2(dx, dz);
  let turn = want - me.h; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  return { x: me.x + (dx / dist) * step, z: me.z + (dz / dist) * step, h: me.h + Math.sign(turn) * Math.min(Math.abs(turn), dt * 4), v: speed };
}

/** 장면 연출: 고른 제작 차 + 운전석의 주민 */
export class CompanionCar {
  constructor({ makeCar, car, makeAvatar, groundY = () => 0 }) {
    this.groundY = groundY; this.me = null; this.trail = [];
    try {
      this.car = makeCar();
      if (car.drawn) this.car.useDrawn(car.model); else this.car.useModel(car.model, `listing:${car.listingId}`);
      this.car.root.visible = true;
      this.avatar = makeAvatar?.() ?? null;
      if (this.avatar) { this.avatar.handProp && (this.avatar.handProp.visible = false); this.car.root.parent?.add(this.avatar.root); }
    } catch (e) { console.warn('동행 차를 만들지 못했어요', e); this.dispose(); }
  }
  get ok() { return !!this.car; }
  update(dt, t, user) {
    if (!this.car) return;
    this.me = carFollowStep(this.me, user, this.trail, dt);
    const y = this.groundY(this.me.x, this.me.z);
    this.car.place(this.me.x, y, this.me.z, this.me.h);
    const a = this.avatar;
    if (!a) return;
    // 운전석 (차 가운데에서 왼쪽 앞)
    const side = 0.32, fwd = 0.15, c = Math.cos(this.me.h), s = Math.sin(this.me.h);
    a.root.position.set(this.me.x + c * side + s * fwd, y + 0.2, this.me.z - s * side + c * fwd);
    a.animate(dt, t, { yaw: this.me.h });
    a.seatPose?.(dt, true);
  }
  dispose() {
    this.car?.dispose?.(); this.avatar?.dispose?.();
    this.car = null; this.avatar = null; this.me = null; this.trail = [];
  }
}
