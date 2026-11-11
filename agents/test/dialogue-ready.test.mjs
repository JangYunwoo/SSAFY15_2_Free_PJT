// 대화 상대 검사(Dialogues.readyFor · Chat.onlyAgentsAround) — 배열 복사 · 전원 검사를 줄여도 판정 · 고른 상대가 예전과 같은지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Dialogues } from '../dialogue.mjs';
import { Chat } from '../chat.mjs';

const SCRIPT = [{ who: 'self', text: '안녕' }, { who: 'partner', text: '응 안녕' }, { who: 'self', text: '뭐해' }];

/** 결정적 난수 (mulberry32) */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function member(name, { ok = () => true, log = [], checks = null } = {}) {
  return {
    card: { nickname: name }, recent: () => [],
    available: () => { if (checks) checks.n++; return ok(); },
    api: async () => ({ ok: true, json: { script: SCRIPT } }),
    send: (text) => log.push(`${name}:${text}`), remember: () => {},
  };
}

/** 예전 tick 의 고르기 (전원 목록 → ready[0] 이 부른 사람인지 → 무작위 상대) */
function legacyPick(members, name, rng) {
  const ready = [...members.entries()].filter(([, m]) => m.available());
  if (ready.length < 2 || ready[0][0] !== name) return null;
  return ready[1 + Math.floor(rng() * (ready.length - 1))][0];
}

test('무작위 가능 상태 2000가지에서 예전 고르기와 대화 여부 · 상대 · 난수 사용이 같다', async () => {
  const pick = seeded(7);
  for (let round = 0; round < 2000; round++) {
    const size = 1 + Math.floor(pick() * 12);
    const names = Array.from({ length: size }, (_, i) => `m${i}`);
    const okMap = new Map(names.map((n) => [n, pick() < 0.4]));
    const caller = names[Math.floor(pick() * size)];
    const seed = Math.floor(pick() * 1e9);

    const legacyRng = seeded(seed);
    legacyRng(); // Dialogues 생성자가 첫 대화 시각에 한 번 쓴다
    const legacyMembers = new Map(names.map((n) => [n, { available: () => okMap.get(n) }]));
    const expected = legacyPick(legacyMembers, caller, legacyRng);
    const legacyNext = legacyRng();

    const rng = seeded(seed);
    const sent = [];
    const board = new Dialogues({ rng, now: () => 1000, sleep: async () => {} });
    board.nextAt = 0;
    for (const n of names) board.register(n, member(n, { ok: () => okMap.get(n), log: sent }));
    const started = await board.tick(caller);
    assert.equal(started, expected !== null, `round ${round}`);
    if (expected) assert.deepEqual(sent.map((s) => s.split(':')[0]), [caller, expected, caller], `round ${round}`);
    else assert.equal(rng(), legacyNext, `round ${round}: 대화가 없으면 난수를 쓰지 않는다`);
  }
});

