// AI 에이전트 채팅: 먼저 거는 말은 서버가 실제 유저 채팅에서 배운 잡담에서 고르고(고정 문장 없음),
// 받은 말의 답은 대사 후보 DB(13단계)에서 고른다. 하루 30개를 넘지 않는다.

const DAY_MS = 24 * 60 * 60_000;
const MAX_PER_DAY = 30;
const REPLY_LIMIT = 8;

export function replyDelayMs(isAgent, rng = Math.random) {
  const [min, max] = isAgent ? [1000, 4000] : [3000, 15000];
  return min + (max - min) * rng();
}

/** 카드 말투 → 대사 후보 DB 말투 (13단계) */
export function speechStyleOf(card = {}) {
  const speech = String(card.speech ?? '');
  if (/존댓말/.test(speech)) return 'polite';
  if (/짧은|ㄱㄱ|ㅇㅇ/.test(speech)) return 'terse';
  if (/장난|농담|ㅋㅋ 많음/.test(speech)) return 'playful';
  return 'casual';
}

/** 15단계: 카드 언어 프로필 (옛 카드는 한국어) */
export function languageOf(card = {}) {
  const primary = ['ko', 'en', 'ja', 'zh'].includes(card.primaryLanguage) ? card.primaryLanguage : 'ko';
  const languages = Array.isArray(card.chatLanguages) && card.chatLanguages.length ? card.chatLanguages : [primary];
  return { primary, languages, koreanLevel: card.koreanLevel ?? (primary === 'ko' ? 'fluent' : 'none') };
}

/** 외국어권 에이전트가 먼저 거는 짧은 말 (번역문이 아니라 그 언어로 실제 쓰는 짧은 게임 채팅) */
const OPENERS = {
  en: { polite: ['nice weather on the island today', 'anyone fishing around here?'], casual: ['fishing pays ok ngl', 'anyone up for a game?', 'this island is chill lol'] },
  ja: { polite: ['今日はいい天気ですね', '釣りしてる人いますか?'], casual: ['釣り地味に稼げる', '誰かゲームやらない?', 'この島のんびりしてていいな'] },
  zh: { polite: ['今天天气真不错', '有人在钓鱼吗?'], casual: ['钓鱼还挺赚的', '有人一起玩吗', '这个岛好悠闲啊'] },
};

/**
 * 먼저 거는 말 후보. 한국어는 고정 문장이 없다 (2026-11-07) — 서버가 실제 유저 공개 채팅에서 배운 잡담(SMALL_TALK)을 고른다.
 * 외국어권(한국어가 유창하지 않음)만 그 언어의 짧은 게임 채팅을 쓴다.
 */
export function chatCandidates(card) {
  const lang = languageOf(card);
  if (lang.primary === 'ko' || lang.koreanLevel === 'fluent') return [];
  const set = OPENERS[lang.primary];
  return /polite|존댓말/.test(card.speech || '') ? set.polite : set.casual;
}

export class Chat {
  constructor({ card, api, send, agentNames = [], dialogues = null, rng = Math.random, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {}, context = null }) {
    Object.assign(this, { card, api, send, dialogues, rng, now, sleep, log, context });
    this.agentNames = new Set(agentNames);
    this.people = new Map();
    this.dayStarted = now();
    this.sentToday = 0;
    this.lastEvent = null;
    this.sending = false;
    this.me = null;
    this.recentReplies = [];
    this.replying = new Set();
    this.lastReplyAt = new Map();
    this.conversations = new Map();
    this.nextAt = now() + this.interval();
  }

  interval() {
    const talk = Math.max(0, Math.min(100, Number(this.card.talk) || 50));
    const crowd = [...this.people.values()].filter((x) => x && !this.agentNames.has(x)).length;
    const min = crowd ? Math.max(8, 28 - talk / 5) : 30;
    const max = crowd ? Math.max(min + 5, 55 - talk / 4) : 60;
    return (min + (max - min) * this.rng()) * 60_000;
  }

