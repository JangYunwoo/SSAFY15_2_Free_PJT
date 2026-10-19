import { Vehicle, Vector3, ArriveBehavior, PursuitBehavior, SeparationBehavior } from 'yuka';

// Yuka handles movement. Match rules, possession and shot/pass decisions stay in SoccerGame.
export class SoccerSteering {
  constructor(pitch) {
    this.pitch = pitch;
    this.agents = new Map(); this.proxies = new Map(); this.ball = new Vehicle();
  }

  reset(players, ball, velocity) {
    this.agents.clear(); this.proxies.clear(); this.sync(players, ball, velocity);
  }

  sync(players, ball, velocity, owner = null) {
    for (const p of players) {
      if (!this.proxies.has(p)) this.proxies.set(p, new Vehicle());
      const proxy = this.proxies.get(p);
      proxy.position.set(p.root.position.x, 0, p.root.position.z);
      proxy.velocity.set(p.vel.x, 0, p.vel.z);
      proxy.rotation.fromEuler(0, p.yaw, 0);
    }
    this.ball.position.set(ball.x, 0, ball.z);
    const v = owner ? owner.vel : velocity;
    this.ball.velocity.set(v.x, 0, v.z);
    if (this.ball.velocity.squaredLength() > 0.001) {
      this.ball.lookAt(this.ball.position.clone().add(this.ball.velocity));
    }
  }

  agent(p) {
    if (!this.agents.has(p)) {
      const vehicle = new Vehicle(); vehicle.mass = 0.18; vehicle.maxForce = 25;
      vehicle.updateOrientation = false;
      const arrive = new ArriveBehavior(new Vector3(), p.role === 'gk' ? 0.2 : 0.3, 0.12);
      const pursuit = new PursuitBehavior(this.ball, 0.35);
      const separation = new SeparationBehavior(); separation.weight = 0.65;
      vehicle.steering.add(separation).add(arrive).add(pursuit);
      this.agents.set(p, { vehicle, arrive, pursuit, separation });
    }
    return this.agents.get(p);
  }

  move(p, target, speed, pursue, dt) {
    if (dt <= 0) return p.vel.length();
    const { vehicle, arrive, pursuit, separation } = this.agent(p);
    const pos = p.root.position;
    vehicle.position.set(pos.x, 0, pos.z); vehicle.velocity.set(p.vel.x, 0, p.vel.z);
    vehicle.rotation.fromEuler(0, p.yaw, 0); vehicle.maxSpeed = speed;
    arrive.target.set(target.x, 0, target.z); arrive.active = !pursue; pursuit.active = pursue;
    // Team-mates spread out. Opponents remain approachable for tackles and possession contests.
    vehicle.neighbors = [...this.proxies.entries()]
      .filter(([q, proxy]) => q !== p && q.team === p.team && vehicle.position.squaredDistanceTo(proxy.position) < 1.5 ** 2)
      .map(([, proxy]) => proxy);
    separation.active = vehicle.neighbors.length > 0;
    vehicle.update(dt);
    const { halfLength, halfWidth } = this.pitch;
    const x = Math.max(-halfLength + 0.3, Math.min(halfLength - 0.3, vehicle.position.x));
    const z = Math.max(-halfWidth + 0.3, Math.min(halfWidth - 0.3, vehicle.position.z));
    p.vel.set((x - pos.x) / dt, 0, (z - pos.z) / dt); pos.set(x, pos.y, z);
    const actualSpeed = p.vel.length();
    if (actualSpeed > 0.3) p.yaw = Math.atan2(p.vel.x, p.vel.z);
    return actualSpeed;
  }
}
