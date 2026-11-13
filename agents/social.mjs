// ============================================================
//  에이전트 감정표현 (5단계 → 14단계 절제된 몸짓, docs/designs/agent-social-plans.md).
//  섬 소식(welcome · join · state · leave · emote)으로 주변 사람을 알고, 사람처럼 "가끔만" 반응한다.
//    - 스스로 하는 감정표현(spontaneous)은 에이전트마다 45~75분에 한 번 예산. 의미 있는 일에만 쓴다
//      (처음 다가온 사람 인사 · 비싼 물고기 · 큰 판매 · 목표 달성 · 명소 도착). 평범한 낚시 · 판매 · 놓침은 표현하지 않는다
//    - 반응(reaction)은 가까이(10m)서 본 감정표현에만, 관계가 가까울수록 자주, 같은 사람에게는 10분에 한 번
//    - cause=reaction 인 표현에는 절대 반응하지 않는다 (반응의 반응 → 끝없는 연쇄 금지).
//      cause 가 없으면(옛 화면) 스스로 한 것으로 보되, 2분 안에 또 반응하지 않는다. 에이전트끼리는 cause 가 분명할 때만
//    - 최근 5개와 같은 표현은 다시 하지 않는다 (대체 표현이 없으면 안 함). 실패 뒤 5분은 춤 · 만세 금지
//    - 보내는 형식 { t:'emote', e, cause, correlationId } · 본 것/보낸 것은 이벤트로 남겨 관리자 지표가 된다
//  서버 감정표현 목록 · 간격: island/Island.java EMOTES · EMOTE_GAP_MS(0.8초). 여기서는 사람처럼 4초 넘게 띄운다.
// ============================================================
import { randomUUID } from 'node:crypto';

export const EMOTES = ['wave', 'heart', 'laugh', 'wow', 'clap', 'bow', 'dance', 'hooray', 'sad', 'think'];
/** 본 표현 → 받아 줄 수 있는 표현 (앞에서부터, 최근에 한 것은 건너뜀) */
export const REACTION_MAP = Object.freeze({
  wave: ['wave', 'bow'], bow: ['bow', 'wave'], heart: ['heart', 'laugh'], laugh: ['laugh', 'clap'], wow: ['wow', 'clap'],
  clap: ['clap', 'laugh'], dance: ['clap', 'laugh'], hooray: ['clap', 'wow'], sad: ['heart'], think: [],
});
/** 관계 단계 → 반응 가중치 (society.mjs 관계 이름) */
export const RELATION_WEIGHT = Object.freeze({ stranger: 0.35, acquaintance: 0.55, regular: 0.7, rival: 0.45, friend: 0.85, team: 0.85 });
const NEAR = 6;               // 이 안에 들어오면 "가까이 왔다"
const REACT_NEAR = 10;        // 이 안에서 본 감정표현에만 반응
const GREET_AGAIN_MS = 15 * 60_000;
const MIN_GAP_MS = 4000;
export const SPONTANEOUS_MIN_MS = 45 * 60_000;
export const SPONTANEOUS_MAX_MS = 75 * 60_000;
const REACT_PERSON_MS = 10 * 60_000;
const CHAIN_COOLDOWN_MS = 2 * 60_000;
const FAILURE_QUIET_MS = 5 * 60_000;
const RECENT = 5;
const CELEBRATE = new Set(['dance', 'hooray']);
const BIG_FISH = 100;
const BIG_SALE = 1000;

export function socialHabits(card) {
  const t = Math.max(0, Math.min(100, Number(card.talk) || 50)) / 100;
  return {
    greetChance: 0.15 + t * 0.5,      // 가까이 온 사람에게 인사할 확률 (수다쟁이 0.55 · 과묵 0.28)
    waveBackChance: 0.5 + t * 0.4,    // 받아 줄 기본 확률 (관계 가중치를 곱함)
    eventChance: 0.15 + t * 0.35,     // 의미 있는 내 일에 감정표현할 확률
    polite: /존댓말/.test(card.speech || ''), // 존댓말이면 인사를 가끔 꾸벅으로
  };
}

