import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chat, chatCandidates, replyDelayMs, speechStyleOf } from '../chat.mjs';

const cards = {
  loud: { summary: '시끄러운 단골', talk: 90, speech: '반말, ㅋㅋ 많음', wish: '슈퍼카', likes: ['fishing'] },
  quiet: { summary: '과묵한 레이서', talk: 20, speech: '짧은 반말', wish: '레이싱 1등' },
  polite: { summary: '성실한 저축러', talk: 50, speech: '존댓말, 이모티콘', wish: '2층 집' },
};

test('한국어 에이전트는 고정 문장이 없다 (그래도 간다 같은 말 금지)', () => {
  for (const card of Object.values(cards)) assert.deepEqual(chatCandidates(card), []);
});

test('먼저 거는 말은 서버가 유저 채팅에서 배운 잡담을 말투대로 받아 보낸다', async () => {
  const sent = [], calls = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    if (path.endsWith('/dialogue/small-talk')) return { ok: true, json: { text: '오늘 사람 많네' } };
    return { ok: true, json: {} };
  };
  const c = new Chat({ card: cards.polite, api, send: (m) => sent.push(m), rng: () => 0 });
  assert.equal(await c.say(), '오늘 사람 많네');
  assert.equal(sent[0].text, '오늘 사람 많네');
  assert.equal(calls.find((x) => x.path.endsWith('/small-talk')).body.speechStyle, 'polite');
  assert.ok(calls.some((x) => x.path.endsWith('/journal')));
});

test('배운 잡담이 없으면 말하지 않는다', async () => {
  const sent = [];
  const c = new Chat({ card: cards.loud, api: async () => ({ ok: true, json: { text: null } }), send: (m) => sent.push(m), rng: () => 0 });
  assert.equal(await c.say(), null);
  assert.equal(sent.length, 0);
});

test('외국어권은 자기 언어 짧은 말 중 AI가 고른 문장을 보내고 결과를 남긴다', async () => {
  const sent = [], calls = [];
  const en = { ...cards.loud, primaryLanguage: 'en', chatLanguages: ['en'], koreanLevel: 'none' };
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    if (path.endsWith('/decide')) return { ok: true, json: { id: 7, pick: 'chat_2', by: 'ai' } };
    return { ok: true, json: {} };
  };
  const c = new Chat({ card: en, api, send: (m) => sent.push(m), rng: () => 0 });
  await c.say();
  assert.equal(sent[0].text, chatCandidates(en)[1]);
  assert.ok(calls.some((x) => x.path.includes('/decisions/7/result')));
});

test('사람이 없으면 시간당 1~2개, 하루 30개 제한', () => {
  let now = 0;
  const c = new Chat({ card: cards.loud, api: async (method, path) => (path.endsWith('/dialogue/select') ? { ok: true, json: { reply: '낚시 중 ㅋㅋ' } } : { ok: false }), send: () => {}, rng: () => 0, now: () => now });
  assert.equal(c.nextAt, 30 * 60_000);
  c.sentToday = 30; now = c.nextAt;
  c.tick();
  assert.equal(c.sending, false);
});