  onMessage(m) {
    if (m.t === 'welcome') {
      this.me = m.you;
      this.people.clear();
      for (const p of m.players || []) if (p?.id && p?.name) this.people.set(p.id, p.name);
    } else if (m.t === 'join' && (m.p?.name || m.name)) this.people.set(m.p?.id ?? m.id, m.p?.name ?? m.name);
    else if (m.t === 'leave') this.people.delete(m.id);
    else if (m.t === 'chat' && m.id && m.id !== this.me) {
      const speaker = this.people.get(m.id);
      if (speaker) this.rememberConversation(speaker, `상대: ${String(m.text || '').slice(0, 100)}`);
      if (speaker) this.onHeard?.(speaker, String(m.text || ''));
      const isAgent = this.agentNames.has(speaker);
      if (!isAgent) this.dialogues?.interrupt();
      if (!isAgent || !this.dialogues?.active) this.maybeReply(m);
    }
  }

  rememberConversation(speaker, line) {
    if (!speaker || !line) return;
    const recent = this.conversations.get(speaker) ?? [];
    recent.push(line);
    if (recent.length > 12) recent.shift();
    this.conversations.set(speaker, recent);
  }

  recentConversation(speaker) { return [...(this.conversations.get(speaker) ?? [])]; }

  rememberOutgoing(text) {
    this.recentReplies.push(text);
    if (this.recentReplies.length > REPLY_LIMIT) this.recentReplies.shift();
  }

  maybeReply(m) {
    const speaker = this.people.get(m.id);
    if (!speaker || this.replying.has(m.id)) return;
    const text = String(m.text || '');
    const direct = text.includes(this.card.nickname || '');
    const simple = /안녕|ㅎㅇ|반가|뭐 ?해|뭐하|어디|위치|낚시/.test(text);
    const last = this.lastReplyAt.get(m.id) ?? 0;
    if (this.now() - last < 2 * 60_000) return;
    const question = /\?|？|뭐|어디|왜|어떻게|해줘|해주세요/.test(text);
    const talk = Math.max(0, Math.min(100, Number(this.card.talk) || 50));
    const chance = direct ? (question ? 0.35 + talk * 0.003 : 0.12 + talk * 0.002) : (simple ? 0.12 : 0);
    if (this.rng() > chance) return;
    this.replying.add(m.id);
    this.lastReplyAt.set(m.id, this.now());
    const isAgent = this.agentNames.has(speaker);
    this.sleep(replyDelayMs(isAgent, this.rng)).then(() => this.reply(text, speaker, isAgent, m.messageId ?? null))
      .finally(() => this.replying.delete(m.id));
  }

  /**
   * 받은 말에 할 답 (13단계): 서버가 의도를 나누고 검증된 후보 DB 에서 반복 없이 고른다 (messageId 로 한 번만).
   * 서버가 "AI 후속 답이 필요"하다고 하면 그때만 AI 로 만들고 사용 이력에 남긴다. 후보도 AI 도 없으면 답하지 않는다
   * (고정 문장으로 때우지 않음). 돌려주는 값: 보낼 말 또는 null
   */
  async answerFor(text, speaker, messageId = null) {
    const ctx = this.context?.() ?? {};
    const picked = await this.api('POST', '/api/v1/agent/dialogue/select', {
      messageId, text, speaker, activity: ctx.activity ?? null, place: ctx.place ?? null, goal: this.card.wish ?? null,
      speechStyle: speechStyleOf(this.card),
      languages: languageOf(this.card).languages, primaryLanguage: languageOf(this.card).primary, koreanLevel: languageOf(this.card).koreanLevel,
    }).catch(() => null);
    if (picked?.json?.duplicate) return null; // 이미 답한 메시지
    const fromDb = picked?.ok && typeof picked.json?.reply === 'string' ? picked.json.reply.trim().slice(0, 80) : '';
    if (fromDb) return fromDb;
    if (!picked?.json?.needsAi) return null;
    const generated = await this.api('POST', '/api/v1/agent/chat-reply', {
      message: text, speaker, recentReplies: this.recentReplies, recentConversation: this.recentConversation(speaker),
      persona: { summary: this.card.summary, speech: this.card.speech, risk: this.card.risk, saving: this.card.saving, likes: this.card.likes, wish: this.card.wish },
    }).catch(() => null);
    const natural = generated?.ok && typeof generated.json?.reply === 'string' ? generated.json.reply.trim().slice(0, 80) : '';
    if (!natural || this.recentReplies.includes(natural)) return null;
    await this.api('POST', '/api/v1/agent/dialogue/usage', { messageId, speaker, intent: picked.json?.intent ?? 'FOLLOW_UP', text: natural }).catch(() => null);
    return natural;
  }