export class Social {
  constructor({ card, agentNames = [], send, rng = Math.random, now = () => Date.now(), log = () => {}, relationOf = () => 'stranger',
    record = () => {}, uuid = randomUUID }) {
    Object.assign(this, { card, send, rng, now, log, relationOf, record, uuid });
    this.habits = socialHabits(card);
    this.agents = new Set(agentNames);
    this.me = null;              // 섬에서 내 id (welcome.you)
    this.others = new Map();     // id → { name, x, z, pl }
    this.greeted = new Map();    // 이름 → 마지막으로 인사한 시각
    this.reacted = new Map();    // 이름 → 마지막으로 반응한 시각
    this.near = new Set();       // 지금 가까이 있는 사람 id
    this.lastEmote = -Infinity;
    this.lastReaction = -Infinity;
    this.lastFailure = -Infinity;
    this.spontaneousReadyAt = now(); // 처음 하나는 바로 쓸 수 있다
    this.recent = [];            // 최근 보낸 표현 5개
    this.queue = [];             // [{ at, e, why, cause, to }]
  }

  /** 섬에서 온 메시지 */
  onMessage(m, pose) {
    if (m.t === 'welcome') {
      this.me = m.you;
      this.others.clear();
      for (const p of m.players || []) this.upsert(p);
    } else if (m.t === 'join') this.upsert(m.p ?? m);
    else if (m.t === 'leave') { this.others.delete(m.id); this.near.delete(m.id); }
    else if (m.t === 'state') for (const p of m.ps || []) this.upsert(p);
    else if (m.t === 'emote' && m.id !== this.me) this.seen(m, pose);
  }

  /** 가까이서 본 감정표현에 반응할지 정한다 */
  seen(m, pose) {
    const o = this.others.get(m.id);
    if (!o?.name || !pose || Math.hypot(o.x - pose.x, o.z - pose.z) > REACT_NEAR) return;
    const cause = ['spontaneous', 'activity', 'reaction'].includes(m.cause) ? m.cause : null;
    this.record('emote.seen', { e: m.e, cause: cause ?? 'unknown' }, [o.name]);
    const now = this.now();
    if (cause === 'reaction') {
      // 내 표현에 누가 받아 줬다: 여기서 멈춘다 (연쇄를 이어 가지 않음)
      if (now - this.lastEmote < 15_000) this.record('emote.chain', { e: m.e, stopped: true }, [o.name]);
      return;
    }
    const agent = this.agents.has(o.name);
    if (agent && !cause) return; // 에이전트끼리는 cause 가 분명할 때만
    if (!cause && now - this.lastReaction < CHAIN_COOLDOWN_MS) return;
    if (now - (this.reacted.get(o.name) ?? -Infinity) < REACT_PERSON_MS) return;
    const weight = (RELATION_WEIGHT[this.relationOf(o.name)] ?? RELATION_WEIGHT.stranger) * (agent ? 0.5 : 1);
    const chance = Math.min(0.95, this.habits.waveBackChance * (agent ? weight : Math.max(weight, 0.6)));
    if (this.rng() >= chance) return;
    const e = this.choose(REACTION_MAP[m.e] ?? []);
    if (!e) return;
    this.reacted.set(o.name, now);
    this.lastReaction = now;
    this.later(e, `${o.name} 의 ${m.e} 에 반응`, 500, 2000, 'reaction', o.name);
  }

  upsert(p) {
    if (!p || p.id === undefined || p.id === this.me) return;
    const o = this.others.get(p.id) ?? { name: null, x: 0, z: 0, pl: 'world' };
    if (p.name) o.name = p.name;
    if (Number.isFinite(p.x)) o.x = p.x;
    if (Number.isFinite(p.z)) o.z = p.z;
    if (p.pl) o.pl = p.pl;
    if (Object.hasOwn(p,'on')) o.on=p.on??null;
    this.others.set(p.id, o);
  }

  isPerson(o) { return !!o.name && !this.agents.has(o.name); }

  /** 후보 중 최근 5개에 없고, 실패 직후 축하가 아닌 첫 표현 */
  choose(candidates) {
    const quiet = this.now() - this.lastFailure < FAILURE_QUIET_MS;
    return candidates.find((e) => EMOTES.includes(e) && !this.recent.includes(e) && !(quiet && CELEBRATE.has(e))) ?? null;
  }

