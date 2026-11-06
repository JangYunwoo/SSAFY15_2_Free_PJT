// AI 에이전트 채팅 (6단계): 안전한 성격별 문장 후보 중 AI가 하나를 고른다.
// AI가 없거나 실패하면 규칙 후보를 쓰며, 하루 30개를 넘지 않는다.

const DAY_MS = 24 * 60 * 60_000;
const MAX_PER_DAY = 30;
const REPLY_LIMIT = 8;

export function replyDelayMs(isAgent, rng = Math.random) {
  const [min, max] = isAgent ? [1000, 4000] : [3000, 15000];
  return min + (max - min) * rng();
}

export function replyCandidates(card, text, speaker = '친구') {
  const polite = /존댓말/.test(card.speech || '');
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (/안녕|ㅎㅇ|반가/.test(t)) return polite ? ['안녕하세요 ㅎㅎ', '오 반가워요.', '저도 방금 왔어요.'] : ['ㅎㅇㅎㅇ', '오 반가워 ㅋㅋ', '나도 방금 옴'];
  if (/뭐 ?해|뭐하|하는 중/.test(t)) return polite ? ['지금 섬을 둘러보는 중이에요.', '잠깐 쉬다가 다시 돌아다니려고요.', '오늘 할 일을 고르고 있어요.'] : ['지금 섬 구경 중', '좀 쉬다가 돌아다니려고', '오늘 뭐 할지 보는 중 ㅋㅋ'];
  if (/어디|위치/.test(t)) return polite ? ['지금 섬에 있어요.', '근처를 걷고 있어요.', '조금 돌아다니는 중이에요.'] : ['지금 섬에 있어', '근처 걷는 중', '조금 돌아다니는 중이야'];
  if (/낚시/.test(t)) return polite ? ['낚시는 가끔 천천히 하고 있어요.', '오늘은 다른 것도 해 보려고요.', '물고기 모이면 노량진에 가요.'] : ['낚시도 가끔 하지', '오늘은 다른 것도 해 보려고', '잡히면 노량진 가야지 ㅋㅋ'];
  return polite ? ['그렇군요 ㅎㅎ', '조금 생각해 볼게요.', '응, 이야기 들었어요.'] : ['오 그렇구나', '음 생각해볼게', 'ㅇㅇ 들었어'];
}

export function chatCandidates(card, context = {}) {
  const wish = card.wish || '하고 싶은 일';
  if (/존댓말/.test(card.speech || '')) return [
    `오늘도 천천히 ${wish} 준비하고 있어요 ㅎㅎ`,
    '낚시하고 노량진에 다녀오니 조금씩 모이네요.',
    context.last === 'sold' ? '생선 팔고 왔어요. 저축해야겠어요 ㅎㅎ' : '오늘은 어디를 둘러볼까요?',
  ];
  if ((card.talk ?? 50) < 40) return ['낚시 ㄱㄱ', `${wish} 목표`, '좀 걷다 올게'];
  return [
    `낚시 은근 잘 벌리네 ㅋㅋ`,
    `${wish}까지 언제 모으냐 ㅋㅋ 그래도 간다`,
    context.last === 'sold' ? '노량진에서 팔고 옴 ㅋㅋ' : '오늘 뭐 재밌는 거 없나',
  ];
}

export class Chat {
  constructor({ card, api, send, agentNames = [], dialogues = null, rng = Math.random, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {} }) {
    Object.assign(this, { card, api, send, dialogues, rng, now, sleep, log });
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
    this.sleep(replyDelayMs(isAgent, this.rng)).then(() => this.reply(text, speaker, isAgent))
      .finally(() => this.replying.delete(m.id));
  }

  async reply(text, speaker, isAgent = false) {
    const generated = await this.api('POST', '/api/v1/agent/chat-reply', {
      message: text,
      speaker,
      recentReplies: this.recentReplies,
      recentConversation: this.recentConversation(speaker),
      persona: { summary: this.card.summary, speech: this.card.speech, risk: this.card.risk, saving: this.card.saving, likes: this.card.likes, wish: this.card.wish },
    }).catch(() => null);
    const natural = generated?.ok && typeof generated.json?.reply === 'string' ? generated.json.reply.trim().slice(0, 80) : '';
    if (natural && !this.recentReplies.includes(natural)) {
      this.send({ t: 'chat', text: natural });
      this.rememberOutgoing(natural);
      this.rememberConversation(speaker, `나: ${natural}`);
      this.sentToday++;
      await this.api('POST', '/api/v1/agent/journal', { kind: 'chat', activity: 'island_reply', count: 1, summary: natural }).catch(() => null);
      return natural;
    }
    let choices = replyCandidates(this.card, text, speaker).filter((x) => !this.recentReplies.includes(x));
    if (!choices.length) choices = replyCandidates(this.card, text, speaker).slice(0, 1);
    choices = choices.slice(0, 3);
    const candidates = choices.map((about, i) => ({ id: `reply_${i + 1}`, about }));
    const r = await this.api('POST', '/api/v1/agent/decide', {
      candidates, rulePick: 'reply_1', ruleWhy: `${isAgent ? 'NPC 친구' : '유저'}의 짧은 말에 자연스럽게 답한다`,
      state: { speakerType: isAgent ? 'agent' : 'human', messageKind: 'simple' }, importance: 'low',
      persona: { summary: this.card.summary, speech: this.card.speech, risk: this.card.risk, saving: this.card.saving, likes: this.card.likes, wish: this.card.wish },
    }).catch(() => null);
    const answer = (candidates.find((x) => x.id === r?.json?.pick) ?? candidates[0]).about.slice(0, 80);
    this.send({ t: 'chat', text: answer });
    this.rememberOutgoing(answer);
    this.rememberConversation(speaker, `나: ${answer}`);
    this.sentToday++;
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
    const texts = chatCandidates(this.card, { last: this.lastEvent });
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
}
