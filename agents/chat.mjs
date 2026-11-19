// AI 에이전트 채팅 (2026-11-07 관계형 채팅, docs/designs/agent-chat-relations.md)
//
// - 사람 문장을 그대로 따라 하지 않는다. 답은 하이브리드 (2026-11-07 터미널 2): 먼저 서버 대사 후보 DB(의도 · 관계 · 활동 필터 → 의미 검색 →
//   반복 감점 → 가중 무작위)에서 고르고, 후보가 없거나 직전 문맥을 이어야 할 때만 LLM 이 대화 상태(주제 · 답 못 한 질문 · 약속)를 보고 만든다.
//   서버가 일부러 침묵을 고르면(반복 호출 · 모르는 사람의 이름만 호출) 말하지 않는다.
// - 상대는 닉네임이 아니라 섬 id(speakerId)로 서버에 알린다 → 대화 상태 · 약속이 플레이어 ID 로 남아 실행기 재시작 뒤에도 이어진다.
// - 말로 같이 하자고 수락했으면(약속 accepted) 서버 사회 계획을 만들고 대화 상태에 계획 id 를 잇는다.
// - 누가 부르거나(이름) 이어지는 대화에서 질문할 때만 답한다. 답하기 전에 서버에서 답변권을 얻는다 → 한 메시지에 한 명.
// - 친한 친구(친구 원장)는 반말, 아니면 존댓말 또는 침묵, 신고한 사람에게는 답하지 않는다 (서버가 판단).
// - GPU/LLM 이 꺼졌거나 실패하면 아무 말도 하지 않는다. 이유(LLM_UNAVAILABLE 등)만 남긴다.
// - 먼저 말 걸기는 에이전트당 60분에 한 번 정도 (서버 상한 + 실행기 간격).

const DAY_MS = 24 * 60 * 60_000;
const REPLY_LIMIT = 8;
const FOLLOW_UP_MS = 2 * 60_000; // 방금 답한 사람이 2분 안에 묻는 말은 나에게 하는 말로 본다

/** 운영에서 바꿀 수 있는 기본값 (config.json chat · 관리자 설정이 덮어씀) */
export const CHAT_LIMITS = Object.freeze({ openerMinutes: 60, callerCooldownSec: 30, maxPerDay: 30 });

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

/** 반복 판정용 정규화 (서버 AgentChatTurns.normalize 와 같은 규칙) */
export function normalizeLine(text) {
  return String(text ?? '').toLowerCase().replace(/[ㅋㅎ]{2,}/g, 'ㅋ').replace(/[\s.,!?~^…·]/g, '');
}

