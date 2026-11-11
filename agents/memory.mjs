// ============================================================
//  기억 (로드맵 5단계, docs/designs/agent-memory.md)
//
//  종류: fact · episode · relation · conversation · summary(AI 요약) · procedure(서버가 행동 기록에서 계산)
//  출처: direct(직접 겪음) · claim(상대가 말함) · rumor(소문) · ai(AI 요약 — 사실 아님)
//  실행기는 사건 · 관계 · 대화를 남기고, 회상은 서버(POST /api/v1/agent/memories/recall)가 점수로 고른다.
//  정확한 사실(돈 · 자산 · 스토리)은 기억에 기대지 않고 원장에서 다시 읽는다. 민감한 말은 서버가 저장하지 않는다.
// ============================================================

import { QueueMeter, RetryClock } from './core/rate-gate.mjs';

const SUBJECT = /^[a-z][a-z0-9_.:-]{0,79}$/;

export class MemoryClient {
  constructor({ api, log = () => {}, maxQueue = 200, now = () => Date.now() } = {}) {
    Object.assign(this, { api, log, maxQueue });
    this.queue = [];
    this.sending = null;
    this.meter = new QueueMeter({ now });
    this.clock = new RetryClock({ now });
  }

  remember(kind, { origin = 'direct', subject, content, counterpartName = null, importance = 3, facts = null } = {}) {
    if (!SUBJECT.test(subject ?? '') || !content) return false;
    const body = { kind, origin, subject, content: String(content).slice(0, 300), importance };
    if (counterpartName) body.counterpartName = String(counterpartName).slice(0, 30);
    if (facts) body.facts = facts;
    this.queue.push(body);
    this.meter.enqueued(body);
    if (this.queue.length > this.maxQueue) { this.queue.shift(); this.meter.drop(); }
    return true;
  }

  async flush() {
    if (this.sending) return this.sending;
    if (!this.clock.ready()) return false; // 429 대기 중
    this.sending = (async () => {
      while (this.queue.length) {
        const body = this.queue[0];
        this.meter.attempt([body]);
        const res = await this.api('POST', '/api/v1/agent/memories', body).catch(() => null);
        if (res?.status === 429) { this.clock.limited(res); return false; }
        if (!res || res.status >= 500) return false;
        this.clock.ok();
        this.queue.shift();
        this.meter.sent([body]);
      }
      return true;
    })();
    try { return await this.sending; } finally { this.sending = null; }
  }

  async recall(query, { counterpartName = null, kinds = null, limit = 5 } = {}) {
    const r = await this.api('POST', '/api/v1/agent/memories/recall', { query, counterpartName, kinds, limit }).catch(() => null);
    return r?.ok ? r.json : null;
  }
}

/**
 * 행동 결과 → 남길 만한 기억 (없으면 null). 평범한 낚시 · 산책은 기억하지 않는다.
 * 돌려주는 값: [kind, opts] 목록
 */
export function memoriesOfAction(activity, result, { names = [] } = {}) {
  if (!result) return [];
  if (activity === 'together' && !result.cancelled && (result.ok === false || result.failure)) {
    return names.map((name) => ['relation', {
      subject: 'person.promise_failed', content: result.summary ?? `${name}와 약속 실패: ${result.failure ?? 'FAILED'}`,
      counterpartName: name, importance: result.failure === 'NO_SHOW' ? 7 : 5,
    }]);
  }
  if (result.ok === false || result.failure || result.cancelled) return [];
  const out = [];
  const coins = Number(result.coins) || 0;
  if (activity === 'minigame' && result.newBest) {
    out.push(['episode', { subject: 'minigame.best', content: `${result.summary} (최고 기록)`, importance: 6 }]);
  }
  if (activity === 'together') {
    for (const name of names) out.push(['relation', { subject: 'person.together', content: result.summary, counterpartName: name, importance: 5 }]);
  }
  if (activity === 'story' && coins > 0) out.push(['episode', { subject: 'quest.reward', content: result.summary, importance: 5 }]);
  if (activity === 'sell' && coins >= 1000) out.push(['episode', { subject: 'market.big_sale', content: result.summary, importance: 4 }]);
  return out;
}

/** 큰 결정(집 · 차 · 옷 · 대출) 성공 → 사건 기억 */
export function memoryOfGoal(actionId, summary) {
  const important = { buy_home: 9, mortgage_home: 7, buy_car: 8, repay_loan: 5, buy_style: 4, decorate_home: 4 }[actionId];
  if (!important) return null;
  return ['episode', { subject: `goal.${actionId}`, content: summary, importance: important }];
}

/** 나를 부르며 한 말만 짧게 '상대가 한 말'로 (사소한 대화라 서버가 3일 뒤 지움, 민감한 말은 서버가 거절) */
export function memoryOfChat(speaker, text, myName) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!speaker || !t || !myName || !t.includes(myName)) return null;
  return ['conversation', { origin: 'claim', subject: 'chat.heard', content: `${speaker}: ${t.slice(0, 80)}`, counterpartName: speaker, importance: 2 }];
}
