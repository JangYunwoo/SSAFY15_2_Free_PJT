// ============================================================
//  사람 집단 패턴 · 개인 행동 프로필 (로드맵 15단계, docs/designs/agent-population.md)
//    - 서버가 주 1회 만든 익명 집계(20명 이상)를 읽어 행동 점수에 "보조 신호"로만 곱한다 (0.75~1.3배).
//      목표 · 약속 · 서버 규칙보다 앞서지 않고, 패턴이 없으면(usable=false) 1배 — 개인 성향만으로 산다.
//    - 개인 프로필: 선호 활동 ×1.3 · 거의 안 하는 활동 ×0.4 · 같은 활동을 반복 허용 횟수 넘게 하면 ×0.15 · 새 콘텐츠 시도 확률
// ============================================================

const REFRESH_MS = 6 * 60 * 60_000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** 실행기 활동 이름 → 사람 집계 활동 이름 */
export function populationActivity(id) {
  if (id === 'sell') return 'fishing';
  if (id === 'farm') return 'farming';
  if (id === 'together') return 'minigame';
  if (id?.startsWith?.('place')) return 'explore';
  return id;
}

export class Population {
  constructor({ api, now = () => Date.now(), log = () => {} }) {
    Object.assign(this, { api, now, log });
    this.data = null;
    this.fetchedAt = -Infinity;
  }

  async refresh(force = false) {
    if (!force && this.now() - this.fetchedAt < REFRESH_MS) return this.data;
    this.fetchedAt = this.now();
    const r = await this.api('GET', '/api/v1/agent/population-patterns').catch(() => null);
    if (r?.ok && r.json) this.data = r.json.usable ? r.json : null;
    return this.data;
  }

  /** 사람들이 이 활동을 하는 몫 · 직전 활동에서 넘어가는 확률 → 0.75~1.3 */
  multiplier(activity, prev = null) {
    const d = this.data;
    if (!d?.usable) return 1;
    const a = populationActivity(activity);
    const mix = d.activityMix ?? {};
    const keys = Object.keys(mix);
    let m = 1;
    if (keys.length && Number.isFinite(mix[a])) m *= Math.sqrt(clamp(mix[a] * keys.length, 0.4, 2.5)); // 평균 몫 대비 (완만하게)
    const t = prev ? d.transitions?.[populationActivity(prev)]?.[a] : undefined;
    if (Number.isFinite(t)) m *= 0.85 + t * 0.6;
    return clamp(m, 0.75, 1.3);
  }

  /** 이 시각에 사람들이 얼마나 접속하는지 (최대 시각 = 1, 패턴이 없으면 1) */
  hourWeight(hour) {
    const h = this.data?.hourly;
    if (!Array.isArray(h) || h.length !== 24) return 1;
    const max = Math.max(...h);
    return max > 0 ? h[hour] / max : 1;
  }
}

/** 개인 프로필 배수: 선호 · 거의 안 함 · 반복 허용 · 새 콘텐츠 */
export function profileMultiplier(profile, activity, recent = [], { tried = true } = {}) {
  if (!profile) return 1;
  const a = populationActivity(activity);
  let m = 1;
  if (profile.favorites?.includes(a)) m *= 1.3;
  else if (profile.rare?.includes(a)) m *= 0.4;
  const limit = Number(profile.repeatLimit) || 3;
  const tail = recent.slice(-limit);
  if (tail.length >= limit && tail.every((x) => populationActivity(x) === a)) m *= 0.15; // 반복 허용을 넘김
  if (!tried && Number.isFinite(profile.novelty)) m *= 1 + profile.novelty * 2;
  return m;
}

/** 지금이 주 접속 시간대인가 ([시작, 끝] 시각, 자정 넘김 가능) */
export function inActiveHours(activeHours, hour) {
  if (!Array.isArray(activeHours) || activeHours.length !== 2) return true;
  const [s, e] = activeHours;
  return s <= e ? hour >= s && hour < e : hour >= s || hour < e;
}
