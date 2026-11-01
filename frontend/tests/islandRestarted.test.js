import test from 'node:test';
import assert from 'node:assert/strict';
import { IslandNet } from '../src/game/net.js';

// 14번 T6: 서버가 welcome.restarted(다른 프로세스에서 넘어옴)를 주면 boot 를 처음 보는 화면도 "서버가 바뀜" 으로 안내
function net() {
  const calls = [];
  const n = new IslandNet({ hello: () => ({}), pose: () => null, on: { welcome: (m, moved) => calls.push(moved) } });
  return { n, calls };
}

test('welcome.restarted → moved=true (boot 를 몰라도)', () => {
  const { n, calls } = net();
  n.receive({ t: 'welcome', you: 'a', boot: 'b1', players: [], chat: [], restarted: true });
  assert.deepEqual(calls, [true]);
});

test('restarted 없고 boot 가 같으면 moved=false, 다르면 true (T3 그대로)', () => {
  const { n, calls } = net();
  n.receive({ t: 'welcome', you: 'a', boot: 'b1', players: [], chat: [] });
  n.receive({ t: 'welcome', you: 'a', boot: 'b1', players: [], chat: [] });
  n.receive({ t: 'welcome', you: 'a', boot: 'b2', players: [], chat: [] });
  assert.deepEqual(calls, [false, false, true]);
});
