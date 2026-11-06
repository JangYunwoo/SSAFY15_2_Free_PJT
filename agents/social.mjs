// ============================================================
//  에이전트 감정표현 (5단계). 섬 소식(welcome · join · state · leave · emote)으로 주변 사람을 알고, 사람처럼 반응한다.
//    - 사람이 가까이 오면 가끔 손 흔들기 (존댓말 성격은 가끔 꾸벅) — 같은 사람에게 15분에 한 번
//    - 누가 가까이서 손을 흔들면 대개 같이 흔들어 줌
//    - 내 일: 물고기 낚음(와!/하하) · 놓침(시무룩) · 팔았음(만세) · 명소 도착(가끔 생각 · 와)
//  다른 에이전트끼리는 서로 반응하지 않는다 (둘이 끝없이 손 흔들지 않게).
//  서버 감정표현 목록 · 간격: island/Island.java EMOTES · EMOTE_GAP_MS(0.8초). 여기서는 사람처럼 4초 넘게 띄운다.
// ============================================================

export const EMOTES = ['wave', 'heart', 'laugh', 'wow', 'clap', 'bow', 'dance', 'hooray', 'sad', 'think'];
const NEAR = 6;          // 이 안에 들어오면 "가까이 왔다"
const WAVE_BACK_NEAR = 10;
const GREET_AGAIN_MS = 15 * 60_000;
const MIN_GAP_MS = 4000;

export function socialHabits(card) {
  const t = Math.max(0, Math.min(100, Number(card.talk) || 50)) / 100;
  return {
    greetChance: 0.15 + t * 0.5,      // 가까이 온 사람에게 인사할 확률 (수다쟁이 0.55 · 과묵 0.28)
    waveBackChance: 0.5 + t * 0.4,    // 손 흔들면 받아 줄 확률
    eventChance: 0.15 + t * 0.35,     // 내 일(낚음 · 팔기 …)에 감정표현할 확률
    polite: /존댓말/.test(card.speech || ''), // 존댓말이면 인사를 가끔 꾸벅으로
  };
}

export class Social {
  constructor({ card, agentNames = [], send, rng = Math.random, now = () => Date.now(), log = () => {} }) {
    Object.assign(this, { card, send, rng, now, log });
    this.habits = socialHabits(card);
    this.agents = new Set(agentNames);
    this.me = null;              // 섬에서 내 id (welcome.you)
    this.others = new Map();     // id → { name, x, z, pl }
    this.greeted = new Map();    // 이름 → 마지막으로 인사한 시각
    this.near = new Set();       // 지금 가까이 있는 사람 id
    this.lastEmote = -Infinity;
    this.queue = [];             // [{ at, e, why }]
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
    else if (m.t === 'emote' && m.id !== this.me && m.e === 'wave') {
      const o = this.others.get(m.id);
      if (o && this.isPerson(o) && pose && Math.hypot(o.x - pose.x, o.z - pose.z) <= WAVE_BACK_NEAR
          && this.rng() < this.habits.waveBackChance) {
        this.later('wave', `${o.name} 이(가) 손 흔들어서`, 500, 2000);
      }
    }
  }

  upsert(p) {
    if (!p || p.id === undefined || p.id === this.me) return;
    const o = this.others.get(p.id) ?? { name: null, x: 0, z: 0, pl: 'world' };
    if (p.name) o.name = p.name;
    if (Number.isFinite(p.x)) o.x = p.x;
    if (Number.isFinite(p.z)) o.z = p.z;
    if (p.pl) o.pl = p.pl;
    this.others.set(p.id, o);
  }

  isPerson(o) { return !!o.name && !this.agents.has(o.name); }

  /** 0.1초마다: 가까이 온 사람 보기 · 미뤄 둔 감정표현 보내기 */
  tick(pose, { busy = false, away = false } = {}) {
    const now = this.now();
    if (!away && pose.pl === 'world') {
      for (const [id, o] of this.others) {
        const close = o.pl === 'world' && this.isPerson(o) && Math.hypot(o.x - pose.x, o.z - pose.z) <= NEAR;
        if (close && !this.near.has(id)) {
          this.near.add(id);
          const last = this.greeted.get(o.name) ?? -Infinity;
          if (now - last > GREET_AGAIN_MS && this.rng() < this.habits.greetChance * (busy ? 0.5 : 1)) {
            this.greeted.set(o.name, now);
            this.later(this.habits.polite && this.rng() < 0.4 ? 'bow' : 'wave', `${o.name} 이(가) 가까이 와서`, 600, 2500);
          }
        } else if (!close) this.near.delete(id);
      }
    }
    if (this.queue.length && this.queue[0].at <= now && now - this.lastEmote >= MIN_GAP_MS && !away) {
      const { e, why } = this.queue.shift();
      this.lastEmote = now;
      this.send({ t: 'emote', e });
      this.log(`감정표현 ${e} (${why})`);
    }
  }

  /** 내 일에 대한 감정표현 (성격만큼 가끔) */
  event(kind, info = {}) {
    const pick = {
      caught: () => ((info.price ?? 0) >= 100 ? 'wow' : this.rng() < 0.5 ? 'laugh' : 'clap'),
      missed: () => 'sad',
      sold: () => (this.rng() < 0.6 ? 'hooray' : 'dance'),
      arrived: () => (this.rng() < 0.5 ? 'think' : 'wow'),
      meetup: () => 'wave',
    }[kind];
    if (!pick) return;
    const chance = kind === 'meetup' ? 1 : kind === 'arrived' ? this.habits.eventChance * 0.3 : this.habits.eventChance;
    if (this.rng() < chance) this.later(pick(), kind, 300, 1500);
  }

  later(e, why, minMs, maxMs) {
    if (this.queue.length >= 2) return; // 밀린 게 많으면 버림 (몰아서 하지 않게)
    this.queue.push({ at: this.now() + minMs + (maxMs - minMs) * this.rng(), e, why });
    this.queue.sort((a, b) => a.at - b.at);
  }
}
