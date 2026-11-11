// ============================================================
//  다중 에이전트 사회와 경제 (로드맵 8단계, docs/designs/agent-society.md)
//
//  Budget       서버가 원장에서 센 오늘 · 이번 주 수입 · 지출 · 큰 구매 한도. 다 쓰면 돈 버는 일 · 큰 구매를 쉰다
//  NewsBoard    같은 실행기 안 에이전트끼리 소식. 본인 일은 듣는 쪽에 "상대가 한 말"(claim),
//               남에게 들은 일을 다시 전하면 "소문"(rumor). 직접 겪은 것과 구분해서 기억한다
//  clubsOf      같은 취미(좋아하는 것)를 가진 에이전트끼리 매일 같은 시간에 모이는 취미 모임
//  Relations    같이 놀기 · 대화 · 경쟁 · 약속을 서버에 남긴다 → 친구 · 단골 · 라이벌 · 팀
// ============================================================
import { QueueMeter, RetryClock } from './core/rate-gate.mjs';

const BUDGET_REFRESH_MS = 10 * 60_000;
const EARNING = new Set(['fishing', 'farming', 'minigame', 'sell']);

export class Budget {
  constructor({ api, now = () => Date.now(), log = () => {} }) {
    Object.assign(this, { api, now, log });
    this.data = null;
    this.readAt = 0;
  }

  async refresh(force = false) {
    if (!force && this.now() - this.readAt < BUDGET_REFRESH_MS) return this.data;
    const r = await this.api('GET', '/api/v1/agent/economy/budget').catch(() => null);
    if (r?.ok) { this.data = r.json; this.readAt = this.now(); }
    return this.data;
  }

  /** 한도를 모르면(서버 읽기 실패) 막지 않는다 — 서버 원장 검사가 최종 */
  canEarn() { return !this.data || Number(this.data.earnLeftToday) > 0; }
  canSpend(amount) { return !this.data || Number(this.data.spendLeftToday) >= Number(amount || 0); }
  canBigPurchase() { return !this.data || Number(this.data.bigPurchasesLeft) > 0; }
  allows(activity) { return !EARNING.has(activity) || this.canEarn(); }
}

export class NewsBoard {
  constructor({ now = () => Date.now(), keepMs = 24 * 60 * 60_000 } = {}) {
    Object.assign(this, { now, keepMs });
    this.own = new Map();   // 이름 → [{ id, text, at }] 본인 소식
    this.heard = new Map(); // 이름 → [{ id, about, text, at }] 들은 소식
    this.told = new Set();  // `${teller}>${listener}:${id}` 같은 소식은 같은 사람에게 한 번만
    this.seq = 0;
  }

  post(owner, text) {
    const list = (this.own.get(owner) ?? []).filter((x) => this.now() - x.at < this.keepMs);
    list.push({ id: ++this.seq, text: String(text).slice(0, 60), at: this.now() });
    this.own.set(owner, list.slice(-5));
  }

  /** teller 가 listener 에게 전할 소식 하나 (본인 소식 먼저). 돌려주는 값: { line, memory } 또는 null */
  share(teller, listener) {
    const fresh = (x) => this.now() - x.at < this.keepMs && !this.told.has(`${teller}>${listener}:${x.id}`);
    const mine = (this.own.get(teller) ?? []).filter(fresh).at(-1);
    const heard = (this.heard.get(teller) ?? []).filter((x) => fresh(x) && x.about !== listener).at(-1);
    const item = mine ? { ...mine, about: teller, origin: 'claim' } : heard ? { ...heard, origin: 'rumor' } : null;
    if (!item) return null;
    this.told.add(`${teller}>${listener}:${item.id}`);
    const list = this.heard.get(listener) ?? [];
    if (!list.some((x) => x.id === item.id)) list.push({ id: item.id, about: item.about, text: item.text, at: this.now() });
    this.heard.set(listener, list.slice(-10));
    const line = item.origin === 'claim' ? `나 ${item.text}` : `${item.about} ${item.text}래`;
    return {
      line: line.slice(0, 60),
      memory: ['episode', { origin: item.origin, subject: item.origin === 'claim' ? 'news.claim' : 'news.rumor',
        content: `${item.about}: ${item.text}`, counterpartName: item.about, importance: item.origin === 'claim' ? 4 : 3 }],
    };
  }
}

function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** 취미 모임: 같은 '좋아하는 것'을 가진 2명 이상. 모이는 시간은 취미 이름으로 정해져 매일 같다 (10~22시) */
export function clubsOf(cards = []) {
  const byHobby = new Map();
  for (const card of cards) for (const like of card.likes ?? []) {
    if (!byHobby.has(like)) byHobby.set(like, []);
    byHobby.get(like).push(card.nickname);
  }
  return [...byHobby].filter(([, names]) => names.length >= 2)
    .map(([hobby, names]) => ({ hobby, members: names.sort(), hour: 10 + (hash(hobby) % 13) }));
}

/** 서버 관계 종류(friend · team · regular · rival) → 반응에 쓰는 한 단계 */
export function stageOf(kinds = []) {
  for (const k of ['friend', 'team', 'regular', 'rival']) if (kinds.includes(k)) return k;
  return kinds.length ? 'acquaintance' : 'stranger';
}

export class Relations {
  constructor({ api, log = () => {}, now = () => Date.now() }) {
    Object.assign(this, { api, log });
    this.queue = [];
    this.meter = new QueueMeter({ now });
    this.clock = new RetryClock({ now });
  }

  /** 14단계: 서버 관계 목록을 읽어 이름 → 관계 단계로 둔다 (감정표현 반응 가중치) */
  async refresh() {
    const r = await this.api('GET', '/api/v1/agent/relations').catch(() => null);
    if (!r?.ok) return false;
    this.stages = new Map((r.json?.relations ?? []).filter((x) => x.nickname).map((x) => [x.nickname, stageOf(x.kinds ?? [])]));
    return true;
  }

  stageOf(name) { return this.stages?.get(name) ?? 'stranger'; }

  report(otherName, kind, outcome = null) {
    if (!otherName) return;
    const item = outcome ? { otherName, kind, outcome } : { otherName, kind };
    this.queue.push(item);
    this.meter.enqueued(item);
    if (this.queue.length > 100) { this.queue.shift(); this.meter.drop(); }
  }

  async flush() {
    if (!this.clock.ready()) return false; // 429 대기 중
    while (this.queue.length) {
      const item = this.queue[0];
      this.meter.attempt([item]);
      const r = await this.api('POST', '/api/v1/agent/relations/interactions', item).catch(() => null);
      if (r?.status === 429) { this.clock.limited(r); return false; }
      if (!r || r.status >= 500) return false;
      this.clock.ok();
      this.queue.shift();
      this.meter.sent([item]);
    }
    return true;
  }
}
