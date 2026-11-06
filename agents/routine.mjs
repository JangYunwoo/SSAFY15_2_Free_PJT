export class Routine {
  constructor({ rng = Math.random, now = () => Date.now(), minuteMs = 60_000 } = {}) {
    Object.assign(this, { rng, now, minuteMs });
    this.homeUntil = 0;
    this.nextHomeAt = now() + this.minutes(45, 120);
  }

  minutes(min, max) { return (min + (max - min) * this.rng()) * this.minuteMs; }
  atHome(at = this.now()) { return at < this.homeUntil; }
  shouldGoHome({ busy = false, walking = false } = {}, at = this.now()) {
    return !busy && !walking && !this.atHome(at) && at >= this.nextHomeAt;
  }
  goHome(at = this.now()) {
    this.homeUntil = at + this.minutes(20, 90);
    this.nextHomeAt = this.homeUntil + this.minutes(45, 120);
    return this.homeUntil;
  }
}

export function contextMultiplier(activity, hour) {
  if (activity === 'life' || activity === 'fishing' || activity === 'farming') return hour >= 5 && hour < 12 ? 1.25 : 1;
  if (activity === 'explore') return hour >= 10 && hour < 20 ? 1.25 : 0.85;
  if (activity === 'social' || activity === 'chat') return hour >= 18 || hour < 1 ? 1.3 : 0.9;
  if (activity === 'story') return hour >= 12 && hour < 23 ? 1.15 : 0.9;
  return 1;
}

export function repetitionMultiplier(activity, recent = []) {
  if (recent.at(-1) === activity) return 0.2;
  if (recent.slice(-3).includes(activity)) return 0.55;
  return 1;
}
