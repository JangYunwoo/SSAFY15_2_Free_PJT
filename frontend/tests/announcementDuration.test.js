import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IslandNet } from '../src/game/net.js';
import { ui } from '../src/game/ui.js';

test('one-time announcements remain visible for five seconds', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = new IslandNet({ hello: () => ({}), pose: () => null, on: {} });
  net.receive({ t: 'announce', title: '공지', body: '내용' });
  assert.equal(ui.get().toast.msg, '📢 공지 · 내용');
  t.mock.timers.tick(4999);
  assert.equal(ui.get().toast.msg, '📢 공지 · 내용');
  t.mock.timers.tick(1);
  assert.equal(ui.get().toast, null);

  net.receive({ t: 'announce', title: '공지' });
  assert.equal(ui.get().toast.msg, '📢 공지');
  t.mock.timers.tick(5000);
  assert.equal(ui.get().toast, null);
});
