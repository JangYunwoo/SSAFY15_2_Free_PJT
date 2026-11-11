// ============================================================
//  제한된 경험 학습 (로드맵 9단계, docs/designs/agent-learning.md)
//
//  배우는 것: 활동별 성공률 · 걸리는 시간 · 수익, 미니게임별 벌이(전략), 상대별 선호.
//  서버(POST /api/v1/agent/learning/observations)가 허용 키 · 값 범위 · 한 번에 바뀌는 폭을 지킨다.
//  안전 한도 · 경제 규칙 · 권한 · 코드 · 프롬프트는 배우지 않는다 (그런 키는 서버가 거절).
//  배운 값은 행동 선택 가중치를 0.7~1.3 배 안에서만 바꾼다 — 성격 · 목표 · 안전 규칙보다 앞서지 않는다.
// ============================================================

import { QueueMeter, RetryClock } from './core/rate-gate.mjs';

const REFRESH_MS = 15 * 60_000;
const EARNING = ['fishing', 'farming', 'minigame', 'sell'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Learner {
  constructor({ api, log = () => {}, now = () => Date.now() }) {
    Object.assign(this, { api, log, now });
    this.queue = [];
    this.meter = new QueueMeter({ now });
    this.clock = new RetryClock({ now });
    this.params = {};
    this.readAt = 0;
  }

  observe(key, value, { weight = null, partnerName = null } = {}) {
    if (!Number.isFinite(value)) return false;
    const o = { key, value };
    if (weight != null) o.weight = weight;
    if (partnerName) o.partnerName = partnerName;
    this.queue.push(o);
    this.meter.enqueued(o);
    if (this.queue.length > 200) { this.queue.shift(); this.meter.drop(); }
    return true;
  }

  /** 행동 하나가 끝났을 때: 성공률 · 걸린 시간 · 번 돈 */
  record(activity, ok, result, durationMs) {
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(activity) || result?.cancelled) return;
    this.observe(`success.${activity}`, ok ? 1 : 0);
    if (Number.isFinite(durationMs) && durationMs > 0) this.observe(`duration_ms.${activity}`, durationMs);
    if (ok && Number.isFinite(result?.coins)) this.observe(`income.${activity}`, result.coins);
    if (ok && activity === 'minigame' && result?.gameId && Number.isFinite(result?.coins)) this.observe(`strategy.minigame.${result.gameId}`, result.coins);
  }

  async flush() {
    if (!this.clock.ready()) return false; // 429 대기 중
    while (this.queue.length) {
      const batch = this.queue.slice(0, 30);
      this.meter.attempt(batch);
      const r = await this.api('POST', '/api/v1/agent/learning/observations', { observations: batch }).catch(() => null);
      if (r?.status === 429) { this.clock.limited(r); return false; }
      if (!r || r.status >= 500) return false;
      this.clock.ok();
      this.queue.splice(0, batch.length); // 4xx(금지 키 등)는 버린다
      this.meter.sent(batch);
      if (!r.ok) this.log(`학습 거절 ${r.status} ${r.json?.code ?? ''}`);
    }
    return true;
  }

  async refresh(force = false) {
    if (!force && this.now() - this.readAt < REFRESH_MS) return this.params;
    const r = await this.api('GET', '/api/v1/agent/learning').catch(() => null);
    if (r?.ok && r.json?.params) { this.params = r.json.params; this.readAt = this.now(); }
    return this.params;
  }

  value(key, fallback = null) {
    const v = this.params[key]?.value;
    return Number.isFinite(v) ? v : fallback;
  }

  samples(key) { return Number(this.params[key]?.samples) || 0; }

  /** 성공률이 높고 시간당 벌이가 좋은 활동을 조금 더 (0.7~1.3). 표본 3개 전엔 1 */
  activityMultiplier(activity) {
    if (this.samples(`success.${activity}`) < 3) return 1;
    const success = this.value(`success.${activity}`, 0.7);
    let m = 0.7 + 0.6 * success;
    if (EARNING.includes(activity)) {
      const rates = EARNING.map((a) => this.hourlyIncome(a)).filter((x) => x != null);
      const mine = this.hourlyIncome(activity);
      if (mine != null && rates.length >= 2) {
        const avg = rates.reduce((s, x) => s + x, 0) / rates.length;
        if (avg > 0) m *= clamp(mine / avg, 0.85, 1.15);
      }
    }
    return clamp(m, 0.7, 1.3);
  }

  hourlyIncome(activity) {
    const income = this.value(`income.${activity}`), duration = this.value(`duration_ms.${activity}`);
    if (income == null || !duration) return null;
    return income / (duration / 3_600_000);
  }

  /** 미니게임별 벌이로 고르는 가중치 (0.6~1.6). 아직 안 해 본 게임은 1 (새로 해 보기) */
  gameWeight(gameId) {
    const mine = this.value(`strategy.minigame.${gameId}`);
    if (mine == null) return 1;
    const all = Object.entries(this.params).filter(([k]) => k.startsWith('strategy.minigame.')).map(([, v]) => v.value);
    const avg = all.reduce((s, x) => s + x, 0) / Math.max(1, all.length);
    return avg > 0 ? clamp(mine / avg, 0.6, 1.6) : 1;
  }

  /** 하루에 벌 수 있다고 보는 냥 (목표 관리자 단기 목표 계산용). 배운 게 없으면 null */
  dailyIncomeEstimate(activeHours = 6) {
    const rates = EARNING.map((a) => this.hourlyIncome(a)).filter((x) => x != null && x > 0);
    if (!rates.length) return null;
    return Math.round((rates.reduce((s, x) => s + x, 0) / rates.length) * activeHours);
  }
}
