import test from 'node:test';
import assert from 'node:assert/strict';
import { IslandNet } from '../src/game/net.js';
import { ui } from '../src/game/ui.js';

// 닉네임 변경 (서버 { t:name }): 이미 받은 채팅 줄의 이름을 바꾸고 엔진에 알림
test('name 메시지: 그 주민의 채팅 줄 이름만 바뀌고 on.name 이 불림', () => {
  const calls = [];
  const net = new IslandNet({ hello: () => ({}), pose: () => null, on: { name: (...a) => calls.push(a) } });
  net.me = 'me';
  net.chat = [net.chatLine({ id: 'a', name: '옛이름', text: '안녕', at: 1 }, false), net.chatLine({ id: 'b', name: '친구', text: '하이', at: 2 }, false)];
  net.receive({ t: 'name', id: 'a', name: '새이름', m: '새이름' });
  assert.deepEqual(net.chat.map((c) => c.name), ['새이름', '친구']);
  assert.deepEqual(ui.get().chat.map((c) => c.name), ['새이름', '친구']);
  assert.deepEqual(calls, [['a', '새이름', '새이름']]);
  net.receive({ t: 'name', id: 'a', name: '' }); // 빈 이름은 무시
  assert.equal(calls.length, 1);
});
