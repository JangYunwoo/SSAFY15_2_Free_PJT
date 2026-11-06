import { inActiveHours } from './population.mjs';

export class Routine {
  /**
   * commute: 출퇴근 시간표 { minute, backMinutes }. 매시 minute 분이 지나면 (하던 일을 끝내고) 퇴근하고
   * backMinutes 분 뒤에 출근한다. 한 시간에 한 번. 없으면 랜덤 "집에 가기"만.
   */
  constructor({ rng = Math.random, now = () => Date.now(), minuteMs = 60_000, commute = null, profile = null } = {}) {
    Object.assign(this, { rng, now, minuteMs, commute, profile }); // profile: 15단계 행동 프로필 (주 접속 시간대 · 세션 길이)
    this.homeUntil = 0;
    this.nextHomeAt = now() + this.minutes(45, 120);
    this.commutedHour = null;
    this.why = null; // 마지막으로 집에 간 이유: 'commute' | 'rest'
    this.never = false; // true 면 집에 안 감 (관리자 설정 commute.mode=off)
  }

  /** 관리자 설정 { mode: random|fixed|off, minute, backMinutes } 를 바로 적용 (실행기 재시작 없음) */
  setCommute(c) {
    if (!c || typeof c !== 'object') return false;
    if (c.mode === 'fixed' && Number.isInteger(c.minute) && c.minute >= 0 && c.minute <= 59) {
      this.commute = { minute: c.minute, backMinutes: Number(c.backMinutes) > 0 ? Number(c.backMinutes) : 1 }; this.never = false; return true;
    }
    if (c.mode === 'random') { this.commute = null; this.never = false; return true; }
    if (c.mode === 'off') { this.commute = null; this.never = true; return true; }
    return false;
  }

  minutes(min, max) { return (min + (max - min) * this.rng()) * this.minuteMs; }
  atHome(at = this.now()) { return at < this.homeUntil; }
  hourOf(at) { return Math.floor(at / 3_600_000); }
  /** 이번 시간의 퇴근 분이 지났고 아직 안 나갔으면 참 */
  commuteDue(at = this.now()) {
    if (!this.commute) return false;
    return new Date(at).getMinutes() >= this.commute.minute && this.commutedHour !== this.hourOf(at);
  }
  shouldGoHome({ busy = false, walking = false } = {}, at = this.now()) {
    if (this.never) return false;
    return !busy && !walking && !this.atHome(at) && (this.commuteDue(at) || at >= this.nextHomeAt);
  }
  goHome(at = this.now()) {
    if (this.commuteDue(at)) {
      this.commutedHour = this.hourOf(at);
      this.homeUntil = at + (this.commute.backMinutes ?? 1) * this.minuteMs;
      this.why = 'commute';
      return this.homeUntil;
    }
    // 15단계: 주 접속 시간대 밖이면 오래 쉬고, 한 번 들어오면 프로필 세션 길이만큼 논다
    const off = this.profile?.activeHours && !inActiveHours(this.profile.activeHours, new Date(at).getHours());
    this.homeUntil = at + this.minutes(20, 90) * (off ? 3 : 1);
    const session = Number(this.profile?.sessionMinutes);
    this.nextHomeAt = this.homeUntil + (Number.isFinite(session) && session > 0 ? this.minutes(session * 0.7, session * 1.3) : this.minutes(45, 120));
    this.why = 'rest';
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
