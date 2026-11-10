// 가까운 친구 에이전트가 차로 출발하면, 쉬고 있던 에이전트가 가끔 동승을 요청한다.
const ASK_NEAR = 5.5;
const RETRY_MS = 60_000;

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
    const passengers = [...this.members.entries()].filter(([name, member]) => name !== driverName && member.free()
      && Math.hypot(member.pos().x - from.x, member.pos().z - from.z) <= ASK_NEAR);
    if (!passengers.length || this.rng() > 0.35) return false;
    const [passengerName, passenger] = passengers[Math.floor(this.rng() * passengers.length)];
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