test('대화 시각 전에는 아무도 검사하지 않는다', async () => {
  const checks = { n: 0 };
  const board = new Dialogues({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 2000;
  board.register('A', member('A', { checks }));
  board.register('B', member('B', { checks }));
  assert.equal(await board.tick('A'), false);
  assert.equal(checks.n, 0);
});

test('시각이 지났지만 상대가 없으면 시작하지 않고 대화 시각도 그대로 둔다', async () => {
  const sent = [];
  const board = new Dialogues({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  board.register('A', member('A', { log: sent }));
  board.register('B', member('B', { ok: () => false, log: sent }));
  board.register('C', member('C', { ok: () => false, log: sent }));
  assert.equal(await board.tick('A'), false);
  assert.equal(board.nextAt, 0);
  assert.equal(board.active, false);
  assert.deepEqual(sent, []);
});

test('차례가 아닌 시민은 첫 번째 가능한 사람까지만 보고 끝낸다', async () => {
  const checks = { n: 0 };
  const board = new Dialogues({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  board.register('A', member('A', { ok: () => false, checks }));
  board.register('B', member('B', { checks }));
  for (let i = 0; i < 50; i++) board.register(`x${i}`, member(`x${i}`, { checks }));
  assert.equal(await board.tick('x7'), false);
  assert.equal(checks.n, 2, 'A(불가) · B(가능, 차례 아님) 두 번만 본다');
});

test('상대가 있으면 첫 번째 가능한 시민이 시작하고, 고른 상대와 세 마디를 나눈다', async () => {
  const sent = [];
  const board = new Dialogues({ rng: () => 0.99, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  board.register('A', member('A', { ok: () => false, log: sent }));
  board.register('B', member('B', { log: sent }));
  board.register('C', member('C', { log: sent }));
  board.register('D', member('D', { log: sent }));
  assert.equal(await board.tick('B'), true);
  assert.deepEqual(sent, ['B:안녕', 'D:응 안녕', 'B:뭐해']);
  assert.ok(board.nextAt > 1000, '끝나면 다음 대화 시각을 다시 잡는다');
});

test('나중에 등록된 시민도 다음 검사에 바로 들어간다', async () => {
  const board = new Dialogues({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  board.register('A', member('A'));
  assert.equal(await board.tick('A'), false);
  board.register('B', member('B'));
  assert.equal(await board.tick('A'), true);
});

function chatOf(names) {
  return new Chat({ card: { nickname: names[0] }, api: async () => ({ ok: false }), send: () => {}, agentNames: names });
}

test('onlyAgentsAround 는 예전 [...people.values()].every 와 같다', () => {
  const pick = seeded(11);
  const agents = ['A', 'B', 'C', 'D'];
  const chat = chatOf(agents);
  for (let round = 0; round < 1000; round++) {
    chat.people.clear();
    const size = Math.floor(pick() * 8);
    for (let i = 0; i < size; i++) chat.people.set(`id${i}`, pick() < 0.85 ? agents[Math.floor(pick() * 4)] : `사람${i}`);
    assert.equal(chat.onlyAgentsAround(), [...chat.people.values()].every((n) => chat.agentNames.has(n)), `round ${round}`);
  }
});

test('사람이 들어오면 대화를 시작하지 않고, 나가면 다시 시작한다', async () => {
  const chats = { A: chatOf(['A', 'B']), B: chatOf(['A', 'B']) };
  const snapshot = { t: 'players', players: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] };
  for (const c of Object.values(chats)) c.onMessage(snapshot);
  const sent = [];
  const board = new Dialogues({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  for (const n of ['A', 'B']) board.register(n, member(n, { ok: () => chats[n].onlyAgentsAround(), log: sent }));

  for (const c of Object.values(chats)) c.onMessage({ t: 'join', p: { id: 9, name: '사람' } });
  assert.equal(await board.tick('A'), false);
  assert.deepEqual(sent, []);

  for (const c of Object.values(chats)) c.onMessage({ t: 'leave', id: 9 });
  assert.equal(await board.tick('A'), true);
  assert.equal(sent.length, 3);
});

test('대본 도중 사람이 들어오면 발화 직전 재확인에서 멈춘다', async () => {
  const chats = { A: chatOf(['A', 'B']), B: chatOf(['A', 'B']) };
  const sent = [];
  let sleeps = 0;
  const board = new Dialogues({ rng: () => 0, now: () => 1000, sleep: async () => {
    if (++sleeps === 2) for (const c of Object.values(chats)) c.people.set(9, '사람'); // join 메시지와 같은 결과 (interrupt 는 말할 때만)
  } });
  board.nextAt = 0;
  for (const n of ['A', 'B']) board.register(n, member(n, { ok: () => chats[n].onlyAgentsAround(), log: sent }));
  assert.equal(await board.tick('A'), false);
  assert.deepEqual(sent, ['A:안녕']);
  assert.equal(board.active, false);
});

test('대화 시작 직전(말 걸기 차례 확인 뒤) 상대가 바쁘면 보내지 않는다', async () => {
  let busy = false;
  const sent = [];
  const board = new Dialogues({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  const a = { ...member('A', { log: sent }), claimOpener: async () => { busy = true; return true; } };
  board.register('A', a);
  board.register('B', member('B', { ok: () => !busy, log: sent }));
  assert.equal(await board.tick('A'), false); // B 차례 발화 직전 재확인에서 멈춤
  assert.deepEqual(sent, ['A:안녕']);
});
