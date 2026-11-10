import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { IslandNet, AWAY_AFTER_MS } from '../src/game/net.js';

// 탭 숨김 자리 비움: 숨은 지 AWAY_AFTER_MS(3분)가 지나야 {t:away} — 자동이동을 기다리며 잠깐 다른 창을 봐도 바로 졸지 않음

function hiddenNet() {
  const sent = [];
  globalThis.document = { visibilityState: 'visible' };
  const net = new IslandNet({ hello: () => ({}), pose: () => null, on: {} });
  net.ws = { readyState: WebSocket.OPEN, send: (m) => sent.push(JSON.parse(m)) };
  const show = (state) => { document.visibilityState = state; net.visibility(); };
  return { net, sent, show, aways: () => sent.filter((m) => m.t === 'away') };
}

test('숨긴 지 3분 전에 돌아오면 자리 비움을 보내지 않음', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { net, show, aways } = hiddenNet();
  show('hidden');
  t.mock.timers.tick(AWAY_AFTER_MS - 1);
  show('visible');
  t.mock.timers.tick(AWAY_AFTER_MS);
  assert.deepEqual(aways(), []);
  assert.equal(net.away, false);
});

test('3분 넘게 숨으면 away on, 돌아오면 away off', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { show, aways } = hiddenNet();
  show('hidden');
  assert.deepEqual(aways(), []);
  t.mock.timers.tick(AWAY_AFTER_MS);
  assert.deepEqual(aways(), [{ t: 'away', on: true }]);
  show('visible');
  assert.deepEqual(aways(), [{ t: 'away', on: true }, { t: 'away', on: false }]);
});

test('끊겨 있는 동안 3분이 지나도 자리 비움 상태는 남음 · 정리돼서 다시 들어갈 땐 away 를 지움', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { net, show } = hiddenNet();
  net.ws = null;
  show('hidden');
  t.mock.timers.tick(AWAY_AFTER_MS);
  assert.equal(net.away, true, '못 보냈어도 자리 비움 상태');

  net.sleeping = true; // 서버가 bye(away) 로 정리
  net.want = true;
  const connected = [];
  net.connect = () => connected.push(net.away);
  show('visible');
  assert.deepEqual(connected, [false], '다시 들어가는 hello 뒤엔 away 를 안 붙임');
});

test('숨은 탭 자동이동 중엔 자세를 계속 보내고 자리 비움을 미룸 · 끝나면 그때부터 3분', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { net, sent, show, aways } = hiddenNet();
  const pose = { x: 1, y: 0, z: 2, yaw: 0, a: 'walk', pl: 'world', car: null };
  net.pose = () => ({ ...pose });
  net.me = 'me';
  show('hidden');
  net.setBackground(true);
  t.mock.timers.tick(AWAY_AFTER_MS * 2);
  assert.deepEqual(aways(), [], '자동이동 중엔 졸지 않음');
  sent.length = 0;
  pose.x = 5; net.tick();
  assert.equal(sent.length, 1, '숨어 있어도 자세를 보냄');

  net.setBackground(false); // 도착
  pose.x = 6; net.tick();
  assert.equal(sent.length, 1, '자동이동이 끝나면 다시 안 보냄');
  t.mock.timers.tick(AWAY_AFTER_MS - 1);
  assert.deepEqual(aways(), []);
  t.mock.timers.tick(1);
  assert.deepEqual(aways(), [{ t: 'away', on: true }]);
});

test('이미 졸던 중에 자동이동이 다시 돌면 away off', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { net, show, aways } = hiddenNet();
  show('hidden');
  t.mock.timers.tick(AWAY_AFTER_MS);
  net.setBackground(true);
  assert.deepEqual(aways(), [{ t: 'away', on: true }, { t: 'away', on: false }]);
  show('visible');
  assert.equal(aways().length, 2, '돌아와도 away off 를 또 보내지 않음');
});

test.after(() => { mock.timers.reset(); delete globalThis.document; });