test('다른 에이전트는 사람 수에서 제외한다', () => {
  const c = new Chat({ card: cards.loud, api: async () => ({}), send: () => {}, agentNames: ['와카치카'], rng: () => 0 });
  c.onMessage({ t: 'welcome', players: [{ id: 'a', name: '와카치카' }, { id: 'u', name: '민수' }] });
  assert.equal([...c.people.values()].filter((x) => !c.agentNames.has(x)).length, 1);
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

test('호명된 질문에 답하고 최근 답변을 기억한다', async () => {
  const sent = [];
  const c = new Chat({ card: { ...cards.loud, nickname: '돼산' }, agentNames: ['와카치카'], api: async (method, path) => (path.endsWith('/dialogue/select') ? { ok: true, json: { reply: '낚시 중 ㅋㅋ' } } : { ok: false }),
    send: (m) => sent.push(m), rng: () => 0, sleep: async () => {} });
  c.onMessage({ t: 'welcome', you: 'me', players: [{ id: 'u', name: '민수' }] });
  c.onMessage({ t: 'chat', id: 'u', text: '돼산 뭐해?' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent[0].t, 'chat');
  assert.equal(c.recentReplies.length, 1);
});

test('호명돼도 매번 답하지 않고 같은 사람의 연속 호출은 넘긴다', async () => {
  const sent = [];
  let now = 1_000_000;
  const c = new Chat({ card: { ...cards.loud, nickname: '돼산' }, api: async (method, path) => (path.endsWith('/dialogue/select') ? { ok: true, json: { reply: '낚시 중 ㅋㅋ' } } : { ok: false }),
    send: (m) => sent.push(m), rng: () => 0.99, now: () => now, sleep: async () => {} });
  c.onMessage({ t: 'welcome', you: 'me', players: [{ id: 'u', name: '민수' }] });
  c.onMessage({ t: 'chat', id: 'u', text: '돼산 뭐해?' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent.length, 0, '호명만으로 항상 답하지 않음');
  c.rng = () => 0;
  c.onMessage({ t: 'chat', id: 'u', text: '돼산 어디야?' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent.length, 1);
  now += 1000;
  c.onMessage({ t: 'chat', id: 'u', text: '돼산 또 답해봐' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent.length, 1, '2분 안의 연속 호출은 넘김');
});

test('답은 서버 대사 후보 DB 에서 고르고(messageId 포함), AI 는 서버가 필요하다고 할 때만, 둘 다 없으면 답하지 않는다', async () => {
  const run = async (select, aiReply = null) => {
    const sent = [], calls = [];
    const c = new Chat({ card: cards.loud, send: (m) => sent.push(m), context: () => ({ activity: 'fishing', place: 'world' }),
      api: async (method, path, body) => {
        calls.push({ path, body });
        if (path.endsWith('/dialogue/select')) return { ok: true, json: select };
        if (path.endsWith('/chat-reply')) return { ok: true, json: { reply: aiReply } };
        return { ok: true, json: {} };
      } });
    const out = await c.reply('이거 봤어?', '민수', false, 'msg-1');
    return { out, sent, calls };
  };
  const db = await run({ intent: 'UNKNOWN', reply: '오 뭔데 ㅋㅋ' });
  assert.equal(db.sent[0].text, '오 뭔데 ㅋㅋ');
  const sel = db.calls.find((x) => x.path.endsWith('/dialogue/select')).body;
  assert.deepEqual([sel.messageId, sel.speaker, sel.activity, sel.speechStyle], ['msg-1', '민수', 'fishing', 'playful']);
  assert.ok(!db.calls.some((x) => x.path.endsWith('/chat-reply')), '후보가 있으면 AI 를 부르지 않는다');
  const ai = await run({ intent: 'FOLLOW_UP', reply: null, needsAi: true }, '아 그건 좀 웃기네 ㅋㅋ');
  assert.equal(ai.sent[0].text, '아 그건 좀 웃기네 ㅋㅋ');
  assert.equal(ai.calls.find((x) => x.path.endsWith('/dialogue/usage')).body.text, '아 그건 좀 웃기네 ㅋㅋ', 'AI 즉석 문장도 사용 이력에');
  const silent = await run({ intent: 'ACKNOWLEDGE', reply: null, needsAi: false });
  assert.equal(silent.out, null);
  assert.equal(silent.sent.length, 0, '고정 문장으로 때우지 않는다');
  const dup = await run({ duplicate: true, reply: '이미 한 말' });
  assert.equal(dup.sent.length, 0, '같은 메시지에는 두 번 답하지 않는다');
});


test('15단계: 언어 프로필을 서버 대사 선택에 보내고, 외국어권은 그 언어로 먼저 말을 건다', async () => {
  const { languageOf } = await import('../chat.mjs');
  const en = { nickname: 'Lena', speech: '편한 반말', primaryLanguage: 'en', chatLanguages: ['en', 'ko'], koreanLevel: 'basic' };
  assert.deepEqual(languageOf(en), { primary: 'en', languages: ['en', 'ko'], koreanLevel: 'basic' });
  assert.deepEqual(languageOf({}), { primary: 'ko', languages: ['ko'], koreanLevel: 'fluent' });
  assert.ok(chatCandidates(en).every((t) => !/[가-힣]/.test(t)), '한국어 초급 외국어권은 자기 언어로 먼저 말한다');
  assert.deepEqual(chatCandidates({ ...en, koreanLevel: 'fluent' }), [], '한국어가 유창하면 유저 채팅에서 배운 한국어 잡담 (고정 문장 없음)');
  const calls = [];
  const c = new Chat({ card: en, send: () => {}, api: async (method, path, body) => { calls.push({ path, body }); return { ok: true, json: { reply: 'hey!' } }; } });
  await c.reply('hi', 'Mina', false, 'm1');
  const sel = calls.find((x) => x.path.endsWith('/dialogue/select')).body;
  assert.deepEqual([sel.primaryLanguage, sel.languages, sel.koreanLevel], ['en', ['en', 'ko'], 'basic']);
});