  async reply(text, speaker, isAgent = false, messageId = null) {
    const answer = await this.answerFor(text, speaker, messageId);
    if (!answer) return null;
    this.send({ t: 'chat', text: answer });
    this.rememberOutgoing(answer);
    this.rememberConversation(speaker, `나: ${answer}`);
    this.sentToday++;
    await this.api('POST', '/api/v1/agent/journal', { kind: 'chat', activity: 'island_reply', count: 1, summary: answer }).catch(() => null);
    return answer;
  }

  event(kind) { this.lastEvent = kind; }

  tick({ away = false, place = 'world' } = {}) {
    const now = this.now();
    if (now - this.dayStarted >= DAY_MS) { this.dayStarted = now; this.sentToday = 0; }
    if (!away && place === 'world') this.dialogues?.tick(this.card.nickname).catch((error) => this.log(`AI 대화 오류: ${error.message}`));
    if (away || place !== 'world' || this.sending || this.sentToday >= MAX_PER_DAY || now < this.nextAt) return;
    this.sending = true;
    this.say().finally(() => {
      this.sending = false;
      this.nextAt = this.now() + this.interval();
    });
  }

  async say() {
    const texts = chatCandidates(this.card);
    if (!texts.length) return this.sayLearned();
    const candidates = texts.map((text, i) => ({ id: `chat_${i + 1}`, about: text }));
    const fallback = Math.floor(this.rng() * candidates.length);
    const body = {
      candidates, rulePick: candidates[fallback].id, ruleWhy: '성격과 최근 생활에 맞는 짧은 말',
      state: { nearbyPeople: [...this.people.values()].filter((x) => !this.agentNames.has(x)).length, activity: this.lastEvent },
      persona: { summary: this.card.summary, speech: this.card.speech, risk: this.card.risk, saving: this.card.saving, likes: this.card.likes, wish: this.card.wish },
    };
    const r = await this.api('POST', '/api/v1/agent/decide', { ...body, importance: 'low' }).catch(() => null); // 혼잣말 고르기는 규칙 우선
    const picked = candidates.find((c) => c.id === r?.json?.pick) ?? candidates[fallback];
    this.send({ t: 'chat', text: picked.about.slice(0, 80) });
    this.sentToday++;
    this.log(`채팅 (${r?.json?.by ?? 'rule'}): ${picked.about}`);
    await this.api('POST', '/api/v1/agent/journal', { kind: 'chat', activity: 'island_chat', count: 1, summary: picked.about }).catch(() => null);
    if (r?.json?.id) await this.api('POST', `/api/v1/agent/decisions/${r.json.id}/result`, { result: `채팅 전송: ${picked.about}` }).catch(() => null);
  }

  /** 한국어: 유저 채팅에서 배운 잡담을 서버가 반복 없이 골라 준다. 없으면 말하지 않는다 (고정 문장으로 때우지 않음) */
  async sayLearned() {
    const lang = languageOf(this.card);
    const r = await this.api('POST', '/api/v1/agent/dialogue/small-talk', {
      speechStyle: speechStyleOf(this.card), activity: this.context?.()?.activity ?? null,
      languages: lang.languages, primaryLanguage: lang.primary, koreanLevel: lang.koreanLevel,
    }).catch(() => null);
    const text = r?.ok && typeof r.json?.text === 'string' ? r.json.text.trim().slice(0, 80) : '';
    if (!text || this.recentReplies.includes(text)) return null;
    this.send({ t: 'chat', text });
    this.rememberOutgoing(text);
    this.sentToday++;
    this.log(`채팅 (유저 말투): ${text}`);
    await this.api('POST', '/api/v1/agent/journal', { kind: 'chat', activity: 'island_chat', count: 1, summary: text }).catch(() => null);
    return text;
  }
}
