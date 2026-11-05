// AI 에이전트 채팅 (6단계): 안전한 성격별 문장 후보 중 AI가 하나를 고른다.
// AI가 없거나 실패하면 규칙 후보를 쓰며, 하루 30개를 넘지 않는다.

const DAY_MS = 24 * 60 * 60_000;
const MAX_PER_DAY = 30;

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
  constructor({ card, api, send, agentNames = [], rng = Math.random, now = () => Date.now(), log = () => {} }) {
    Object.assign(this, { card, api, send, rng, now, log });
    this.agentNames = new Set(agentNames);
    this.people = new Map();
    this.dayStarted = now();
    this.sentToday = 0;
    this.lastEvent = null;
    this.sending = false;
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
      this.people.clear();
      for (const p of m.players || []) if (p?.id && p?.name) this.people.set(p.id, p.name);
    } else if (m.t === 'join' && (m.p?.name || m.name)) this.people.set(m.p?.id ?? m.id, m.p?.name ?? m.name);
    else if (m.t === 'leave') this.people.delete(m.id);
  }

  event(kind) { this.lastEvent = kind; }

  tick({ away = false, place = 'world' } = {}) {
    const now = this.now();
    if (now - this.dayStarted >= DAY_MS) { this.dayStarted = now; this.sentToday = 0; }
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
    const r = await this.api('POST', '/api/v1/agent/decide', body).catch(() => null);
    const picked = candidates.find((c) => c.id === r?.json?.pick) ?? candidates[fallback];
    this.send({ t: 'chat', text: picked.about.slice(0, 80) });
    this.sentToday++;
    this.log(`채팅 (${r?.json?.by ?? 'rule'}): ${picked.about}`);
    await this.api('POST', '/api/v1/agent/journal', { kind: 'chat', activity: 'island_chat', count: 1, summary: picked.about }).catch(() => null);
    if (r?.json?.id) await this.api('POST', `/api/v1/agent/decisions/${r.json.id}/result`, { result: `채팅 전송: ${picked.about}` }).catch(() => null);
  }
}
