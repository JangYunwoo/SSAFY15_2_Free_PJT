import test from 'node:test';
import assert from 'node:assert/strict';
import { chatKey, mergeChat } from '../src/game/chatLines.js';
import { IslandNet } from '../src/game/net.js';
import { ui } from '../src/game/ui.js';

test('같은 messageId 는 한 번만, 늦게 온 말은 서버 시각 자리에', () => {
  const a = { messageId: 'u1', id: 'mA', text: '안녕', at: 1000 };
  const b = { messageId: 'u2', id: 'mB', text: '반가워', at: 2000 };
  const late = { messageId: 'u0', id: 'mC', text: '먼저 말함', at: 500 };
  const lines = mergeChat(mergeChat([a, b], [a], 30), [late], 30);
  assert.deepEqual(lines.map((l) => l.messageId), ['u0', 'u1', 'u2']);
});

test('messageId 가 없으면 보낸 사람 · 시각 · 글로, 배틀은 seq 로 구분', () => {
  assert.equal(chatKey({ messageId: 'x' }), 'm:x');
  assert.equal(chatKey({ seq: 7, id: 'p' }), 's:7');
  assert.notEqual(chatKey({ id: 'mA', at: 1, text: '가' }), chatKey({ id: 'mA', at: 1, text: '나' }));
  const lines = mergeChat([{ seq: 2, at: 20 }, { seq: 1, at: 10 }], [{ seq: 2, at: 20 }], 30);
  assert.deepEqual(lines.map((l) => l.seq), [1, 2]);
});

test('최근 keep 줄만 남기고 원래 배열은 그대로', () => {
  const src = Array.from({ length: 5 }, (_, i) => ({ messageId: `u${i}`, at: i }));
  const out = mergeChat(src, [], 3);
  assert.deepEqual(out.map((l) => l.messageId), ['u2', 'u3', 'u4']);
  assert.equal(src.length, 5);
});

test('재접속: welcome 기록에 있던 말이 실시간으로 또 와도 한 번만 · 순서 유지', () => {
  const n = new IslandNet({ hello: () => ({}), pose: () => null, on: {} });
  n.me = 'mMe';
  const history = [
    { id: 'mA', messageId: 'h1', name: 'A', text: '첫째', at: 1000 },
    { id: 'mB', messageId: 'h2', name: 'B', text: '둘째', at: 2000 },
  ];
  n.receive({ t: 'welcome', you: 'mMe', now: Date.now(), players: [], chat: [history[1], history[0], history[1]] });
  n.receive({ t: 'chat', ...history[1] });
  n.receive({ t: 'chat', id: 'mA', messageId: 'h3', name: 'A', text: '셋째', at: 3000 });
  n.receive({ t: 'chat', id: 'mC', messageId: 'h0', name: 'C', text: '늦게 온 앞말', at: 1500 });
  const chat = ui.get().chat;
  assert.deepEqual(chat.map((c) => c.text), ['첫째', '늦게 온 앞말', '둘째', '셋째']);
  assert.equal(new Set(chat.map((c) => c.key)).size, chat.length, 'React key 겹침 없음');
  assert.equal(chat.find((c) => c.messageId === 'h2').old, true, '기록 줄이 다시 와도 새 말로 뜨지 않음');
});