/** 이 메시지가 나에게 한 말인가: 이름을 불렀거나, 방금 답한 사람이 이어서 묻는 말. 다른 에이전트 이름을 불렀으면 내 차례가 아니다 */
export function directedAt(text, nickname, { lastReplyAt = 0, now = Date.now(), otherNames = [] } = {}) {
  const t = String(text ?? '');
  const names = [...new Set([nickname, ...otherNames].filter(Boolean))];
  const called = names.filter(n => new RegExp('(?<![\\p{L}\\p{N}])@?' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:아|야|님)?(?=$|[\\s,!?~.:])', 'u').test(t));
  if (called.length > 1) return false;
  if (nickname && called.includes(nickname) && new RegExp('^\\s*@?' + nickname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:아|야|님)?(?=$|[\\s,!?~.:])', 'u').test(t)) return true;
  if (nickname && t.includes(nickname)) return false;
  if (otherNames.some((n) => n && n !== nickname && t.includes(n))) return false;
  const question = /\?|？|뭐|어디|왜|어떻게|언제|어때/.test(t);
  return question && lastReplyAt > 0 && now - lastReplyAt <= FOLLOW_UP_MS;
}

export class Chat {
  constructor({ card, api, send, agentNames = [], dialogues = null, rng = Math.random, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    log = () => {}, context = null, limits = {}, report = () => {}, plans = null, onSpeechAct = () => {}, demoMode = false }) {
    Object.assign(this, { card, api, send, dialogues, rng, now, sleep, log, context, report, plans, onSpeechAct, demoMode });
    this.limits = { ...CHAT_LIMITS, ...limits };
    this.agentNames = new Set(agentNames);
    this.people = new Map();
    this.dayStarted = now();
    this.sentToday = 0;
    this.lastEvent = null;
    this.sending = false;
    this.me = null;
    this.recentReplies = [];
    this.replying = new Set();
    this.lastReplyAt = new Map();    // 말한 사람 id → 내가 마지막으로 답한 시각
    this.lastCalledAt = new Map();   // 말한 사람 id → 마지막으로 답하려 한 시각 (연속 호출 쿨다운)
    this.conversations = new Map();
    this.lastSilence = null;
    this.nextAt = now() + this.interval();
  }

  /** 먼저 말 걸기 간격: 60분 ~ 90분 (말 많은 성격도 이보다 자주 말하지 않는다) */
  interval() {
    return this.limits.openerMinutes * (1 + 0.5 * this.rng()) * 60_000;
  }

  onMessage(m) {
    if(m.t==='agent-chat'){
      if(!m.replyTo)this.dialogues?.interrupt(m.messageId??`${m.id}:${m.text}`);
      return;
    }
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
      if (!isAgent) this.dialogues?.interrupt(m.messageId??`${m.id}:${m.text}`);
      if (!isAgent) this.maybeReply(m); // 에이전트끼리 말은 대본(dialogues)으로만 — 여럿이 몰려 답하지 않게
    }
  }

  rememberConversation(speaker, line) {
    if (!speaker || !line) return;
    const recent = this.conversations.get(speaker) ?? [];
    recent.push(line);
    if (recent.length > 12) recent.shift();
    this.conversations.set(speaker, recent);
  }

  /** LLM 에 줄 최근 대화: 이 상대와 공개 채팅 2~4줄만 */
  recentConversation(speaker) { return [...(this.conversations.get(speaker) ?? [])].slice(-4); }

  rememberOutgoing(text) {
    this.recentReplies.push(text);
    if (this.recentReplies.length > REPLY_LIMIT) this.recentReplies.shift();
  }

  silent(reason) {
    this.lastSilence = reason;
    this.report?.(reason);
    return null;
  }

  /** 1 공개 채팅 → 2 나에게 한 말 → (서버) 3 답변권 · 4 연속 호출 · 5 관계 → 6 LLM → 7 필터 → 8 보냄 */
  maybeReply(m) {
    const speaker = this.people.get(m.id);
    if (!speaker || this.replying.has(m.id)) return false;
    if (m.private || m.to || m.whisper) return false; // 공개 채팅만
    const text = String(m.text || '');
    if (!directedAt(text, this.card.nickname, { lastReplyAt: this.lastReplyAt.get(m.id) ?? 0, now: this.now(), otherNames: [...this.agentNames] })) return false;
    const last = this.lastCalledAt.get(m.id) ?? 0;
    if (this.now() - last < this.limits.callerCooldownSec * 1000) return false; // 같은 호출자 30초 1회
    if (this.sentToday >= this.limits.maxPerDay) return false;
    this.replying.add(m.id);
    this.lastCalledAt.set(m.id, this.now());
    this.sleep(replyDelayMs(false, this.rng)).then(() => this.reply(text, speaker, false, m.messageId ?? null, m.id))
      .then((answer) => { if (answer) this.lastReplyAt.set(m.id, this.now()); })
      .catch(() => null)
      .finally(() => this.replying.delete(m.id));
    return true;
  }

  /** LLM 한 줄. 서버가 관계 · 말투 · 안전 · 중복을 검사하고, 못 쓰면 이유만 준다 */
  async generate(body) {
    if(this.demoMode && this.dialogues?.templateMode!==false){
      if(body.opener)return null; // The shared peer coordinator is the only spontaneous speaker.
      const picked=await this.select(String(body.message??''),body.speaker??null,null,body.speakerId??null);
      return typeof picked?.reply==='string' && picked.reply.trim()?picked.reply.trim():this.silent('NO_TEMPLATE');
    }
    const r = await this.api('POST', '/api/v1/agent/chat-reply', {
      recentReplies: this.recentReplies,
      persona: { summary: this.card.summary, speech: this.card.speech, risk: this.card.risk, saving: this.card.saving, likes: this.card.likes, wish: this.card.wish },
      ...body,
    }).catch(() => null);
    if (!r?.ok) return this.silent(r ? 'LLM_FAILED' : 'NETWORK');
    const text = typeof r.json?.reply === 'string' ? r.json.reply.trim().slice(0, 80) : '';
    if (!text) return this.silent(r.json?.reason ?? 'LLM_EMPTY');
    const n = normalizeLine(text);
    if (this.recentReplies.some((x) => normalizeLine(x) === n)) return this.silent('DUPLICATE');
    return text;
  }

  /** 다른 에이전트가 한 말을 이 에이전트 자신의 성격·관계·기억으로 따로 판단해 한 줄 만든다. */
  async composePeer(message, speaker, speechAct = null) {
    const ctx = this.context?.() ?? {};
    return this.generate({
      message: String(message || `${speaker}에게 짧게 말한다`).slice(0, 300), speaker,
      recentConversation: this.recentConversation(speaker), speechAct,
      activity: ctx.activity ?? null, place: ctx.place ?? null,
    });
  }

  /** 서버에서 이미 확정한 행동을 대사로 표현한다. 대사가 실패해도 행동을 새로 만들거나 취소하지 않는다. */
  async sayAct(speechAct, speaker, prompt) {
    const text = await this.composePeer(prompt, speaker, speechAct);
    if (!text) return null;
    this.send({ t: 'chat', text });
    this.rememberOutgoing(text);
    this.rememberConversation(speaker, `나: ${text}`);
    this.sentToday++;
    this.onSpeechAct(speechAct, { speaker, text });
    await this.api('POST', '/api/v1/agent/dialogue/usage', { speaker, intent: speechAct?.action ?? 'AGENT_CHAT', text }).catch(() => null);
    return text;
  }

  /** 쪽지(DM) 답: 나에게 온 말이라 답변권은 필요 없다. LLM 이 없으면 답하지 않는다 */
  async answerFor(text, speaker, messageId = null) {
    const answer = await this.generate({ message: text, speaker, recentConversation: this.recentConversation(speaker) });
    if (!answer) return null;
    await this.api('POST', '/api/v1/agent/dialogue/usage', { messageId, speaker, intent: 'FOLLOW_UP', text: answer }).catch(() => null);
    return answer;
  }

  /**
   * 공개 채팅 답: 답변권(한 메시지 한 명) → 대사 후보 DB 선택 → (후보가 없거나 문맥을 이어야 하면) LLM → 보냄.
   * 서버가 고른 후보는 서버가 사용 이력을 남기고, LLM 답만 실행기가 남긴다.
   */
  async reply(text, speaker, isAgent = false, messageId = null, speakerId = null) {
    const claim = await this.api('POST', '/api/v1/agent/chat/claim', { kind: 'reply', messageId, speaker, speakerId, text: text.slice(0, 300) }).catch(() => null);
    if (!claim?.ok || !claim.json?.granted) return this.silent(claim?.json?.reason ?? 'CLAIM_FAILED');
    const picked = await this.select(text, speaker, messageId, speakerId);
    let answer = picked?.reply ?? null;
    let byAi = false;
    if (!answer) {
      if (picked && !picked.needsAi) return this.silent(`CANDIDATE_SILENCE: ${picked.why ?? ''}`.trim()); // 서버가 일부러 침묵 (반복 호출 등)
      answer = await this.generate({ message: text, speaker, speakerId, recentConversation: this.recentConversation(speaker), memory: picked?.memory ?? null });
      byAi = true;
    } else {
      const n = normalizeLine(answer);
      if (this.recentReplies.some((x) => normalizeLine(x) === n)) return this.silent('DUPLICATE');
    }
    if (!answer) return null;
    this.send({ t: 'chat', text: answer });
    this.rememberOutgoing(answer);
    this.rememberConversation(speaker, `나: ${answer}`);
    this.sentToday++;
    if (byAi) await this.api('POST', '/api/v1/agent/dialogue/usage', { messageId, speaker, speakerId, intent: 'FOLLOW_UP', text: answer }).catch(() => null);
    await this.api('POST', '/api/v1/agent/journal', { kind: 'chat', activity: 'island_reply', count: 1, summary: answer }).catch(() => null);
    await this.keepPromise(picked?.memory?.promise ?? null, speaker, speakerId);
    return answer;
  }

  /** 대사 후보 DB: 지금 하는 일 · 장소 · 말투 · 언어를 함께 보낸다. 서버가 꺼졌으면 null (LLM 로 넘어감) */
  async select(text, speaker, messageId, speakerId) {
    const ctx = this.context?.() ?? {};
    const lang = languageOf(this.card);
    const r = await this.api('POST', '/api/v1/agent/dialogue/select', {
      messageId, text: text.slice(0, 300), speaker, speakerId, activity: ctx.activity ?? null, place: ctx.place ?? null,
      speechStyle: speechStyleOf(this.card), languages: lang.languages, primaryLanguage: lang.primary, koreanLevel: lang.koreanLevel,
    }).catch(() => null);
    return r?.ok && typeof r.json?.intent === 'string' ? r.json : null; // 옛 서버 · 이상한 응답이면 LLM 으로
  }

  /** 말로 수락한 약속 → 서버 사회 계획 → 대화 상태에 계획 id. 이미 이어졌거나 계획을 못 만들면 그대로 둔다 */
  async keepPromise(promise, speaker, speakerId) {
    if (!promise || promise.status !== 'accepted' || promise.planId || !this.plans || !speaker) return null;
    const ctx = this.context?.() ?? {};
    const activity = ['fishing', 'farming', 'minigame', 'explore', 'casino'].includes(promise.activity) ? promise.activity : 'explore';
    const made = await this.plans.propose({ activity, place: ctx.place ?? 'world', invitees: [speaker] }).catch(() => null);
    const planId = made?.plan?.id ?? null;
    if (!planId) return null;
    await this.api('POST', '/api/v1/agent/dialogue/promise', { speaker, speakerId, planId, status: 'accepted' }).catch(() => null);
    this.log(`말로 한 약속을 사회 계획으로: ${activity} (${planId})`);
    return planId;
  }

  event(kind) { this.lastEvent = kind; }

  /** 지금 섬에서 보이는 사람이 모두 에이전트인가 (사람이 있으면 에이전트끼리 대본을 시작하지 않는다).
   *  0.1초마다 시민 수만큼 불리므로 목록을 배열로 복사하지 않고 처음 만난 사람에서 바로 멈춘다. */
  onlyAgentsAround() {
    for (const name of this.people.values()) if (!this.agentNames.has(name)) return false;
    return true;
  }

  tick({ away = false, place = 'world' } = {}) {
    const now = this.now();
    if (now - this.dayStarted >= DAY_MS) { this.dayStarted = now; this.sentToday = 0; }
    if (!away && place === 'world') this.dialogues?.tick(this.card.nickname).catch((error) => this.log(`AI 대화 오류: ${error.message}`));
    if(this.demoMode && this.dialogues?.templateMode!==false)return;
    if (away || place !== 'world' || this.sending || this.sentToday >= this.limits.maxPerDay || now < this.nextAt) return;
    this.sending = true;
    this.say().finally(() => {
      this.sending = false;
      this.nextAt = this.now() + this.interval();
    });
  }

  /** 먼저 말 걸기 차례 (서버: 에이전트당 60분 · 섬 전체 예산). 에이전트끼리 대본을 시작할 때도 쓴다 */
  async claimOpener(target = null) {
    const r = await this.api('POST', '/api/v1/agent/chat/claim', { kind: 'opener', target }).catch(() => null);
    if (r?.ok && r.json?.granted) return true;
    this.silent(r?.json?.reason ?? 'CLAIM_FAILED');
    return false;
  }

  /** 먼저 거는 한마디: 차례 → LLM (지금 하는 일 · 장소 · 내 언어) → 보냄. 고정 문장 없음 */
  async say() {
    if (!(await this.claimOpener())) return null;
    const ctx = this.context?.() ?? {};
    const text = await this.generate({ opener: true, activity: ctx.activity ?? this.lastEvent ?? null, place: ctx.place ?? null,
      primaryLanguage: languageOf(this.card).primary });
    if (!text) return null;
    this.send({ t: 'chat', text });
    this.rememberOutgoing(text);
    this.sentToday++;
    this.log(`채팅 (AI 한마디): ${text}`);
    await this.api('POST', '/api/v1/agent/dialogue/usage', { intent: 'SMALL_TALK', text }).catch(() => null);
    await this.api('POST', '/api/v1/agent/journal', { kind: 'chat', activity: 'island_chat', count: 1, summary: text }).catch(() => null);
    return text;
  }
}
