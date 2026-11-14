// Headless steering controller. The player examiner, course and speed units are reused.
import { START_POSE, STOP_LINES, RULES, courseProgress, coursePoint, bayRect, parkedIn } from './license/exam.mjs';
import { PARKING } from './license/course.mjs';
const MOVE = { carStride: 0.75 }; // Player movement contract; covered by the shared contract test.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v));
export class LicenseDriver {
  constructor({ skill = 1, skills = null } = {}) {
    this.car = { ...START_POSE, speed: 0, driving: true };
    this.skill = clamp(skill, 0, 1);
    this.skills = Object.fromEntries(['steering', 'braking', 'parking', 'reaction', 'speedControl'].map((k) => [k, clamp(Number(skills?.[k] ?? skill), 0, 1)]));
    this.park = 'approach'; this.waypoint = 0; this.elapsed = 0;
  }
  step(s, dt) {
    this.elapsed += dt;
    const c = this.car, p = courseProgress(c.x, c.z);
    let target = coursePoint(p + 0.8), speed = 1.7 + (1 - this.skills.speedControl) * 0.9, reverse = false;
    if (s.mission === 0 || s.mission === 1 && s.light !== 'green') {
      const line = STOP_LINES[s.mission === 0 ? 'stop' : 'light'];
      // Brake variation must target the examiner's stop zone. Previously some
      // skills targeted the gap between accepted stopping and a missed-line retry,
      // leaving the car motionless for the entire 180-second exam.
      const over = s.mission === 0 ? RULES.stopOver : 0.15;
      const offset = Math.min(-0.65 + (1 - this.skills.braking) * 2.8, over - 0.3);
      const remain = line.p - p + offset;
      speed = remain <= 0.12 ? 0 : Math.min(speed, Math.sqrt(2 * 6 * Math.max(0, remain)));
    }
    if (s.mission === 2 && this.park === 'approach' && c.z < PARKING.zs[s.bay] + 2.4 && c.x < 44.6) {
      this.park = 'enter'; this.waypoint = 0;
    }
    if (s.mission === 2 && this.park === 'enter') {
      const z = PARKING.zs[s.bay] + (1 - this.skills.parking) * 0.55, r = bayRect(s.bay), x = (r.x0 + r.x1) / 2;
      const points = [{ x: 44, z: z + 1.65 }, { x: 43.75, z: z + 0.6 }, { x: 43.1, z: z + 0.06 }, { x, z }];
      target = points[this.waypoint]; speed = 0.65;
      if (this.waypoint < points.length - 1 && Math.hypot(c.x - target.x, c.z - target.z) < 0.28) target = points[++this.waypoint];
      if (parkedIn(s.bay, c.x, c.z, c.heading)) speed = 0;
    }
    if (s.mission >= 3 && this.park === 'enter') { this.park = 'exit'; this.waypoint = 0; }
    if (this.park === 'exit') {
      const z = PARKING.zs[s.bay];
      const points = [{ x: 43.2, z }, { x: 44, z: z + 0.7 }];
      target = points[this.waypoint]; reverse = true; speed = 0.65;
      if (Math.hypot(c.x - target.x, c.z - target.z) < 0.3) {
        if (this.waypoint === points.length - 1) this.park = 'done';
        else target = points[++this.waypoint];
      }
    }
    // Only currently visible examiner events affect control; no future event lookahead.
    for (const e of s.events) if (e.state === 'now') {
      const reaction = (1 - this.skills.reaction) * 0.8;
      if (e.id === 'crosswalk' && e.ped < 1 && e.ped * RULES.pedSecs >= reaction
        || e.id === 'hazard' && s.t - e.at >= reaction) speed = 0;
      if (e.id === 'turn') { const left = e.dir === 'left' ? 0.8 : -0.8; target.x += target.dz * left; target.z -= target.dx * left; }
    }
    // Stay on one side of the fork island even in exams without a turn event.
    const desired = Math.atan2(target.x - c.x, target.z - c.z) + (reverse ? Math.PI : 0)
      + Math.sin(this.elapsed * 1.2) * (1 - this.skills.steering) * 0.15;
    const error = angle(desired - c.heading);
    const steer = clamp(-error * 3 / Math.max(0.12, Math.min(1, Math.abs(c.speed) / 3)) * (reverse ? -1 : 1), -1, 1);
    speed *= 0.6 + 0.4 * this.skill;
    const wanted = reverse ? -speed : speed;
    if (Math.abs(wanted) < 0.01 || c.speed * wanted < 0 || Math.abs(c.speed) > Math.abs(wanted)) {
      c.speed = Math.sign(c.speed) * Math.max(0, Math.abs(c.speed) - 20 * dt);
    } else c.speed += (wanted - c.speed) * Math.min(1, dt * 1.2);
    c.heading -= steer * dt * 1.9 * Math.min(1, Math.abs(c.speed) / 3) * Math.sign(c.speed || 1);
    c.x += Math.sin(c.heading) * c.speed * MOVE.carStride * dt;
    c.z += Math.cos(c.heading) * c.speed * MOVE.carStride * dt;
    return c;
  }
}