  /** 스스로 하는 표현 예산이 남았나 */
  spontaneousReady() { return this.now() >= this.spontaneousReadyAt; }

  spend() {
    this.spontaneousReadyAt = this.now() + SPONTANEOUS_MIN_MS + (SPONTANEOUS_MAX_MS - SPONTANEOUS_MIN_MS) * this.rng();
  }

  /** 0.1초마다: 가까이 온 사람 보기 · 미뤄 둔 감정표현 보내기 */
  tick(pose, { busy = false, away = false } = {}) {
    const now = this.now();
    if (!away && pose.pl === 'world') {
      for (const [id, o] of this.others) {
        const close = o.pl === 'world' && this.isPerson(o) && Math.hypot(o.x - pose.x, o.z - pose.z) <= NEAR;
        if (close && !this.near.has(id)) {
          this.near.add(id);
          const last = this.greeted.get(o.name) ?? -Infinity;
          if (now - last > GREET_AGAIN_MS && this.spontaneousReady() && this.rng() < this.habits.greetChance * (busy ? 0.5 : 1)) {
            const e = this.choose(this.habits.polite && this.rng() < 0.4 ? ['bow', 'wave'] : ['wave', 'bow']);
            if (e) {
              this.greeted.set(o.name, now);
              this.spend();
              this.later(e, `${o.name} 이(가) 가까이 와서`, 600, 2500, 'spontaneous', o.name);
            }
          }
        } else if (!close && this.near.size) this.near.delete(id); // 비어 있으면 지울 것이 없다 (0.1초마다 주민 수만큼 도는 곳)
      }
    }
    if (this.queue.length && this.queue[0].at <= now && now - this.lastEmote >= MIN_GAP_MS && !away) {
      const { e, why, cause, to } = this.queue.shift();
      if (now - this.lastFailure < FAILURE_QUIET_MS && CELEBRATE.has(e)) return; // 줄에 있는 동안 실패했으면 버림
      const repeat = this.recent.includes(e);
      this.lastEmote = now;
      this.recent.push(e);
      if (this.recent.length > RECENT) this.recent.shift();
      this.send({ t: 'emote', e, cause, correlationId: this.uuid() });
      this.record('emote.sent', { e, cause, repeat }, to ? [to] : []);
      this.log(`감정표현 ${e} (${why})`);
    }
  }

  /**
   * 내 일에 대한 감정표현. 의미 있는 일만 (성격만큼 가끔, 예산 안에서).
   * failed/missed 는 표현하지 않는다. failed 는 "실패 직후"로 기록해 5분 동안 춤 · 만세를 막는다
   */
  event(kind, info = {}) {
    if (kind === 'failed') { this.lastFailure = this.now(); return; }
    if (kind === 'missed') return;
    if (kind === 'meetup') { // 약속한 친구를 만남: 활동 표현 (예산과 별개, 그래도 반복 금지)
      const e = this.choose(['wave', 'bow', 'heart']);
      if (e) this.later(e, kind, 300, 1500, 'activity', info.names?.[0] ?? null);
      return;
    }
    const pick = {
      caught: () => ((info.price ?? 0) >= BIG_FISH ? ['wow', 'clap'] : null),      // 평범한 물고기는 안 함
      sold: () => ((info.coins ?? 0) >= BIG_SALE ? ['clap', 'hooray'] : null),      // 평범한 판매는 안 함
      goal: () => ['hooray', 'clap', 'dance'],
      arrived: () => (this.rng() < 0.3 ? ['think', 'wow'] : null),
    }[kind]?.();
    if (!pick || !this.spontaneousReady() || this.rng() >= this.habits.eventChance) return;
    const e = this.choose(pick);
    if (!e) return;
    this.spend();
    this.later(e, kind, 300, 1500, 'spontaneous', null);
  }

  later(e, why, minMs, maxMs, cause = 'spontaneous', to = null) {
    if (this.queue.length >= 2) return; // 밀린 게 많으면 버림 (몰아서 하지 않게)
    this.queue.push({ at: this.now() + minMs + (maxMs - minMs) * this.rng(), e, why, cause, to });
    this.queue.sort((a, b) => a.at - b.at);
  }
}
