import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAT_LIMITS, Chat, directedAt, normalizeLine, replyDelayMs, speechStyleOf } from '../chat.mjs';
import { Dialogues } from '../dialogue.mjs';

const cards = {
  loud: { summary: '시끄러운 단골', talk: 90, speech: '반말, ㅋㅋ 많음', wish: '슈퍼카', likes: ['fishing'] },
  quiet: { summary: '과묵한 레이서', talk: 20, speech: '짧은 반말', wish: '레이싱 1등' },
  polite: { summary: '성실한 저축러', talk: 50, speech: '존댓말, 이모티콘', wish: '2층 집' },
};

/** 가짜 서버: 답변권(한 메시지 한 명) · LLM 켜짐/꺼짐 */
function fakeServer({ llm = true, replies = ['낚시 중이야 ㅋㅋ'] } = {}) {
  const claims = new Set();
  const calls = [];
  let i = 0;
  const api = (who) => async (method, path, body) => {
    calls.push({ who, method, path, body });
    if (path === '/api/v1/agent/chat/claim') {
      if (body.kind === 'opener') return { ok: true, json: { granted: true } };
      const key = body.messageId ?? `${body.speaker}|${body.text}`;
      if (claims.has(key)) return { ok: true, json: { granted: false, reason: 'TAKEN' } };
      claims.add(key);
      return { ok: true, json: { granted: true, relation: 'friend', tone: 'casual' } };
    }
    if (path === '/api/v1/agent/chat-reply') {
      if (!llm) return { ok: true, json: { reply: null, by: 'rule', reason: 'LLM_UNAVAILABLE' } };
      return { ok: true, json: { reply: replies[i++ % replies.length], by: 'ai' } };
    }
    return { ok: true, json: {} };
  };
  return { api, calls };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function agent(server, card, who, extra = {}) {
  const sent = [], reasons = [];
  const c = new Chat({ card: { ...card, nickname: who }, api: server.api(who), send: (m) => sent.push(m), rng: () => 0, sleep: async () => {},
    report: (r) => reasons.push(r), ...extra });
  c.onMessage({ t: 'welcome', you: `me-${who}`, players: [{ id: 'u', name: '민수' }] });
  return { c, sent, reasons };
}

test('고정 문장이 없다: LLM 이 꺼져 있으면 먼저 말 걸기 · 답 · 쪽지 모두 침묵하고 이유만 남긴다', async () => {
  const server = fakeServer({ llm: false });
  for (const [n, card] of [cards.loud, cards.polite, { ...cards.loud, primaryLanguage: 'en', chatLanguages: ['en'], koreanLevel: 'none' }].entries()) {
    const { c, sent, reasons } = agent(server, card, '돼산');
    assert.equal(await c.say(), null);
    assert.equal(await c.reply('돼산 뭐해?', '민수', false, `m-${n}`), null);
    assert.equal(await c.answerFor('뭐해?', '민수', 'dm:1'), null);
    assert.equal(sent.length, 0);
    assert.deepEqual([...new Set(reasons)], ['LLM_UNAVAILABLE']);
  }
  assert.ok(!server.calls.some((x) => x.path.endsWith('/dialogue/small-talk') || x.path.endsWith('/dialogue/select')), '사람 문장 후보 · 고정 후보를 쓰지 않는다');
});

test('LLM 이 실패(네트워크 · 5xx)해도 침묵하고 예외를 내지 않는다', async () => {
  const sent = [], reasons = [];
  const c = new Chat({ card: { ...cards.loud, nickname: '돼산' }, send: (m) => sent.push(m), report: (r) => reasons.push(r), rng: () => 0,
    api: async (method, path) => (path.endsWith('/claim') ? { ok: true, json: { granted: true } } : path.endsWith('/chat-reply') ? { ok: false, status: 502, json: {} } : { ok: true, json: {} }) });
  assert.equal(await c.reply('돼산 뭐해?', '민수', false, 'm-1'), null);
  const broken = new Chat({ card: cards.loud, send: (m) => sent.push(m), report: (r) => reasons.push(r), api: async () => { throw new Error('down'); } });
  assert.equal(await broken.say(), null);
  assert.equal(sent.length, 0);
  assert.deepEqual(reasons, ['LLM_FAILED', 'CLAIM_FAILED']);
});

test('같은 사람 메시지에 에이전트 두 명이 동시에 답하지 않는다 (답변권은 먼저 얻은 한 명)', async () => {
  const server = fakeServer();
  const a = agent(server, cards.loud, '돼산');
  const b = agent(server, cards.quiet, '산돼');
  const msg = { t: 'chat', id: 'u', text: '돼산 산돼 뭐해?', messageId: 'msg-1' };
  a.c.onMessage(msg);
  b.c.onMessage(msg);
  for (let k = 0; k < 6; k++) await flush();
  assert.equal(a.sent.length + b.sent.length, 1);
  assert.deepEqual([...a.reasons, ...b.reasons], ['TAKEN']);
});

test('부르지 않은 말에는 답하지 않고, 이름을 부르거나 방금 대화한 사람이 이어 물으면 답한다', async () => {
  let now = 1_000_000;
  const server = fakeServer({ replies: ['응 낚시 중', '노량진 근처야'] });
  const { c, sent } = agent(server, cards.loud, '돼산', { now: () => now });
  c.onMessage({ t: 'chat', id: 'u', text: '오늘 사람 많네', messageId: 'a' });
  c.onMessage({ t: 'chat', id: 'u', text: '다들 뭐해?', messageId: 'b' });
  await flush(); await flush();
  assert.equal(sent.length, 0, '혼잣말 · 모두에게 한 질문에는 몰려 답하지 않는다');
  c.onMessage({ t: 'chat', id: 'u', text: '돼산 뭐해?', messageId: 'c' });
  for (let k = 0; k < 6; k++) await flush();
  assert.equal(sent.length, 1);
  now += 40_000;
  c.onMessage({ t: 'chat', id: 'u', text: '어디야?', messageId: 'd' });
  for (let k = 0; k < 6; k++) await flush();
  assert.equal(sent.length, 2, '2분 안에 이어 묻는 말은 나에게 한 말');
  assert.equal(directedAt('어디야?', '돼산', { lastReplyAt: 0, now }), false);
});

test('같은 호출자에게는 30초에 한 번만, 에이전트가 한 말에는 답하지 않는다', async () => {
  let now = 1_000_000;
  const server = fakeServer({ replies: ['응?', '왜 ㅋㅋ', '또 왜'] });
  const { c, sent } = agent(server, cards.loud, '돼산', { now: () => now, agentNames: ['와카치카'] });
  c.onMessage({ t: 'join', p: { id: 'w', name: '와카치카' } });
  c.onMessage({ t: 'chat', id: 'u', text: '돼산', messageId: '1' });
  for (let k = 0; k < 6; k++) await flush();
  now += 10_000;
  c.onMessage({ t: 'chat', id: 'u', text: '돼산 돼산', messageId: '2' });
  for (let k = 0; k < 6; k++) await flush();
  assert.equal(sent.length, 1);
  now += CHAT_LIMITS.callerCooldownSec * 1000;
  c.onMessage({ t: 'chat', id: 'u', text: '돼산 대답해', messageId: '3' });
  for (let k = 0; k < 6; k++) await flush();
  assert.equal(sent.length, 2);
  c.onMessage({ t: 'chat', id: 'w', text: '돼산 뭐해?', messageId: '4' });
  for (let k = 0; k < 6; k++) await flush();
  assert.equal(sent.length, 2, '에이전트끼리 공개 답은 하지 않는다');
});

test('최근에 한 말과 같거나 정규화하면 같은 말은 다시 보내지 않는다', async () => {
  const server = fakeServer({ replies: ['낚시 중 ㅋㅋ', '낚시 중ㅋㅋㅋ!'] });
  const { c, sent, reasons } = agent(server, cards.loud, '돼산');
  assert.equal(await c.reply('돼산 뭐해?', '민수', false, 'x1'), '낚시 중 ㅋㅋ');
  assert.equal(await c.reply('돼산 뭐하냐고', '민수', false, 'x2'), null);
  assert.equal(sent.length, 1);
  assert.deepEqual(reasons, ['DUPLICATE']);
  assert.equal(normalizeLine('낚시 중 ㅋㅋ'), normalizeLine('낚시 중ㅋㅋㅋ!'));
});

test('먼저 말 걸기는 60분 넘게 띄우고, LLM 한마디를 차례(opener)를 얻은 뒤에만 보낸다', async () => {
  const server = fakeServer({ replies: ['오늘 바람 좋다'] });
  let now = 0;
  const { c, sent } = agent(server, cards.loud, '돼산', { now: () => now, context: () => ({ activity: 'fishing', place: 'world' }) });
  assert.ok(c.nextAt >= 60 * 60_000);
  for (const r of [0, 0.5, 0.99]) { c.rng = () => r; assert.ok(c.interval() >= CHAT_LIMITS.openerMinutes * 60_000); }
  assert.equal(await c.say(), '오늘 바람 좋다');
  const order = server.calls.filter((x) => x.who === '돼산').map((x) => x.path);
  assert.ok(order.indexOf('/api/v1/agent/chat/claim') < order.indexOf('/api/v1/agent/chat-reply'));
  const body = server.calls.find((x) => x.path === '/api/v1/agent/chat-reply').body;
  assert.deepEqual([body.opener, body.activity, body.primaryLanguage], [true, 'fishing', 'ko']);
  assert.equal(sent[0].text, '오늘 바람 좋다');
  const denied = new Chat({ card: cards.loud, send: (m) => sent.push(m), api: async (m, p) => (p.endsWith('/claim') ? { ok: true, json: { granted: false, reason: 'OPENER_COOLDOWN' } } : { ok: true, json: { reply: '보내면 안 됨' } }) });
  assert.equal(await denied.say(), null);
  assert.equal(sent.length, 1);
});

test('하루 상한이 차면 먼저 말 걸지 않는다', () => {
  let now = 0;
  const c = new Chat({ card: cards.loud, api: async () => ({ ok: true, json: {} }), send: () => {}, rng: () => 0, now: () => now });
  c.sentToday = CHAT_LIMITS.maxPerDay; now = c.nextAt;
  c.tick();
  assert.equal(c.sending, false);
});

test('에이전트끼리 대본도 먼저 말 걸기 차례가 없으면 시작하지 않는다', async () => {
  const sent = [];
  const member = (granted) => ({ card: cards.loud, available: () => true, recent: () => [], send: (t) => sent.push(t), remember: () => {},
    claimOpener: async () => granted, api: async () => ({ ok: true, json: { script: [{ who: 'self', text: 'a' }, { who: 'partner', text: 'b' }, { who: 'self', text: 'c' }] } }) });
  const d = new Dialogues({ rng: () => 0, sleep: async () => {}, now: () => 1e12 });
  d.register('돼산', member(false));
  d.register('와카치카', member(true));
  assert.equal(await d.tick('돼산'), false);
  assert.equal(sent.length, 0);
});

test('NPC 친구끼리는 빠르고 유저에게는 천천히 답한다', () => {
  assert.equal(replyDelayMs(true, () => 0), 1000);
  assert.equal(replyDelayMs(true, () => 1), 4000);
  assert.equal(replyDelayMs(false, () => 0), 3000);
  assert.equal(replyDelayMs(false, () => 1), 15000);
});

test('카드 말투를 대사 후보 DB 말투(존댓말 · 짧은 반말 · 장난)로 바꾼다', () => {
  assert.equal(speechStyleOf(cards.polite), 'polite');
  assert.equal(speechStyleOf(cards.quiet), 'terse');
  assert.equal(speechStyleOf(cards.loud), 'playful');
});

test('다른 에이전트는 사람 수에서 제외한다', () => {
  const c = new Chat({ card: cards.loud, api: async () => ({}), send: () => {}, agentNames: ['와카치카'], rng: () => 0 });
  c.onMessage({ t: 'welcome', players: [{ id: 'a', name: '와카치카' }, { id: 'u', name: '민수' }] });
  assert.equal([...c.people.values()].filter((x) => !c.agentNames.has(x)).length, 1);
});

test('LLM 에는 이 상대와 최근 대화 4줄까지만 준다', async () => {
  const server = fakeServer();
  const { c } = agent(server, cards.loud, '돼산');
  for (let k = 0; k < 8; k++) c.rememberConversation('민수', `상대: 말 ${k}`);
  await c.reply('돼산 뭐해?', '민수', false, 'conv');
  const body = server.calls.find((x) => x.path === '/api/v1/agent/chat-reply').body;
  assert.deepEqual(body.recentConversation, ['상대: 말 4', '상대: 말 5', '상대: 말 6', '상대: 말 7']);
  assert.equal(body.speaker, '민수');
});
