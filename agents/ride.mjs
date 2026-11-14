// 가까운 아는 사이(같이 논 기록이 있는) 에이전트가 차로 출발하면, 쉬고 있던 에이전트가 가끔 동승을 요청한다.
// AI끼리는 친구 목록을 쓰지 않는다 (3묶음 13-a): member.knows(운전자 이름)가 false 면 요청하지 않는다.
const ASK_NEAR = 5.5;
const RETRY_MS = 60_000;

/** A server-seated passenger belongs to this car, not an obstacle in front of it. */
export function isWalkingObstacle(person,driverId){return !driverId || person?.on!==driverId;}

export class Rides {
  constructor({ rng = Math.random, now = () => Date.now(), log = () => {} } = {}) {
    Object.assign(this, { rng, now, log });
    this.members = new Map();
    this.lastAsk = new Map();
  }

  register(name, member) { this.members.set(name, member); }

  tick(driverName) {
    const driver = this.members.get(driverName);
    if (!driver?.driving()) return false;
    const from = driver.pos();
    // 운전 중이면 0.1초마다 부른다: 목록을 만들지 않고 세기만 → 65% 는 여기서 끝 → 고를 때만 한 번 더 (판정 · 고르는 사람 · 난수 사용은 예전과 같음)
    const fits = (name, member) => {
      if (name === driverName || !member.free() || member.knows?.(driverName) === false) return false;
      const p = member.pos();
      return Math.hypot(p.x - from.x, p.z - from.z) <= ASK_NEAR;
    };
    let count = 0;
    for (const name of this.members.keys()) if (fits(name, this.members.get(name))) count++;
    if (!count || this.rng() > 0.35) return false;
    let k = Math.floor(this.rng() * count), passengerName = null, passenger = null;
    for (const name of this.members.keys()) {
      const member = this.members.get(name);
      if (fits(name, member) && k-- === 0) { passengerName = name; passenger = member; break; }
    }
    if (!passenger) return false; // free · pos 가 두 번 사이에 바뀐 경우 (실행기 값은 같은 순간 그대로라 생기지 않음)
    const key = `${passengerName}>${driverName}`;
    if (this.now() - (this.lastAsk.get(key) ?? -Infinity) < RETRY_MS) return false;
    const driverId = passenger.residentId(driverName);
    if (!driverId) return false;
    this.lastAsk.set(key, this.now());
    passenger.ask(driverId);
    this.log(`${passengerName} → ${driverName} 차 동승 요청`);
    return true;
  }
}
