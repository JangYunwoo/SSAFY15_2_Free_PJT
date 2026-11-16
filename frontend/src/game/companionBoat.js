// 발표 시연 3단계: 유저가 수상택시 · 내 보트를 타면 동행 주민이 따로 배를 타고 뒤따라온다 (내 화면 연출).
//  - 수상택시는 한 사람이 운전하는 배라 동승 자리가 없다 → "별도 배로 따라오기" 로 정함 (자리 다툼 · 다른 유저 내리기 없음)
//  - 배는 물(nav) 위로만 다닌다. 물이 아닌 곳으로는 가지 않고 그 자리에서 기다린다.
//  - 유저가 배 위에서 낚시하면 따라온 배에서 같이 낚시하는 자세 (잡은 것 · 보상 없음)
//  - 내리면 배를 치우고 실제 주민(실행기)이 선착장 근처로 다시 걸어서 따라온다 (멀면 기존 제한된 재합류)
// 따라오는 동안 실제 주민 몸은 내 화면에서만 숨긴다 (육지에 같은 주민이 둘 보이지 않게).

/** 유저 배 뒤로 이만큼(물길을 따라) 떨어져 따라온다 */
export const BOAT_FOLLOW_GAP = 4.5;
const TRAIL_STEP = 0.6, TRAIL_MAX = 120;

/**
 * 한 걸음 (three 없이): 유저 배의 지나온 물길(trail)을 따라 GAP 뒤 자리로.
 * nav(x, z) 가 false(물이 아님)면 움직이지 않는다. 처음엔 유저 배 옆 물 위에서 시작한다.
 * @returns 바뀐 me { x, z, heading, v }
 */
export function boatFollowStep(me, user, trail, dt, nav = () => true) {
  const last = trail.at(-1);
  if (!last || Math.hypot(user.x - last.x, user.z - last.z) >= TRAIL_STEP) { trail.push({ x: user.x, z: user.z }); if (trail.length > TRAIL_MAX) trail.shift(); }
  if (!me) {
    for (const side of [1, -1, 2, -2]) {
      const x = user.x + Math.cos(user.heading) * 2.2 * side - Math.sin(user.heading) * 2, z = user.z - Math.sin(user.heading) * 2.2 * side - Math.cos(user.heading) * 2;
      if (nav(x, z)) return { x, z, heading: user.heading, v: 0 };
    }
    return { x: user.x - Math.sin(user.heading) * 2, z: user.z - Math.cos(user.heading) * 2, heading: user.heading, v: 0 };
  }
  // GAP 뒤 자리: 물길을 거꾸로 GAP 만큼 걸어간 점
  let goal = trail[0] ?? user, left = BOAT_FOLLOW_GAP;
  for (let i = trail.length - 1; i > 0; i--) {
    const a = trail[i], b = trail[i - 1], d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d >= left) { const k = left / d; goal = { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }; left = 0; break; }
    left -= d;
  }
  const dx = goal.x - me.x, dz = goal.z - me.z, dist = Math.hypot(dx, dz), toUser = Math.hypot(user.x - me.x, user.z - me.z);
  if (dist < 0.3 || toUser < BOAT_FOLLOW_GAP * 0.6) return { ...me, v: me.v * Math.exp(-dt * 3) };
  const speed = Math.min(Math.max(Math.abs(user.speed ?? 0) * 1.15, 2.5), dist * 2.2, 14);
  const step = Math.min(dist, speed * dt), nx = me.x + (dx / dist) * step, nz = me.z + (dz / dist) * step;
  const want = Math.atan2(dx, dz);
  let turn = want - me.heading; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  const heading = me.heading + Math.sign(turn) * Math.min(Math.abs(turn), dt * 3);
  if (!nav(nx, nz)) return { ...me, heading, v: 0 }; // 물 밖으로는 안 감
  return { x: nx, z: nz, heading, v: speed };
}

/** 장면 연출 (three · 배 모양 · 주민 몸). 만들 수 없으면 아무것도 안 함 */
export class CompanionBoat {
  constructor({ scene, makeBoat, makeAvatar, nav, scale = 1 }) {
    Object.assign(this, { scene, nav, scale });
    this.me = null; this.trail = [];
    try {
      this.boat = makeBoat();
      this.avatar = makeAvatar();
      if (this.avatar?.handProp) this.avatar.handProp.visible = false;
      scene.add(this.boat); if (this.avatar) scene.add(this.avatar.root);
    } catch (e) { console.warn('동행 배를 만들지 못했어요', e); this.dispose(); }
  }
  update(dt, t, user, fishing = false) {
    if (!this.boat) return;
    this.me = boatFollowStep(this.me, user, this.trail, dt, this.nav);
    const bob = Math.sin(t * 1.7 + 1) * 0.04;
    this.boat.position.set(this.me.x, -0.12 + bob, this.me.z);
    this.boat.rotation.set(0, this.me.heading, Math.sin(t * 2.2 + 1) * 0.03);
    const a = this.avatar;
    if (!a) return;
    a.root.scale.setScalar(this.scale);
    // 앉아 감: 배 가운데에서 뒤쪽 · 배 낚시: 앞갑판에서 유저 배 쪽을 보고 선 채로 낚싯대를 듦
    const fwd = fishing ? 0.72 : -0.55, y = this.boat.position.y + (fishing ? 0.24 : (this.boat.userData.riderY ?? -0.3) + 0.3);
    a.root.position.set(this.me.x + Math.sin(this.me.heading) * fwd, y, this.me.z + Math.cos(this.me.heading) * fwd);
    const face = fishing ? Math.atan2(user.x - this.me.x, user.z - this.me.z) + Math.PI / 2 : this.me.heading;
    a.animate(dt, t, { yaw: face });
    a.seatPose?.(dt, !fishing);
    if (fishing && a.joints?.armR) a.joints.armR.rotation.x = -1 + Math.sin(t * 2) * 0.05; // 낚싯대를 든 팔
  }
  dispose() {
    this.boat?.parent?.remove(this.boat); this.avatar?.dispose?.();
    this.boat = null; this.avatar = null; this.me = null; this.trail = [];
  }
}
